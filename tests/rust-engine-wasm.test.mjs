/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 * Copyright (c) 2026 Luca Mari
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import init, { engineInfoJson, executeModelJson } from "../rust-engine-wasm/stgraphx_wasm.js";

const bytes = fs.readFileSync(new URL("../rust-engine-wasm/stgraphx_wasm_bg.wasm", import.meta.url));
await init({ module_or_path: bytes });

const info = JSON.parse(engineInfoJson());
assert.equal(info.name, "STGraphX Rust engine");
assert.equal(info.apiVersion, 1);
assert.ok(info.capabilities.includes("generated-arrays"));
assert.ok(info.capabilities.includes("numeric-range"));
assert.ok(info.capabilities.includes("seeded-random"));
assert.ok(info.capabilities.includes("random-collection-functions"));
assert.ok(info.capabilities.includes("uniform-distribution"));
assert.ok(info.capabilities.includes("exponential-distribution"));
assert.ok(info.capabilities.includes("bernoulli-distribution"));
assert.ok(info.capabilities.includes("binomial-distribution"));
assert.ok(info.capabilities.includes("poisson-distribution"));
assert.ok(info.capabilities.includes("gaussian-distribution"));
assert.ok(info.capabilities.includes("vector-set-functions"));
assert.ok(info.capabilities.includes("array-set-at"));
assert.ok(info.capabilities.includes("array-remove-at"));
assert.ok(info.capabilities.includes("tensor-append"));
assert.ok(info.capabilities.includes("tensor-remove"));
assert.ok(info.capabilities.includes("tensor-transpose"));
assert.ok(info.capabilities.includes("array-iterations"));
assert.ok(info.capabilities.includes("global-parameters"));
assert.ok(info.capabilities.includes("expression-pipelines"));
assert.ok(info.capabilities.includes("hierarchical-submodels"));
assert.ok(info.capabilities.includes("unit-aware-arithmetic"));
assert.ok(info.capabilities.includes("numeric-read-data"));
assert.ok(info.capabilities.includes("nullable-conditional-results"));
assert.ok(info.capabilities.includes("matrix-structure-functions"));
assert.ok(info.capabilities.includes("matrix-coordinate-functions"));
assert.ok(info.capabilities.includes("matrix-neighborhood-functions"));
assert.ok(info.capabilities.includes("coordinate-grid-functions"));
assert.ok(info.capabilities.includes("polynomial-regression"));
assert.ok(info.capabilities.includes("tensor-resize"));
assert.ok(info.capabilities.includes("frequency-tables"));
assert.ok(info.capabilities.includes("vector-sort"));
assert.ok(info.capabilities.includes("tensor-extremum-indices"));
assert.ok(info.capabilities.includes("statistical-reducers"));
assert.ok(info.capabilities.includes("vector-correlation"));
assert.ok(info.capabilities.includes("extended-math-functions"));
assert.ok(info.capabilities.includes("piecewise-signals"));
assert.ok(info.capabilities.includes("spline-signals"));

const fixture = fs.readFileSync(
  new URL("../rust/stgraphx-engine/tests/fixtures/rk4-state.json", import.meta.url),
  "utf8",
);
const result = JSON.parse(executeModelJson(fixture));
assert.equal(result.schemaVersion, 1);
assert.equal(result.snapshots.length, 11);
assert.ok(Math.abs(result.snapshots.at(-1).values.decay - Math.exp(-1)) < 1e-6);

const timeOnlyResult = JSON.parse(executeModelJson(JSON.stringify({
  version: 1,
  execution: { t0: 0, dt: 1, t1: 10, randomSeed: 0 },
  nodes: [{ id: 1, name: "n1", type: "algebraic", valueExpression: "time" }],
  edges: [],
})));
assert.equal(timeOnlyResult.snapshots.length, 11);
assert.equal(timeOnlyResult.snapshots.at(-1).values.n1, 10);

const constantsResult = JSON.parse(executeModelJson(JSON.stringify({
  version: 1,
  nodes: [
    { id: 1, name: "circumference", type: "algebraic", valueExpression: "2*pi" },
    { id: 2, name: "natural", type: "algebraic", valueExpression: "log(e)" },
  ],
  edges: [],
})));
assert.ok(Math.abs(constantsResult.snapshots[0].values.circumference - (2 * Math.PI)) < 1e-12);
assert.ok(Math.abs(constantsResult.snapshots[0].values.natural - 1) < 1e-12);

