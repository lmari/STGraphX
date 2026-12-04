"use strict";

const assert = require("node:assert/strict");
const { STGraphXHeadlessRuntime } = require("../headless-runtime.js");

function modelWithOutputUnit(unit = "") {
  return {
    execution: { t0: 0, dt: 1, t1: 0, timeUnit: "s" },
    unitDefinitions: [{ symbol: "h", expression: "3600*s" }],
    nodes: [
      { id: 1, name: "u1", type: "algebraic", input: true, valueExpression: "1", unit: "kW*h" },
      { id: 2, name: "u2", type: "algebraic", input: true, valueExpression: "1", unit: "1/h" },
      { id: 3, name: "y", type: "algebraic", output: true, valueExpression: "u1*u2", unit },
    ],
    edges: [
      { id: 1, from: 1, to: 3 },
      { id: 2, from: 2, to: 3 },
    ],
  };
}

function modelWithCompositeOutputUnit(unit = "") {
  return {
    execution: { t0: 0, dt: 1, t1: 0, timeUnit: "s" },
    unitDefinitions: [{ symbol: "h", expression: "3600*s" }],
    nodes: [
      { id: 1, name: "u1", type: "parameter", valueExpression: "1", unit: "W" },
      { id: 2, name: "u2", type: "parameter", valueExpression: "1", unit: "h" },
      { id: 3, name: "y", type: "algebraic", output: true, valueExpression: "u1*u2", unit },
    ],
    edges: [
      { id: 1, from: 1, to: 3 },
      { id: 2, from: 2, to: 3 },
    ],
  };
}

async function evaluate(model) {
  const runtime = await STGraphXHeadlessRuntime.loadFromObject(model, { lang: "en" });
  await runtime.run();
  return runtime.getValues(["y"]).y;
}

async function run() {
  assert.equal(await evaluate(modelWithOutputUnit()), 1000, "an inferred W result must preserve the kW scale");
  assert.equal(await evaluate(modelWithOutputUnit("kW")), 1, "a declared output unit must set the displayed scale");
  assert.equal(await evaluate(modelWithCompositeOutputUnit()), 3600, "an inferred product is expressed in base units");
  assert.equal(await evaluate(modelWithCompositeOutputUnit("W*h")), 1, "a declared composite unit must set the displayed scale");

  // Changing a declared unit after a first evaluation must rebuild the cached
  // unit context, otherwise the old inferred output convention is retained.
  const runtime = await STGraphXHeadlessRuntime.loadFromObject(modelWithCompositeOutputUnit(), { lang: "en" });
  await runtime.run();
  runtime._runtimeModel.nodes.find((node) => node.name === "y").unit = "W*h";
  runtime._core.invalidateExecutionPlan(runtime._runtimeModel);
  await runtime.run();
  assert.equal(runtime.getValue("y"), 1, "invalidating the unit context applies a later explicit unit declaration");
  console.log("unit-runtime.test.js: ok");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
