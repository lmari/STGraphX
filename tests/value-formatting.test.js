"use strict";

const assert = require("assert");
const { createValueFormattingHelpers } = require("../value-formatting.js");

function t(key, values = {}) {
  return `${key}:${Object.entries(values).map(([name, value]) => `${name}=${value}`).join(",")}`;
}

const format = createValueFormattingHelpers({ t, getDecimals: () => 2 });

assert.equal(format.formatNumberValue(1.2), "1.2");
assert.equal(format.formatNumberValue(-0.001), "0");
assert.equal(format.formatExecutionDuration(1250), "1.25 s");
const namedUnits = [{ symbol: "pezzo", expression: "1", singular: "pezzo", plural: "pezzi" }];
assert.equal(format.formatUnitForValue("pezzo", 1, namedUnits), "pezzo");
assert.equal(format.formatUnitForValue("pezzo", -1, namedUnits), "pezzo");
assert.equal(format.formatUnitForValue("pezzo", 0, namedUnits), "pezzi");
assert.equal(format.formatUnitForValue("pezzo", 2.5, namedUnits), "pezzi");
assert.equal(format.formatUnitForValue("pezzo/giorno", 1, namedUnits), "pezzo/giorno");
assert.equal(format.formatUnitForValue("pezzo/giorno", 2, namedUnits), "pezzi/giorno");
assert.equal(format.formatUnitForValue("pezzi/giorno", 1, namedUnits), "pezzo/giorno");
assert.equal(format.formatComputedValue([[1, 2], [3, 4]]), "[[1, 2], [3, 4]]");
assert.equal(format.summarizeNodeRuntimeValue({ computedValue: [[1, 2], [3, 4]] }).text, "[2,2]");
assert.equal(format.summarizeTooltipValue(new Array(9).fill(1)), "text.vectorSummary:size=9");
assert.equal(format.describeExpressionPreviewShape([[1, 2], [3, 4]]), "expr.preview.shape.matrix:rows=2,cols=2");
assert.equal(
  format.formatAgentSpaceSummary({ kind: "agentSpace", rowCount: 3, colCount: 4, agentCount: 7 }),
  "text.agentSpaceSummary:rows=3,cols=4,agents=7",
);

const estimator = { type: "estimator", method: "kmeans", version: 1, input: { features: 2 }, learned: { centers: [[0, 0], [1, 1]] } };
assert.equal(format.formatComputedValue(estimator), "text.estimatorSummary:method=kmeans,groups=2,features=2");
assert.equal(format.summarizeNodeRuntimeValue({ computedValue: estimator }).text, format.formatComputedValue(estimator));
assert.equal(format.describeExpressionPreviewShape(estimator), "expr.preview.shape.estimator:");

console.log("value-formatting.test.js: ok");
