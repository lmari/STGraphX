/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 * Copyright (c) 2026 Luca Mari
 */

(function initRuntimeCore(global) {
  function createRuntimeCore(deps = {}) {
    const {
      t,
      semantics,
      unitAnalysis = null,
      normalizeExecutionConfig,
      normalizeRandomSeed,
      deserializeNodeType,
      normalizeNodeDescriptionProperty,
      normalizeNodeFormulaNotesProperty,
      sanitizeLocalFunctionDefinition,
      clamp,
      deepClone,
      localFunctionsForSemantics,
      globalParameterNodesForModel,
      referencedGlobalParameterNodesForTarget,
      isStateNode,
      getModelNodeById,
      isSubmodelNode,
      normalizeSubmodelPath,
      normalizeReadDataPath,
      readDataFromWorkbook,
      normalizeEdgeColor: normalizeEdgeColorInput,
      normalizeEdgeInfluence,
      parseModelPropertyStoredValue,
      serializeModelPropertyStoredValue,
      parseNodePropertyStoredValue,
      serializeNodePropertyStoredValue,
      submodelBindingReferences,
      getSubmodelTemplate,
      applyRuntimeModelInputOverrides,
    } = deps;

    if (!t || !semantics) {
      throw new Error("STGraphXRuntimeCore requires translation and semantics dependencies");
    }

    // Runtime models keep their graph structure for an entire execution. Cache
    // the derived plan and invalidate it explicitly when a definition changes.
    const executionPlanCache = new WeakMap();
    const EMPTY_NODE_ID_SET = new Set();

    function executionPlanForModel(model) {
      if (!model || !Array.isArray(model.nodes) || !Array.isArray(model.edges)) {
        return { plan: semantics.prepareStatefulExecutionPlan([], []), rk4Analyses: null };
      }
      const cached = executionPlanCache.get(model);
      if (cached && cached.nodes === model.nodes && cached.edges === model.edges) {
        return cached;
      }
      const entry = {
        nodes: model.nodes,
        edges: model.edges,
        plan: semantics.prepareStatefulExecutionPlan(model.nodes, model.edges),
        rk4Analyses: null,
        rk4StateNodeIds: null,
        localFunctions: null,
      };
      executionPlanCache.set(model, entry);
      return entry;
    }

    function invalidateExecutionPlan(model) {
      if (model && typeof model === "object") {
        executionPlanCache.delete(model);
      }
    }

    function localFunctionsForRuntimeModel(model) {
      const entry = executionPlanForModel(model);
      if (entry.localFunctions == null) {
        entry.localFunctions = localFunctionsForSemantics(model);
      }
      return entry.localFunctions;
    }

    const normalizeEdgeColor = typeof normalizeEdgeColorInput === "function"
      ? normalizeEdgeColorInput
      : () => "";
    const normalizeSeed = typeof normalizeRandomSeed === "function"
      ? normalizeRandomSeed
      : (value) => {
        if (value == null || String(value).trim() === "") return null;
        const numeric = Number(value);
        return Number.isFinite(numeric) && Number.isInteger(numeric) ? (numeric >>> 0) : null;
      };

    function resetModelRandomGenerator(model) {
      if (!model?.execution) {
        return;
      }
      model.execution.randomState = normalizeSeed(model.execution.randomSeed);
    }

    function nextRandomValueForModel(model) {
      const execution = model?.execution;
      if (!execution || execution.randomSeed == null) {
        return Math.random();
      }
      let state = Number(execution.randomState);
      if (!Number.isFinite(state)) {
        state = normalizeSeed(execution.randomSeed) ?? 0;
      }
      state = (state + 0x6D2B79F5) >>> 0;
      execution.randomState = state;
      let mixed = state;
      mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    }

    function randomSourceForModel(model) {
      if (!model || typeof model !== "object") {
        return Math.random;
      }
      if (typeof model.__randomSource !== "function") {
        Object.defineProperty(model, "__randomSource", {
          value: () => nextRandomValueForModel(model),
          configurable: true,
          enumerable: false,
        });
      }
      return model.__randomSource;
    }

    function randomEvaluationOptions(model, extra = {}) {
      return { ...extra, random: randomSourceForModel(model) };
    }

    function unitContextForRuntimeModel(model) {
      if (!unitAnalysis || typeof semantics.parseExpressionAst !== "function" || !model) return null;
      const entry = executionPlanForModel(model);
      if (entry.unitContext) return entry.unitContext;
      const prepared = unitAnalysis.prepareDefinitions(model.unitDefinitions);
      const declarations = new Map();
      const units = new Map();
      (model.nodes || []).forEach((node) => {
        const source = String(node?.unit || "").trim();
        if (!source) return;
        const parsed = unitAnalysis.parseUnit(source, { definitions: prepared.definitions });
        if (parsed.ok) {
          declarations.set(node.name, parsed.value);
          units.set(node.name, parsed.value);
        }
      });
      const timeUnit = unitAnalysis.parseUnit(model.execution?.timeUnit || "s", { definitions: prepared.definitions }).value;
      const infer = (node, expression, expected = null) => {
        if (!String(expression || "").trim()) return;
        try {
          const inferred = unitAnalysis.inferAst(semantics.parseExpressionAst(expression), {
            timeUnit,
            resolve: (name) => name === "time" || name === "dt" || name === "t0" || name === "t1"
              ? timeUnit
              : (name === "this" ? expected || unitAnalysis.unknown() : (units.get(name) || unitAnalysis.unknown())),
          });
          const effective = expected && unitAnalysis.isKnown(inferred) && unitAnalysis.same(inferred, unitAnalysis.dimensionless())
            ? expected
            : inferred;
          if (unitAnalysis.isKnown(effective) && effective.kind === "unit") units.set(node.name, expected || effective);
        } catch (_error) { /* Formula diagnostics belong to the semantic evaluator. */ }
      };
      for (let pass = 0; pass < (model.nodes || []).length; pass += 1) {
        (model.nodes || []).forEach((node) => {
          const expected = declarations.get(node.name) || null;
          if (isStateNode(node)) {
            infer(node, node.initialStateExpression, expected);
            infer(node, node.valueExpression, units.get(node.name) || expected);
          } else infer(node, node.valueExpression, expected);
        });
      }
      entry.unitContext = { declarations, definitions: prepared.definitions, timeUnit, units };
      return entry.unitContext;
    }

    function unitEvaluationOptionsForNode(model, node, expression) {
      const context = unitContextForRuntimeModel(model);
      if (!context || !String(expression || "").trim()) return {};
      try {
        const expressionAst = semantics.parseExpressionAst(expression);
        // An inferred unit describes dependencies, not the output convention
        // requested for this node. Using it as a target would discard scale:
        // for example kW*h / h would incorrectly remain 1 W.
        const targetUnit = context.declarations.get(node.name) || unitAnalysis.unknown();
        return {
          hooks: unitAnalysis.createEvaluationHooks({
            expressionAst,
            targetUnit,
            timeUnit: context.timeUnit,
            resolve: (name) => name === "time" || name === "dt" || name === "t0" || name === "t1"
              ? context.timeUnit
              : (name === "this" ? targetUnit : (context.units.get(name) || unitAnalysis.unknown())),
          }),
        };
      } catch (_error) {
        return {};
      }
    }

    function buildRuntimeModelFromData(data, options = {}) {
      if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
        throw new Error(t("error.invalidJson"));
      }
      const execCfg = normalizeExecutionConfig(data.execution);
      const nodes = data.nodes
        .filter((n) => Number.isInteger(n.id))
        .map((n) => {
          if (!["draft", "state", "algebraic", "parameter", "submodel"].includes(n.type)) {
            throw new Error(t("error.invalidJson"));
          }
          const shape = deserializeNodeType(n.type);
          const node = {
            id: n.id,
            name: typeof n.name === "string" ? n.name : t("node.defaultName", { id: n.id }),
            input: shape === "ellipse" ? Boolean(n.input) : false,
            output: shape === "draft" ? false : Boolean(n.output),
            global: shape === "diamond" ? Boolean(n.global) : false,
            shape,
            x: Number.isFinite(Number(n.x)) ? Number(n.x) : 200,
            y: Number.isFinite(Number(n.y)) ? Number(n.y) : 200,
            width: clamp(Number(n.width) || 120, 40, 500),
            height: clamp(Number(n.height) || 70, 30, 500),
            unit: String(n.unit ?? ""),
            range: {
              min: Number.isFinite(Number(n?.range?.min)) ? Number(n.range.min) : null,
              max: Number.isFinite(Number(n?.range?.max)) ? Number(n.range.max) : null,
            },
            valueExpression: shape === "rect"
              ? String(n.stateTransition ?? "")
              : String(n.valueExpression ?? ""),
            initialStateExpression: shape === "rect"
              ? String(n.initialState ?? "")
              : "",
            modelPath: shape === "submodel" ? String(n.modelPath ?? "") : "",
            submodelIcon: shape === "submodel" && n.submodelIcon && typeof n.submodelIcon === "object"
              ? { type: String(n.submodelIcon.type ?? ""), value: String(n.submodelIcon.value ?? "") }
              : null,
            inputBindings: shape === "submodel" && n.inputBindings && typeof n.inputBindings === "object"
              ? Object.fromEntries(
                Object.entries(n.inputBindings)
                  .map(([key, value]) => [String(key), String(value ?? "")])
                  .filter(([key]) => key.trim()),
              )
              : {},
            interfaceCache: shape === "submodel" && n.interfaceCache && typeof n.interfaceCache === "object"
              ? {
                modelTitle: String(n.interfaceCache.modelTitle ?? ""),
                inputs: Array.isArray(n.interfaceCache.inputs) ? n.interfaceCache.inputs.map((value) => String(value)) : [],
                outputs: Array.isArray(n.interfaceCache.outputs) ? n.interfaceCache.outputs.map((value) => String(value)) : [],
              }
              : { inputs: [], outputs: [] },
            submodelError: "",
            computedValue: null,
            computedError: "",
            computedErrorMessage: "",
            pendingStateValue: null,
            pendingStateError: "",
            pendingStateErrorMessage: "",
            externalValueEnabled: false,
            externalValue: null,
            properties: Array.isArray(n.properties)
              ? n.properties.map((p) => ({ key: String(p?.key ?? ""), value: String(p?.value ?? "") }))
              : [],
          };
          normalizeNodeDescriptionProperty(node);
          normalizeNodeFormulaNotesProperty(node);
          return node;
        });
      const nodesWithValidNames = semantics.sanitizeNodeNames(nodes, "n");
      const nodeIds = new Set(nodesWithValidNames.map((node) => node.id));
      const nodeById = new Map(nodesWithValidNames.map((node) => [node.id, node]));
      const edges = data.edges
        .filter((e) => Number.isInteger(e.id)
          && nodeIds.has(e.from)
          && nodeIds.has(e.to)
          && e.from !== e.to
          && nodeById.get(e.from)?.shape !== "draft"
          && nodeById.get(e.to)?.shape !== "draft")
        .map((e) => ({
          id: e.id,
          from: e.from,
          to: e.to,
          color: normalizeEdgeColor(e.color),
          influence: normalizeEdgeInfluence(e.influence),
          controlPoints: Array.isArray(e.controlPoints)
            ? e.controlPoints.filter((cp) => Number.isFinite(cp?.x) && Number.isFinite(cp?.y)).map((cp) => ({ x: cp.x, y: cp.y }))
            : [],
        }));

      return {
        modelTitle: String(data?.modelTitle ?? ""),
        properties: Array.isArray(data?.modelProperties)
          ? data.modelProperties.map((p) => ({ key: String(p?.key ?? ""), value: String(p?.value ?? "") }))
          : [],
        localFunctions: Array.isArray(data?.localFunctions)
          ? data.localFunctions.map((definition) => sanitizeLocalFunctionDefinition(definition))
          : [],
        unitDefinitions: Array.isArray(data?.unitDefinitions)
          ? data.unitDefinitions.map((definition) => ({
            symbol: String(definition?.symbol ?? ""),
            expression: String(definition?.expression ?? ""),
            singular: String(definition?.singular ?? ""),
            plural: String(definition?.plural ?? ""),
          }))
          : [],
        debug: {
          watches: Array.isArray(data?.debug?.watches) ? data.debug.watches.map((name) => String(name ?? "")) : [],
          breakpointEnabled: Boolean(data?.debug?.breakpointEnabled),
          breakpointExpression: String(data?.debug?.breakpointExpression ?? ""),
          breakpointMessage: String(data?.debug?.breakpointMessage ?? ""),
        },
        nodes: nodesWithValidNames,
        edges,
        widgets: [],
        execution: {
          t0: execCfg.t0,
          dt: execCfg.dt,
          t1: execCfg.t1,
          delayMs: execCfg.delayMs,
          renderEverySteps: execCfg.renderEverySteps,
          decimals: execCfg.decimals,
          integrator: execCfg.integrator,
          strictDefinitions: execCfg.strictDefinitions,
          stopOnRuntimeError: execCfg.stopOnRuntimeError,
          checkRanges: execCfg.checkRanges,
          timeUnit: String(data?.execution?.timeUnit ?? "s"),
          randomSeed: execCfg.randomSeed,
          randomState: execCfg.randomSeed,
          currentTime: null,
        },
        __directoryPath: String(options.directoryPath ?? ""),
        __readDataCache: Object.create(null),
      };
    }

    function cloneRuntimeModel(template) {
      return deepClone(template);
    }

    function readDataFromModelCache(model, relativePath, sheetName, row1, column1, row2, column2) {
      const normalizedPath = normalizeReadDataPath(relativePath);
      if (!normalizedPath) {
        throw new Error("readData path is invalid");
      }
      const cache = model?.__readDataCache && typeof model.__readDataCache === "object"
        ? model.__readDataCache
        : null;
      if (!cache || !Object.prototype.hasOwnProperty.call(cache, normalizedPath)) {
        throw new Error(`readData file is unavailable: ${normalizedPath}`);
      }
      if (typeof readDataFromWorkbook !== "function") {
        throw new Error("readData XLSX support is unavailable");
      }
      return readDataFromWorkbook(cache[normalizedPath], sheetName, row1, column1, row2, column2);
    }

    function buildExecutionGlobalsForModel(model, rootExecution, timeValue, options = {}) {
      const playMode = Boolean(options?.playMode);
      const timeGlobals = playMode ? {} : {
        time: timeValue,
        t0: Number(rootExecution.t0),
        t1: Number(rootExecution.t1),
      };
      return {
        ...timeGlobals,
        dt: Number(rootExecution.dt),
        getModelProperty: (key, fallback = null) => {
          const name = String(key ?? "");
          const found = model.properties.find((prop) => String(prop?.key ?? "") === name);
          return found ? parseModelPropertyStoredValue(found.value) : fallback;
        },
        setModelProperty: (key, value) => {
          const name = String(key ?? "");
          const stored = serializeModelPropertyStoredValue(value);
          const found = model.properties.find((prop) => String(prop?.key ?? "") === name);
          if (found) {
            found.value = stored;
          } else {
            model.properties.push({ key: name, value: stored });
          }
          return value;
        },
        readData: (...args) => readDataFromModelCache(model, ...args),
      };
    }

    function nodePropertyAccessForContext(node) {
      return {
        getProperty: (key, fallback = null) => {
          const found = node.properties.find((prop) => String(prop?.key ?? "") === String(key ?? ""));
          return found ? parseNodePropertyStoredValue(found.value) : fallback;
        },
        setProperty: (key, value) => {
          const name = String(key ?? "");
          const stored = serializeNodePropertyStoredValue(value);
          const found = node.properties.find((prop) => String(prop?.key ?? "") === name);
          if (found) {
            found.value = stored;
          } else {
            node.properties.push({ key: name, value: stored });
          }
          return value;
        },
      };
    }

    function evaluateParameterNodesForModel(model, timeValue, rootExecution, options = {}) {
      const globals = buildExecutionGlobalsForModel(model, rootExecution, timeValue, options);
      const parameterNodes = (model?.nodes || []).filter((node) => node?.shape === "diamond");
      const pending = new Set();
      const resolved = new Set();

      parameterNodes.forEach((node) => {
        node.pendingStateValue = null;
        node.pendingStateError = "";
        if (node.externalValueEnabled) {
          node.computedValue = node.externalValue;
          node.computedError = "";
          resolved.add(node.id);
          return;
        }
        pending.add(node.id);
      });

      while (pending.size > 0) {
        let progressed = false;
        for (const nodeId of [...pending]) {
          const node = getModelNodeById(model, nodeId);
          if (!node) {
            pending.delete(nodeId);
            continue;
          }
          const context = {
            ...globals,
            ...nodePropertyAccessForContext(node),
          };
          let blockedByDependency = false;
          referencedGlobalParameterNodesForTarget(model, node, "value").forEach((depNode) => {
            if (!resolved.has(depNode.id)) {
              blockedByDependency = true;
              return;
            }
            if (!depNode.computedError) {
              context[depNode.name] = depNode.computedValue;
            }
          });
          if (blockedByDependency) {
            continue;
          }
          (model.edges || [])
            .filter((edge) => edge.to === node.id)
            .forEach((edge) => {
              const fromNode = getModelNodeById(model, edge.from);
              if (!fromNode || fromNode.shape !== "diamond") {
                return;
              }
              if (!resolved.has(fromNode.id)) {
                blockedByDependency = true;
                return;
              }
              context[fromNode.name] = fromNode.computedValue;
            });
          if (blockedByDependency) {
            continue;
          }

          const expr = String(node.valueExpression ?? "0");
          const result = semantics.evaluateValueExpression(expr, context, {
            localFunctions: localFunctionsForRuntimeModel(model),
            random: randomSourceForModel(model),
            ...unitEvaluationOptionsForNode(model, node, expr),
          });
          if (result.ok) {
            node.computedValue = result.value;
            node.computedError = "";
          } else {
            node.computedValue = null;
            node.computedError = result.reason || "runtime";
          }
          pending.delete(nodeId);
          resolved.add(nodeId);
          progressed = true;
        }

        if (progressed) {
          continue;
        }

        pending.forEach((nodeId) => {
          const node = getModelNodeById(model, nodeId);
          if (!node) {
            return;
          }
          node.computedValue = null;
          node.computedError = "dependency";
        });
        break;
      }
    }

    function buildInitialStateContextForModel(model, node, timeValue, rootExecution, referencedNames = null, options = {}) {
      const context = {
        ...buildExecutionGlobalsForModel(model, rootExecution, timeValue, options),
        ...nodePropertyAccessForContext(node),
      };
      globalParameterNodesForModel(model, node.id).forEach((depNode) => {
        if ((!referencedNames || referencedNames.has(depNode.name)) && !depNode.computedError) {
          context[depNode.name] = depNode.computedValue;
        }
      });
      (model.edges || [])
        .filter((edge) => edge.to === node.id)
        .forEach((edge) => {
          const fromNode = getModelNodeById(model, edge.from);
          if (!fromNode || (referencedNames && !referencedNames.has(fromNode.name)) || fromNode.computedError) {
            return;
          }
          context[fromNode.name] = fromNode.computedValue;
        });
      return context;
    }

    function initializeStateNodesForModel(model, timeValue, rootExecution, options = {}) {
      resetModelRandomGenerator(model);
      evaluateParameterNodesForModel(model, timeValue, rootExecution, options);
      const initialNodes = (model.nodes || []).filter((node) =>
        isStateNode(node) || (node.shape === "ellipse" && !node.externalValueEnabled));
      const pending = new Set();
      const resolved = new Set((model.nodes || [])
        .filter((node) => node.shape === "diamond" || (node.shape === "ellipse" && node.externalValueEnabled))
        .map((node) => node.id));

      (model.nodes || []).forEach((node) => {
        node.pendingStateValue = null;
        node.pendingStateError = "";
        if (node.shape === "ellipse" && node.externalValueEnabled) {
          node.computedValue = node.externalValue;
          node.computedError = "";
          return;
        }
        if (isStateNode(node) || node.shape === "ellipse") {
          node.computedValue = null;
          node.computedError = "";
        }
      });
      initialNodes.forEach((node) => pending.add(node.id));

      while (pending.size > 0) {
        let progressed = false;
        for (const nodeId of [...pending]) {
          const node = getModelNodeById(model, nodeId);
          if (!node) {
            pending.delete(nodeId);
            continue;
          }
          const expression = isStateNode(node)
            ? String(node.initialStateExpression ?? "0")
            : String(node.valueExpression ?? "");
          const references = semantics.collectIdentifierReferences(expression);
          let blockedByDependency = false;
          let dependencyFailed = false;

          globalParameterNodesForModel(model, node.id).forEach((depNode) => {
            if (!references.has(depNode.name)) return;
            if (!resolved.has(depNode.id)) blockedByDependency = true;
            else if (depNode.computedError) dependencyFailed = true;
          });
          (model.edges || [])
            .filter((edge) => edge.to === node.id)
            .forEach((edge) => {
              const fromNode = getModelNodeById(model, edge.from);
              if (!fromNode || !references.has(fromNode.name)) return;
              if (!resolved.has(fromNode.id)) blockedByDependency = true;
              else if (fromNode.computedError) dependencyFailed = true;
            });
          if (blockedByDependency) continue;
          if (dependencyFailed) {
            node.computedValue = null;
            node.computedError = "dependency";
          } else {
            const result = semantics.evaluateValueExpression(
              expression,
              buildInitialStateContextForModel(model, node, timeValue, rootExecution, references, options),
              randomEvaluationOptions(model, {
                localFunctions: localFunctionsForRuntimeModel(model),
                ...unitEvaluationOptionsForNode(model, node, expression),
              }),
            );
            node.computedValue = result.ok ? result.value : null;
            node.computedError = result.ok ? "" : result.reason || "runtime";
          }
          pending.delete(nodeId);
          resolved.add(nodeId);
          progressed = true;
        }
        if (progressed) continue;
        pending.forEach((nodeId) => {
          const node = getModelNodeById(model, nodeId);
          if (node) {
            node.computedValue = null;
            node.computedError = "dependency";
          }
        });
        break;
      }
    }

    function promotePendingStateNodesForModel(model) {
      model.nodes.forEach((node) => {
        if (!isStateNode(node)) {
          return;
        }
        if (node.pendingStateError) {
          node.computedValue = null;
          node.computedError = node.pendingStateError;
          node.pendingStateValue = null;
          node.pendingStateError = "";
          return;
        }
        if (node.pendingStateValue !== null && node.pendingStateValue !== undefined) {
          node.computedValue = node.pendingStateValue;
          node.computedError = "";
          node.pendingStateValue = null;
          node.pendingStateError = "";
        }
      });
    }

    function clearRuntimeSubmodelState(model) {
      (model?.nodes || []).forEach((node) => {
        node.__runtimeSubmodel = null;
        node.__runtimeSubmodelPath = "";
      });
    }

    function scaleTensorValue(value, factor) {
      if (Array.isArray(value)) {
        return value.map((item) => scaleTensorValue(item, factor));
      }
      return Number(value) * factor;
    }

    function combineTensorValues(left, right, scalarFn) {
      if (Array.isArray(left) && Array.isArray(right)) {
        if (left.length !== right.length) {
          throw new Error("tensor shape mismatch");
        }
        return left.map((item, idx) => combineTensorValues(item, right[idx], scalarFn));
      }
      if (Array.isArray(left) || Array.isArray(right)) {
        throw new Error("tensor shape mismatch");
      }
      return scalarFn(Number(left), Number(right));
    }

    function addTensorValues(left, right) {
      return combineTensorValues(left, right, (a, b) => a + b);
    }

    function rk4IntegratedValue(currentValue, k1, k2, k3, k4, dt) {
      const values = [currentValue, k1, k2, k3, k4];
      const hasArray = values.some((value) => Array.isArray(value));
      if (hasArray) {
        if (!values.every((value) => Array.isArray(value))) {
          throw new Error("tensor shape mismatch");
        }
        const length = currentValue.length;
        if (!values.every((value) => value.length === length)) {
          throw new Error("tensor shape mismatch");
        }
        return currentValue.map((_, index) => rk4IntegratedValue(
          currentValue[index],
          k1[index],
          k2[index],
          k3[index],
          k4[index],
          dt,
        ));
      }
      return Number(currentValue) + (Number(dt) / 6) * (
        Number(k1) + 2 * Number(k2) + 2 * Number(k3) + Number(k4)
      );
    }

    function extractSuccessfulResultMap(entries) {
      const out = new Map();
      entries.forEach((entry) => {
        if (entry?.result?.ok) {
          out.set(entry.id, entry.result.value);
        }
      });
      return out;
    }

    function extractSuccessfulAlgebraicValueMap(entries) {
      const out = new Map();
      entries.forEach((entry) => {
        if (entry?.result?.ok) {
          out.set(entry.id, entry.result.value);
        }
      });
      return out;
    }

    function firstFailedEntry(entries, nodeIds = null) {
      const allowed = nodeIds instanceof Set ? nodeIds : null;
      for (const entry of entries) {
        if (allowed && !allowed.has(entry.id)) {
          continue;
        }
        if (!entry?.result?.ok) {
          return entry;
        }
      }
      return null;
    }

    function collectRk4IntegralStateAnalysesForModel(model) {
      const analyses = new Map();
      (model?.nodes || []).forEach((node) => {
        if (!isStateNode(node)) {
          return;
        }
        const analysis = semantics.analyzeStateTransitionExpression(node.valueExpression);
        if (analysis.ok && analysis.usesIntegral && analysis.integralCount > 0) {
          analyses.set(node.id, analysis);
        }
      });
      return analyses;
    }

    function buildCurrentStateMapForModel(model, stateValueOverrides = null) {
      const out = new Map();
      (model?.nodes || []).forEach((node) => {
        if (!isStateNode(node)) {
          return;
        }
        out.set(
          node.id,
          stateValueOverrides instanceof Map && stateValueOverrides.has(node.id)
            ? stateValueOverrides.get(node.id)
            : node.computedValue,
        );
      });
      return out;
    }

    function buildStageIntegralValuesMap(currentStateMap, derivativeListMap, factor) {
      const out = new Map();
      for (const [nodeId, derivativeList] of derivativeListMap.entries()) {
        const currentValue = currentStateMap.get(nodeId);
        if (!Array.isArray(derivativeList)) {
          continue;
        }
        out.set(
          nodeId,
          derivativeList.map((derivativeValue) => addTensorValues(currentValue, scaleTensorValue(derivativeValue, factor))),
        );
      }
      return out;
    }

    function ensureSubmodelRuntimeModel(node) {
      const normalizedPath = normalizeSubmodelPath(node?.modelPath);
      if (!normalizedPath) {
        return null;
      }
      const template = getSubmodelTemplate(normalizedPath);
      if (!template) {
        return null;
      }
      if (!node.__runtimeSubmodel || node.__runtimeSubmodelPath !== normalizedPath) {
        node.__runtimeSubmodel = cloneRuntimeModel(template);
        node.__runtimeSubmodelPath = normalizedPath;
      }
      return node.__runtimeSubmodel;
    }

    function buildSubmodelInputOverrides(model, node, parentContext, options = {}) {
      const overrides = new Map();
      let hasUndefinedValue = false;
      const allowUnresolved = options.allowUnresolved === true;

      Object.entries(node.inputBindings || {}).forEach(([inputName, expr]) => {
        const name = String(inputName || "").trim();
        if (!name) {
          return;
        }
        const expression = String(expr ?? "");
        const references = semantics.collectIdentifierReferences(expression);
        const referencesUndefinedValue = [...references].some((reference) =>
          Object.prototype.hasOwnProperty.call(parentContext, reference)
          && (parentContext[reference] === null || parentContext[reference] === undefined));
        if (referencesUndefinedValue) {
          hasUndefinedValue = true;
          return;
        }
        const result = semantics.evaluateValueExpression(expression, parentContext, {
          localFunctions: localFunctionsForRuntimeModel(model),
          random: randomSourceForModel(model),
          ...unitEvaluationOptionsForNode(model, node, expression),
        });
        if (!result.ok) {
          if (allowUnresolved) {
            return;
          }
          throw new Error(result.message || result.reason || "runtime");
        }
        if (result.value === null || result.value === undefined) {
          hasUndefinedValue = true;
          return;
        }
        overrides.set(name, result.value);
      });

      return { overrides, hasUndefinedValue };
    }

    function outputValuesForModel(model) {
      const outputs = {};
      (model?.nodes || []).forEach((node) => {
        if (node?.output) {
          outputs[node.name] = node.computedValue;
        }
      });
      return outputs;
    }

    function provisionalSubmodelValuesForModel(model, timeValue, env) {
      const provisionalValues = new Map();
      const parentContext = buildExecutionGlobalsForModel(model, env.rootExecution, timeValue, env);
      (model?.nodes || []).forEach((node) => {
        if (!node?.computedError && node?.computedValue !== null && node?.computedValue !== undefined) {
          parentContext[node.name] = node.computedValue;
        }
      });

      (model?.nodes || []).forEach((runtimeNode) => {
        if (!isSubmodelNode(runtimeNode)) {
          return;
        }
        const normalizedPath = normalizeSubmodelPath(runtimeNode.modelPath);
        if (!normalizedPath || env.stack.includes(normalizedPath)) {
          return;
        }
        const runtimeChildModel = ensureSubmodelRuntimeModel(runtimeNode);
        if (!runtimeChildModel) {
          return;
        }
        const probeModel = cloneRuntimeModel(runtimeChildModel);
        const overrides = buildSubmodelInputOverrides(model, runtimeNode, parentContext, { allowUnresolved: true });
        applyRuntimeModelInputOverrides(probeModel, overrides.overrides);
        if (probeModel.execution.currentTime == null) {
          initializeStateNodesForModel(probeModel, timeValue, env.rootExecution, env);
        } else if (probeModel.execution.currentTime !== timeValue) {
          promotePendingStateNodesForModel(probeModel);
        }
        evaluateModelAtTimeRecursive(
          probeModel,
          timeValue,
          { rootExecution: env.rootExecution, stack: [...env.stack, normalizedPath], playMode: Boolean(env.playMode) },
          { applyResults: false, skipProvisionalSubmodels: true },
        );
        provisionalValues.set(runtimeNode.id, outputValuesForModel(probeModel));
        parentContext[runtimeNode.name] = provisionalValues.get(runtimeNode.id);
      });
      return provisionalValues;
    }

    function submodelHasUnboundEmptyInput(model) {
      return (model?.nodes || []).some((node) =>
        node?.input
        && !node.externalValueEnabled
        && !String(node.valueExpression ?? "").trim());
    }

    function undefinedSubmodelOutputValue(model) {
      const outputs = {};
      (model?.nodes || []).forEach((node) => {
        if (node?.output) {
          outputs[node.name] = null;
        }
      });
      return { ok: true, kind: "object", value: outputs };
    }

    function createSubmodelNodeEvaluator(model, timeValue, env, options = {}) {
      const applyResults = options.applyResults !== false;
      return function submodelNodeEvaluator(runtimeNode, context) {
        if (!isSubmodelNode(runtimeNode)) {
          return null;
        }
        const normalizedPath = normalizeSubmodelPath(runtimeNode.modelPath);
        if (!normalizedPath) {
          return { ok: false, reason: "runtime", message: "missing submodel path" };
        }
        if (!getSubmodelTemplate(normalizedPath)) {
          return { ok: false, reason: "runtime", message: "submodel is not loaded" };
        }
        if (env.stack.includes(normalizedPath)) {
          return { ok: false, reason: "runtime", message: "recursive submodel reference" };
        }
        try {
          const effectiveContext = { ...context };
          const bindingRefs = submodelBindingReferences(runtimeNode);
          const bindingReferenceSets = bindingRefs instanceof Map
            ? [...bindingRefs.values()]
            : bindingRefs instanceof Set
              ? [bindingRefs]
              : [];
          globalParameterNodesForModel(model, runtimeNode.id).forEach((depNode) => {
            const used = bindingReferenceSets.some((refs) => refs instanceof Set && refs.has(depNode.name));
            if (used && !depNode.computedError) {
              effectiveContext[depNode.name] = depNode.computedValue;
            }
          });
          const inputOverrideResult = buildSubmodelInputOverrides(model, runtimeNode, effectiveContext);
          const runtimeChildModel = ensureSubmodelRuntimeModel(runtimeNode);
          if (!runtimeChildModel) {
            return { ok: false, reason: "runtime", message: "submodel is not loaded" };
          }
          const childModel = applyResults ? runtimeChildModel : cloneRuntimeModel(runtimeChildModel);
          applyRuntimeModelInputOverrides(childModel, inputOverrideResult.overrides);
          if (inputOverrideResult.hasUndefinedValue || submodelHasUnboundEmptyInput(childModel)) {
            return undefinedSubmodelOutputValue(childModel);
          }
          let childResult;
          if (childModel.execution.currentTime == null || childModel.execution.currentTime !== timeValue) {
            if (childModel.execution.currentTime == null) {
              initializeStateNodesForModel(childModel, timeValue, env.rootExecution, env);
            } else {
              promotePendingStateNodesForModel(childModel);
            }
          }
          childResult = evaluateModelAtTimeRecursive(
            childModel,
            timeValue,
            {
              rootExecution: env.rootExecution,
              stack: [...env.stack, normalizedPath],
              playMode: Boolean(env.playMode),
            },
            { applyResults },
          );
          childModel.execution.currentTime = timeValue;
          if (childResult.errorCount > 0) {
            const childNodeName = String(childResult.firstErrorNode || "submodel");
            const childMessage = String(childResult.firstErrorMessage || "").trim();
            return {
              ok: false,
              reason: childResult.firstErrorReason || "runtime",
              message: childMessage ? `${childNodeName}: ${childMessage}` : childNodeName,
            };
          }
          return { ok: true, kind: "object", value: outputValuesForModel(childModel) };
        } catch (err) {
          return { ok: false, reason: "runtime", message: String(err?.message || "runtime") };
        }
      };
    }

    function evaluateTransitionResultsWithIntegralValuesForModel(
      model,
      timeValue,
      env,
      executionPlan,
      integralStateIds,
      integralValuesMap,
      algebraicValueMap,
      stateValueOverrides = null,
    ) {
      const globals = buildExecutionGlobalsForModel(model, env.rootExecution, timeValue, env);
      const results = new Map();
      (model?.nodes || []).forEach((node) => {
        if (!integralStateIds.has(node.id)) {
          return;
        }
        const context = {
          ...globals,
          __self: stateValueOverrides instanceof Map && stateValueOverrides.has(node.id)
            ? stateValueOverrides.get(node.id)
            : node.computedValue,
          getProperty: (key, fallback = null) => {
            const found = node.properties.find((prop) => String(prop?.key ?? "") === String(key ?? ""));
            return found ? parseNodePropertyStoredValue(found.value) : fallback;
          },
          setProperty: (key, value) => {
            const name = String(key ?? "");
            const stored = serializeNodePropertyStoredValue(value);
            const found = node.properties.find((prop) => String(prop?.key ?? "") === name);
            if (found) {
              found.value = stored;
            } else {
              node.properties.push({ key: name, value: stored });
            }
            return value;
          },
        };
        globalParameterNodesForModel(model, node.id).forEach((depNode) => {
          if (!depNode.computedError) {
            context[depNode.name] = depNode.computedValue;
          }
        });
        (executionPlan.incoming.get(node.id) || []).forEach((fromId) => {
          const fromNode = getModelNodeById(model, fromId);
          if (!fromNode) {
            return;
          }
          if (isStateNode(fromNode)) {
            context[fromNode.name] = stateValueOverrides instanceof Map && stateValueOverrides.has(fromId)
              ? stateValueOverrides.get(fromId)
              : fromNode.computedValue;
            return;
          }
          if (algebraicValueMap.has(fromId)) {
            context[fromNode.name] = algebraicValueMap.get(fromId);
          }
        });
        results.set(
          node.id,
          semantics.evaluateStateTransitionExpressionWithIntegralValues(
            node.valueExpression,
            context,
            integralValuesMap.get(node.id) || [],
            randomEvaluationOptions(model, { allowThisAlias: true, localFunctions: localFunctionsForRuntimeModel(model) }),
          ),
        );
      });
      return results;
    }

    function buildRkStageStateOverrides(
      model,
      timeValue,
      env,
      executionPlan,
      integralStateIds,
      integralValuesMap,
      algebraicValueMap,
      stateValueOverrides,
      currentStateMap,
      rk4Analyses,
    ) {
      const overrides = new Map();
      const nonPureIntegralIds = new Set();
      integralStateIds.forEach((nodeId) => {
        const values = integralValuesMap.get(nodeId);
        if (rk4Analyses.get(nodeId)?.pureIntegral && Array.isArray(values) && values.length === 1) {
          // For integral(f), the stage value is already x + factor * f.
          overrides.set(nodeId, values[0]);
          return;
        }
        nonPureIntegralIds.add(nodeId);
      });
      if (nonPureIntegralIds.size > 0) {
        const evaluated = evaluateTransitionResultsWithIntegralValuesForModel(
          model,
          timeValue,
          env,
          executionPlan,
          nonPureIntegralIds,
          integralValuesMap,
          algebraicValueMap,
          stateValueOverrides,
        );
        nonPureIntegralIds.forEach((nodeId) => {
          overrides.set(nodeId, evaluated.get(nodeId)?.value ?? currentStateMap.get(nodeId));
        });
      }
      return overrides;
    }

    function evaluateModelAtTimeRecursive(model, timeValue, env, options = {}) {
      const executionGlobals = buildExecutionGlobalsForModel(model, env.rootExecution, timeValue, env);
      const planEntry = executionPlanForModel(model);
      const executionPlan = planEntry.plan;
      const unitEvaluationOptions = (node) => unitEvaluationOptionsForNode(model, node, node?.valueExpression);
      const stateValueOverrides = options.stateValueOverrides instanceof Map ? options.stateValueOverrides : null;
      const usesRk4 = String(env.rootExecution?.integrator ?? "euler") === "rk4";
      const rk4Analyses = usesRk4
        ? (planEntry.rk4Analyses || (planEntry.rk4Analyses = collectRk4IntegralStateAnalysesForModel(model)))
        : new Map();
      const integralStateNodeIds = usesRk4
        ? (planEntry.rk4StateNodeIds || (planEntry.rk4StateNodeIds = new Set(rk4Analyses.keys())))
        : EMPTY_NODE_ID_SET;
      const provisionalValues = options.skipProvisionalSubmodels
        ? null
        : provisionalSubmodelValuesForModel(model, timeValue, env);
      const evalResults = semantics.evaluateStatefulGraphStep(
        model.nodes,
        model.edges,
        executionGlobals,
        executionPlan,
        {
          stateValueOverrides: stateValueOverrides || undefined,
          localFunctions: localFunctionsForRuntimeModel(model),
          random: randomSourceForModel(model),
          derivativeStateNodeIds: integralStateNodeIds.size > 0 ? integralStateNodeIds : undefined,
          provisionalValues: provisionalValues?.size ? provisionalValues : undefined,
          customNodeEvaluator: createSubmodelNodeEvaluator(model, timeValue, env, {
            applyResults: options.applyResults !== false,
          }),
          unitEvaluationOptions,
        },
      );
      const algebraicValueMap = extractSuccessfulAlgebraicValueMap(evalResults.algebraic);

      let rk4Results = null;
      if (integralStateNodeIds.size > 0) {
        const stage1Failure = firstFailedEntry(evalResults.stateTransitions, integralStateNodeIds);
        if (!stage1Failure) {
          const currentStateMap = buildCurrentStateMapForModel(model, stateValueOverrides);
          const k1 = extractSuccessfulResultMap(evalResults.stateTransitions);
          const dt = Number(env.rootExecution.dt);
          const stage2IntegralValues = buildStageIntegralValuesMap(currentStateMap, k1, dt / 2);
          const stage2StateOverrides = buildRkStageStateOverrides(
            model,
            timeValue + dt / 2,
            env,
            executionPlan,
            integralStateNodeIds,
            stage2IntegralValues,
            algebraicValueMap,
            stateValueOverrides,
            currentStateMap,
            rk4Analyses,
          );
          const stage2 = semantics.evaluateStatefulGraphStep(
            model.nodes,
            model.edges,
            buildExecutionGlobalsForModel(model, env.rootExecution, timeValue + dt / 2, env),
            executionPlan,
            {
              derivativeStateNodeIds: integralStateNodeIds,
              stateValueOverrides: stage2StateOverrides,
              localFunctions: localFunctionsForRuntimeModel(model),
              random: randomSourceForModel(model),
              customNodeEvaluator: createSubmodelNodeEvaluator(model, timeValue + dt / 2, env, { applyResults: false }),
              unitEvaluationOptions,
            },
          );
          const stage2Failure = firstFailedEntry(stage2.stateTransitions, integralStateNodeIds);
          if (!stage2Failure) {
            const stage2AlgebraicValueMap = extractSuccessfulAlgebraicValueMap(stage2.algebraic);
            const k2 = extractSuccessfulResultMap(stage2.stateTransitions);
            const stage3IntegralValues = buildStageIntegralValuesMap(currentStateMap, k2, dt / 2);
            const stage3StateOverrides = buildRkStageStateOverrides(
              model,
              timeValue + dt / 2,
              env,
              executionPlan,
              integralStateNodeIds,
              stage3IntegralValues,
              stage2AlgebraicValueMap,
              stage2StateOverrides,
              currentStateMap,
              rk4Analyses,
            );
            const stage3 = semantics.evaluateStatefulGraphStep(
              model.nodes,
              model.edges,
              buildExecutionGlobalsForModel(model, env.rootExecution, timeValue + dt / 2, env),
              executionPlan,
              {
                derivativeStateNodeIds: integralStateNodeIds,
                stateValueOverrides: stage3StateOverrides,
                localFunctions: localFunctionsForRuntimeModel(model),
                random: randomSourceForModel(model),
                customNodeEvaluator: createSubmodelNodeEvaluator(model, timeValue + dt / 2, env, { applyResults: false }),
                unitEvaluationOptions,
              },
            );
            const stage3Failure = firstFailedEntry(stage3.stateTransitions, integralStateNodeIds);
            if (!stage3Failure) {
              const stage3AlgebraicValueMap = extractSuccessfulAlgebraicValueMap(stage3.algebraic);
              const k3 = extractSuccessfulResultMap(stage3.stateTransitions);
              const stage4IntegralValues = buildStageIntegralValuesMap(currentStateMap, k3, dt);
              const stage4StateOverrides = buildRkStageStateOverrides(
                model,
                timeValue + dt,
                env,
                executionPlan,
                integralStateNodeIds,
                stage4IntegralValues,
                stage3AlgebraicValueMap,
                stage3StateOverrides,
                currentStateMap,
                rk4Analyses,
              );
              const stage4 = semantics.evaluateStatefulGraphStep(
                model.nodes,
                model.edges,
                buildExecutionGlobalsForModel(model, env.rootExecution, timeValue + dt, env),
                executionPlan,
                {
                  derivativeStateNodeIds: integralStateNodeIds,
                  stateValueOverrides: stage4StateOverrides,
                  localFunctions: localFunctionsForRuntimeModel(model),
                  random: randomSourceForModel(model),
                  customNodeEvaluator: createSubmodelNodeEvaluator(model, timeValue + dt, env, { applyResults: false }),
                  unitEvaluationOptions,
                },
              );
              const stage4Failure = firstFailedEntry(stage4.stateTransitions, integralStateNodeIds);
              if (!stage4Failure) {
                const k4 = extractSuccessfulResultMap(stage4.stateTransitions);
                rk4Results = new Map();
                integralStateNodeIds.forEach((nodeId) => {
                  const k1List = k1.get(nodeId) || [];
                  const k2List = k2.get(nodeId) || [];
                  const k3List = k3.get(nodeId) || [];
                  const k4List = k4.get(nodeId) || [];
                  const integratedValues = k1List.map((_, idx) => rk4IntegratedValue(
                    currentStateMap.get(nodeId),
                    k1List[idx],
                    k2List[idx],
                    k3List[idx],
                    k4List[idx],
                    dt,
                  ));
                  if (rk4Analyses.get(nodeId)?.pureIntegral && integratedValues.length === 1) {
                    rk4Results.set(nodeId, { ok: true, value: integratedValues[0] });
                    return;
                  }
                  rk4Results.set(
                    nodeId,
                    evaluateTransitionResultsWithIntegralValuesForModel(
                      model,
                      timeValue,
                      env,
                      executionPlan,
                      new Set([nodeId]),
                      new Map([[nodeId, integratedValues]]),
                      algebraicValueMap,
                      stateValueOverrides,
                    ).get(nodeId) || { ok: false, reason: "dependency" },
                  );
                });
              } else {
                rk4Results = new Map(stage4.stateTransitions.map((entry) => [entry.id, entry.result]));
              }
            } else {
              rk4Results = new Map(stage3.stateTransitions.map((entry) => [entry.id, entry.result]));
            }
          } else {
            rk4Results = new Map(stage2.stateTransitions.map((entry) => [entry.id, entry.result]));
          }
        } else {
          rk4Results = new Map(evalResults.stateTransitions.map((entry) => [entry.id, entry.result]));
        }
      }

      let successCount = 0;
      let errorCount = 0;
      let firstErrorNode = null;
      let firstErrorReason = null;
      let firstErrorMessage = "";

      const recordFirstError = (node, reason, message) => {
        // Prefer the originating formula failure to propagated dependency errors.
        if (!firstErrorNode || (firstErrorReason === "dependency" && reason !== "dependency")) {
          firstErrorNode = node.name;
          firstErrorReason = reason;
          firstErrorMessage = String(message ?? "");
        }
      };

      evalResults.algebraic.forEach((entry) => {
        const node = getModelNodeById(model, entry.id);
        if (!node) {
          return;
        }
        if (entry.result.ok) {
          node.computedValue = entry.result.value;
          node.computedError = "";
          node.computedErrorMessage = "";
          // A submodel node is a container/interface, not an executable
          // variable.  Its internal evaluation is represented by the
          // referenced outputs, so do not include the container in the
          // execution total shown to the user.
          if (!isSubmodelNode(node)) {
            successCount += 1;
          }
        } else {
          node.computedValue = null;
          node.computedError = entry.result.reason || "runtime";
          node.computedErrorMessage = String(entry.result.message ?? "");
          errorCount += 1;
          recordFirstError(node, node.computedError, node.computedErrorMessage);
        }
      });

      evalResults.stateTransitions.forEach((entry) => {
        const node = getModelNodeById(model, entry.id);
        if (!node) {
          return;
        }
        const result = integralStateNodeIds.has(entry.id) && rk4Results
          ? (rk4Results.get(entry.id) || { ok: false, reason: "dependency" })
          : entry.result;
        if (result.ok) {
          node.pendingStateValue = result.value;
          node.pendingStateError = "";
          node.pendingStateErrorMessage = "";
          successCount += 1;
        } else {
          node.pendingStateValue = null;
          node.pendingStateError = result.reason || "runtime";
          node.pendingStateErrorMessage = String(result.message ?? "");
          errorCount += 1;
          recordFirstError(node, node.pendingStateError, node.pendingStateErrorMessage);
        }
      });

      return { successCount, errorCount, firstErrorNode, firstErrorReason, firstErrorMessage };
    }

    return {
      addTensorValues,
      buildCurrentStateMapForModel,
      buildExecutionGlobalsForModel,
      buildInitialStateContextForModel,
      buildRuntimeModelFromData,
      buildStageIntegralValuesMap,
      clearRuntimeSubmodelState,
      cloneRuntimeModel,
      collectRk4IntegralStateAnalysesForModel,
      combineTensorValues,
      createSubmodelNodeEvaluator,
      evaluateModelAtTimeRecursive,
      evaluateParameterNodesForModel,
      evaluateTransitionResultsWithIntegralValuesForModel,
      extractSuccessfulAlgebraicValueMap,
      extractSuccessfulResultMap,
      firstFailedEntry,
      invalidateExecutionPlan,
      initializeStateNodesForModel,
      promotePendingStateNodesForModel,
      readDataFromModelCache,
      rk4IntegratedValue,
      scaleTensorValue,
      unitEvaluationOptionsForNode,
    };
  }

  global.STGraphXRuntimeCore = {
    createRuntimeCore,
  };
})(globalThis);
