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
const { fit, predict, modelInfo, modelParameters } = functions.createMathScope();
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
  const estimator = fit("kmeans", data, { k: 2, seed: 42 });
  const centers = plain(modelParameters(estimator).centers).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(centers, [[0, 1], [10, 11]]);
  const labels = plain(predict(estimator, data));
  assert.equal(labels[0], labels[1]);
  assert.equal(labels[2], labels[3]);
  assert.notEqual(labels[0], labels[2]);
  assert.deepEqual(plain(predict(estimator, [[0, 1], [10, 11]])), [labels[0], labels[2]]);
  const info = modelInfo(estimator);
  assert.equal(info.method, "kmeans");
  assert.equal(info.version, 1);
  assert.equal(info.input.features, 2);
  assert.equal(info.diagnostics.converged, true);
  near(info.diagnostics.inertia, 4);
  assert.deepEqual(data, saved);
  assert.deepEqual(plain(fit("kmeans", data, { k: 2, seed: 42 })), plain(estimator));
  assert.ok(Object.isFrozen(estimator.learned.centers[0]));
  assert.throws(() => { estimator.learned.centers[0][0] = 999; }, TypeError);
  modelParameters(estimator).centers[0][0] = 999;
  modelInfo(estimator).input.features = 999;
  assert.deepEqual(plain(predict(estimator, data)), labels);
  data[0][0] = 999;
  assert.deepEqual(plain(modelParameters(estimator).centers).sort((a, b) => a[0] - b[0]), centers);
  assert.deepEqual(plain(predict(estimator, [])), []);
  // Ordinary records and JSON snapshots cannot masquerade as learned values.
  for (const fake of [{}, plain(estimator), null, []]) {
    assert.throws(() => predict(fake, [[0, 0]]), /estimator produced by fit/);
    assert.throws(() => modelInfo(fake), /estimator produced by fit/);
    assert.throws(() => modelParameters(fake), /estimator produced by fit/);
  }
  const single = fit("kmeans", [[1], [3], [5]], { k: 1, seed: 0 });
  assert.deepEqual(plain(modelParameters(single)), { centers: [[3]] });
  near(modelInfo(single).diagnostics.inertia, 8);
  // Duplicates and empty groups retain their previous centers, with stable ties.
  const identical = fit("kmeans", [[7], [7], [7]], { k: 3, seed: 0 });
  assert.deepEqual(plain(predict(identical, [[7], [8]])), [0, 0]);
  assert.equal(modelInfo(identical).diagnostics.converged, true);
  const everyPoint = fit("kmeans", [[1], [3], [9]], { k: 3, seed: 5 });
  near(modelInfo(everyPoint).diagnostics.inertia, 0);
  for (const init of ["random", "kmeans++"]) {
    const result = fit("kmeans", [[0], [2], [8], [10]], { k: 2, init, seed: 12 });
    assert.deepEqual(plain(result), plain(fit("kmeans", [[0], [2], [8], [10]], { k: 2, init, seed: 12 })));
  }
  const limited = fit("kmeans", [[0], [2]], { k: 1, seed: 1, maxIterations: 1, tolerance: 0 });
  assert.equal(modelInfo(limited).diagnostics.converged, false);
  assert.equal(modelInfo(limited).diagnostics.iterations, 1);
  near(modelInfo(limited).diagnostics.inertia, 2);
  const standardized = fit("kmeans", [[0, 5], [2, 5]], { k: 1, standardize: true, seed: 0 });
  assert.deepEqual(plain(modelInfo(standardized).input), { features: 2, preprocessing: "standardize", mean: [1, 5], scale: [1, 1] });
  assert.deepEqual(plain(modelParameters(standardized)), { centers: [[0, 0]] });
  near(modelInfo(standardized).diagnostics.inertia, 2);
  // Scale invariance when standardization is enabled; predict uses training scales.
  const original = [[0, 0], [0, 2], [10, 10], [10, 12]];
  const scaled = original.map(([x, y]) => [x * 1000, y + 100]);
  const a = fit("kmeans", original, { k: 2, standardize: true, seed: 42 });
  const b = fit("kmeans", scaled, { k: 2, standardize: true, seed: 42 });
  assert.deepEqual(plain(predict(a, original)), plain(predict(b, scaled)));
  const query = [3, 5];
  const transformed = modelInfo(a).input;
  const manual = modelParameters(a).centers.map((center) => center.reduce((sum, v, j) => sum + ((query[j] - transformed.mean[j]) / transformed.scale[j] - v) ** 2, 0));
  assert.equal(predict(a, [query])[0], manual.indexOf(Math.min(...manual)));
  let draws = 0;
  const scoped = functions.createMathScope({ random: () => { draws += 1; return 0.25; } });
  const generated = scoped.fit("kmeans", original, { k: 2 });
  assert.equal(draws, 1);
  assert.equal(modelInfo(generated).options.seed, 1073741824);
  assert.deepEqual(plain(generated), plain(fit("kmeans", original, modelInfo(generated).options)));
  scoped.fit("kmeans", original, { k: 2, seed: 0 });
  assert.equal(draws, 1, "an explicit seed must not consume the model random stream");

  for (const bad of [[], [1, 2], [[]], [[1], [1, 2]], [[NaN]], [[Infinity]], [["1"]], [[true]]]) {
    assert.throws(() => fit("kmeans", bad, { k: 1 }), /matrix/);
  }
  for (const options of [{}, { k: 0 }, { k: 5 }, { k: 1.5 }, { k: "1" }, { k: 1, unknown: 2 }, { k: 1, init: "other" }, { k: 1, maxIterations: 0 }, { k: 1, tolerance: -1 }, { k: 1, tolerance: NaN }, { k: 1, standardize: 2 }, { k: 1, seed: -1 }, { k: 1, seed: 4294967296 }, { k: 1, seed: null }]) {
    assert.throws(() => fit("kmeans", original, options));
  }
  for (const options of [null, 2, [], estimator]) assert.throws(() => fit("kmeans", original, options), /record/);
  assert.throws(() => fit("ridge", original, { k: 1 }), /only kmeans/);
  assert.throws(() => fit("kmeans", original), /expects/);
  assert.throws(() => fit("kmeans", original, { k: 1 }, 4), /expects/);
  assert.throws(() => predict(estimator, [[1]]), /features/);
  assert.throws(() => predict(estimator, [1, 2]), /matrix/);
  assert.throws(() => predict(estimator), /expects/);
  assert.throws(() => modelInfo(estimator, 1), /expects/);
  assert.throws(() => modelParameters(), /expects/);
  assert.throws(() => fit("kmeans", [[1e300], [-1e300]], { k: 1 }), /numeric precision/);
  assert.throws(() => fit("kmeans", [[0], [1e-300]], { k: 1 }), /numeric precision/);

  const booleanNode = evaluate("true");
  const standardizedFromNode = evaluate('fit("kmeans", [[0],[2]], {k:1, standardize: flag, seed:0})', { flag: booleanNode });
  assert.equal(modelInfo(standardizedFromNode).options.standardize, true);

  const expression = 'fit("kmeans", X, {k: groups, seed: 42})';
  const learned = evaluate(expression, { X: original, groups: 2 });
  assert.ok(functions.helpers.isEstimator(learned));
  assert.equal(semantics.evaluateValueExpression(expression, { X: original, groups: 2 }).kind, "estimator");
  assert.deepEqual(plain(evaluate("modelParameters(m).centers", { m: learned })), plain(modelParameters(learned).centers));
  assert.equal(evaluate("modelInfo(m).diagnostics.converged", { m: learned }), 1);
  assert.equal(semantics.evaluateValueExpression("m.learned", { m: learned }).ok, false);
  assert.equal(evaluate("predict({nested: m}.nested, [[0,0]])[0]", { m: learned }), labels[0]);
  const nested = evaluate("{nested: [m]}", { m: learned });
  assert.ok(functions.helpers.isEstimator(nested.nested[0]));
  assert.equal(evaluate("predict(record.nested[0], [[0,0]])[0]", { record: nested }), labels[0]);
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
    assert.deepEqual([...collect('modelInfo(m) . options . k')], ["m"]);
  }
  for (const name of ["fit", "predict", "modelInfo", "modelParameters"]) {
    assert.ok(semantics.isFunctionName(name));
    const doc = functions.expressionDocs.functions[name];
    for (const lang of ["it", "en"]) assert.ok(context.window.STGraphXI18nBundles[lang][doc.descriptionKey]);
  }
  // Math-source dependency inference, JSON document round trip, state retention,
  // local functions and actual runtime node-to-node passage of the dedicated value.
  assert.equal(semantics.replaceIdentifierInExpression('{k:k, nested:{k:k}, v:A[a,k:c]}', "k", "groups"), '{k:groups, nested:{k:groups}, v:A[a,groups:c]}');
  assert.equal(semantics.replaceIdentifierInExpression('fit + fit("kmeans", X, {k:2})', "fit", "oldFit"), 'oldFit + fit("kmeans", X, {k:2})');
  const legacyFunctions = [{ name: "fit", params: ["predict"], expression: "predict + 1" }];
  const locals = createLocalFunctionsCoreHelpers({ semantics });
  assert.equal(locals.validateLocalFunctions(legacyFunctions).ok, true);
  assert.equal(evaluate("fit(2)", {}, { localFunctions: legacyFunctions }), 3);
  const coexist = evaluate('predict(fit("kmeans", [[0],[2]], {k:1}), [[1]]) + fit', { fit: 5, predict: 6 });
  assert.deepEqual(plain(coexist), [5]);
  const codec = createCodec(global.GraphSemantics);
  const document = codec.parse(`
    t0 = 0
    t1 = 2
    dt = 1
    parameter groups = 2
    parameter options = {k: groups, seed: 42}
    parameter X = [[0,0],[0,2],[10,10],[10,12]]
    estimator = fit("kmeans", X, options); this
    function classify(m, points) = predict(m, points)
    output labels = classify(estimator, X)
    output centers = modelParameters(estimator).centers
    output inertia = modelInfo(estimator).diagnostics.inertia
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
  assert.deepEqual(plain(outputs.predictions), [outputs.labels[0], outputs.labels[3], outputs.labels[6]]);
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
  submodelRuntime._runtimeModel.nodes.find((node) => node.name === "n1").valueExpression = 'fit("kmeans", [[0],[2]], {k:1,seed:42})';
  const template = submodelRuntime._submodelTemplates.get("x1.json");
  template.nodes.find((node) => node.name === "output1").valueExpression = "input";
  template.nodes.find((node) => node.name === "output2").valueExpression = "predict(input, [[1]])[0]";
  submodelRuntime._runtimeModel.nodes.find((node) => node.name === "n2").valueExpression = "modelParameters(sottomodello.output1).centers";
  const submodelOutputs = await submodelRuntime.step();
  assert.deepEqual(plain(submodelOutputs.n2), [[1]]);
  console.log("kmeans.test.js: ok");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
