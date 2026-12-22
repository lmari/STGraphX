"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { loadHeadlessRuntimeFromObject, createHeadlessRuntime } = require("../headless-runtime.js");
const { createCodec } = require("../math-source-core.js");
const { createLocalFunctionsCoreHelpers } = require("../local-functions-core.js");
const { createModelAnalysisCoreHelpers } = require("../model-analysis-core.js");
const context = { window: {} };
for (const filename of ["graph-functions.js", "semantic.js", "i18n-inline.js"]) {
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", filename), "utf8"), context, { filename });
}
const functions = context.window.GraphFunctions;
const semantics = context.window.GraphSemantics;
const { kMeansFit, kMeansPredict, kMeansInfo, kMeansParams } = functions.createMathScope();
const plain = (value) => JSON.parse(JSON.stringify(value));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
const evaluate = (source, values = {}, options = {}) => {
  const result = semantics.evaluateValueExpression(source, values, options);
  assert.ok(result.ok, `${source}: ${result.message || result.reason}`);
  return result.value;
};

async function main() {
  const data = [[0, 0], [0, 2], [10, 10], [10, 12]];
  const saved = plain(data);
  const estimator = kMeansFit(data, { k: 2, seed: 42 });
  const centers = plain(kMeansParams(estimator).centers).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(centers, [[0, 1], [10, 11]]);
  const labels = plain(kMeansPredict(estimator, data));
  assert.equal(labels[0], labels[1]);
  assert.equal(labels[2], labels[3]);
  assert.notEqual(labels[0], labels[2]);
  assert.deepEqual(plain(kMeansPredict(estimator, [[0, 1], [10, 11]])), [labels[0], labels[2]]);
  const info = kMeansInfo(estimator);
  assert.equal(info.method, "kmeans");
  assert.equal(info.version, 1);
  assert.equal(info.input.features, 2);
  assert.equal(info.diagnostics.converged, true);
  near(info.diagnostics.inertia, 4);
  assert.deepEqual(data, saved);
  assert.deepEqual(plain(kMeansFit(data, { k: 2, seed: 42 })), plain(estimator));
  assert.ok(Object.isFrozen(estimator.learned.centers[0]));
  assert.throws(() => { estimator.learned.centers[0][0] = 999; }, TypeError);
  kMeansParams(estimator).centers[0][0] = 999;
  kMeansInfo(estimator).input.features = 999;
  assert.deepEqual(plain(kMeansPredict(estimator, data)), labels);
  data[0][0] = 999;
  assert.deepEqual(plain(kMeansParams(estimator).centers).sort((a, b) => a[0] - b[0]), centers);
  assert.deepEqual(plain(kMeansPredict(estimator, [])), []);
  // Ordinary records and JSON snapshots cannot masquerade as learned values.
  for (const fake of [{}, plain(estimator), null, []]) {
    assert.throws(() => kMeansPredict(fake, [[0, 0]]), /estimator produced by a learning function/);
    assert.throws(() => kMeansInfo(fake), /estimator produced by a learning function/);
    assert.throws(() => kMeansParams(fake), /estimator produced by a learning function/);
  }
  const single = kMeansFit([[1], [3], [5]], { k: 1, seed: 0 });
  assert.deepEqual(plain(kMeansParams(single)), { centers: [[3]] });
  near(kMeansInfo(single).diagnostics.inertia, 8);
  // Duplicates and empty groups retain their previous centers, with stable ties.
  const identical = kMeansFit([[7], [7], [7]], { k: 3, seed: 0 });
  assert.deepEqual(plain(kMeansPredict(identical, [[7], [8]])), [0, 0]);
  assert.equal(kMeansInfo(identical).diagnostics.converged, true);
  const everyPoint = kMeansFit([[1], [3], [9]], { k: 3, seed: 5 });
  near(kMeansInfo(everyPoint).diagnostics.inertia, 0);
  for (const init of ["random", "kmeans++"]) {
    const result = kMeansFit([[0], [2], [8], [10]], { k: 2, init, seed: 12 });
    assert.deepEqual(plain(result), plain(kMeansFit([[0], [2], [8], [10]], { k: 2, init, seed: 12 })));
  }
  const limited = kMeansFit([[0], [2]], { k: 1, seed: 1, maxIterations: 1, tolerance: 0 });
  assert.equal(kMeansInfo(limited).diagnostics.converged, false);
  assert.equal(kMeansInfo(limited).diagnostics.iterations, 1);
  near(kMeansInfo(limited).diagnostics.inertia, 2);
  const standardized = kMeansFit([[0, 5], [2, 5]], { k: 1, standardize: true, seed: 0 });
  assert.deepEqual(plain(kMeansInfo(standardized).input), { features: 2, preprocessing: "standardize", mean: [1, 5], scale: [1, 1] });
  assert.deepEqual(plain(kMeansParams(standardized)), { centers: [[0, 0]] });
  near(kMeansInfo(standardized).diagnostics.inertia, 2);
  // Scale invariance when standardization is enabled; predict uses training scales.
  const original = [[0, 0], [0, 2], [10, 10], [10, 12]];
  const scaled = original.map(([x, y]) => [x * 1000, y + 100]);
  const a = kMeansFit(original, { k: 2, standardize: true, seed: 42 });
  const b = kMeansFit(scaled, { k: 2, standardize: true, seed: 42 });
  assert.deepEqual(plain(kMeansPredict(a, original)), plain(kMeansPredict(b, scaled)));
  const query = [3, 5];
  const transformed = kMeansInfo(a).input;
  const manual = kMeansParams(a).centers.map((center) => center.reduce((sum, v, j) => sum + ((query[j] - transformed.mean[j]) / transformed.scale[j] - v) ** 2, 0));
  assert.equal(kMeansPredict(a, [query])[0], manual.indexOf(Math.min(...manual)));
  let draws = 0;
  const scoped = functions.createMathScope({ random: () => { draws += 1; return 0.25; } });
  const generated = scoped.kMeansFit(original, { k: 2 });
  assert.equal(draws, 1);
  assert.equal(kMeansInfo(generated).options.seed, 1073741824);
  assert.deepEqual(plain(generated), plain(kMeansFit(original, kMeansInfo(generated).options)));
  scoped.kMeansFit(original, { k: 2, seed: 0 });
  assert.equal(draws, 1, "an explicit seed must not consume the model random stream");

  for (const bad of [[], [1, 2], [[]], [[1], [1, 2]], [[NaN]], [[Infinity]], [["1"]], [[true]]]) {
    assert.throws(() => kMeansFit(bad, { k: 1 }), /matrix/);
  }
  for (const options of [{}, { k: 0 }, { k: 5 }, { k: 1.5 }, { k: "1" }, { k: 1, unknown: 2 }, { k: 1, init: "other" }, { k: 1, maxIterations: 0 }, { k: 1, tolerance: -1 }, { k: 1, tolerance: NaN }, { k: 1, standardize: 2 }, { k: 1, seed: -1 }, { k: 1, seed: 4294967296 }, { k: 1, seed: null }]) {
    assert.throws(() => kMeansFit(original, options));
  }
  for (const options of [null, 2, [], estimator]) assert.throws(() => kMeansFit(original, options), /record/);
  assert.throws(() => kMeansFit(original), /expects/);
  assert.throws(() => kMeansFit(original, { k: 1 }, 4), /expects/);
  assert.throws(() => kMeansPredict(estimator, [[1]]), /features/);
  assert.throws(() => kMeansPredict(estimator, [1, 2]), /matrix/);
  assert.throws(() => kMeansPredict(estimator), /expects/);
  assert.throws(() => kMeansInfo(estimator, 1), /expects/);
  assert.throws(() => kMeansParams(), /expects/);
  assert.throws(() => kMeansFit([[1e300], [-1e300]], { k: 1 }), /numeric precision/);
  assert.throws(() => kMeansFit([[0], [1e-300]], { k: 1 }), /numeric precision/);

  const booleanNode = evaluate("true");
  const standardizedFromNode = evaluate('kMeansFit([[0],[2]], {k:1, standardize: flag, seed:0})', { flag: booleanNode });
  assert.equal(kMeansInfo(standardizedFromNode).options.standardize, true);

  const expression = 'kMeansFit(X, {k: groups, seed: 42})';
  const learned = evaluate(expression, { X: original, groups: 2 });
  assert.ok(functions.helpers.isEstimator(learned));
  assert.equal(semantics.evaluateValueExpression(expression, { X: original, groups: 2 }).kind, "estimator");
  assert.deepEqual(plain(evaluate("kMeansParams(m).centers", { m: learned })), plain(kMeansParams(learned).centers));
  assert.equal(evaluate("kMeansInfo(m).diagnostics.converged", { m: learned }), 1);
  assert.equal(semantics.evaluateValueExpression("m.learned", { m: learned }).ok, false);
  assert.equal(evaluate("kMeansPredict({nested: m}.nested, [[0,0]])[0]", { m: learned }), labels[0]);
  const nested = evaluate("{nested: [m]}", { m: learned });
  assert.ok(functions.helpers.isEstimator(nested.nested[0]));
  assert.equal(evaluate("kMeansPredict(record.nested[0], [[0,0]])[0]", { record: nested }), labels[0]);
  assert.deepEqual(plain(evaluate('{k: 1 + 1, nested: {"value": 4}}')), { k: 2, nested: { value: 4 } });
  assert.deepEqual(plain(evaluate("{}")), {});
  for (const bad of ['{k:1,k:2}', '{__proto__:1}', '{"constructor":1}', '{k}', '{k:}', '{k:1,}', '{k:missing}']) {
    assert.equal(semantics.validateExpressionSyntax(bad).ok, false, bad);
  }
  assert.equal(semantics.validateExpressionSyntax(expression, ["X", "groups"]).ok, true);
  assert.deepEqual([...semantics.collectIdentifierReferences(expression)], ["X", "groups"]);
  const analysis = createModelAnalysisCoreHelpers({ semantics });
  for (const collect of [semantics.collectIdentifierReferences, analysis.collectExpressionIdentifierReferences]) {
    assert.deepEqual([...collect('{k: groups, seed: randomSeed, nested: {x: X}, y: A[a,b:c]}')], ["groups", "randomSeed", "X", "A", "a", "b", "c"]);
    assert.deepEqual([...collect('kMeansInfo(m) . options . k')], ["m"]);
  }
  for (const name of ["kMeansFit", "kMeansPredict", "kMeansInfo", "kMeansParams"]) {
    assert.ok(semantics.isFunctionName(name));
    const doc = functions.expressionDocs.functions[name];
    for (const lang of ["it", "en"]) assert.ok(context.window.STGraphXI18nBundles[lang][doc.descriptionKey]);
  }
  assert.equal(semantics.isFunctionName("fit"), false);
  assert.equal(semantics.isFunctionName("predict"), false);
  // Math-source dependency inference, JSON document round trip, state retention,
  // local functions and actual runtime node-to-node passage of the dedicated value.
  assert.equal(semantics.replaceIdentifierInExpression('{k:k, nested:{k:k}, v:A[a,k:c]}', "k", "groups"), '{k:groups, nested:{k:groups}, v:A[a,groups:c]}');
  assert.equal(semantics.replaceIdentifierInExpression('fit + kMeansFit(X, {k:2})', "fit", "oldFit"), 'oldFit + kMeansFit(X, {k:2})');
  const legacyFunctions = [{ name: "fit", params: ["predict"], expression: "predict + 1" }];
  const locals = createLocalFunctionsCoreHelpers({ semantics });
  assert.equal(locals.validateLocalFunctions(legacyFunctions).ok, true);
  assert.equal(evaluate("fit(2)", {}, { localFunctions: legacyFunctions }), 3);
  const coexist = evaluate('kMeansPredict(kMeansFit([[0],[2]], {k:1}), [[1]]) + fit', { fit: 5, predict: 6 });
  assert.deepEqual(plain(coexist), [5]);
  const codec = createCodec(global.GraphSemantics);
  const document = codec.parse(`
    t0 = 0
    t1 = 2
    dt = 1
    parameter groups = 2
    parameter options = {k: groups, seed: 42}
    parameter X = [[0,0],[0,2],[10,10],[10,12]]
    estimator = kMeansFit(X, options); this
    function classify(m, points) = kMeansPredict(m, points)
    output labels = classify(estimator, X)
    output centers = kMeansParams(estimator).centers
    output inertia = kMeansInfo(estimator).diagnostics.inertia
  `);
  const runtime = await loadHeadlessRuntimeFromObject(plain(document), { lang: "en" });
  await runtime.run();
  assert.deepEqual(plain(runtime.getOutputs().labels), labels);
  near(runtime.getOutputs().inertia, 4);
  assert.equal(runtime.getTime(), 2);
  const restored = codec.parse(codec.serialize(document));
  const replay = await loadHeadlessRuntimeFromObject(restored, { lang: "it" });
  await replay.run();
  assert.deepEqual(plain(replay.getOutputs()), plain(runtime.getOutputs()));
  const legacy = codec.parse('fit = 3\noutput value = fit + 1');
  const legacyRuntime = await loadHeadlessRuntimeFromObject(legacy);
  await legacyRuntime.run();
  assert.equal(legacyRuntime.getOutputs().value, 4);
  const example = JSON.parse(fs.readFileSync(path.join(__dirname, "../examples/kmeans.json"), "utf8"));
  const demo = await loadHeadlessRuntimeFromObject(example);
  await demo.run();
  const outputs = demo.getOutputs();
  near(outputs.inertia, 16);
  assert.equal(new Set(outputs.labels).size, 3);
  assert.deepEqual(plain(outputs.m.map((row) => row[2])), plain(outputs.labels));
  for (const pair of example.widgets[0].xyPairs) {
    if (pair.sourceMode === "matrix") {
      assert.ok(Array.isArray(outputs[pair.matrixSource]));
      continue;
    }
    assert.ok(Array.isArray(outputs[pair.xSource]));
    assert.equal(outputs[pair.xSource].length, outputs[pair.ySource].length);
  }
  // Estimator identity must also cross a submodel input and output boundary.
  const submodelRuntime = createHeadlessRuntime({ lang: "en" });
  await submodelRuntime.load({ src: "tests/x2.json" });
  submodelRuntime._runtimeModel.nodes.find((node) => node.name === "n1").valueExpression = 'kMeansFit([[0],[2]], {k:1,seed:42})';
  const template = submodelRuntime._submodelTemplates.get("x1.json");
  template.nodes.find((node) => node.name === "output1").valueExpression = "input";
  template.nodes.find((node) => node.name === "output2").valueExpression = "kMeansPredict(input, [[1]])[0]";
  submodelRuntime._runtimeModel.nodes.find((node) => node.name === "n2").valueExpression = "kMeansParams(sottomodello.output1).centers";
  const submodelOutputs = await submodelRuntime.step();
  assert.deepEqual(plain(submodelOutputs.n2), [[1]]);
  console.log("kmeans.test.js: ok");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
