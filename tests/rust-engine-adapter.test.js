/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 * Copyright (c) 2026 Luca Mari
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(path.join(__dirname, "..", "rust-engine-adapter.js"), "utf8");
const context = vm.createContext({ console });
context.globalThis = context;
context.window = context;
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "graph-functions.js"), "utf8"), context, { filename: "graph-functions.js" });
vm.runInContext(source, context, { filename: "rust-engine-adapter.js" });

async function main() {
  let loadCount = 0;
  let initCount = 0;
  let receivedModel = null;
  const fakeModule = {
    async default() {
      initCount += 1;
    },
    engineInfoJson() {
      return JSON.stringify({ name: "test", version: "0.1.0", apiVersion: 1, capabilities: [] });
    },
    compatibilityJson() {
      return JSON.stringify([{ subject: "a", field: "valueExpression", code: "unsupportedFunction", detail: "agents" }]);
    },
    executeModelJson(modelSource) {
      receivedModel = JSON.parse(modelSource);
      return JSON.stringify({
        schemaVersion: 1,
        engine: { name: "test", version: "0.1.0", apiVersion: 1, capabilities: [] },
        nodeCount: 2,
        snapshots: [
          { time: 0, values: { scalar: 1, vector: [1, 2] } },
          { time: 1, values: { scalar: 2, vector: [2, 4], nullable: null } },
        ],
      });
    },
  };
  const adapter = context.STGraphXRustEngine.createRustEngineAdapter({
    moduleLoader: async () => {
      loadCount += 1;
      return fakeModule;
    },
    randomSeedSource: () => 987654321,
  });

  assert.strictEqual(loadCount, 0, "the WebAssembly module should be loaded lazily");
  const info = await adapter.info();
  assert.strictEqual(info.name, "test");
  const issues = await adapter.checkCompatibility({ version: 1, nodes: [] });
  assert.strictEqual(issues[0].detail, "agents");
  const result = await adapter.executeModel({ version: 1, nodes: [] });
  assert.strictEqual(loadCount, 1, "the WebAssembly module should be loaded once");
  assert.strictEqual(initCount, 1, "the WebAssembly module should be initialized once");
  assert.strictEqual(receivedModel.version, 1);
  assert.strictEqual(receivedModel.execution.randomSeed, 987654321);
  assert.strictEqual(result.snapshots[1].values.vector[1], 4);
  assert.strictEqual(result.snapshots[1].values.nullable, null);
  const records = context.STGraphXRustEngine.normalizeExecutionResult(JSON.stringify({ schemaVersion: 1, engine: { apiVersion: 1 }, snapshots: [{ time: 0, values: { n: { a: 123, b: [0, 1], nested: { x: 4 } } } }] }));
  assert.strictEqual(records.snapshots[0].values.n.nested.x, 4);
  assert.throws(() => context.STGraphXRustEngine.normalizeExecutionResult(JSON.stringify({ schemaVersion: 1, engine: { apiVersion: 1 }, snapshots: [{ time: 0, values: { n: { a: "bad" } } }] })), /invalid value/u);

  const explicitlySeeded = { version: 1, execution: { randomSeed: -1 }, nodes: [] };
  await adapter.executeModel(explicitlySeeded);
  assert.strictEqual(receivedModel.execution.randomSeed, 4294967295);
  assert.strictEqual(explicitlySeeded.execution.randomSeed, -1, "the open model must not be mutated");

  await adapter.executeModel({ version: 1, execution: { checkUnits: false }, nodes: [] });
  assert.strictEqual(receivedModel.execution.checkUnits, false, "the unit-check execution option must reach Rust");

  let desktopInit = null;
  const desktopAdapter = context.STGraphXRustEngine.createRustEngineAdapter({
    moduleLoader: async () => ({
      async default(options) {
        desktopInit = options;
      },
      engineInfoJson: fakeModule.engineInfoJson,
      executeModelJson: fakeModule.executeModelJson,
    }),
    wasmBinaryLoader: async () => new Uint8Array([0, 97, 115, 109]),
  });
  await desktopAdapter.load();
  assert.ok(desktopInit?.module_or_path instanceof Uint8Array);
  assert.deepStrictEqual(Array.from(desktopInit.module_or_path), [0, 97, 115, 109]);

  assert.throws(
    () => context.STGraphXRustEngine.normalizeExecutionResult(JSON.stringify({ schemaVersion: 2 })),
    /unsupported result schema/u,
  );
  assert.throws(
    () => context.STGraphXRustEngine.normalizeExecutionResult(JSON.stringify({
      schemaVersion: 1,
      engine: { apiVersion: 1 },
      snapshots: [{ time: 0, values: { invalid: "not numeric" } }],
    })),
    /invalid value/u,
  );

  const namedPayload = {
    schemaVersion: 1,
    engine: { apiVersion: 1 },
    snapshots: [{ time: 0, values: { m: [[1, 2]], empty: [] }, columnNames: { m: ["a", "b"], empty: ["a", "b"] } }],
  };
  const namedResult = context.STGraphXRustEngine.normalizeExecutionResult(JSON.stringify(namedPayload));
  const helpers = context.GraphFunctions.helpers;
  assert.deepStrictEqual(Array.from(helpers.getNamedColumnNames(namedResult.snapshots[0].values.m)), ["a", "b"]);
  assert.deepStrictEqual(Array.from(helpers.getNamedColumnNames(namedResult.snapshots[0].values.empty)), ["a", "b"]);
  assert.equal(JSON.stringify(namedResult.snapshots[0].values.m), "[[1,2]]");
  for (const invalid of [{ m: ["a", "a"] }, { m: ["a"] }, { missing: ["a"] }, { m: [" a", "b"] }]) {
    namedPayload.snapshots[0].columnNames = invalid;
    assert.throws(() => context.STGraphXRustEngine.normalizeExecutionResult(JSON.stringify(namedPayload)), /invalid column names/u);
  }
  const nestedPayload = {
    schemaVersion: 1, engine: { apiVersion: 1 }, snapshots: [{ time: 0,
      values: { n: { outer: { "a.b": [[7, 7]] }, empty: [] } },
      nestedColumnNames: [
        { node: "n", path: ["outer", "a.b"], names: ["x", "y"] },
        { node: "n", path: ["empty"], names: ["i", "j"] },
      ],
    }],
  };
  const nestedResult = context.STGraphXRustEngine.normalizeExecutionResult(JSON.stringify(nestedPayload));
  const nested = nestedResult.snapshots[0].values.n;
  assert.deepStrictEqual(Array.from(helpers.getNamedColumnNames(nested.outer["a.b"])), ["x", "y"]);
  assert.deepStrictEqual(Array.from(helpers.getNamedColumnNames(nested.empty)), ["i", "j"]);
  const appSource = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const cloneStart = appSource.indexOf("function cloneSimulationOutputValue(");
  const cloneEnd = appSource.indexOf("function firstDeclaredRangeViolation(", cloneStart);
  assert.ok(cloneStart >= 0 && cloneEnd > cloneStart);
  context.structuredClone = structuredClone;
  context.deepClone = (value) => JSON.parse(JSON.stringify(value));
  vm.runInContext(appSource.slice(cloneStart, cloneEnd), context);
  const cloned = context.cloneSimulationOutputValue(nested);
  assert.notStrictEqual(cloned, nested);
  assert.deepStrictEqual(Array.from(helpers.getNamedColumnNames(cloned.outer["a.b"])), ["x", "y"]);
  assert.deepStrictEqual(Array.from(helpers.getNamedColumnNames(cloned.empty)), ["i", "j"]);
  context.structuredClone = undefined;
  const fallbackClone = context.cloneSimulationOutputValue(nested);
  assert.deepStrictEqual(Array.from(helpers.getNamedColumnNames(fallbackClone.outer["a.b"])), ["x", "y"]);
  for (const bad of [
    { node: "n", path: ["outer", "missing"], names: ["x"] },
    { node: "n", path: ["outer", "a.b"], names: ["x"] },
    { node: "n", path: [], names: ["x"] },
    { node: "missing", path: ["x"], names: ["x"] },
  ]) {
    nestedPayload.snapshots[0].nestedColumnNames = [bad];
    assert.throws(() => context.STGraphXRustEngine.normalizeExecutionResult(JSON.stringify(nestedPayload)), /invalid .*column names/u);
  }
  const arrayPayload = { schemaVersion: 1, engine: { apiVersion: 1 }, snapshots: [{ time: 0,
    values: { n: [{ matrix: [[7, 7]] }] }, nestedColumnNames: [{ node: "n", path: [0, "matrix"], names: ["x", "y"] }],
  }] };
  const arrayResult = context.STGraphXRustEngine.normalizeExecutionResult(JSON.stringify(arrayPayload));
  const arrayCopy = context.cloneSimulationOutputValue(arrayResult.snapshots[0].values.n);
  assert.deepStrictEqual(Array.from(helpers.getNamedColumnNames(arrayCopy[0].matrix)), ["x", "y"]);
  arrayPayload.snapshots[0].nestedColumnNames[0].path = ["0", "matrix"];
  assert.throws(() => context.STGraphXRustEngine.normalizeExecutionResult(JSON.stringify(arrayPayload)), /invalid nested column names/u);

  const rustErrors = context.STGraphXRustEngine;
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(rustErrors.parseEngineErrorMessage("RK4 currently supports at most one integral in state node 'plant__x'"))),
    { code: "unsupportedRk4Transition", node: "plant.x" },
  );
  assert.equal(rustErrors.formatNodeReference("plant__temperature"), "plant.temperature");
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(rustErrors.parseEngineErrorMessage("cannot evaluate node 'plant__temperature': null cannot be used in a numeric operation"))),
    {
      code: "evaluation",
      node: "plant.temperature",
      detail: "null cannot be used in a numeric operation",
    },
  );
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(rustErrors.parseEngineErrorMessage("dependency cycle involving first__x, second__y"))),
    { code: "dependencyCycle", nodes: "first.x, second.y" },
  );

  process.stdout.write("rust-engine-adapter.test.js: ok\n");
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
