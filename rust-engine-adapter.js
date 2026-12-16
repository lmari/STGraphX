/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 * Copyright (c) 2026 Luca Mari
 */

(function initRustEngineAdapter(global) {
  const DEFAULT_MODULE_URL = "./rust-engine-wasm/stgraphx_wasm.js";

  // The Rust core flattens submodel paths with a double underscore because
  // identifiers cannot contain dots. Never expose that internal notation.
  function formatNodeReference(value) {
    return String(value ?? "").replace(/__/gu, ".");
  }

  function formatNodeList(value) {
    return String(value ?? "")
      .split(/\s*(?:,|->)\s*/u)
      .filter(Boolean)
      .map(formatNodeReference)
      .join(", ");
  }

  function parseEngineErrorMessage(value) {
    const raw = String(value ?? "").trim();
    let match = raw.match(/^cannot evaluate node '(.+)':\s*(.*)$/iu);
    if (match) return { code: "evaluation", node: formatNodeReference(match[1]), detail: match[2] };
    match = raw.match(/^node '(.+)' produced a non-finite value$/iu);
    if (match) return { code: "nonFinite", node: formatNodeReference(match[1]) };
    match = raw.match(/^invalid expression for node '(.+)':\s*(.*)$/iu);
    if (match) return { code: "expressionSyntax", node: formatNodeReference(match[1]), detail: match[2] };
    match = raw.match(/^node '(.+)' refers to unknown node '(.+)'$/iu);
    if (match) return { code: "unknownReference", node: formatNodeReference(match[1]), reference: formatNodeReference(match[2]) };
    match = raw.match(/^node '(.+)' refers to '(.+)' without an incoming edge$/iu);
    if (match) return { code: "missingDependency", node: formatNodeReference(match[1]), reference: formatNodeReference(match[2]) };
    match = raw.match(/^dependency cycle involving\s+(.+)$/iu);
    if (match) return { code: "dependencyCycle", nodes: formatNodeList(match[1]) };
    match = raw.match(/^initialization dependency cycle involving\s+(.+)$/iu);
    if (match) return { code: "initializationCycle", nodes: formatNodeList(match[1]) };
    match = raw.match(/^node '(.+)' has an empty expression$/iu);
    if (match) return { code: "emptyExpression", node: formatNodeReference(match[1]) };
    match = raw.match(/^state node '(.+)' has an empty initial state$/iu);
    if (match) return { code: "emptyInitialState", node: formatNodeReference(match[1]) };
    match = raw.match(/^state node '(.+)' has an empty transition$/iu);
    if (match) return { code: "emptyTransition", node: formatNodeReference(match[1]) };
    match = raw.match(/^unit mismatch in node '(.+)':\s*(.*)$/iu);
    if (match) return { code: "unitMismatch", node: formatNodeReference(match[1]), detail: match[2] };
    match = raw.match(/^submodel node '(.+)' cannot resolve '(.+)'$/iu);
    if (match) return { code: "missingSubmodel", node: formatNodeReference(match[1]), path: match[2] };
    match = raw.match(/^submodel node '(.+)' binds unknown input '(.+)'$/iu);
    if (match) return { code: "invalidSubmodelInput", node: formatNodeReference(match[1]), input: match[2] };
    match = raw.match(/^RK4 currently requires state node '(.+)' to use integral\(derivative\) as its complete transition$/iu);
    if (match) return { code: "unsupportedRk4Transition", node: formatNodeReference(match[1]) };
    if (raw === "the simulation time step cannot be zero") return { code: "invalidTimeStep" };
    if (raw === "the simulation time step points away from the end time") return { code: "invalidTimeDirection" };
    return { code: "technical", detail: raw };
  }

  function parseJsonPayload(raw, label) {
    if (raw && typeof raw === "object") {
      return raw;
    }
    try {
      return JSON.parse(String(raw ?? ""));
    } catch (_error) {
      throw new Error(`${label} returned invalid JSON`);
    }
  }

  function normalizeRandomSeed(value) {
    if (value == null || String(value).trim() === "") {
      return null;
    }
    const numeric = Number(value);
    return Number.isFinite(numeric) && Number.isInteger(numeric) ? (numeric >>> 0) : null;
  }

  function defaultRandomSeed() {
    if (global.crypto && typeof global.crypto.getRandomValues === "function") {
      const values = new Uint32Array(1);
      global.crypto.getRandomValues(values);
      return values[0];
    }
    return Math.floor(Math.random() * 4294967296) >>> 0;
  }

  function validateNumericValue(value, path) {
    if (value === null) {
      return;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((entry, index) => validateNumericValue(entry, `${path}[${index}]`));
      return;
    }
    throw new Error(`Rust engine returned an invalid value at ${path}`);
  }

  function normalizeExecutionResult(raw) {
    const payload = parseJsonPayload(raw, "Rust engine");
    if (Number(payload?.schemaVersion) !== 1) {
      throw new Error("Rust engine returned an unsupported result schema");
    }
    if (Number(payload?.engine?.apiVersion) !== 1) {
      throw new Error("Rust engine API version is not compatible with this interface");
    }
    if (!Array.isArray(payload.snapshots) || payload.snapshots.length === 0) {
      throw new Error("Rust engine returned no simulation snapshots");
    }
    payload.snapshots.forEach((snapshot, snapshotIndex) => {
      if (!Number.isFinite(Number(snapshot?.time))) {
        throw new Error(`Rust engine returned an invalid time at snapshot ${snapshotIndex}`);
      }
      if (!snapshot?.values || typeof snapshot.values !== "object" || Array.isArray(snapshot.values)) {
        throw new Error(`Rust engine returned invalid values at snapshot ${snapshotIndex}`);
      }
      Object.entries(snapshot.values).forEach(([name, value]) => {
        validateNumericValue(value, `snapshots[${snapshotIndex}].values.${name}`);
      });
    });
    return payload;
  }

  function normalizeModule(module) {
    if (!module || typeof module !== "object") {
      throw new Error("Rust engine WebAssembly module is unavailable");
    }
    if (typeof module.engineInfoJson !== "function" || typeof module.executeModelJson !== "function") {
      throw new Error("Rust engine WebAssembly exports are incomplete");
    }
    return module;
  }

  function createRustEngineAdapter(options = {}) {
    const moduleUrl = String(options.moduleUrl || DEFAULT_MODULE_URL);
    const moduleLoader = typeof options.moduleLoader === "function"
      ? options.moduleLoader
      : (url) => import(url);
    const wasmBinaryLoader = typeof options.wasmBinaryLoader === "function"
      ? options.wasmBinaryLoader
      : global.STGraphXElectronFiles?.readRustEngineWasm;
    const randomSeedSource = typeof options.randomSeedSource === "function"
      ? options.randomSeedSource
      : defaultRandomSeed;
    let loadedModulePromise = null;

    function modelSourceForExecution(modelDocument) {
      const prepared = JSON.parse(JSON.stringify(modelDocument));
      const execution = prepared.execution && typeof prepared.execution === "object"
        ? prepared.execution
        : {};
      execution.randomSeed = normalizeRandomSeed(execution.randomSeed)
        ?? normalizeRandomSeed(randomSeedSource())
        ?? 0;
      prepared.execution = execution;
      return JSON.stringify(prepared);
    }

    async function load() {
      if (!loadedModulePromise) {
        loadedModulePromise = Promise.resolve(moduleLoader(moduleUrl)).then(async (module) => {
          if (typeof module?.default === "function") {
            if (typeof wasmBinaryLoader === "function") {
              const bytes = await wasmBinaryLoader();
              await module.default({ module_or_path: bytes });
            } else {
              await module.default();
            }
          }
          return normalizeModule(module);
        });
      }
      try {
        return await loadedModulePromise;
      } catch (error) {
        loadedModulePromise = null;
        throw error;
      }
    }

    async function info() {
      const module = await load();
      const payload = parseJsonPayload(module.engineInfoJson(), "Rust engine");
      if (Number(payload?.apiVersion) !== 1) {
        throw new Error("Rust engine API version is not compatible with this interface");
      }
      return payload;
    }

    async function executeModel(modelDocument) {
      if (!modelDocument || typeof modelDocument !== "object" || Array.isArray(modelDocument)) {
        throw new Error("A complete STGraphX model document is required");
      }
      const module = await load();
      const source = modelSourceForExecution(modelDocument);
      return normalizeExecutionResult(module.executeModelJson(source));
    }

    return {
      moduleUrl,
      load,
      info,
      executeModel,
    };
  }

  global.STGraphXRustEngine = {
    createRustEngineAdapter,
    formatNodeReference,
    normalizeExecutionResult,
    parseEngineErrorMessage,
  };
})(globalThis);
