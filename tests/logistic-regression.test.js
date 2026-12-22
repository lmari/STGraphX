"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const context = { window: {} };
for (const filename of ["graph-functions.js", "semantic.js", "i18n-inline.js"]) {
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", filename), "utf8"), context, { filename });
}
const functions = context.window.GraphFunctions;
const semantics = context.window.GraphSemantics;
const { logisticFit, logisticPredict, logisticInfo, logisticParams } = functions.createMathScope();
const near = (actual, expected, tolerance = 1e-10) => {
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);
};
const plain = (value) => JSON.parse(JSON.stringify(value));

const X = [[-3], [-2], [-1], [1], [2], [3]];
const y = [0, 0, 0, 1, 1, 1];
const options = { l2: 0.1, threshold: 0.5 };
const estimator = logisticFit(X, y, options);

assert.equal(logisticInfo(estimator).method, "logistic");
assert.equal(logisticInfo(estimator).input.features, 1);
assert.equal(logisticInfo(estimator).diagnostics.converged, true);
assert.equal(logisticInfo(estimator).diagnostics.accuracy, 1);
assert.ok(logisticInfo(estimator).diagnostics.loss > 0);
assert.equal(logisticParams(estimator).coefficients.length, 2);
assert.deepEqual(plain(logisticPredict(estimator, X)), y);
const probabilities = logisticPredict(estimator, X, "probability");
assert.ok(probabilities[0] < 0.5 && probabilities.at(-1) > 0.5);
assert.ok(probabilities.every((value) => value > 0 && value < 1));
assert.deepEqual(plain(logisticPredict(estimator, [])), []);
assert.deepEqual(plain(logisticFit(X, y, options)), plain(estimator));

const shifted = X.map(([value]) => [value * 10 + 7]);
const shiftedEstimator = logisticFit(shifted, y, options);
assert.deepEqual(plain(logisticPredict(shiftedEstimator, shifted)), y);
near(logisticPredict(estimator, [[0]], "probability")[0], 0.5, 1e-8);

const evaluate = (source, values = {}) => {
  const result = semantics.evaluateValueExpression(source, values);
  assert.ok(result.ok, `${source}: ${result.message || result.reason}`);
  return result.value;
};
const fromExpression = evaluate('logisticFit(X, y, {l2: 0.1})', { X, y });
assert.deepEqual(plain(evaluate('logisticPredict(model, X, "probability")', { model: fromExpression, X })), plain(probabilities));
assert.deepEqual(plain(evaluate("logisticParams(model).coefficients", { model: fromExpression })), plain(logisticParams(fromExpression).coefficients));

for (const invalidTargets of [[], [0, 1], [0, 1, 2, 0, 1, 0], [0, 0, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1]]) {
  assert.throws(() => logisticFit(X, invalidTargets), /targets/);
}
for (const invalidOptions of [
  { unknown: 1 }, { maxIterations: 0 }, { tolerance: -1 }, { standardize: 2 },
  { l2: -1 }, { threshold: 0 }, { threshold: 1 },
]) {
  assert.throws(() => logisticFit(X, y, invalidOptions));
}
assert.throws(() => logisticFit([[0], [0], [1], [1]], [0, 0, 1, 1]), /singular/);
assert.throws(() => logisticPredict(estimator, [[0]], "score"), /mode must be/);
assert.throws(() => logisticPredict(estimator, [[0, 1]]), /features/);
assert.throws(() => logisticFit(X), /expects/);
const kmeansEstimator = functions.createMathScope().kMeansFit([[0], [1]], { k: 1, seed: 1 });
assert.throws(() => logisticPredict(kmeansEstimator, [[0]]), /logistic estimator/);
assert.throws(() => functions.createMathScope().kMeansPredict(estimator, [[0]]), /kmeans estimator/);

const docs = functions.expressionDocs.functions;
for (const name of ["logisticFit", "logisticPredict", "logisticParams", "logisticInfo"]) {
  for (const language of ["it", "en"]) assert.ok(context.window.STGraphXI18nBundles[language][docs[name].descriptionKey]);
}

console.log("logistic-regression.test.js: ok");
