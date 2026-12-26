/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 * Copyright (c) 2026 Luca Mari
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import init, { compatibilityJson, executeModelJson } from "../rust-engine-wasm/stgraphx_wasm.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { STGraphXHeadlessRuntime } = require("../headless-runtime.js");
const cases = [
  { file: "scalar-state-euler.json", t1: 100 },
  { file: "tensor-state-euler.json", t1: 50 },
  { file: "rk4-state.json", t1: 10 },
  { file: "generated-arrays.json", t1: 50 },
  { file: "seeded-random.json", t1: 50 },
  { file: "records.json", t1: 20 },
  { file: "record-arrays.json", t1: 20 },
  { file: "record-array-state.json", t1: 20 },
  { file: "units.json", t1: 100, directory: "tests/benchmarks", expected: { total: 1.01 } },
  { file: "submodel.json", t1: 50, directory: "tests/benchmarks", child: "submodel-child.json", expected: { result: 102 } },
];

function parseOptions(args) {
  const options = { iterations: 3, warmup: 1, checkOnly: false };
  for (const arg of args) {
    if (arg === "--check-only") { options.checkOnly = true; continue; }
    const match = /^--(iterations|warmup)=(\d+)$/u.exec(arg);
    if (!match) throw new Error(`Unknown option: ${arg}`);
    const value = Number(match[2]);
    if (!Number.isSafeInteger(value) || value > 100 || (match[1] === "iterations" && value === 0)) {
      throw new Error(`Invalid option: ${arg}`);
    }
    options[match[1]] = value;
  }
  if (options.checkOnly) { options.iterations = 1; options.warmup = 0; }
  return options;
}

function assertEqualValues(actual, expected, location) {
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) throw new Error(`${location}: incompatible array shape`);
    expected.forEach((value, index) => assertEqualValues(actual[index], value, `${location}[${index}]`));
  } else if (expected !== null && typeof expected === "object") {
    if (!actual || typeof actual !== "object" || Array.isArray(actual)) throw new Error(`${location}: incompatible record`);
    const keys = Object.keys(expected).sort();
    if (JSON.stringify(Object.keys(actual).sort()) !== JSON.stringify(keys)) throw new Error(`${location}: incompatible record fields`);
    keys.forEach((key) => assertEqualValues(actual[key], expected[key], `${location}.${key}`));
  } else if (typeof expected === "number") {
    if (!Number.isFinite(expected) || typeof actual !== "number" || !Number.isFinite(actual)
      || Math.abs(actual - expected) > 1e-9 * Math.max(1, Math.abs(actual), Math.abs(expected))) {
      throw new Error(`${location}: JavaScript=${expected}, Rust=${actual}`);
    }
  } else if (actual !== expected) {
    throw new Error(`${location}: JavaScript=${JSON.stringify(expected)}, Rust=${JSON.stringify(actual)}`);
  }
}

function compareHistory(jsHistory, rustSnapshots, outputs, name) {
  if (jsHistory.length !== rustSnapshots.length) {
    throw new Error(`${name}: JavaScript has ${jsHistory.length} snapshots, Rust has ${rustSnapshots.length}`);
  }
  jsHistory.forEach((snapshot, index) => {
    const rust = rustSnapshots[index];
    assertEqualValues(rust.time, snapshot.time, `${name}[${index}].time`);
    for (const output of outputs) {
      if (!Object.hasOwn(snapshot.values, output) || !Object.hasOwn(rust.values, output)) {
        throw new Error(`${name}[${index}]: missing output ${output}`);
      }
      if (snapshot.values[output] == null) throw new Error(`${name}[${index}].${output}: missing computed value`);
      assertEqualValues(rust.values[output], snapshot.values[output], `${name}[${index}].${output}`);
    }
  });
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const bytes = fs.readFileSync(path.join(root, "rust-engine-wasm/stgraphx_wasm_bg.wasm"));
  await init({ module_or_path: bytes });
  console.log(`Node ${process.version}; iterations=${options.iterations}; warmup=${options.warmup}`);
  for (const testCase of cases) {
    const file = path.join(root, testCase.directory || "rust/stgraphx-engine/tests/fixtures", testCase.file);
    const model = JSON.parse(fs.readFileSync(file, "utf8"));
    model.execution.t1 = testCase.t1;
    const outputs = model.nodes.filter((node) => node.output).map((node) => node.name);
    if (!outputs.length) throw new Error(`${testCase.file}: no outputs to compare`);
    const source = JSON.stringify(model);
    const rustModel = testCase.child
      ? { ...model, submodels: { [testCase.child]: JSON.parse(fs.readFileSync(path.join(path.dirname(file), testCase.child), "utf8")) } }
      : model;
    const rustSource = JSON.stringify(rustModel);
    const issues = JSON.parse(compatibilityJson(rustSource));
    if (issues.length) throw new Error(`${testCase.file}: ${JSON.stringify(issues)}`);
    const jsTimes = [];
    const rustTimes = [];
    let snapshots = 0;
    for (let iteration = 0; iteration < options.warmup + options.iterations; iteration += 1) {
      let start = performance.now();
      const runtime = testCase.child
        ? await STGraphXHeadlessRuntime.load({ src: file, lang: "en" })
        : await STGraphXHeadlessRuntime.loadFromJsonText(source, { basePath: root, lang: "en" });
      await runtime.run();
      const history = runtime.getOutputHistory();
      const jsElapsed = performance.now() - start;
      start = performance.now();
      const rust = JSON.parse(executeModelJson(rustSource));
      const rustElapsed = performance.now() - start;
      compareHistory(history, rust.snapshots, outputs, testCase.file);
      for (const [name, expected] of Object.entries(testCase.expected || {})) {
        assertEqualValues(history.at(-1).values[name], expected, `${testCase.file}.expected.${name}`);
      }
      snapshots = history.length;
      if (iteration >= options.warmup) { jsTimes.push(jsElapsed); rustTimes.push(rustElapsed); }
    }
    console.log(`${testCase.file}: ${snapshots} passi, JS ${median(jsTimes).toFixed(2)} ms, Rust/WASM ${median(rustTimes).toFixed(2)} ms`);
  }
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
