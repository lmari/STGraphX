#!/usr/bin/env node

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { STGraphXHeadlessRuntime } = require("../headless-runtime.js");

async function loadFixture(rootDir, name) {
  const fixturePath = path.join(
    rootDir,
    "rust",
    "stgraphx-engine",
    "tests",
    "fixtures",
    name,
  );
  const source = fs.readFileSync(fixturePath, "utf8");
  return STGraphXHeadlessRuntime.loadFromJsonText(source, {
    basePath: rootDir,
    lang: "en",
  });
}

async function checkScalarAlgebraic(rootDir) {
  const runtime = await loadFixture(rootDir, "scalar-algebraic.json");

  await runtime.evaluate();
  assert.deepStrictEqual(
    runtime.getValues(["a", "b", "total", "result", "precedence"]),
    {
      a: 2,
      b: 3,
      total: 5,
      result: 24,
      precedence: 508,
    },
  );
}

async function checkScalarStateEuler(rootDir) {
  const runtime = await loadFixture(rootDir, "scalar-state-euler.json");

  await runtime.run();
  assert.deepStrictEqual(runtime.getOutputHistory(), [
    { time: 0, values: { stock: 1, counter: 10, observed: 11 } },
    { time: 0.5, values: { stock: 2, counter: 11, observed: 13.5 } },
    { time: 1, values: { stock: 3, counter: 12, observed: 16 } },
    { time: 1.5, values: { stock: 4, counter: 13, observed: 18.5 } },
  ]);
}

async function checkTensorStateEuler(rootDir) {
  const runtime = await loadFixture(rootDir, "tensor-state-euler.json");

  await runtime.run();
  assert.deepStrictEqual(runtime.getOutputHistory(), [
    {
      time: 0,
      values: {
        position: [0, 1],
        shifted: [10, 22],
        lattice: [[1, 2], [3, 4]],
      },
    },
    {
      time: 0.5,
      values: {
        position: [1, 0.5],
        shifted: [12, 21],
        lattice: [[2, 3], [4, 5]],
      },
    },
    {
      time: 1,
      values: {
        position: [2, 0],
        shifted: [14, 20],
        lattice: [[3, 4], [5, 6]],
      },
    },
  ]);
}

async function checkConditionalFunctions(rootDir) {
  const runtime = await loadFixture(rootDir, "conditional-functions.json");

  await runtime.evaluate();
  assert.deepStrictEqual(
    runtime.getValues([
      "absolute",
      "mask",
      "total",
      "rowMeans",
      "dimensions",
      "clipped",
      "roots",
      "columnTotals",
      "nonZeroByColumn",
    ]),
    {
      absolute: [2, 4, 8],
      mask: [0, 0, 1],
      total: 14,
      rowMeans: [1.5, 3.5],
      dimensions: [2, 2],
      clipped: [0, 4, 0],
      roots: [1, 2, 3],
      columnTotals: [4, 6],
      nonZeroByColumn: [1, 1],
    },
  );
}

async function checkPipelines(rootDir) {
  const runtime = await loadFixture(rootDir, "pipelines.json");

  await runtime.evaluate();
  assert.deepStrictEqual(
    runtime.getValues(["chained", "selected", "total", "doubled", "clipped", "nested", "singleRandom"]),
    {
      chained: 8,
      selected: 4,
      total: 6,
      doubled: [2, 4, 6],
      clipped: [0, 1, 3],
      nested: 13,
      singleRandom: 0,
    },
  );
}

async function checkTensorIndexing(rootDir) {
  const runtime = await loadFixture(rootDir, "tensor-indexing.json");

  await runtime.evaluate();
  assert.deepStrictEqual(
    runtime.getValues([
      "second",
      "last",
      "strideSlice",
      "reversed",
      "middleRow",
      "cell",
      "middleColumn",
      "block",
      "selectedRows",
      "selectedColumns",
      "coordinateCells",
      "dynamicCell",
      "chainedCell",
    ]),
    {
      second: 20,
      last: 40,
      strideSlice: [20, 40],
      reversed: [40, 30, 20, 10],
      middleRow: [4, 5, 6],
      cell: 6,
      middleColumn: [2, 5, 8],
      block: [[2, 3], [5, 6]],
      selectedRows: [[1, 2, 3], [7, 8, 9]],
      selectedColumns: [[1, 3], [4, 6], [7, 9]],
      coordinateCells: [2, 7],
      dynamicCell: 5,
      chainedCell: 7,
    },
  );
}