const nullableResult = JSON.parse(executeModelJson(JSON.stringify({
  version: 1,
  execution: { t0: 0, dt: 1, t1: 1 },
  nodes: [{ id: 1, name: "result", type: "algebraic", valueExpression: "if(time<1,42,null)" }],
  edges: [],
})));
assert.equal(nullableResult.snapshots[0].values.result, 42);
assert.equal(nullableResult.snapshots[1].values.result, null);

const submodelResult = JSON.parse(executeModelJson(JSON.stringify({
  version: 1,
  execution: { t0: 0, dt: 1, t1: 1, randomSeed: 0 },
  nodes: [
    { id: 1, name: "gain", type: "parameter", valueExpression: "3" },
    { id: 2, name: "plant", type: "submodel", modelPath: "plant.json", inputBindings: { input: "gain" } },
    { id: 3, name: "result", type: "algebraic", output: true, valueExpression: "plant.output+1" },
  ],
  edges: [],
  submodels: {
    "plant.json": {
      version: 1,
      nodes: [
        { id: 1, name: "input", type: "parameter", input: true, valueExpression: "0" },
        { id: 2, name: "output", type: "algebraic", output: true, valueExpression: "input*2" },
      ],
      edges: [],
    },
  },
})));
assert.equal(submodelResult.nodeCount, 2);
assert.equal(submodelResult.snapshots.at(-1).values.result, 7);

const dynamicParameterSubmodelResult = JSON.parse(executeModelJson(JSON.stringify({
  version: 1,
  execution: { t0: 0, dt: 1, t1: 0, randomSeed: 0 },
  nodes: [
    { id: 1, name: "source", type: "parameter", valueExpression: "2" },
    { id: 2, name: "plant", type: "submodel", modelPath: "plant.json", inputBindings: { input: "source" } },
    { id: 3, name: "result", type: "algebraic", output: true, valueExpression: "plant.output" },
  ],
  edges: [],
  submodels: {
    "plant.json": {
      version: 1,
      nodes: [
        { id: 1, name: "input", type: "parameter", input: true, valueExpression: "0" },
        { id: 2, name: "derived", type: "parameter", valueExpression: "input*2" },
        { id: 3, name: "output", type: "algebraic", output: true, valueExpression: "derived" },
      ],
      edges: [],
    },
  },
})));
assert.equal(dynamicParameterSubmodelResult.snapshots.at(-1).values.result, 4);

const unitResult = JSON.parse(executeModelJson(JSON.stringify({
  version: 1,
  nodes: [
    { id: 1, name: "metres", type: "parameter", valueExpression: "1", unit: "m" },
    { id: 2, name: "centimetres", type: "parameter", valueExpression: "1", unit: "cm" },
    { id: 3, name: "total", type: "algebraic", valueExpression: "metres+centimetres", unit: "m" },
  ],
  edges: [{ id: 1, from: 1, to: 3 }, { id: 2, from: 2, to: 3 }],
})));
assert.equal(unitResult.snapshots.at(-1).values.total, 1.01);

const uncheckedUnitResult = JSON.parse(executeModelJson(JSON.stringify({
  version: 1,
  execution: { checkUnits: false },
  nodes: [
    { id: 1, name: "length", type: "parameter", valueExpression: "1", unit: "m" },
    { id: 2, name: "duration", type: "parameter", valueExpression: "1", unit: "s" },
    { id: 3, name: "result", type: "algebraic", valueExpression: "length+duration", unit: "m" },
  ],
  edges: [{ id: 1, from: 1, to: 3 }, { id: 2, from: 2, to: 3 }],
})));
assert.equal(uncheckedUnitResult.snapshots.at(-1).values.result, 2);

const generatedArraysFixture = fs.readFileSync(
  new URL("../rust/stgraphx-engine/tests/fixtures/generated-arrays.json", import.meta.url),
  "utf8",
);
const generatedArraysResult = JSON.parse(executeModelJson(generatedArraysFixture));
assert.deepEqual(generatedArraysResult.snapshots[0].values.indices, [0, 1, 2]);
assert.deepEqual(generatedArraysResult.snapshots[0].values.generatedGrid, [[2, 5], [4, 7]]);
assert.deepEqual(generatedArraysResult.snapshots[0].values.joined, [-1, 0, 1, 2, 3]);
assert.deepEqual(generatedArraysResult.snapshots[0].values.columns, [[1, 2, 5], [3, 4, 6]]);
assert.deepEqual(generatedArraysResult.snapshots[0].values.tailRemoved, [0, 1]);
assert.deepEqual(generatedArraysResult.snapshots[0].values.headRemoved, [1, 2]);
assert.deepEqual(generatedArraysResult.snapshots[0].values.tailRowsRemoved, [[1, 2], [3, 4]]);
assert.deepEqual(generatedArraysResult.snapshots[0].values.headRowsRemoved, [[5, 6]]);
assert.deepEqual(generatedArraysResult.snapshots[0].values.transposedMatrix, [[1, 4], [2, 5], [3, 6]]);
assert.deepEqual(generatedArraysResult.snapshots[0].values.transposedVector, [[1], [2], [3]]);

