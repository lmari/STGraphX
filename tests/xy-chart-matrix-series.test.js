"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const context = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "widgets.js"), "utf8"), context);

const pair = {
  sourceMode: "matrix",
  matrixSource: "points",
  showTimeSeries: false,
  showInstantProfile: true,
  color: "#000000",
  pointColor: "#000000",
  showLine: false,
  pointMode: "all",
};
const matrix = [[1, 2, 0], [3, 4, 2]];

assert.deepEqual(
  context.Widgets.buildChartMatrixSeriesDefinitions(pair, matrix),
  [
    { label: "points [0]", point: { x: 1, y: 2, colorCode: 0 } },
    { label: "points [1]", point: { x: 3, y: 4, colorCode: 2 } },
  ],
);
assert.deepEqual(
  context.Widgets.buildChartMatrixInstantSeriesDefinitions(pair, matrix),
  [{ label: "points", points: [{ x: 1, y: 2, colorCode: 0 }, { x: 3, y: 4, colorCode: 2 }] }],
);
assert.deepEqual(context.Widgets.buildChartMatrixInstantSeriesDefinitions(pair, [[1], [2]]), []);
assert.equal(context.Widgets.chartPairLabel(pair), "points");
assert.equal(context.Widgets.chartSourceValueKind(2), "xy");
assert.equal(context.Widgets.chartSourceValueKind([1, 2]), "xy");
assert.equal(context.Widgets.chartSourceValueKind(matrix), "matrix");
assert.equal(context.Widgets.chartSourceValueKind([[1], [2]]), null);

context.graph = {
  execution: { currentTime: 0 },
  widgets: [{ ...pair, id: 1, type: "xychart", xyPairs: [{ ...pair }] }],
};
const outputNode = { name: "points", output: true, computedError: "", computedValue: matrix };
context.Widgets.updateXYWidgetsFromComputedValues(0, new Map([["points", outputNode]]));
const runtimePair = context.graph.widgets[0].xyPairs[0];
assert.deepEqual(runtimePair.instantSeriesData[0].points, [
  { x: 1, y: 2, colorCode: 0 },
  { x: 3, y: 4, colorCode: 2 },
]);
console.log("xy-chart-matrix-series.test.js: ok");