async function checkGeneratedArrays(rootDir) {
  const runtime = await loadFixture(rootDir, "generated-arrays.json");

  await runtime.evaluate();
  assert.deepStrictEqual(
    runtime.getValues([
      "indices",
      "selected",
      "generatedGrid",
      "joined",
      "rows",
      "columns",
      "tailRemoved",
      "headRemoved",
      "tailRowsRemoved",
      "headRowsRemoved",
      "transposedMatrix",
      "transposedVector",
      "position",
    ]),
    {
      indices: [0, 1, 2],
      selected: [2, 5],
      generatedGrid: [[2, 5], [4, 7]],
      joined: [-1, 0, 1, 2, 3],
      rows: [[1, 2], [3, 4], [5, 6]],
      columns: [[1, 2, 5], [3, 4, 6]],
      tailRemoved: [0, 1],
      headRemoved: [1, 2],
      tailRowsRemoved: [[1, 2], [3, 4]],
      headRowsRemoved: [[5, 6]],
      transposedMatrix: [[1, 4], [2, 5], [3, 6]],
      transposedVector: [[1], [2], [3]],
      position: [0, 0, 0],
    },
  );
}

async function checkRangeSequences(rootDir) {
  const runtime = await loadFixture(rootDir, "range-sequences.json");

  await runtime.evaluate();
  assert.deepStrictEqual(
    runtime.getValues([
      "singleArgument",
      "ascending",
      "descending",
      "fractional",
      "valueAndIndex",
    ]),
    {
      singleArgument: [0, 1, 2, 3],
      ascending: [1, 2, 3, 4, 5],
      descending: [3, 2, 1],
      fractional: [0, 0.1, 0.2, 0.3],
      valueAndIndex: [[-2, 0], [-1, 1], [0, 2], [1, 3], [2, 4]],
    },
  );
}

async function checkSeededRandom(rootDir) {
  const runtime = await loadFixture(rootDir, "seeded-random.json");

  await runtime.run();
  assert.deepStrictEqual(runtime.getOutputHistory(), [
    {
      time: 0,
      values: {
        fixedRandom: 0.2577907438389957,
        randomVector: [0.08268467499874532, 0.807323461631313, 1.8295045790728182],
        randomInteger: 0,
        localSample: 15.67488876869902,
        lazySample: 0.17708068271167576,
        walk: 1,
      },
    },
    {
      time: 1,
      values: {
        fixedRandom: 0.2577907438389957,
        randomVector: [4.0895298949908465, 2.977187327342108, 2.101490336935967],
        randomInteger: 1,
        localSample: 18.380719097331166,
        lazySample: 0.05283161113038659,
        walk: 0,
      },
    },
    {
      time: 2,
      values: {
        fixedRandom: 0.2577907438389957,
        randomVector: [3.7401598773431033, 2.1242691157385707, 2.36565665458329],
        randomInteger: 1,
        localSample: 12.888905527070165,
        lazySample: 0.5681636608205736,
        walk: -1,
      },
    },
  ]);
}