const rangeFixture = fs.readFileSync(
  new URL("../rust/stgraphx-engine/tests/fixtures/range-sequences.json", import.meta.url),
  "utf8",
);
const rangeResult = JSON.parse(executeModelJson(rangeFixture));
assert.deepEqual(rangeResult.snapshots[0].values.singleArgument, [0, 1, 2, 3]);
assert.deepEqual(rangeResult.snapshots[0].values.descending, [3, 2, 1]);
assert.deepEqual(rangeResult.snapshots[0].values.fractional, [0, 0.1, 0.2, 0.3]);
assert.deepEqual(
  rangeResult.snapshots[0].values.valueAndIndex,
  [[-2, 0], [-1, 1], [0, 2], [1, 3], [2, 4]],
);

const randomFixture = fs.readFileSync(
  new URL("../rust/stgraphx-engine/tests/fixtures/seeded-random.json", import.meta.url),
  "utf8",
);
const randomResult = JSON.parse(executeModelJson(randomFixture));
assert.equal(randomResult.snapshots.length, 3);
assert.equal(randomResult.snapshots[0].values.fixedRandom, 0.2577907438389957);
assert.deepEqual(
  randomResult.snapshots[0].values.randomVector,
  [0.08268467499874532, 0.807323461631313, 1.8295045790728182],
);
assert.equal(randomResult.snapshots[2].values.walk, -1);

const setAtFixture = fs.readFileSync(
  new URL("../rust/stgraphx-engine/tests/fixtures/set-at.json", import.meta.url),
  "utf8",
);
const setAtResult = JSON.parse(executeModelJson(setAtFixture));
assert.deepEqual(setAtResult.snapshots[0].values.updatedVector, [1, 9, 3]);
assert.deepEqual(setAtResult.snapshots[0].values.updatedCell, [[1, 2], [8, 4]]);
assert.deepEqual(setAtResult.snapshots[0].values.infected, [
  [0, 0, 1],
  [0, 0, 0],
  [0, 0, 0],
]);
assert.deepEqual(setAtResult.snapshots[2].values.counter, [1, 1, 0]);

const arrayIterationsFixture = fs.readFileSync(
  new URL("../rust/stgraphx-engine/tests/fixtures/array-iterations.json", import.meta.url),
  "utf8",
);
const arrayIterationsResult = JSON.parse(executeModelJson(arrayIterationsFixture));
assert.deepEqual(arrayIterationsResult.snapshots[0].values.mappedVector, [-4, 1, 8, 11]);
assert.deepEqual(arrayIterationsResult.snapshots[0].values.filteredMatrix, [[2], [4]]);
assert.deepEqual(arrayIterationsResult.snapshots[0].values.flattened, [1, 2, 3, 4]);
assert.equal(arrayIterationsResult.snapshots[0].values.positiveCount, 2);
assert.deepEqual(arrayIterationsResult.snapshots[0].values.matrixIndices, [[1, 0], [1, 1]]);
assert.deepEqual(arrayIterationsResult.snapshots[2].values.mappedState, [3, 6, 9]);

const pipelinesFixture = fs.readFileSync(
  new URL("../rust/stgraphx-engine/tests/fixtures/pipelines.json", import.meta.url),
  "utf8",
);
const pipelinesResult = JSON.parse(executeModelJson(pipelinesFixture));
assert.deepEqual(pipelinesResult.snapshots[0].values, {
  base: 3,
  values: [1, 2, 3],
  negative: [-2, 1, 3],
  chained: 8,
  selected: 4,
  total: 6,
  doubled: [2, 4, 6],
  clipped: [0, 1, 3],
  nested: 13,
  singleRandom: 0,
});

const logarithmsFixture = fs.readFileSync(
  new URL("../rust/stgraphx-engine/tests/fixtures/logarithms.json", import.meta.url),
  "utf8",
);
const logarithmsResult = JSON.parse(executeModelJson(logarithmsFixture));
const logarithms = logarithmsResult.snapshots[0].values;
assert.ok(Math.abs(logarithms.natural - 1) < 1e-12);
assert.ok(Math.abs(logarithms.binary - 3) < 1e-12);
logarithms.vector.forEach((value, index) => assert.ok(Math.abs(value - index) < 1e-12));

process.stdout.write("rust-engine-wasm.test.mjs: ok\n");