async function checkSetAt(rootDir) {
  const runtime = await loadFixture(rootDir, "set-at.json");

  await runtime.run();
  assert.deepStrictEqual(runtime.getOutputHistory(), [
    {
      time: 0,
      values: {
        updatedVector: [1, 9, 3],
        updatedCell: [[1, 2], [8, 4]],
        updatedRow: [[7, 6], [3, 4]],
        localUpdate: [4, 0, 6],
        infected: [[0, 0, 1], [0, 0, 0], [0, 0, 0]],
        counter: [0, 0, 0],
      },
    },
    {
      time: 1,
      values: {
        updatedVector: [1, 9, 3],
        updatedCell: [[1, 2], [8, 4]],
        updatedRow: [[7, 6], [3, 4]],
        localUpdate: [4, 0, 6],
        infected: [[0, 0, 1], [0, 0, 0], [0, 0, 0]],
        counter: [1, 0, 0],
      },
    },
    {
      time: 2,
      values: {
        updatedVector: [1, 9, 3],
        updatedCell: [[1, 2], [8, 4]],
        updatedRow: [[7, 6], [3, 4]],
        localUpdate: [4, 0, 6],
        infected: [[0, 0, 1], [0, 0, 0], [0, 0, 0]],
        counter: [1, 1, 0],
      },
    },
  ]);
}

async function checkArrayIterations(rootDir) {
  const runtime = await loadFixture(rootDir, "array-iterations.json");

  await runtime.run();
  assert.deepStrictEqual(runtime.getOutputHistory(), [
    {
      time: 0,
      values: {
        mappedVector: [-4, 1, 8, 11],
        mappedMatrix: [[1, 3], [13, 15]],
        filteredVector: [3, 4],
        filteredMatrix: [[2], [4]],
        flattened: [1, 2, 3, 4],
        positiveCount: 2,
        columnCounts: [1, 1],
        positiveIndices: [2, 3],
        matrixIndices: [[1, 0], [1, 1]],
        pureIndices: [1, 3],
        mappedState: [1, 2, 3],
      },
    },
    {
      time: 1,
      values: {
        mappedVector: [-4, 1, 8, 11],
        mappedMatrix: [[1, 3], [13, 15]],
        filteredVector: [3, 4],
        filteredMatrix: [[2], [4]],
        flattened: [1, 2, 3, 4],
        positiveCount: 2,
        columnCounts: [1, 1],
        positiveIndices: [2, 3],
        matrixIndices: [[1, 0], [1, 1]],
        pureIndices: [1, 3],
        mappedState: [2, 4, 6],
      },
    },
    {
      time: 2,
      values: {
        mappedVector: [-4, 1, 8, 11],
        mappedMatrix: [[1, 3], [13, 15]],
        filteredVector: [3, 4],
        filteredMatrix: [[2], [4]],
        flattened: [1, 2, 3, 4],
        positiveCount: 2,
        columnCounts: [1, 1],
        positiveIndices: [2, 3],
        matrixIndices: [[1, 0], [1, 1]],
        pureIndices: [1, 3],
        mappedState: [3, 6, 9],
      },
    },
  ]);
}

async function checkLocalFunctions(rootDir) {
  const runtime = await loadFixture(rootDir, "local-functions.json");

  await runtime.evaluate();
  assert.deepStrictEqual(
    runtime.getValues([
      "literalResult",
      "transformed",
      "sampleNorm",
      "separation",
      "sampleTail",
      "shiftedMatrix",
      "lastRowNorm",
    ]),
    {
      literalResult: 7,
      transformed: [0, 0, 5],
      sampleNorm: 13,
      separation: 5,
      sampleTail: [0, 3],
      shiftedMatrix: [[3, 5], [7, 9]],
      lastRowNorm: 25,
    },
  );
}

function assertClose(actual, expected, tolerance, label) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected}, found ${actual}`,
  );
}

async function checkRk4State(rootDir) {
  const runtime = await loadFixture(rootDir, "rk4-state.json");

  await runtime.run();
  const history = runtime.getOutputHistory();
  assert.strictEqual(history.length, 11);
  const finalSnapshot = history[history.length - 1];
  assertClose(finalSnapshot.time, 1, 1e-12, "time");
  assertClose(finalSnapshot.values.decay, Math.exp(-1), 1e-6, "decay");
  assertClose(finalSnapshot.values.vectorDecay[0], Math.exp(-1), 1e-6, "vectorDecay[0]");
  assertClose(finalSnapshot.values.vectorDecay[1], 2 * Math.exp(-1), 2e-6, "vectorDecay[1]");
  assertClose(finalSnapshot.values.position, Math.cos(1), 1e-6, "position");
  assertClose(finalSnapshot.values.velocity, -Math.sin(1), 1e-6, "velocity");
  assert.strictEqual(finalSnapshot.values.counter, 10);
  assertClose(finalSnapshot.values.timeIntegral, 0.5, 1e-12, "timeIntegral");
}

async function checkLogarithms(rootDir) {
  const runtime = await loadFixture(rootDir, "logarithms.json");

  await runtime.evaluate();
  const values = runtime.getValues(["natural", "binary", "vector"]);
  assertClose(values.natural, 1, 1e-12, "natural logarithm");
  assertClose(values.binary, 3, 1e-12, "base-2 logarithm");
  values.vector.forEach((value, index) => assertClose(value, index, 1e-12, `vector logarithm ${index}`));
}

async function main() {
  const rootDir = path.resolve(__dirname, "..");
  const records = await loadFixture(rootDir, "records.json");
  await records.evaluate();
  assert.deepStrictEqual(records.getValues(["n1", "n2"]), { n1: { a: 123, b: [0,1,2,3,4,5,6,7,8,9], nested: { x: 4 } }, n2: 129 });
  const recordArrays = await loadFixture(rootDir, "record-arrays.json");
  await recordArrays.evaluate();
  const recordValues = recordArrays.getOutputs();
  assert.deepStrictEqual(recordValues.d, [{x:0,y:0},{x:1,y:10},{x:2,y:20}]);
  assert.deepStrictEqual(recordValues.selected, [{x:2,y:20},{x:0,y:0}]);
  assert.deepStrictEqual(recordValues.mapped, [0,1,2]);
  assert.deepStrictEqual(recordValues.filtered, [{x:1,y:10},{x:2,y:20}]);
  assert.deepStrictEqual(recordValues.changed, [{x:0,y:0},{x:9,y:90},{x:2,y:20}]);
  assert.deepStrictEqual(recordValues.gridSize, [2,2]);
  assert.deepStrictEqual(recordValues.gridMapped, [[0,1],[10,11]]);
  assert.strictEqual(recordValues.gridValue, 10);
  assert.strictEqual(recordValues.gridCoordinate, 10);
  assert.deepStrictEqual(recordValues.gridCoordinates, [{x:0},{x:11}]);
  assert.deepStrictEqual(recordValues.fromNumeric, [{x:9},2]);
  assert.deepStrictEqual(recordValues.fromEmpty, [{x:1}]);
  assert.deepStrictEqual(recordValues.raggedMapped, [[1],[2,3]]);
  const nestedRecord = globalThis.GraphSemantics.evaluateValueExpression('{inner:{data:array(["x","y"],2,2,$0*10+$1)}}', {});
  assert.strictEqual(nestedRecord.ok, true);
  const nestedColumn = globalThis.GraphSemantics.evaluateValueExpression('col(d.inner.data,"x")', { d: nestedRecord.value });
  assert.strictEqual(nestedColumn.ok, true);
  assert.deepStrictEqual(nestedColumn.value, [0, 10]);
  const named = await STGraphXHeadlessRuntime.loadFromObject({
    version: 1,
    nodes: [
      { id: 1, name: "m", type: "parameter", valueExpression: 'array(["a","b"],3,2,$0*10+$1)' },
      { id: 2, name: "a", type: "algebraic", valueExpression: 'm["a"]' },
      { id: 3, name: "b", type: "algebraic", valueExpression: 'col(m,"b")' },
    ],
    edges: [{ id: 1, from: 1, to: 2 }, { id: 2, from: 1, to: 3 }],
  });
  await named.evaluate();
  assert.deepStrictEqual(named.getValues(["a", "b"]), { a: [0, 10, 20], b: [1, 11, 21] });
  const namedCases = JSON.parse(fs.readFileSync(path.join(rootDir, "rust/stgraphx-engine/tests/fixtures/named-column-operations.json"), "utf8"));
  const matrix = globalThis.GraphSemantics.evaluateValueExpression('array(["a","b"],3,2,$0*10+$1)', {}).value;
  for (const testCase of namedCases) {
    const result = globalThis.GraphSemantics.evaluateValueExpression(testCase.expression, { m: matrix });
    assert.strictEqual(result.ok, true, `${testCase.expression}: ${result.message || ""}`);
    assert.deepStrictEqual(result.value, testCase.values, testCase.expression);
    assert.deepStrictEqual(globalThis.GraphFunctions.helpers.getNamedColumnNames(result.value), ["a", "b"], testCase.expression);
  }
  for (const expression of ['append(m,[1,2,3],1)', 'removeAt(m,0,1)', 'resize(m,3,3)', 'filter(true,m,"cols")', 'filter(true,m)']) {
    assert.strictEqual(globalThis.GraphSemantics.evaluateValueExpression(expression, { m: matrix }).ok, false, expression);
  }
  const mixedRk4 = await STGraphXHeadlessRuntime.loadFromObject({
    version: 1, execution: { t0: 0, dt: 0.1, t1: 0.1, integrator: "rk4" },
    nodes: [{ id: 1, name: "x", type: "state", initialState: "1", stateTransition: "integral(-this)*0.5", output: true }], edges: [],
  });
  await mixedRk4.run();
  assertClose(mixedRk4.getValues(["x"]).x, 0.47165130208333333, 1e-12, "mixed RK4 transition");
  const evaluate = (source) => globalThis.GraphSemantics.evaluateValueExpression(source, {}).value;
  assert.deepStrictEqual(evaluate("reduce(+, [1,2,3], 10)"), 16);
  assert.deepStrictEqual(evaluate("reduce(*, [[1,2],[3,4]], 0, 2)"), [6, 16]);
  assert.deepStrictEqual(evaluate("reduce(+, [[1,2],[3,4]], 1)"), [3, 7]);
  assert.equal(evaluate("reduce(<,[1,3,2])"), 1);
  assert.equal(evaluate("reduce(&&,[1,2,3])"), 3);
  assert.equal(evaluate("reduce(||,[0,0,7])"), 7);
  assert.equal(evaluate("reduce(==,[1,1,1])"), 1);
  assert.equal(evaluate("reduce(===,[1,1,1])"), 0);
  assert.equal(evaluate("reduce(!=,[1,2,1])"), 0);
  assert.equal(evaluate("reduce(!==,[1,2,1])"), 1);
  assert.equal(evaluate("reduce(+,[1,2],null)"), 3);
  assert.equal(evaluate("reduce(+,[],null)"), null);
  assert.deepStrictEqual(evaluate("reduce(+,[[1,2],[3,4]],0,null)"), [4, 6]);
  assert.equal(globalThis.GraphSemantics.evaluateValueExpression("reduce(pow,[2,3,2])", globalThis.GraphFunctions.createMathScope()).value, 64);
  const frequency = globalThis.GraphFunctions.createMathScope().frequency;
  assert.deepStrictEqual(frequency([0, 1, 1, 2], [2, 0, 9], "categories"), [[2, 1], [0, 1], [9, 0]]);
  assert.deepStrictEqual(frequency([0, 1, 1, 2], [0, 1, 2], "edges"), [[0.5, 1], [1.5, 3]]);
  await checkScalarAlgebraic(rootDir);
  await checkScalarStateEuler(rootDir);
  await checkTensorStateEuler(rootDir);
  await checkConditionalFunctions(rootDir);
  await checkPipelines(rootDir);
  await checkTensorIndexing(rootDir);
  await checkGeneratedArrays(rootDir);
  await checkRangeSequences(rootDir);
  await checkSeededRandom(rootDir);
  await checkSetAt(rootDir);
  await checkArrayIterations(rootDir);
  await checkLocalFunctions(rootDir);
  await checkRk4State(rootDir);
  await checkLogarithms(rootDir);
  console.log("rust-engine-reference.test.js: ok");
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
});
