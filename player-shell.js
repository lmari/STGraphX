/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 * Copyright (c) 2026 Luca Mari
 */

(function initPlayerShell(global) {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const PLAYER_LANGS = new Set(["it", "en"]);
  const scene2dCore = global.STGraphXScene2D || {};
  const readDataCore = global.STGraphXReadDataCore || {};
  const graphFunctionHelpers = global.GraphFunctions?.helpers || {};
  const CHART_SERIES_PALETTE = ["#2d7ff9", "#e67e22", "#2ca25f", "#9b59b6", "#d9485f", "#00a6a6", "#8b6f47", "#4d77a8"];
  const SUBMODEL_LIBRARY_ICONS = Object.freeze({
    module: "◆",
    layers: "▤",
    network: "⌘",
    grid: "▦",
    process: "◈",
  });

  function normalizeSubmodelIcon(icon) {
    if (!icon || typeof icon !== "object") {
      return null;
    }
    const type = String(icon.type ?? "").trim();
    const value = String(icon.value ?? "").trim();
    if (type === "library" && Object.prototype.hasOwnProperty.call(SUBMODEL_LIBRARY_ICONS, value)) {
      return { type, value };
    }
    if (type === "image" && /^data:image\/(?:png|jpeg|gif|webp|svg\+xml);base64,[a-z0-9+/=]+$/i.test(value)) {
      return { type, value };
    }
    return null;
  }

  function fillTemplate(template, vars = {}) {
    return String(template).replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, name) => (
      Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : ""
    ));
  }

  function makeTranslator(lang) {
    const bundles = global.STGraphXI18nBundles || {};
    const fallback = bundles.en && typeof bundles.en === "object" ? bundles.en : {};
    const current = bundles?.[lang] && typeof bundles[lang] === "object"
      ? { ...fallback, ...bundles[lang] }
      : fallback;
    return (key, vars = {}) => fillTemplate(current?.[key] ?? key, vars);
  }

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function automaticChartPointColor(value, fallback) {
    if (!Number.isFinite(value)) return fallback;
    return CHART_SERIES_PALETTE[Math.abs(Math.trunc(value)) % CHART_SERIES_PALETTE.length];
  }

  function normalizeLang(raw) {
    const text = String(raw || "").trim().toLowerCase();
    const base = text.split("-")[0];
    if (PLAYER_LANGS.has(text)) {
      return text;
    }
    if (PLAYER_LANGS.has(base)) {
      return base;
    }
    return "en";
  }

  function normalizeZoom(raw, fallback = 1) {
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) {
      return fallback;
    }
    return clamp(value, 0.2, 4);
  }

  function usesSafariCanvasTextOverlay() {
    const userAgent = String(global.navigator?.userAgent || "");
    return /Safari\//u.test(userAgent) && !/(?:Chrome|Chromium|CriOS|Edg|OPR)\//u.test(userAgent);
  }

  function isStateNode(node) {
    return node?.shape === "rect";
  }

  function isSubmodelNode(node) {
    return node?.shape === "submodel";
  }

  function isAlgebraicSubmodelNode(node) {
    return node?.type === "submodel" && node?.__isAlgebraicSubmodel === true;
  }

  function isAlgebraicSubmodelTemplate(template, templates, visitedTemplates = new Set()) {
    if (!template || !Array.isArray(template.nodes) || visitedTemplates.has(template)) {
      return false;
    }
    visitedTemplates.add(template);
    const isAlgebraic = !template.nodes.some((child) => isStateNode(child))
      && template.nodes
        .filter((child) => isSubmodelNode(child))
        .every((child) => {
          const path = String(child?.modelPath ?? "").trim();
          return isAlgebraicSubmodelTemplate(templates?.get(path), templates, visitedTemplates);
        });
    visitedTemplates.delete(template);
    return isAlgebraic;
  }

  function isTimeWithinBounds(value, t0, dt, t1) {
    const epsilon = Math.max(1e-12, Math.abs(dt) * 1e-9);
    if (dt > 0) {
      return value <= t1 + epsilon && value >= t0 - epsilon;
    }
    return value >= t1 - epsilon && value <= t0 + epsilon;
  }

  function coerceTruthy(value) {
    if (typeof value === "number") {
      return value !== 0;
    }
    if (typeof value === "string") {
      const trimmed = value.trim().toLowerCase();
      return Boolean(trimmed && trimmed !== "false" && trimmed !== "0");
    }
    return Boolean(value);
  }

  function nodeByName(model, name) {
    return model?.nodes?.find((node) => String(node?.name ?? "") === String(name ?? "")) || null;
  }

  function isExternallySettableNode(node) {
    return Boolean(node && (node.shape === "diamond" || node.input));
  }

  function buildNodeMap(model) {
    return new Map((model?.nodes || []).map((node) => [String(node?.name ?? ""), node]));
  }

  function playerSceneExpressionContext(model, timeValue) {
    const execution = model?.execution || {};
    const context = {
      time: Number.isFinite(Number(timeValue)) ? Number(timeValue) : Number(execution.t0) || 0,
      t0: Number(execution.t0) || 0,
      t1: Number(execution.t1) || 0,
      dt: Number(execution.dt) || 0,
    };
    (model?.nodes || []).forEach((node) => {
      if (!node?.output || node?.computedError || node?.computedValue == null) return;
      context[String(node.name ?? "")] = node.computedValue;
    });
    return context;
  }

  function evaluatePlayerSceneExpression(expression, context, localFunctions = []) {
    const result = global.GraphSemantics?.evaluateValueExpression?.(expression, context, { localFunctions });
    const value = result?.ok ? Number(result.value) : NaN;
    return Number.isFinite(value) ? value : NaN;
  }

  function playerSceneObjects(widget, model, timeValue, resolveImageAsset = () => ({ status: "invalid", image: null })) {
    const context = playerSceneExpressionContext(model, timeValue);
    const localFunctions = Array.isArray(model?.localFunctions) ? model.localFunctions : [];
    return (Array.isArray(widget?.objects) ? widget.objects : []).map((object) => {
      const out = { ...object };
      if (object?.type === "segment") {
        ["x1", "y1", "x2", "y2"].forEach((key) => { out[key] = evaluatePlayerSceneExpression(object[key], context, localFunctions); });
      } else if (object?.type === "circle") {
        ["x", "y", "radius", "rotation", "pivotX", "pivotY"].forEach((key) => { out[key] = evaluatePlayerSceneExpression(object[key], context, localFunctions); });
      } else if (object?.type === "text") {
        ["x", "y", "rotation"].forEach((key) => { out[key] = evaluatePlayerSceneExpression(object[key], context, localFunctions); });
        out.pivotX = out.x;
        out.pivotY = out.y;
        out.text = String(object.text ?? "").replace(/\{\{([^{}\n]+)\}\}/gu, (_match, source) => {
          const value = evaluatePlayerSceneExpression(source, context, localFunctions);
          return Number.isFinite(value) ? String(Number(value.toFixed(6))) : "?";
        });
      } else if (object?.type === "image") {
        ["x", "y", "width", "height", "rotation"].forEach((key) => { out[key] = evaluatePlayerSceneExpression(object[key], context, localFunctions); });
        out.pivotX = out.x;
        out.pivotY = out.y;
        const asset = resolveImageAsset(object.imagePath);
        out.image = asset?.image || null;
        out.imageStatus = asset?.status || "error";
      }
      return out;
    });
  }

  function nodeBoundaryPoint(node, targetX, targetY) {
    const dx = targetX - node.x;
    const dy = targetY - node.y;
    if (dx === 0 && dy === 0) {
      return { x: node.x, y: node.y };
    }
    const halfWidth = (Number(node.width) || 120) / 2;
    const halfHeight = (Number(node.height) || 70) / 2;
    let scale;
    if (node.type === "algebraic" || node.type === "draft" || isAlgebraicSubmodelNode(node)) {
      scale = 1 / (Math.sqrt((dx * dx) / (halfWidth * halfWidth) + (dy * dy) / (halfHeight * halfHeight)) || 1);
    } else if (node.type === "parameter") {
      scale = 1 / (Math.abs(dx) / halfWidth + Math.abs(dy) / halfHeight || 1);
    } else {
      scale = 1 / (Math.max(Math.abs(dx) / halfWidth, Math.abs(dy) / halfHeight) || 1);
    }
    return { x: node.x + dx * scale, y: node.y + dy * scale };
  }

  function buildSplinePath(points) {
    if (points.length < 2) return "";
    if (points.length === 2) return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
    if (points.length === 3) return `M ${points[0].x} ${points[0].y} Q ${points[1].x} ${points[1].y} ${points[2].x} ${points[2].y}`;
    let path = `M ${points[0].x} ${points[0].y}`;
    for (let index = 1; index < points.length - 1; index += 1) {
      const point = points[index];
      const next = points[index + 1];
      if (index < points.length - 2) {
        path += ` Q ${point.x} ${point.y} ${(point.x + next.x) / 2} ${(point.y + next.y) / 2}`;
      } else {
        path += ` Q ${point.x} ${point.y} ${next.x} ${next.y}`;
      }
    }
    return path;
  }

  function edgeInfluenceSymbol(value) {
    return ({ positive: "+", negative: "−", unknown: "?" })[String(value ?? "").trim().toLowerCase()] || "";
  }

  function edgeInfluenceLabelPosition(points) {
    if (points.length < 2) return null;
    const samples = [points[0]];
    const addQuadraticSamples = (from, control, to) => {
      for (let step = 1; step <= 12; step += 1) {
        const ratio = step / 12;
        const inverse = 1 - ratio;
        samples.push({
          x: inverse * inverse * from.x + 2 * inverse * ratio * control.x + ratio * ratio * to.x,
          y: inverse * inverse * from.y + 2 * inverse * ratio * control.y + ratio * ratio * to.y,
        });
      }
    };
    if (points.length === 2) {
      samples.push(points[1]);
    } else {
      let from = points[0];
      for (let index = 1; index < points.length - 1; index += 1) {
        const control = points[index];
        const to = index < points.length - 2
          ? { x: (control.x + points[index + 1].x) / 2, y: (control.y + points[index + 1].y) / 2 }
          : points[index + 1];
        addQuadraticSamples(from, control, to);
        from = to;
      }
    }
    const lengths = samples.slice(1).map((point, index) => Math.hypot(point.x - samples[index].x, point.y - samples[index].y));
    let remaining = lengths.reduce((sum, length) => sum + length, 0) / 2;
    for (let index = 0; index < lengths.length; index += 1) {
      if (remaining <= lengths[index]) {
        const ratio = lengths[index] ? remaining / lengths[index] : 0;
        return {
          x: samples[index].x + (samples[index + 1].x - samples[index].x) * ratio,
          y: samples[index].y + (samples[index + 1].y - samples[index].y) * ratio,
        };
      }
      remaining -= lengths[index];
    }
    return samples[samples.length - 1];
  }

  function collectExpressionIdentifierReferences(expression) {
    const src = String(expression ?? "");
    const refs = new Set();
    const skipped = new Set(["true", "false", "null", "this", "self", "__self", "$i", "$j", "$value", "time", "t0", "t1", "dt"]);
    const brackets = [];
    let i = 0;
    let mode = "code";
    while (i < src.length) {
      const ch = src[i];
      if (mode === "code") {
        if ("([{".includes(ch)) brackets.push(ch);
        else if (")]}".includes(ch)) brackets.pop();
        if (ch === "'" || ch === "\"" || ch === "`") {
          mode = ch;
          i += 1;
          continue;
        }
        if (/[A-Za-z_$]/u.test(ch)) {
          let j = i + 1;
          while (j < src.length && /[A-Za-z0-9_$]/u.test(src[j])) {
            j += 1;
          }
          const token = src.slice(i, j);
          const prev = src.slice(0, i).trimEnd().slice(-1);
          let k = j;
          while (k < src.length && /\s/u.test(src[k])) {
            k += 1;
          }
          const isFunctionCall = src[k] === "(";
          const isRecordKey = src[k] === ":" && (prev === "{" || (prev === "," && brackets.at(-1) === "{"));
          if (prev !== "." && !isRecordKey && !isFunctionCall && !skipped.has(token) && !/^\$[0-9]+$/u.test(token)) {
            refs.add(token);
          }
          i = j;
          continue;
        }
        i += 1;
        continue;
      }
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === mode) {
        mode = "code";
      }
      i += 1;
    }
    return refs;
  }

  function formatNumberValue(execution, value) {
    if (!Number.isFinite(value)) {
      return "-";
    }
    const decimals = clamp(Math.round(Number(execution?.decimals) || 0), 0, 12);
    let text = value.toFixed(decimals);
    if (decimals > 0) {
      text = text.replace(/(\.\d*?[1-9])0+$/u, "$1").replace(/\.0+$/u, "");
    }
    return text === "-0" ? "0" : text;
  }

  function formatDuration(execution, ms) {
    const value = Number(ms);
    if (!Number.isFinite(value) || value < 0) {
      return "-";
    }
    if (value < 1000) {
      return `${Math.round(value)} ms`;
    }
    return `${formatNumberValue(execution, value / 1000)} s`;
  }

  function formatValue(execution, value) {
    if (value === null || value === undefined) {
      return "—";
    }
    if (typeof value === "number") {
      return formatNumberValue(execution, value);
    }
    if (typeof value === "string") {
      return value;
    }
    if (Array.isArray(value)) {
      try {
        return JSON.stringify(value);
      } catch (_err) {
        return "[…]";
      }
    }
    if (value && typeof value === "object" && value.kind === "agentSpace") {
      return `agentSpace ${value.rowCount}x${value.colCount}`;
    }
    try {
      return JSON.stringify(value);
    } catch (_err) {
      return String(value);
    }
  }

  function summarizeNodeRuntimeValue(node, execution, t) {
    if (node?.computedError) {
      return { text: t("text.nodeValueError"), error: true };
    }
    const value = node?.computedValue;
    if (value && typeof value === "object" && value.kind === "agentSpace") {
      return { text: `agentSpace ${value.rowCount}x${value.colCount}`, error: false };
    }
    if (Array.isArray(value)) {
      const isMatrix = value.length > 0 && value.every((row) => Array.isArray(row));
      const columns = isMatrix ? value[0]?.length ?? 0 : 0;
      return isMatrix && value.every((row) => row.length === columns)
        ? { text: `[${value.length},${columns}]`, error: false }
        : { text: `[${value.length}]`, error: false };
    }
    if (value && typeof value === "object") {
      const keys = Object.keys(value);
      const visibleKeys = keys.slice(0, 3).join(", ");
      return { text: keys.length > 3 ? `{${visibleKeys}, ...}` : `{${visibleKeys}}`, error: false };
    }
    return { text: formatValue(execution, value), error: false };
  }

  function nodeTooltipText(node, runtimeNode, execution, t) {
    const description = (node?.properties || []).find((property) => (
      ["descrizione", "description"].includes(String(property?.key ?? "").trim().toLowerCase())
    ))?.value;
    const submodelTitle = String(node?.interfaceCache?.modelTitle ?? "").trim();
    const prefix = [
      submodelTitle ? t("text.submodelTooltipTitle", { title: submodelTitle }) : "",
      String(description ?? "").trim(),
    ].filter(Boolean).join(" | ");
    if (runtimeNode?.computedError) {
      const detail = String(runtimeNode.computedErrorMessage ?? "").trim()
        || t(`error.evalReason.${runtimeNode.computedError || "runtime"}`);
      return prefix ? `${prefix}: ${detail}` : detail;
    }
    if (runtimeNode?.computedValue != null) {
      const summary = summarizeNodeRuntimeValue(runtimeNode, execution, t).text;
      return prefix ? `${prefix}: ${summary}` : summary;
    }
    return prefix;
  }

  function abbreviatedFormulaText(expression, maxLength = 42) {
    const text = String(expression ?? "").replace(/\s+/gu, " ").trim();
    if (text.length <= maxLength) {
      return text;
    }
    return `${text.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
  }

  function nodeFormulaLines(node) {
    if (!node || node.type === "draft" || node.type === "submodel") {
      return [];
    }
    if (node.type === "state") {
      // Serialized models use initialState/stateTransition; the internal
      // runtime representation uses the Expression variants.
      const initial = String(node.initialState ?? node.initialStateExpression ?? "").trim();
      const transition = String(node.stateTransition ?? node.valueExpression ?? "").trim();
      return [
        initial ? { text: `t0: ${initial}`, fullText: `t0: ${initial}` } : null,
        transition ? { text: `t+: ${transition}`, fullText: `t+: ${transition}` } : null,
      ].filter(Boolean);
    }
    const expression = String(node.valueExpression ?? "").trim();
    return expression ? [{ text: expression, fullText: expression }] : [];
  }

  function tableColumnFormat(widget, columnName) {
    const format = widget?.tableColumnFormats?.[columnName] || {};
    const hasDecimalDigits = Object.prototype.hasOwnProperty.call(format, "decimalDigits");
    return {
      align: ["left", "center", "right"].includes(String(format.align ?? ""))
        ? String(format.align)
        : widget.tableTextAlign,
      decimalDigits: hasDecimalDigits && format.decimalDigits != null
        && Number.isInteger(Number(format.decimalDigits))
        && Number(format.decimalDigits) >= 0
        && Number(format.decimalDigits) <= 12
        ? Number(format.decimalDigits)
        : (hasDecimalDigits ? null : widget.tableDecimalDigits),
    };
  }

  function formatTableValue(execution, widget, value, columnName = "") {
    const { decimalDigits } = tableColumnFormat(widget, columnName);
    if (typeof value === "number" && Number.isFinite(value) && decimalDigits != null) {
      return value.toFixed(decimalDigits);
    }
    if (Array.isArray(value)) {
      return `[${value.map((item) => formatTableValue(execution, widget, item, columnName)).join(", ")}]`;
    }
    return formatValue(execution, value);
  }

  function widgetBinaryStateLabel(widget, state, t) {
    const explicit = state ? String(widget?.trueLabel ?? "").trim() : String(widget?.falseLabel ?? "").trim();
    if (explicit) {
      return explicit;
    }
    return t(state ? "widget.buttonState.true" : "widget.buttonState.false");
  }

  function coerceLedState(value) {
    if (value === true || value === false) {
      return { ok: true, value };
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      if (value === 0) {
        return { ok: true, value: false };
      }
      if (value === 1) {
        return { ok: true, value: true };
      }
    }
    if (typeof value === "string") {
      const lower = value.trim().toLowerCase();
      if (lower === "true") {
        return { ok: true, value: true };
      }
      if (lower === "false") {
        return { ok: true, value: false };
      }
    }
    return { ok: false, value: false };
  }

  const DEFAULT_LED_ON_COLOR = "#42b772";

  function normalizeLedOnColor(value) {
    const color = String(value ?? "").trim();
    return /^#[0-9a-f]{6}$/iu.test(color) ? color.toLowerCase() : DEFAULT_LED_ON_COLOR;
  }

  function ledOnColorChannels(color) {
    const normalized = normalizeLedOnColor(color);
    return [
      Number.parseInt(normalized.slice(1, 3), 16),
      Number.parseInt(normalized.slice(3, 5), 16),
      Number.parseInt(normalized.slice(5, 7), 16),
    ];
  }

  function mixLedOnColor(color, target, amount) {
    const channels = ledOnColorChannels(color);
    const mixed = channels.map((channel, index) => Math.round(channel + ((target[index] - channel) * amount)));
    return `rgb(${mixed.join(", ")})`;
  }

  function applyLedOnColor(led, color) {
    const normalized = normalizeLedOnColor(color);
    led.style.setProperty("--led-on-highlight", mixLedOnColor(normalized, [255, 255, 255], 0.82));
    led.style.setProperty("--led-on-color", mixLedOnColor(normalized, [255, 255, 255], 0.22));
    led.style.setProperty("--led-on-border", mixLedOnColor(normalized, [0, 0, 0], 0.24));
    led.style.setProperty("--led-on-shadow", mixLedOnColor(normalized, [0, 0, 0], 0.44));
    led.style.setProperty("--led-on-glow", `rgba(${ledOnColorChannels(normalized).join(", ")}, 0.48)`);
  }

  function textWidgetMappedLabel(widget, rawValue) {
    const value = Number(rawValue);
    if (!Number.isFinite(value) || !Array.isArray(widget?.mappings)) {
      return "";
    }
    const hit = widget.mappings.find((mapping) => Number(mapping?.value) === value && String(mapping?.label ?? "").trim());
    return hit ? String(hit.label) : "";
  }

  function numericWidgetDimension(value, fallback = 1) {
    const numeric = Math.floor(Number(value));
    return Number.isFinite(numeric) ? clamp(numeric, 1, 100) : fallback;
  }

  function normalizeNumericWidgetValue(value, rows, cols) {
    const numberOrZero = (candidate) => Number.isFinite(Number(candidate)) ? Number(candidate) : 0;
    const matrix = Array.from({ length: rows }, (_row, row) => Array.from({ length: cols }, (_col, col) => {
      if (Array.isArray(value)) {
        if (Array.isArray(value[row])) return numberOrZero(value[row][col]);
        if (col === 0) return numberOrZero(value[row]);
        return 0;
      }
      return row === 0 && col === 0 ? numberOrZero(value) : 0;
    }));
    if (rows === 1 && cols === 1) return matrix[0][0];
    if (cols === 1) return matrix.map((row) => row[0]);
    return matrix;
  }

  function numericWidgetMatrix(value, rows, cols) {
    const normalized = normalizeNumericWidgetValue(value, rows, cols);
    if (rows === 1 && cols === 1) return [[normalized]];
    if (cols === 1) return normalized.map((value) => [value]);
    return normalized;
  }

  function sanitizeWidgetList(widgets = []) {
    const parseNullablePositiveInt = (value) => {
      if (value === null || value === undefined || value === "") {
        return null;
      }
      const numeric = Math.floor(Number(value));
      return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
    };
    const parseAxisLimit = (value) => {
      if (value == null || (typeof value === "string" && (!value.trim() || value.trim().toLowerCase() === "auto"))) {
        return null;
      }
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : null;
    };
    return Array.isArray(widgets) ? widgets.map((widget) => ({
      id: Number(widget?.id) || 0,
      type: String(widget?.type || ""),
      customTitle: String(widget?.customTitle ?? ""),
      x: Number.isFinite(Number(widget?.x)) ? Number(widget.x) : 0,
      y: Number.isFinite(Number(widget?.y)) ? Number(widget.y) : 0,
      width: clamp(Number(widget?.width) || 280, 120, 1200),
      height: clamp(Number(widget?.height) || 120, 72, 900),
      minimized: Boolean(widget?.minimized),
      showTitleBar: widget?.showTitleBar !== false,
      fontSize: Number.isFinite(Number(widget?.fontSize))
        ? clamp(Math.round(Number(widget.fontSize)), 8, 32)
        : (Number.isFinite(Number(widget?.tableFontSize)) ? clamp(Math.round(Number(widget.tableFontSize)), 8, 32) : 13),
      outputOnly: Boolean(widget?.outputOnly),
      xMin: parseAxisLimit(widget?.xMin),
      xMax: parseAxisLimit(widget?.xMax),
      yMin: parseAxisLimit(widget?.yMin),
      yMax: parseAxisLimit(widget?.yMax),
      xGridStep: parseAxisLimit(widget?.xGridStep) > 0 ? parseAxisLimit(widget?.xGridStep) : null,
      yGridStep: parseAxisLimit(widget?.yGridStep) > 0 ? parseAxisLimit(widget?.yGridStep) : null,
      xAxisLabel: String(widget?.xAxisLabel ?? "").trim(),
      yAxisLabel: String(widget?.yAxisLabel ?? "").trim(),
      showGrid: widget?.showGrid !== false,
      showAxes: widget?.showAxes !== false,
      equalScale: widget?.equalScale !== false,
      legendPosition: ["none", "top-right", "top-left", "bottom-right", "bottom-left"].includes(String(widget?.legendPosition ?? ""))
        ? String(widget.legendPosition)
        : "top-right",
      objects: Array.isArray(widget?.objects) ? widget.objects.map((object) => ({ ...object })) : [],
      showHistory: Boolean(widget?.showHistory),
      expandNonScalarValues: Boolean(widget?.expandNonScalarValues) && !Boolean(widget?.showHistory),
      tableTextAlign: ["left", "center", "right"].includes(String(widget?.tableTextAlign ?? "")) ? String(widget.tableTextAlign) : "left",
      tableDecimalDigits: Number.isInteger(Number(widget?.tableDecimalDigits)) && Number(widget.tableDecimalDigits) >= 0 && Number(widget.tableDecimalDigits) <= 12
        ? Number(widget.tableDecimalDigits)
        : null,
      tableColumnFormats: Object.fromEntries(Object.entries(widget?.tableColumnFormats && typeof widget.tableColumnFormats === "object"
        && !Array.isArray(widget.tableColumnFormats) ? widget.tableColumnFormats : {})
        .filter(([name]) => String(name).trim())
        .map(([name, format]) => [String(name), {
          align: ["left", "center", "right"].includes(String(format?.align ?? "")) ? String(format.align) : "left",
          decimalDigits: format?.decimalDigits != null && Number.isInteger(Number(format.decimalDigits)) && Number(format.decimalDigits) >= 0 && Number(format.decimalDigits) <= 12
            ? Number(format.decimalDigits)
            : null,
        }])),
      source: String(widget?.source ?? ""),
      showNumericValues: widget?.showNumericValues !== false,
      showIndices: widget?.showIndices !== false,
      autoFitCells: widget?.autoFitCells !== false,
      cellSize: Number.isFinite(Number(widget?.cellSize)) ? clamp(Number(widget.cellSize), 2, 96) : 28,
      colorScheme: String(widget?.colorScheme || "blue"),
      viewMode: ["grid", "surface"].includes(String(widget?.viewMode ?? "")) ? String(widget.viewMode) : "grid",
      surfaceStyle: ["solid", "wireframe"].includes(String(widget?.surfaceStyle ?? "")) ? String(widget.surfaceStyle) : "solid",
      surfaceAzimuth: Number.isFinite(Number(widget?.surfaceAzimuth)) ? clamp(Number(widget.surfaceAzimuth), -180, 180) : 45,
      surfaceElevation: Number.isFinite(Number(widget?.surfaceElevation)) ? clamp(Number(widget.surfaceElevation), 5, 85) : 32,
      surfaceHeightScale: Number.isFinite(Number(widget?.surfaceHeightScale)) ? clamp(Number(widget.surfaceHeightScale), 0.1, 10) : 1,
      valueMin: Number.isFinite(Number(widget?.valueMin)) ? Number(widget.valueMin) : null,
      valueMax: Number.isFinite(Number(widget?.valueMax)) ? Number(widget.valueMax) : null,
      displayRows: parseNullablePositiveInt(widget?.displayRows),
      displayCols: parseNullablePositiveInt(widget?.displayCols),
      min: Number.isFinite(Number(widget?.min)) ? Number(widget.min) : 0,
      max: Number.isFinite(Number(widget?.max)) ? Number(widget.max) : 100,
      step: Number.isFinite(Number(widget?.step)) ? Number(widget.step) : 1,
      inputRows: widget?.type === "numeric" ? numericWidgetDimension(widget?.inputRows) : null,
      inputCols: widget?.type === "numeric" ? numericWidgetDimension(widget?.inputCols) : null,
      value: widget?.type === "numeric"
        ? normalizeNumericWidgetValue(widget?.value, numericWidgetDimension(widget?.inputRows), numericWidgetDimension(widget?.inputCols))
        : widget?.type === "button"
        ? Boolean(widget?.value)
        : (Number.isFinite(Number(widget?.value)) ? Number(widget.value) : 0),
      options: Array.isArray(widget?.options)
        ? widget.options.map((option) => ({
          label: String(option?.label ?? ""),
          value: Number.isFinite(Number(option?.value)) ? Number(option.value) : 0,
        }))
        : [],
      mappings: Array.isArray(widget?.mappings)
        ? widget.mappings.map((mapping) => ({
          label: String(mapping?.label ?? ""),
          value: Number.isFinite(Number(mapping?.value)) ? Number(mapping.value) : 0,
        }))
        : [],
      falseLabel: String(widget?.falseLabel ?? ""),
      trueLabel: String(widget?.trueLabel ?? ""),
      columns: Array.isArray(widget?.columns)
        ? widget.columns.map((name) => String(name ?? "")).filter(Boolean)
        : [],
      xyPairs: Array.isArray(widget?.xyPairs)
        ? widget.xyPairs.map((pair) => ({
          label: String(pair?.label ?? ""),
          xSource: String(pair?.xSource ?? "time"),
          ySource: String(pair?.ySource ?? ""),
          sourceMode: pair?.sourceMode === "matrix" ? "matrix" : "xy",
          matrixSource: String(pair?.matrixSource ?? ""),
          showTimeSeries: pair?.showTimeSeries !== false,
          showInstantProfile: pair?.showInstantProfile === true || pair?.seriesMode === "instant",
          color: /^#[0-9a-fA-F]{6}$/.test(String(pair?.color ?? "")) ? String(pair.color) : "#2d7ff9",
          pointColor: /^#[0-9a-fA-F]{6}$/.test(String(pair?.pointColor ?? "")) ? String(pair.pointColor) : "",
          showLine: pair?.showLine !== false,
          lineWidth: Number.isFinite(Number(pair?.lineWidth)) ? clamp(Number(pair.lineWidth), 1, 8) : 2,
          lineStyle: String(pair?.lineStyle || "solid"),
          barMode: ["none", "last", "all"].includes(String(pair?.barMode ?? ""))
            ? String(pair.barMode)
            : ((pair?.barMode === "stems" || pair?.barMode === "columns" || pair?.showBars === true) ? "all" : "none"),
          showBars: ["none", "last", "all"].includes(String(pair?.barMode ?? ""))
            ? String(pair.barMode) !== "none"
            : (pair?.barMode === "stems" || pair?.barMode === "columns" || pair?.showBars === true),
          barColor: /^#[0-9a-fA-F]{6}$/.test(String(pair?.barColor ?? "")) ? String(pair.barColor) : (/^#[0-9a-fA-F]{6}$/.test(String(pair?.color ?? "")) ? String(pair.color) : "#2d7ff9"),
          barWidth: Number.isFinite(Number(pair?.barWidth)) ? clamp(Number(pair.barWidth), 1, 40) : 2,
          showArea: pair?.showArea === true,
          areaColor: /^#[0-9a-fA-F]{6}$/.test(String(pair?.areaColor ?? "")) ? String(pair.areaColor) : (/^#[0-9a-fA-F]{6}$/.test(String(pair?.color ?? "")) ? String(pair.color) : "#2d7ff9"),
          pointMode: String(pair?.pointMode || "last"),
          pointSize: Number.isFinite(Number(pair?.pointSize)) ? clamp(Number(pair.pointSize), 1, 10) : 2,
          points: [],
        }))
        : [],
    })) : [];
  }

  function agentSpaceToMatrix(space, mode = "count") {
    if (!space || typeof space !== "object" || space.kind !== "agentSpace") {
      return null;
    }
    const rowCount = Number(space.rowCount) || 0;
    const colCount = Number(space.colCount) || 0;
    const cells = Array.isArray(space.cells) ? space.cells : [];
    const normalizedMode = String(mode || "count").toLowerCase();
    return Array.from({ length: rowCount }, (_row, rowIdx) => Array.from({ length: colCount }, (_col, colIdx) => {
      const entries = Array.isArray(cells[rowIdx]?.[colIdx]) ? cells[rowIdx][colIdx] : [];
      if (normalizedMode === "presence") {
        return entries.length > 0 ? 1 : 0;
      }
      if (normalizedMode === "first") {
        return entries.length > 0 ? entries[0] : -1;
      }
      return entries.length;
    }));
  }

  function coerceMatrixCellValue(value) {
    if (value === true) {
      return 1;
    }
    if (value === false) {
      return 0;
    }
    return value;
  }

  function coerceMatrixValue(value) {
    if (Array.isArray(value) && value.every((row) => Array.isArray(row))) {
      return value.map((row) => row.map((cell) => coerceMatrixCellValue(cell)));
    }
    if (value && typeof value === "object" && value.kind === "agentSpace") {
      return agentSpaceToMatrix(value, "count");
    }
    return [];
  }

  function matrixPaletteColor(scheme, ratio) {
    const clamped = clamp(Number(ratio) || 0, 0, 1);
    const mode = String(scheme || "blue").toLowerCase();
    const interpolate = (stops) => {
      const scaled = clamped * (stops.length - 1);
      const index = Math.min(stops.length - 2, Math.floor(scaled));
      const local = scaled - index;
      const parseHex = (hex) => [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
      const from = parseHex(stops[index]);
      const to = parseHex(stops[index + 1]);
      const lerp = (a, b) => Math.round(a + ((b - a) * local));
      return `rgb(${lerp(from[0], to[0])}, ${lerp(from[1], to[1])}, ${lerp(from[2], to[2])})`;
    };
    if (mode === "heat") {
      const hue = 44 - (44 * clamped);
      const sat = 90;
      const light = 94 - (46 * clamped);
      return `hsl(${hue.toFixed(1)} ${sat}% ${light.toFixed(1)}%)`;
    }
    if (mode === "grayscale") {
      const light = 98 - (68 * clamped);
      return `hsl(210 10% ${light.toFixed(1)}%)`;
    }
    if (mode === "diverging") {
      const hue = clamped < 0.5 ? 210 : 12;
      const distance = Math.abs(clamped - 0.5) * 2;
      const sat = 68;
      const light = 96 - (44 * distance);
      return `hsl(${hue} ${sat}% ${light.toFixed(1)}%)`;
    }
    if (mode === "viridis") {
      return interpolate(["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"]);
    }
    if (mode === "plasma") {
      return interpolate(["#0d0887", "#7e03a8", "#cc4778", "#f89540", "#f0f921"]);
    }
    if (mode === "terrain") {
      return interpolate(["#1a9850", "#91cf60", "#fee08b", "#fc8d59", "#8c510a"]);
    }
    const from = "#edf4fb";
    const to = "#2f7fd6";
    const parseHex = (hex) => [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
    const [r1, g1, b1] = parseHex(from);
    const [r2, g2, b2] = parseHex(to);
    const lerp = (a, b) => Math.round(a + (b - a) * clamped);
    return `rgb(${lerp(r1, r2)}, ${lerp(g1, g2)}, ${lerp(b1, b2)})`;
  }

  function matrixCellBackgroundColor(value, minValue, maxValue, scheme, fixedRange = false) {
    if (String(scheme || "").toLowerCase() === "none") {
      return "";
    }
    if (!Number.isFinite(value)) {
      return "rgba(0,0,0,0.04)";
    }
    if (String(scheme || "").toLowerCase() === "categorical") {
      const colors = ["#f4f7fa", "#2f7fd6", "#d84a3a", "#2fa36b", "#8c62bd", "#c58b25"];
      const base = Number.isInteger(minValue) ? minValue : 0;
      const index = Math.round(value) - base;
      return colors[((index % colors.length) + colors.length) % colors.length];
    }
    if (fixedRange && Number.isFinite(minValue) && Number.isFinite(maxValue)) {
      if (maxValue === minValue) {
        return matrixPaletteColor(scheme, 0.55);
      }
      const range = maxValue - minValue;
      const discrete = Number.isInteger(value) && Number.isInteger(minValue) && Number.isInteger(maxValue);
      return matrixPaletteColor(scheme, (value - minValue) / (discrete ? range + 1 : range));
    }
    if (!Number.isFinite(minValue) || !Number.isFinite(maxValue) || maxValue === minValue) {
      return matrixPaletteColor(scheme, 0.55);
    }
    return matrixPaletteColor(scheme, (value - minValue) / (maxValue - minValue));
  }

  function matrixValueRange(matrix, rows, cols, widget) {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (let rowIdx = 0; rowIdx < rows; rowIdx += 1) {
      for (let colIdx = 0; colIdx < cols; colIdx += 1) {
        const value = matrix[rowIdx]?.[colIdx];
        if (Number.isFinite(value)) {
          min = Math.min(min, value);
          max = Math.max(max, value);
        }
      }
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      min = 0;
      max = 0;
    }
    const hasMin = Number.isFinite(widget.valueMin);
    const hasMax = Number.isFinite(widget.valueMax);
    return {
      min: hasMin ? widget.valueMin : min,
      max: hasMax ? widget.valueMax : max,
      fixed: hasMin || hasMax,
    };
  }

  function widgetTitle(widget, t) {
    const title = String(widget?.customTitle ?? "").trim();
    if (title) {
      return title;
    }
    if (widget.type === "slider" || widget.type === "numeric" || widget.type === "button" || widget.type === "select") {
      return widget.source || t("text.unnamed");
    }
    if (widget.type === "text" || widget.type === "led" || widget.type === "matrix") {
      return widget.source || t("text.unnamed");
    }
    return {
      table: t("menu.insert.tableWidget"),
      xychart: t("menu.insert.xyChartWidget"),
      matrix: t("menu.insert.matrixWidget"),
      text: t("menu.insert.textWidget"),
      led: t("menu.insert.ledWidget"),
      slider: t("menu.insert.sliderWidget"),
      numeric: t("menu.insert.numericWidget"),
      button: t("menu.insert.buttonWidget"),
      select: t("menu.insert.selectWidget"),
    }[widget.type] || widget.type;
  }

  function inputWidgetNodeDescription(model, widget) {
    if (!["slider", "numeric", "button", "select"].includes(String(widget?.type ?? ""))) {
      return "";
    }
    const source = String(widget?.source ?? "").trim();
    const node = (model?.nodes || []).find((entry) => String(entry?.name ?? "") === source);
    const property = (node?.properties || []).find((entry) => (
      ["descrizione", "description"].includes(String(entry?.key ?? "").trim().toLowerCase())
    ));
    return String(property?.value ?? "").trim();
  }

  function canvasTextDisplayHtml(item, model, translate) {
    if (typeof item?.markdown === "string") {
      return globalThis.STGraphXMarkdown?.renderMarkdownToHtml(item.markdown, {
        resolveVariable: (name) => {
          const node = (model?.nodes || []).find((entry) => String(entry?.name ?? "") === name);
          if (!node) return null;
          if (node.computedError) {
            return { text: translate(`error.evalReason.${node.computedError || "runtime"}`), error: true, title: name };
          }
          return { text: formatComputedValue(node.computedValue), title: name };
        },
      }) || "";
    }
    const html = String(item?.html ?? "");
    return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, "");
  }

  function chartLineDash(lineStyle) {
    switch (String(lineStyle || "solid").toLowerCase()) {
      case "dashed":
        return [8, 5];
      case "dotted":
        return [2, 4];
      default:
        return [];
    }
  }

  function isFiniteScalar(value) {
    return typeof value === "number" && Number.isFinite(value);
  }

  function isFiniteVector(value) {
    return Array.isArray(value) && value.every((item) => isFiniteScalar(item));
  }

  function buildChartPairSeriesDefinitions(pair, xValue, yValue) {
    if (isFiniteScalar(xValue) && isFiniteScalar(yValue)) {
      return [{ label: `${pair.xSource} -> ${pair.ySource}`, point: { x: xValue, y: yValue } }];
    }
    if (isFiniteScalar(xValue) && isFiniteVector(yValue)) {
      return yValue.map((item) => ({
        label: `${pair.xSource} -> ${pair.ySource}`,
        point: { x: xValue, y: item },
      }));
    }
    if (isFiniteVector(xValue) && isFiniteVector(yValue) && xValue.length === yValue.length) {
      return xValue.map((xItem, index) => ({
        label: `${pair.xSource} -> ${pair.ySource}`,
        point: { x: xItem, y: yValue[index] },
      }));
    }
    return [];
  }

  function buildChartPairInstantSeriesDefinitions(pair, xValue, yValue) {
    if (isFiniteScalar(xValue) && isFiniteVector(yValue)) {
      return [{
        label: `${pair.xSource} -> ${pair.ySource}`,
        points: yValue.map((item) => ({ x: xValue, y: item })),
      }];
    }
    if (isFiniteVector(xValue) && isFiniteVector(yValue) && xValue.length === yValue.length) {
      return [{
        label: `${pair.xSource} -> ${pair.ySource}`,
        points: xValue.map((xItem, index) => ({ x: xItem, y: yValue[index] })),
      }];
    }
    return [];
  }

  function buildChartMatrixSeriesDefinitions(pair, matrix) {
    if (!Array.isArray(matrix) || !matrix.every((row) => Array.isArray(row)
      && (row.length === 2 || row.length === 3)
      && Number.isFinite(row[0]) && Number.isFinite(row[1])
      && (row.length < 3 || Number.isFinite(row[2])))) return [];
    return matrix.map((row, index) => ({
      label: `${pair.matrixSource}${matrix.length > 1 ? ` [${index}]` : ""}`,
      point: { x: row[0], y: row[1], colorCode: row.length >= 3 ? row[2] : null },
    }));
  }

  function buildChartMatrixInstantSeriesDefinitions(pair, matrix) {
    const definitions = buildChartMatrixSeriesDefinitions(pair, matrix);
    return definitions.length ? [{
      label: String(pair.matrixSource ?? ""),
      points: definitions.map((definition) => definition.point),
    }] : [];
  }

  function appendChartSeriesPoint(series, point) {
    const previous = series.points[series.points.length - 1];
    if (previous && previous.x === point.x && previous.y === point.y && previous.colorCode === point.colorCode) {
      return;
    }
    series.points.push(point);
  }

  function chartSeriesForWidget(widget, widgetState) {
    const pairs = widgetState?.pairs || widget?.xyPairs || [];
    return pairs.flatMap((pair) => {
      const result = [];
      if (pair.showTimeSeries) {
        const seriesData = Array.isArray(pair.seriesData) && pair.seriesData.length > 0
          ? pair.seriesData
          : [{ label: `${pair.xSource} -> ${pair.ySource}`, points: pair.points || [] }];
        result.push(...seriesData.map((series, index) => ({
          ...pair,
          label: series.label || `${pair.sourceMode === "matrix" ? pair.matrixSource : `${pair.xSource} -> ${pair.ySource}`}${seriesData.length > 1 ? ` [${index}]` : ""}`,
          points: series.points || [],
        })));
      }
      if (pair.showInstantProfile) {
        const instantSeriesData = Array.isArray(pair.instantSeriesData) ? pair.instantSeriesData : [];
        result.push(...instantSeriesData.map((series) => ({
          ...pair,
          label: series.label || (pair.sourceMode === "matrix" ? pair.matrixSource : `${pair.xSource} -> ${pair.ySource}`),
          pointMode: pair.pointMode === "last" ? "all" : pair.pointMode,
          points: series.points || [],
        })));
      }
      return result;
    });
  }

  function drawSimpleXYChart(canvas, pairs, execution, fontSize = 11, options = {}, coordinateText) {
    global.STGraphXXYChartTooltip?.update(canvas, null, coordinateText);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = "#d7e1eb";
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, width - 1, height - 1);

    const series = pairs
      .map((pair) => ({
        ...pair,
        points: Array.isArray(pair.points) ? pair.points.filter((pt) => Number.isFinite(pt?.x) && Number.isFinite(pt?.y)) : [],
      }))
      .filter((pair) => pair.points.length > 0);
    if (!series.length) {
      ctx.fillStyle = "#6b7a89";
      ctx.font = `${Math.max(8, fontSize)}px sans-serif`;
      ctx.fillText("—", width / 2 - 4, height / 2 + 4);
      return;
    }
    let minX = series[0].points[0].x;
    let maxX = minX;
    let minY = series[0].points[0].y;
    let maxY = minY;
    series.forEach((pair) => {
      pair.points.forEach((pt) => {
        minX = Math.min(minX, pt.x);
        maxX = Math.max(maxX, pt.x);
        minY = Math.min(minY, pt.y);
        maxY = Math.max(maxY, pt.y);
      });
    });
    const parseAxisLimit = (value) => {
      if (value == null || (typeof value === "string" && (!value.trim() || value.trim().toLowerCase() === "auto"))) {
        return null;
      }
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : null;
    };
    const xMin = parseAxisLimit(options.xMin);
    const xMax = parseAxisLimit(options.xMax);
    const yMin = parseAxisLimit(options.yMin);
    const yMax = parseAxisLimit(options.yMax);
    if (series.some((pair) => pair.showBars || pair.showArea)) {
      minY = Math.min(minY, 0);
      maxY = Math.max(maxY, 0);
    }
    const applyAxisBounds = (autoMin, autoMax, configuredMin, configuredMax) => {
      if (configuredMin != null && configuredMax != null) {
        return configuredMax > configuredMin ? [configuredMin, configuredMax] : [autoMin, autoMax];
      }
      const span = Math.max(1, Math.abs(autoMax - autoMin));
      if (configuredMin != null) {
        return [configuredMin, autoMax > configuredMin ? autoMax : configuredMin + span];
      }
      if (configuredMax != null) {
        return [autoMin < configuredMax ? autoMin : configuredMax - span, configuredMax];
      }
      return [autoMin, autoMax];
    };
    [minX, maxX] = applyAxisBounds(minX, maxX, xMin, xMax);
    [minY, maxY] = applyAxisBounds(minY, maxY, yMin, yMax);
    if (minX === maxX) {
      minX -= 1;
      maxX += 1;
    }
    if (minY === maxY) {
      minY -= 1;
      maxY += 1;
    }
    const showAxes = options.showAxes !== false;
    const showGrid = options.showGrid !== false;
    const xGridStep = parseAxisLimit(options.xGridStep);
    const yGridStep = parseAxisLimit(options.yGridStep);
    const xAxisLabel = String(options.xAxisLabel ?? "").trim();
    const yAxisLabel = String(options.yAxisLabel ?? "").trim();
    const labelFontSize = Math.max(8, fontSize);
    const niceStep = (span) => {
      const raw = Math.abs(span) / 5;
      if (!Number.isFinite(raw) || raw <= 0) return 1;
      const power = 10 ** Math.floor(Math.log10(raw));
      const scaled = raw / power;
      return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10) * power;
    };
    const buildTicks = (min, max, requestedStep) => {
      const step = requestedStep != null && requestedStep > 0 ? requestedStep : niceStep(max - min);
      const ticks = [min];
      const start = Math.ceil(min / step) * step;
      for (let value = start, count = 0; value < max && count < 500; value += step, count += 1) {
        if (Math.abs(value - min) >= step * 0.25 && Math.abs(value - max) >= step * 0.25) {
          ticks.push(Number(value.toFixed(12)));
        }
      }
      ticks.push(max);
      return ticks.filter((value, index, values) => index === 0 || Math.abs(value - values[index - 1]) > step * 0.25);
    };
    const xTicks = buildTicks(minX, maxX, xGridStep);
    const yTicks = buildTicks(minY, maxY, yGridStep);
    ctx.font = `${labelFontSize}px sans-serif`;
    const yTickLabelWidth = Math.max(
      0,
      ...yTicks.map((tick) => ctx.measureText(formatNumberValue(execution, tick)).width),
    );
    // The Y title and tick values have distinct reserved areas. A fixed left
    // margin overlaps as soon as a tick has several digits or a minus sign.
    const leftPad = showAxes
      ? Math.ceil(yTickLabelWidth) + 8 + (yAxisLabel ? labelFontSize + 18 : 8)
      : 10;
    const rightPad = showAxes ? 18 : 10;
    const topPad = showAxes ? 18 : 10;
    const bottomPad = showAxes ? 26 + (xAxisLabel ? labelFontSize + 12 : 0) : 10;
    const plotW = Math.max(10, width - leftPad - rightPad);
    const plotH = Math.max(10, height - topPad - bottomPad);
    global.STGraphXXYChartTooltip?.update(canvas, { leftPad, topPad, plotW, plotH, minX, maxX, minY, maxY }, coordinateText);
    const sx = (x) => leftPad + ((x - minX) / (maxX - minX)) * plotW;
    const sy = (y) => topPad + plotH - ((y - minY) / (maxY - minY)) * plotH;

    if (showGrid) {
      ctx.strokeStyle = "#e4ebf2";
      ctx.lineWidth = 1;
      xTicks.slice(1, -1).forEach((tick) => {
        const x = sx(tick);
        ctx.beginPath();
        ctx.moveTo(x, topPad);
        ctx.lineTo(x, topPad + plotH);
        ctx.stroke();
      });
      yTicks.slice(1, -1).forEach((tick) => {
        const y = sy(tick);
        ctx.beginPath();
        ctx.moveTo(leftPad, y);
        ctx.lineTo(leftPad + plotW, y);
        ctx.stroke();
      });
    }

    if (showAxes) {
      ctx.strokeStyle = "#9fb0c0";
      ctx.beginPath();
      ctx.moveTo(leftPad, topPad + plotH);
      ctx.lineTo(leftPad + plotW, topPad + plotH);
      ctx.moveTo(leftPad, topPad);
      ctx.lineTo(leftPad, topPad + plotH);
      ctx.stroke();
    }

    series.forEach((pair) => {
      ctx.strokeStyle = pair.color || "#2d7ff9";
      ctx.lineWidth = pair.lineWidth || 2;
      ctx.setLineDash(chartLineDash(pair.lineStyle));
      if (pair.showArea && pair.points.length > 0) {
        const baseline = sy(0);
        ctx.save();
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = pair.areaColor || pair.color || "#2d7ff9";
        ctx.beginPath();
        ctx.moveTo(sx(pair.points[0].x), baseline);
        pair.points.forEach((pt) => ctx.lineTo(sx(pt.x), sy(pt.y)));
        ctx.lineTo(sx(pair.points[pair.points.length - 1].x), baseline);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      if (pair.showBars) {
        ctx.strokeStyle = pair.barColor || pair.color || "#2d7ff9";
        ctx.lineWidth = pair.barWidth || 2;
        ctx.setLineDash([]);
        const baseline = sy(0);
        const barPoints = pair.barMode === "last"
          ? [pair.points[pair.points.length - 1]].filter(Boolean)
          : pair.points;
        barPoints.forEach((pt) => {
          const x = sx(pt.x);
          const y = sy(pt.y);
          ctx.beginPath();
          ctx.moveTo(x, baseline);
          ctx.lineTo(x, y);
          ctx.stroke();
        });
        ctx.strokeStyle = pair.color || "#2d7ff9";
        ctx.lineWidth = pair.lineWidth || 2;
      }
      if (pair.showLine !== false) {
        ctx.beginPath();
        pair.points.forEach((pt, idx) => {
          const x = sx(pt.x);
          const y = sy(pt.y);
          if (idx === 0) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
        });
        ctx.stroke();
      }
      ctx.setLineDash([]);
      const pointMode = String(pair.pointMode || "last").toLowerCase();
      if (pointMode !== "none") {
        const pointsToDraw = pointMode === "all"
          ? pair.points
          : [pair.points[pair.points.length - 1]].filter(Boolean);
        pointsToDraw.forEach((pt) => {
          const x = sx(pt.x);
          const y = sy(pt.y);
        ctx.fillStyle = automaticChartPointColor(pt.colorCode, pair.pointColor || pair.color || "#2d7ff9");
          ctx.beginPath();
          ctx.arc(x, y, pair.pointSize || 2, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    });

    if (showAxes) {
      ctx.fillStyle = "#506070";
      ctx.font = `${labelFontSize}px sans-serif`;
      ctx.textBaseline = "top";
      xTicks.forEach((tick, index) => {
        const x = sx(tick);
        ctx.textAlign = index === 0 ? "left" : index === xTicks.length - 1 ? "right" : "center";
        ctx.fillText(formatNumberValue(execution, tick), x, topPad + plotH + 5);
      });
      ctx.textAlign = "right";
      yTicks.forEach((tick) => {
        ctx.fillText(formatNumberValue(execution, tick), leftPad - 6, sy(tick) - 5);
      });
      if (xAxisLabel) {
        ctx.textAlign = "center";
        ctx.fillText(xAxisLabel, leftPad + plotW / 2, topPad + plotH + labelFontSize + 12);
      }
      if (yAxisLabel) {
        ctx.save();
        ctx.translate(labelFontSize + 2, topPad + plotH / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(yAxisLabel, 0, 0);
        ctx.restore();
      }
    }

    const visibleLegend = series
      .map((pair, idx) => ({
        label: String(pair.label || `${pair.xSource || "x"} -> ${pair.ySource || "y"}`),
        color: pair.color || "#2d7ff9",
        pointColor: pair.pointColor || pair.color || "#2d7ff9",
        lineWidth: pair.lineWidth || 2,
        lineStyle: pair.lineStyle || "solid",
        pointMode: pair.pointMode || "last",
        pointSize: pair.pointSize || 2,
        idx,
      }))
      .slice(0, 8);
    const legendPosition = ["none", "top-right", "top-left", "bottom-right", "bottom-left"].includes(String(options.legendPosition ?? ""))
      ? String(options.legendPosition)
      : "top-right";
    if (legendPosition !== "none" && visibleLegend.length > 0) {
      const rowHeight = 16;
      const legendWidth = Math.min(width - 24, 148);
      const legendHeight = visibleLegend.length * rowHeight + 12;
      let left = width - legendWidth - 10;
      let top = 10;
      if (legendPosition === "top-left") {
        left = 10;
      } else if (legendPosition === "bottom-right") {
        top = height - legendHeight - 10;
      } else if (legendPosition === "bottom-left") {
        left = 10;
        top = height - legendHeight - 10;
      }
      ctx.fillStyle = "rgba(255,255,255,0.86)";
      ctx.strokeStyle = "#d7e1eb";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(left, top, legendWidth, legendHeight, 8);
      ctx.fill();
      ctx.stroke();
      visibleLegend.forEach((item, idx) => {
        const y = top + 10 + idx * rowHeight + 5;
        ctx.strokeStyle = item.color;
        ctx.lineWidth = item.lineWidth;
        ctx.setLineDash(chartLineDash(item.lineStyle));
        ctx.beginPath();
        ctx.moveTo(left + 8, y);
        ctx.lineTo(left + 26, y);
        ctx.stroke();
        ctx.setLineDash([]);
        if (String(item.pointMode).toLowerCase() !== "none") {
          ctx.fillStyle = item.pointColor || item.color;
          ctx.beginPath();
          ctx.arc(left + 17, y, Math.min(3, item.pointSize), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = "#334b60";
        ctx.font = `${Math.max(8, fontSize)}px sans-serif`;
        ctx.fillText(item.label.slice(0, 22), left + 32, y + 4);
      });
    }
  }

  function drawMatrixWidgetCanvas(canvas, widget, matrix, execution, zoom) {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }
    const showIndices = widget.showIndices !== false;
    const displayRows = Math.min(matrix.length, widget.displayRows ?? matrix.length);
    const displayCols = Math.min(matrix[0]?.length ?? 0, widget.displayCols ?? (matrix[0]?.length ?? 0));
    const headerOffset = showIndices ? 1 : 0;
    const availableWidth = Math.max(40, Math.floor(widget.width * zoom - 24));
    const availableHeight = Math.max(40, Math.floor(widget.height * zoom - 54));
    const fitSize = Math.floor(Math.min(
      availableWidth / Math.max(1, displayCols + headerOffset),
      availableHeight / Math.max(1, displayRows + headerOffset),
    ));
    const cellSize = widget.autoFitCells !== false
      ? clamp(fitSize || widget.cellSize || 28, 2, 96)
      : clamp(Number(widget.cellSize) || 28, 2, 96);
    const compactHeatmap = widget.showNumericValues === false && showIndices === false;
    const valueRange = matrixValueRange(matrix, displayRows, displayCols, widget);
    if (compactHeatmap) {
      canvas.width = Math.max(1, displayCols);
      canvas.height = Math.max(1, displayRows);
      canvas.style.width = `${Math.max(1, displayCols) * cellSize}px`;
      canvas.style.height = `${Math.max(1, displayRows) * cellSize}px`;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let rowIdx = 0; rowIdx < displayRows; rowIdx += 1) {
        for (let colIdx = 0; colIdx < displayCols; colIdx += 1) {
          const value = matrix[rowIdx]?.[colIdx];
          const bg = matrixCellBackgroundColor(
            value,
            valueRange.min,
            valueRange.max,
            widget.colorScheme,
            valueRange.fixed,
          );
          ctx.fillStyle = bg || "#ffffff";
          ctx.fillRect(colIdx, rowIdx, 1, 1);
        }
      }
      return;
    }
    const width = Math.max(1, displayCols + headerOffset) * cellSize;
    const height = Math.max(1, displayRows + headerOffset) * cellSize;
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `${Math.min(widget.fontSize, Math.max(8, Math.floor(cellSize * 0.45)))}px Georgia, serif`;

    for (let rowIdx = 0; rowIdx < displayRows; rowIdx += 1) {
      for (let colIdx = 0; colIdx < displayCols; colIdx += 1) {
        const x = (colIdx + headerOffset) * cellSize;
        const y = (rowIdx + headerOffset) * cellSize;
        const value = matrix[rowIdx]?.[colIdx];
        const bg = matrixCellBackgroundColor(
          value,
          valueRange.min,
          valueRange.max,
          widget.colorScheme,
          valueRange.fixed,
        );
        ctx.fillStyle = bg || "#ffffff";
        ctx.fillRect(x, y, cellSize, cellSize);
        ctx.strokeStyle = "#e1e9f1";
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, Math.max(0, cellSize - 1), Math.max(0, cellSize - 1));
        if (widget.showNumericValues !== false) {
          ctx.fillStyle = "#31495f";
          ctx.fillText(formatValue(execution, value), x + cellSize / 2, y + cellSize / 2);
        }
      }
    }

    if (showIndices) {
      ctx.fillStyle = "#f5f9fc";
      for (let colIdx = 0; colIdx < displayCols; colIdx += 1) {
        const x = (colIdx + headerOffset) * cellSize;
        ctx.fillRect(x, 0, cellSize, cellSize);
        ctx.strokeStyle = "#d9e3ee";
        ctx.strokeRect(x + 0.5, 0.5, Math.max(0, cellSize - 1), Math.max(0, cellSize - 1));
        ctx.fillStyle = "#52687d";
        ctx.fillText(String(colIdx), x + cellSize / 2, cellSize / 2);
        ctx.fillStyle = "#f5f9fc";
      }
      for (let rowIdx = 0; rowIdx < displayRows; rowIdx += 1) {
        const y = (rowIdx + headerOffset) * cellSize;
        ctx.fillRect(0, y, cellSize, cellSize);
        ctx.strokeStyle = "#d9e3ee";
        ctx.strokeRect(0.5, y + 0.5, Math.max(0, cellSize - 1), Math.max(0, cellSize - 1));
        ctx.fillStyle = "#52687d";
        ctx.fillText(String(rowIdx), cellSize / 2, y + cellSize / 2);
        ctx.fillStyle = "#f5f9fc";
      }
      ctx.fillRect(0, 0, cellSize, cellSize);
      ctx.strokeStyle = "#d9e3ee";
      ctx.strokeRect(0.5, 0.5, Math.max(0, cellSize - 1), Math.max(0, cellSize - 1));
    }
  }

  function drawMatrixSurfaceWidgetCanvas(canvas, widget, matrix, zoom) {
    const ctx = canvas.getContext("2d");
    const rows = Math.min(matrix.length, widget.displayRows ?? matrix.length);
    const cols = Math.min(matrix[0]?.length ?? 0, widget.displayCols ?? (matrix[0]?.length ?? 0));
    if (!ctx || rows < 2 || cols < 2) return false;
    const valueRange = matrixValueRange(matrix, rows, cols, widget);
    const { min, max } = valueRange;
    const width = Math.max(80, Math.floor(widget.width * zoom - 24));
    const height = Math.max(80, Math.floor(widget.height * zoom - 54));
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const azimuth = (widget.surfaceAzimuth * Math.PI) / 180;
    const elevation = (widget.surfaceElevation * Math.PI) / 180;
    const cosA = Math.cos(azimuth), sinA = Math.sin(azimuth), cosE = Math.cos(elevation), sinE = Math.sin(elevation);
    const sample = (length) => {
      const step = Math.max(1, Math.ceil((length - 1) / 71));
      const result = [];
      for (let index = 0; index < length; index += step) result.push(index);
      if (result[result.length - 1] !== length - 1) result.push(length - 1);
      return result;
    };
    const sampledRows = sample(rows), sampledCols = sample(cols), span = max - min || 1;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const points = sampledRows.map((row) => sampledCols.map((col) => {
      const rawValue = Number(matrix[row]?.[col]);
      const value = Number.isFinite(rawValue) ? rawValue : min;
      const normalized = (value - min) / span;
      const x = (col / (cols - 1)) - 0.5, y = (row / (rows - 1)) - 0.5;
      const z = (normalized - 0.5) * widget.surfaceHeightScale;
      const rx = x * cosA - y * sinA, ry = x * sinA + y * cosA, py = ry * sinE - z * cosE;
      minX = Math.min(minX, rx); maxX = Math.max(maxX, rx); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
      return { x: rx, y: py, depth: ry * cosE + z * sinE, value };
    }));
    const scale = Math.min((width - 24) / Math.max(0.01, maxX - minX), (height - 24) / Math.max(0.01, maxY - minY));
    const project = (point) => ({ x: width / 2 + point.x * scale, y: height / 2 + point.y * scale });
    const cells = [];
    for (let row = 0; row < points.length - 1; row += 1) for (let col = 0; col < points[row].length - 1; col += 1) {
      const corners = [points[row][col], points[row][col + 1], points[row + 1][col + 1], points[row + 1][col]];
      cells.push({ corners, depth: corners.reduce((total, point) => total + point.depth, 0) / 4 });
    }
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, width, height);
    cells.sort((a, b) => a.depth - b.depth).forEach(({ corners }) => {
      const path = corners.map(project), average = corners.reduce((total, point) => total + point.value, 0) / corners.length;
      ctx.beginPath(); ctx.moveTo(path[0].x, path[0].y); path.slice(1).forEach((point) => ctx.lineTo(point.x, point.y)); ctx.closePath();
      if (widget.surfaceStyle === "solid") {
        ctx.fillStyle = matrixCellBackgroundColor(average, min, max, widget.colorScheme, valueRange.fixed) || "#8ca7c1";
        ctx.fill(); ctx.strokeStyle = "rgba(255,255,255,.22)"; ctx.lineWidth = 0.65;
      } else {
        ctx.strokeStyle = matrixCellBackgroundColor(average, min, max, widget.colorScheme, valueRange.fixed) || "#426983";
        ctx.lineWidth = 1;
      }
      ctx.stroke();
    });
    return true;
  }

  class STGraphXPlayer extends HTMLElement {
    static get observedAttributes() {
      return ["src", "lang", "zoom", "autostart", "controls", "show-graph", "show-formulas", "show-widgets"];
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._lang = normalizeLang(this.getAttribute("lang") || "en");
      this._t = makeTranslator(this._lang);
      this._zoom = normalizeZoom(this.getAttribute("zoom"), 1);
      this._state = {
        srcUrl: null,
        rawModel: null,
        runtimeModel: null,
        runtimeCore: null,
        runtimeLoader: null,
        runtimeSession: null,
        runtimeController: null,
        submodelTemplates: new Map(),
        inputValues: new Map(),
        widgetState: new Map(),
        statusMessage: "",
        statusIsError: false,
        suppressWidgetHistory: false,
        pendingViewport: null,
      };
      this._view = {
        controls: "full",
        showGraph: true,
        showFormulas: false,
        showWidgets: true,
        autostart: false,
      };
      this._timedState = {
        timedRunHandle: null,
        timedStepRunning: false,
        timedRunStartedAt: 0,
        timedStepLastActivityAt: 0,
      };
      this._activeInputWidgetId = null;
      this._modelNotesNodeHighlightTimer = null;
      this.ready = Promise.resolve();
      this.syncViewOptionsFromAttributes();
    }

    connectedCallback() {
      if (!this.shadowRoot.innerHTML) {
        this.renderShell();
        this.bindShell();
      }
      this.ready = this.reload();
    }

    attributeChangedCallback(name, oldValue, newValue) {
      if (oldValue === newValue) {
        return;
      }
      if (name === "lang") {
        this._lang = normalizeLang(newValue || "en");
        this._t = makeTranslator(this._lang);
        if (this.shadowRoot.innerHTML) {
          this.refreshStaticTexts();
          this.renderAll();
        }
        return;
      }
      if (name === "zoom") {
        this._zoom = normalizeZoom(newValue, this._zoom);
        this.renderAll();
        return;
      }
      if (name === "autostart" || name === "controls" || name === "show-graph" || name === "show-formulas" || name === "show-widgets") {
        this.syncViewOptionsFromAttributes();
        this.renderAll();
        return;
      }
      if (this.isConnected) {
        this.ready = this.reload();
      }
    }

    t(key, vars = {}) {
      return this._t(key, vars);
    }

    syncViewOptionsFromAttributes() {
      const controls = String(this.getAttribute("controls") || "full").trim().toLowerCase();
      this._view.controls = ["full", "minimal", "none"].includes(controls) ? controls : "full";
      this._view.autostart = this.hasAttribute("autostart");
      this._view.showGraph = this.getAttribute("show-graph") !== "false";
      this._view.showFormulas = this.getAttribute("show-formulas") === "true";
      this._view.showWidgets = this.getAttribute("show-widgets") !== "false";
    }

    renderShell() {
      const katexCssUrl = String(global.STGraphXKaTeXCssUrl || "vendor/katex/katex.min.css");
      this.shadowRoot.innerHTML = `
        <link rel="stylesheet" href="${katexCssUrl}">
        <style>
          :host {
            display: block;
            font-family: Georgia, "Iowan Old Style", "Palatino Linotype", serif;
            color: #203040;
            background:
              radial-gradient(circle at top left, rgba(84, 126, 170, 0.14), transparent 30%),
              linear-gradient(180deg, #fbfcfe 0%, #eef3f8 100%);
            border: 1px solid #c8d5e2;
            border-radius: 14px;
            overflow: hidden;
          }
          .player {
            position: relative;
            display: grid;
            grid-template-rows: auto 1fr;
            min-height: 420px;
          }
          .toolbar {
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 10px 14px;
            background: rgba(255,255,255,0.78);
            border-bottom: 1px solid #d8e2ec;
            backdrop-filter: blur(8px);
          }
          .title {
            font-weight: 700;
            letter-spacing: 0.02em;
          }
          .status {
            margin-left: auto;
            color: #5e7288;
            font-size: 0.92rem;
          }
          .status.error {
            color: #b33a3a;
          }
          .toolbar button {
            border: 1px solid #b7c7d8;
            background: white;
            color: #203040;
            border-radius: 999px;
            padding: 6px 12px;
            cursor: pointer;
            font: inherit;
          }
          .toolbar button:disabled {
            opacity: 0.45;
            cursor: default;
          }
          .surface {
            display: grid;
            grid-template-columns: minmax(320px, 1fr);
            gap: 16px;
            padding: 14px;
            overflow: auto;
          }
          .canvas {
            position: relative;
            border: 1px solid #d3ddea;
            border-radius: 12px;
            background: rgba(255,255,255,0.84);
            overflow: auto;
            min-height: 320px;
          }
          .notes-canvas-btn {
            position: absolute;
            z-index: 12;
            top: 12px;
            left: 12px;
            width: 34px;
            height: 34px;
            padding: 0;
            border: 1px solid #7291aa;
            border-radius: 6px;
            background: #fafdff;
            color: #294a64;
            box-shadow: 0 1px 4px #17344a33;
            font-size: 19px;
            cursor: pointer;
          }
          .notes-canvas-btn:hover, .notes-canvas-btn:focus-visible {
            color: #fff;
            background: #3b6b8d;
            outline: 2px solid #83b9dc;
            outline-offset: 1px;
          }
          .canvas-content {
            position: relative;
          }
          svg {
            display: block;
          }
          .canvas-text-layer {
            position: absolute;
            inset: 0;
            pointer-events: none;
            z-index: 2;
          }
          .canvas-text-html-overlay {
            position: absolute;
            box-sizing: border-box;
            overflow: hidden;
            border: calc(1px * var(--canvas-text-scale, 1)) solid #d7e1eb;
            border-radius: calc(6px * var(--canvas-text-scale, 1));
            background: rgba(255,255,255,0.92);
          }
          .canvas-text-html-overlay .canvas-text-content {
            padding: calc(8px * var(--canvas-text-scale, 1)) calc(10px * var(--canvas-text-scale, 1));
            font-size: calc(12px * var(--canvas-text-scale, 1));
          }
          .widgets {
            position: absolute;
            inset: 0;
            pointer-events: none;
          }
          .widget {
            position: absolute;
            display: flex;
            flex-direction: column;
            background: rgba(255,255,255,0.96);
            border: 1px solid #d4dfeb;
            border-radius: 12px;
            box-shadow: 0 8px 22px rgba(34, 61, 95, 0.08);
            overflow: hidden;
            pointer-events: auto;
            --widget-scale: 1;
          }
          .widget-header {
            flex: 0 0 auto;
            padding: calc(8px * var(--widget-scale)) calc(10px * var(--widget-scale));
            font-size: calc(0.88rem * var(--widget-scale));
            font-weight: 700;
            background: #f4f8fb;
            border-bottom: 1px solid #e1e9f1;
            line-height: 1.2;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          .widget-body {
            flex: 1 1 auto;
            min-height: 0;
            padding: calc(10px * var(--widget-scale));
            font-size: calc(var(--widget-font-size, 13px) * var(--widget-scale));
            overflow: auto;
            box-sizing: border-box;
          }
          .widget-body input, .widget-body select, .widget-body button {
            font-size: inherit;
          }
          .widget-value {
            white-space: pre-wrap;
            word-break: break-word;
          }
          .widget-table, .matrix-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
            font-size: inherit;
          }
          .widget-table th, .widget-table td, .matrix-table td, .matrix-table th {
            border: 1px solid #d9e3ee;
            padding: calc(3px * var(--widget-scale)) calc(5px * var(--widget-scale));
            text-align: left;
            vertical-align: top;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            font-variant-numeric: tabular-nums;
            font-size: inherit;
          }
          .widget-table th, .widget-table tbody td {
            font-size: calc(var(--table-value-font-size, 0.9rem) * var(--widget-scale));
          }
          .widget-table tbody td {
            text-align: var(--table-value-align, left);
          }
          .widget.title-bar-hidden .widget-header { display: none; }
          .widget-table th, .matrix-table th {
            position: sticky;
            top: 0;
            z-index: 1;
            background: #f3f7fb;
            box-shadow: inset 0 -1px 0 #d9e2ea;
          }
          .matrix-widget-grid {
            display: grid;
            gap: 0;
            width: max-content;
            max-width: 100%;
          }
          .matrix-widget-cell {
            box-sizing: border-box;
            min-width: var(--matrix-cell-size);
            min-height: var(--matrix-cell-size);
            width: var(--matrix-cell-size);
            height: var(--matrix-cell-size);
            display: flex;
            align-items: center;
            justify-content: center;
            border: 1px solid #e1e9f1;
            font-size: var(--matrix-font-size);
            line-height: 1;
            color: #31495f;
            overflow: hidden;
          }
          .matrix-widget-index {
            background: #f5f9fc;
            font-weight: 600;
            color: #52687d;
          }
          .matrix-widget-value {
            background: rgba(255,255,255,0.92);
            font-variant-numeric: tabular-nums;
          }
          .xy-chart-canvas-wrap {
            min-height: 0;
          }
          .xy-chart-canvas {
            display: block;
            width: 100%;
            height: 100%;
            min-height: 84px;
            border: 1px solid #d9e2ea;
            border-radius: 6px;
            background: #fff;
          }
          .scene2d-canvas {
            display: block;
            width: 100%;
            height: 100%;
            min-height: 104px;
            border: 1px solid #d9e2ea;
            border-radius: 6px;
            box-sizing: border-box;
            background: #fff;
          }
          .led-wrap {
            display: grid;
            justify-items: center;
            gap: 4px;
          }
          .led {
            width: 34px;
            height: 34px;
            border-radius: 50%;
            border: 2px solid #aebfd0;
            background: radial-gradient(circle at 35% 35%, #f8fbfd 0%, #dfe8ef 45%, #c6d5e1 100%);
            box-shadow: inset 0 1px 3px rgba(0,0,0,0.12);
          }
          .led.on {
            border-color: var(--led-on-border, #6da46f);
            background: radial-gradient(circle at 35% 35%, var(--led-on-highlight, #f5fff2) 0%, var(--led-on-color, #73d86a) 38%, var(--led-on-shadow, #3f9d3d) 100%);
            box-shadow: 0 0 16px var(--led-on-glow, rgba(90, 192, 88, 0.45)), inset 0 1px 4px rgba(255,255,255,0.35);
          }
          .led.off {
            border-color: #b7c4d0;
          }
          .led.invalid {
            border-color: #d0a1a1;
            background: radial-gradient(circle at 35% 35%, #fff5f5 0%, #f0c8c8 45%, #d8a5a5 100%);
          }
          .led-stack {
            position: relative;
            display: grid;
            place-items: center;
            min-width: 40px;
            min-height: 40px;
          }
          .led-label {
            position: absolute;
            inset: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 5px;
            text-align: center;
            font-size: 0.9em;
            font-weight: 700;
            line-height: 1.05;
            color: #17334d;
            pointer-events: none;
            text-shadow: 0 1px 0 rgba(255,255,255,0.55);
          }
          .led-message {
            max-width: 100%;
            text-align: center;
            font-size: inherit;
            line-height: 1.2;
            color: #3f566a;
            word-break: break-word;
          }
          .input-wrap {
            display: grid;
            gap: 6px;
          }
          .input-wrap input[type="range"], .input-wrap select, .input-wrap input[type="number"] {
            width: 100%;
            box-sizing: border-box;
            font: inherit;
          }
          .numeric-widget-wrap {
            height: 100%;
            min-width: 0;
          }
          .numeric-widget-grid {
            display: grid;
            gap: 4px;
            max-height: 100%;
            overflow: auto;
            align-content: start;
          }
          .numeric-widget-grid input {
            box-sizing: border-box;
            min-width: 0;
            width: 100%;
            padding: 4px 6px;
            font: inherit;
            text-align: right;
          }
          .select-widget-wrap,
          .button-widget-wrap,
          .text-widget-wrap {
            display: grid;
            gap: 6px;
            align-content: center;
            min-height: 100%;
          }
          .select-widget-input {
            width: 100%;
            min-height: 28px;
            padding-block: 3px;
            border: 1px solid #d9e2ea;
            border-radius: 8px;
            background: white;
            color: #193247;
          }
          .text-widget-display {
            padding: 7px 9px;
            border: 1px solid #d9e2ea;
            border-radius: 10px;
            background: #f8fbfe;
            color: #193247;
            line-height: 1.35;
            white-space: pre-wrap;
            word-break: break-word;
          }
          .slider-range-line {
            display: grid;
            grid-template-columns: auto 1fr 76px auto;
            gap: 6px;
            align-items: center;
          }
          .slider-bound {
            font-size: 0.85em;
            color: #4e6072;
            white-space: nowrap;
          }
          .slider-widget-number {
            margin-top: 0;
            width: 100%;
            min-height: 28px;
            padding: 3px 5px;
            border: 1px solid #d9e2ea;
            border-radius: 8px;
            background: white;
            color: #193247;
          }
          .input-wrap input[type="range"] {
            width: 100%;
            margin: 0;
            min-height: 20px;
          }
          .toggle-btn {
            border: 1px solid #b8c8d8;
            background: white;
            border-radius: 10px;
            padding: 10px 12px;
            cursor: pointer;
            font: inherit;
          }
          .toggle-btn.on {
            background: #1f7a52;
            color: white;
            border-color: #1f7a52;
          }
          .node-label {
            font-size: 12px;
            fill: #203040;
            text-anchor: middle;
            dominant-baseline: middle;
            font-weight: 700;
          }
          .node-submodel-icon-glyph {
            fill: #28516f;
            font-size: 30px;
            font-weight: 700;
            text-anchor: middle;
            dominant-baseline: middle;
            pointer-events: none;
            user-select: none;
          }
          .node-submodel-icon-image {
            pointer-events: none;
            user-select: none;
          }
          .presentation-group-frame {
            fill: rgba(31, 122, 82, 0.035);
            stroke: #438166;
            stroke-width: 1.4;
            stroke-dasharray: 8 5;
            pointer-events: none;
          }
          .presentation-group-label {
            fill: #276146;
            font-size: 12px;
            font-weight: 700;
            pointer-events: none;
          }
          .dashboard-frame {
            fill: #f9fcfe;
            stroke: #5d829b;
            stroke-width: 2;
          }
          .dashboard-header { fill: #385e75; stroke: none; }
          .dashboard-title { fill: #fff; font-size: 15px; font-weight: 700; pointer-events: none; }
          .dashboard-tabs-bar { fill: #d9e7ef; stroke: #7b99aa; stroke-width: 1; pointer-events: none; }
          .dashboard-tab { fill: #edf4f8; stroke: #7b99aa; stroke-width: 1; cursor: pointer; }
          .dashboard-tab.active { fill: #fff; stroke: #385e75; stroke-width: 1.5; }
          .dashboard-tab-label { fill: #29485d; font-size: 13px; pointer-events: none; }
          .node-value {
            font-size: 10px;
            fill: #567086;
            text-anchor: middle;
          }
          .node-runtime-value {
            font-size: 10px;
            fill: #526575;
            text-anchor: middle;
            dominant-baseline: middle;
          }
          .node-runtime-value-error { fill: #d46312; }
          .node-formula {
            fill: #526575;
            font-family: ui-monospace, "SFMono-Regular", Consolas, monospace;
            font-size: 9px;
            text-anchor: middle;
            pointer-events: none;
          }
          .node-shape {
            fill: var(--node-fill, #fcfdff);
            stroke: var(--node-stroke, #2f4a62);
            stroke-width: 2;
          }
          .node-shape-inner {
            fill: none;
            stroke: var(--node-stroke, #2f4a62);
            stroke-width: 1.5;
            pointer-events: none;
          }
          .node.error .node-shape {
            stroke: #c14747;
            stroke-width: 2;
          }
          .node.draft .node-label {
            fill: #71808c;
            font-style: italic;
            font-weight: 500;
          }
          .node.notes-highlight .node-shape {
            stroke: #d67a14;
            stroke-width: 4;
            filter: drop-shadow(0 0 5px rgba(214, 122, 20, 0.72));
            animation: player-note-node-highlight 0.65s ease-in-out 3;
          }
          @keyframes player-note-node-highlight {
            50% { stroke: #f3bf52; stroke-width: 6; }
          }
          .edge {
            fill: none;
            stroke: var(--edge-stroke, #3b4e61);
            stroke-width: 2;
          }
          .edge-influence-label {
            fill: var(--edge-stroke, #263f54);
            font-size: 25px;
            font-weight: 700;
            text-anchor: middle;
            dominant-baseline: central;
            paint-order: stroke;
            stroke: #fff;
            stroke-width: 5px;
            stroke-linejoin: round;
            pointer-events: none;
          }
          .canvas-text {
            font-size: 12px;
            fill: #42596f;
          }
          .canvas-text-frame {
            fill: rgba(255,255,255,0.92);
            stroke: #d7e1eb;
            stroke-width: 1;
          }
          .canvas-text-fo {
            overflow: hidden;
          }
          .canvas-text-content {
            box-sizing: border-box;
            width: 100%;
            height: 100%;
            padding: 8px 10px;
            overflow: hidden;
            color: #42596f;
            font: 12px/1.35 Georgia, "Iowan Old Style", "Palatino Linotype", serif;
          }
          .canvas-text-content p,
          .canvas-text-content h1,
          .canvas-text-content h2,
          .canvas-text-content h3 {
            margin: 0 0 0.45em 0;
          }
          .canvas-text-content p:last-child,
          .canvas-text-content h1:last-child,
          .canvas-text-content h2:last-child,
          .canvas-text-content h3:last-child {
            margin-bottom: 0;
          }
          .empty {
            color: #70859b;
            font-style: italic;
          }
          .semantic-breakpoint-overlay {
            position: absolute;
            inset: 0;
            z-index: 20;
            display: grid;
            place-items: center;
            padding: 20px;
            background: rgba(27, 47, 66, 0.3);
          }
          .semantic-breakpoint-overlay[hidden] {
            display: none;
          }
          .semantic-breakpoint-dialog {
            width: min(100%, 420px);
            padding: 20px;
            border: 1px solid #b8c9d8;
            border-radius: 12px;
            background: #fff;
            box-shadow: 0 16px 38px rgba(25, 50, 75, 0.26);
          }
          .semantic-breakpoint-message {
            color: #203040;
            line-height: 1.4;
            white-space: pre-wrap;
            word-break: break-word;
          }
          .semantic-breakpoint-actions {
            display: flex;
            justify-content: flex-end;
            margin-top: 16px;
          }
          .semantic-breakpoint-actions button {
            border: 1px solid #b7c7d8;
            border-radius: 999px;
            padding: 6px 14px;
            background: #fff;
            color: #203040;
            cursor: pointer;
            font: inherit;
          }
          .model-notes-overlay {
            position: absolute;
            inset: 0;
            z-index: 21;
            display: grid;
            place-items: center;
            padding: 20px;
            background: rgba(27, 47, 66, 0.3);
          }
          .model-notes-overlay[hidden] { display: none; }
          .model-notes-dialog {
            display: grid;
            grid-template-rows: auto minmax(0, 1fr) auto;
            width: min(100%, 720px);
            max-height: min(80vh, 680px);
            border: 1px solid #b8c9d8;
            border-radius: 12px;
            background: #fff;
            box-shadow: 0 16px 38px rgba(25, 50, 75, 0.26);
            overflow: hidden;
          }
          .model-notes-head {
            padding: 14px 18px;
            border-bottom: 1px solid #dbe5ee;
            font-weight: 700;
            cursor: grab;
            touch-action: none;
          }
          .model-notes-head:active { cursor: grabbing; }
          .model-notes-content {
            min-height: 0;
            padding: 16px 18px;
            overflow: auto;
            color: #31495f;
            line-height: 1.45;
          }
          .model-notes-content h1, .model-notes-content h2, .model-notes-content h3 { color: #203f59; }
          .model-notes-content p:first-child, .model-notes-content h1:first-child, .model-notes-content h2:first-child { margin-top: 0; }
          .model-notes-content .latex-block { overflow-x: auto; margin: 0.6em 0; text-align: center; }
          .model-notes-content .latex-fallback, .model-notes-content .latex-error { color: #9a4a1f; }
          .model-notes-content .markdown-node-ref {
            color: #12639c;
            font-weight: 600;
            text-decoration: underline dotted;
            cursor: pointer;
          }
          .model-notes-actions {
            display: flex;
            justify-content: flex-end;
            padding: 12px 18px;
            border-top: 1px solid #dbe5ee;
          }
          .model-notes-actions button {
            border: 1px solid #b7c7d8;
            border-radius: 999px;
            padding: 6px 14px;
            background: #fff;
            color: #203040;
            cursor: pointer;
            font: inherit;
          }
        </style>
        <div class="player">
          <div class="toolbar">
            <div class="title" data-role="title"></div>
            <button type="button" data-action="run"></button>
            <button type="button" data-action="step"></button>
            <button type="button" data-action="timed"></button>
            <button type="button" data-action="reset"></button>
            <div class="status" data-role="status"></div>
          </div>
          <div class="surface">
            <div class="canvas">
              <button type="button" class="notes-canvas-btn" data-action="openNotes" hidden aria-label="">
                &#9636;
              </button>
              <div class="canvas-content" data-role="canvasContent">
                <svg data-role="svg"></svg>
                <div class="canvas-text-layer" data-role="canvasTextLayer"></div>
                <div class="widgets" data-role="widgets"></div>
              </div>
            </div>
          </div>
          <div class="semantic-breakpoint-overlay" data-role="semanticBreakpointOverlay" hidden>
            <div class="semantic-breakpoint-dialog" role="alertdialog" aria-modal="true" aria-labelledby="semanticBreakpointMessage">
              <div class="semantic-breakpoint-message" data-role="semanticBreakpointMessage" id="semanticBreakpointMessage"></div>
              <div class="semantic-breakpoint-actions">
                <button type="button" data-action="dismissSemanticBreakpoint"></button>
              </div>
            </div>
          </div>
          <div class="model-notes-overlay" data-role="modelNotesOverlay" hidden>
            <div class="model-notes-dialog" role="dialog" aria-modal="true" aria-labelledby="modelNotesTitle">
              <div class="model-notes-head" data-role="modelNotesTitle" id="modelNotesTitle"></div>
              <div class="model-notes-content" data-role="modelNotesContent"></div>
              <div class="model-notes-actions">
                <button type="button" data-action="closeNotes"></button>
              </div>
            </div>
          </div>
        </div>
      `;
      this.$title = this.shadowRoot.querySelector('[data-role="title"]');
      this.$status = this.shadowRoot.querySelector('[data-role="status"]');
      this.$svg = this.shadowRoot.querySelector('[data-role="svg"]');
      this.$canvasTextLayer = this.shadowRoot.querySelector('[data-role="canvasTextLayer"]');
      this.$widgets = this.shadowRoot.querySelector('[data-role="widgets"]');
      this.$canvasContent = this.shadowRoot.querySelector('[data-role="canvasContent"]');
      this.$canvas = this.shadowRoot.querySelector(".canvas");
      this.$run = this.shadowRoot.querySelector('[data-action="run"]');
      this.$step = this.shadowRoot.querySelector('[data-action="step"]');
      this.$timed = this.shadowRoot.querySelector('[data-action="timed"]');
      this.$reset = this.shadowRoot.querySelector('[data-action="reset"]');
      this.$semanticBreakpointOverlay = this.shadowRoot.querySelector('[data-role="semanticBreakpointOverlay"]');
      this.$semanticBreakpointMessage = this.shadowRoot.querySelector('[data-role="semanticBreakpointMessage"]');
      this.$dismissSemanticBreakpoint = this.shadowRoot.querySelector('[data-action="dismissSemanticBreakpoint"]');
      this.$notesButton = this.shadowRoot.querySelector('[data-action="openNotes"]');
      this.$modelNotesOverlay = this.shadowRoot.querySelector('[data-role="modelNotesOverlay"]');
      this.$modelNotesDialog = this.shadowRoot.querySelector(".model-notes-dialog");
      this.$modelNotesHead = this.shadowRoot.querySelector(".model-notes-head");
      this.$modelNotesTitle = this.shadowRoot.querySelector('[data-role="modelNotesTitle"]');
      this.$modelNotesContent = this.shadowRoot.querySelector('[data-role="modelNotesContent"]');
      this.$closeNotes = this.shadowRoot.querySelector('[data-action="closeNotes"]');
      this.refreshStaticTexts();
      this.applyViewOptions();
    }

    refreshStaticTexts() {
      if (!this.$run) {
        return;
      }
      this.$run.textContent = this.t("menu.run.execute");
      this.$step.textContent = this.t("menu.run.step");
      this.$timed.textContent = this._timedState.timedRunHandle == null
        ? this.t("action.timedStart")
        : this.t("action.timedStop");
      this.$reset.textContent = this.t("menu.run.reset");
      this.$dismissSemanticBreakpoint.textContent = this.t("action.close");
      this.$notesButton.title = this.t("modelNotes.canvasButton");
      this.$notesButton.setAttribute("aria-label", this.t("modelNotes.canvasButton"));
      this.$modelNotesTitle.textContent = this.t("modelNotes.title");
      this.$closeNotes.textContent = this.t("action.close");
      this.$title.textContent = this._state.rawModel?.modelTitle || "STGraphX";
    }

    bindShell() {
      this.$run.addEventListener("click", () => {
        void this.run();
      });
      this.$step.addEventListener("click", () => {
        void this.step();
      });
      this.$timed.addEventListener("click", () => {
        void this.toggleTimed();
      });
      this.$reset.addEventListener("click", () => {
        void this.reset();
      });
      this.$dismissSemanticBreakpoint.addEventListener("click", () => this.closeSemanticBreakpointMessage());
      this.$notesButton.addEventListener("click", () => this.openModelNotes());
      this.$closeNotes.addEventListener("click", () => this.closeModelNotes());
      this.$modelNotesOverlay.addEventListener("click", (event) => {
        if (event.target === this.$modelNotesOverlay) {
          this.closeModelNotes();
        }
      });
      this.$modelNotesContent.addEventListener("click", (event) => {
        const link = event.target.closest("[data-stgraphx-node]");
        if (!link) {
          return;
        }
        event.preventDefault();
        this.revealNodeFromModelNotes(link.dataset.stgraphxNode);
      });
      this.$modelNotesHead.addEventListener("pointerdown", (event) => this.startModelNotesDrag(event));
    }

    openModelNotes() {
      if (!this.$modelNotesOverlay || this.$notesButton.hidden) {
        return;
      }
      this.$modelNotesOverlay.hidden = false;
      this.$closeNotes?.focus();
    }

    closeModelNotes() {
      if (this.$modelNotesOverlay) {
        this.$modelNotesOverlay.hidden = true;
      }
    }

    startModelNotesDrag(event) {
      if (event.button !== 0 || !this.$modelNotesDialog || !this.$modelNotesOverlay) {
        return;
      }
      const dialogRect = this.$modelNotesDialog.getBoundingClientRect();
      const overlayRect = this.$modelNotesOverlay.getBoundingClientRect();
      this.$modelNotesDialog.style.position = "absolute";
      this.$modelNotesDialog.style.left = `${dialogRect.left - overlayRect.left}px`;
      this.$modelNotesDialog.style.top = `${dialogRect.top - overlayRect.top}px`;
      const drag = {
        pointerId: event.pointerId,
        offsetX: event.clientX - dialogRect.left,
        offsetY: event.clientY - dialogRect.top,
      };
      const move = (moveEvent) => {
        if (moveEvent.pointerId !== drag.pointerId) return;
        const maxLeft = Math.max(0, overlayRect.width - dialogRect.width);
        const maxTop = Math.max(0, overlayRect.height - dialogRect.height);
        const left = Math.min(maxLeft, Math.max(0, moveEvent.clientX - overlayRect.left - drag.offsetX));
        const top = Math.min(maxTop, Math.max(0, moveEvent.clientY - overlayRect.top - drag.offsetY));
        this.$modelNotesDialog.style.left = `${left}px`;
        this.$modelNotesDialog.style.top = `${top}px`;
      };
      const end = (endEvent) => {
        if (endEvent.pointerId !== drag.pointerId) return;
        this.$modelNotesHead.removeEventListener("pointermove", move);
        this.$modelNotesHead.removeEventListener("pointerup", end);
        this.$modelNotesHead.removeEventListener("pointercancel", end);
      };
      this.$modelNotesHead.setPointerCapture?.(event.pointerId);
      this.$modelNotesHead.addEventListener("pointermove", move);
      this.$modelNotesHead.addEventListener("pointerup", end);
      this.$modelNotesHead.addEventListener("pointercancel", end);
    }

    revealNodeFromModelNotes(nodeName) {
      const node = (this._state.rawModel?.nodes || []).find((entry) => (
        String(entry?.name ?? "") === String(nodeName ?? "").trim()
      ));
      if (!node || !this.$canvas) {
        return;
      }
      const bounds = this.graphBounds();
      this.$canvas.scrollLeft = Math.max(0, (Number(node.x) - bounds.minX) * this._zoom - this.$canvas.clientWidth / 2);
      this.$canvas.scrollTop = Math.max(0, (Number(node.y) - bounds.minY) * this._zoom - this.$canvas.clientHeight / 2);
      const nodeElement = [...this.$svg.querySelectorAll("[data-player-node-id]")]
        .find((element) => Number(element.dataset.playerNodeId) === Number(node.id));
      if (!nodeElement) {
        return;
      }
      if (this._modelNotesNodeHighlightTimer != null) {
        clearTimeout(this._modelNotesNodeHighlightTimer);
      }
      nodeElement.classList.remove("notes-highlight");
      void nodeElement.getBoundingClientRect();
      nodeElement.classList.add("notes-highlight");
      this._modelNotesNodeHighlightTimer = setTimeout(() => {
        nodeElement.classList.remove("notes-highlight");
        this._modelNotesNodeHighlightTimer = null;
      }, 2100);
    }

    refreshModelNotes() {
      const markdown = String(this._state.rawModel?.notes?.markdown ?? "").trim();
      const hasNotes = Boolean(markdown);
      this.$notesButton.hidden = !hasNotes;
      if (!hasNotes && this.$modelNotesOverlay) {
        this.$modelNotesOverlay.hidden = true;
      }
      if (this.$modelNotesContent) {
        this.$modelNotesContent.innerHTML = hasNotes
          ? (globalThis.STGraphXMarkdown?.renderMarkdownToHtml(markdown) || "")
          : `<p class="empty">${this.t("modelNotes.empty")}</p>`;
      }
    }

    openSemanticBreakpointMessage(message) {
      if (!this.$semanticBreakpointOverlay || !this.$semanticBreakpointMessage) {
        return;
      }
      this.$semanticBreakpointMessage.textContent = String(message ?? "");
      this.$semanticBreakpointOverlay.hidden = false;
      this.$dismissSemanticBreakpoint?.focus();
    }

    closeSemanticBreakpointMessage() {
      if (this.$semanticBreakpointOverlay) {
        this.$semanticBreakpointOverlay.hidden = true;
      }
    }

    async reload() {
      const src = String(this.getAttribute("src") || "").trim();
      if (!src) {
        this.setStatus("Missing src", true);
        return;
      }
      this.setBusy(true);
      this.setStatus(this.t("status.loading") || "Loading...");
      try {
        await this.loadModelTree(new URL(src, document.baseURI).href);
        this.seedInputValues();
        this.initializeRuntime();
        this.clearWidgetHistory();
        await this.refreshPreview({ resetHistory: true });
        this.refreshStaticTexts();
        this.renderAll();
        this.setStatus(this.t("status.loaded"));
        this.dispatchPlayerEvent("stgraphx-load", {
          src: this._state.srcUrl,
          title: this._state.rawModel?.modelTitle || "",
        });
        if (this._view.autostart) {
          void this.run();
        }
      } catch (err) {
        this.setStatus(err?.message || this.t("error.load", { message: "load failed" }), true);
        this.dispatchPlayerEvent("stgraphx-error", {
          phase: "load",
          message: err?.message || "load failed",
        });
      } finally {
        this.setBusy(false);
      }
    }

    async loadModelTree(rootUrl) {
      const submodelTemplates = new Map();
      const runtimeSharedApi = global.STGraphXRuntimeShared || globalThis.STGraphXRuntimeShared;
      const runtimeCoreApi = global.STGraphXRuntimeCore || globalThis.STGraphXRuntimeCore;
      const runtimeLoaderApi = global.STGraphXRuntimeLoader || globalThis.STGraphXRuntimeLoader;
      const semanticsApi = global.GraphSemantics || globalThis.GraphSemantics;
      const missingModules = [
        !runtimeSharedApi && "STGraphXRuntimeShared",
        !runtimeCoreApi && "STGraphXRuntimeCore",
        !runtimeLoaderApi && "STGraphXRuntimeLoader",
        !readDataCore.readDataFromWorkbook && "STGraphXReadDataCore",
        !semanticsApi && "GraphSemantics",
      ].filter(Boolean);
      if (missingModules.length > 0) {
        throw new Error(`STGraphX runtime modules are not available: ${missingModules.join(", ")}`);
      }
      const runtimeShared = runtimeSharedApi.createRuntimeShared({
        getCurrentLang: () => this._lang,
      });
      const runtimeCore = runtimeCoreApi.createRuntimeCore({
        t: this.t.bind(this),
        semantics: semanticsApi,
        unitAnalysis: global.STGraphXUnitAnalysisCore || globalThis.STGraphXUnitAnalysisCore || null,
        normalizeExecutionConfig: runtimeShared.normalizeExecutionConfig,
        deserializeNodeType: runtimeShared.deserializeNodeType,
        normalizeNodeDescriptionProperty: runtimeShared.normalizeNodeDescriptionProperty,
        normalizeNodeFormulaNotesProperty: runtimeShared.normalizeNodeFormulaNotesProperty,
        sanitizeLocalFunctionDefinition: runtimeShared.sanitizeLocalFunctionDefinition,
        clamp: runtimeShared.clamp,
        deepClone: runtimeShared.deepClone,
        localFunctionsForSemantics: (model) => Array.isArray(model?.localFunctions) ? model.localFunctions : [],
        globalParameterNodesForModel: (model, targetNodeId = null) => (model?.nodes || []).filter((node) =>
          node?.shape === "diamond" && node.global === true && (targetNodeId == null || node.id !== targetNodeId)),
        referencedGlobalParameterNodesForTarget: (model, targetNode, fieldKey = "value") => {
          if (!targetNode) {
            return [];
          }
          const expr = fieldKey === "initial"
            ? String(targetNode.initialStateExpression ?? "")
            : String(targetNode.valueExpression ?? "");
          const refs = collectExpressionIdentifierReferences(expr);
          return (model?.nodes || []).filter((node) =>
            node?.shape === "diamond"
            && node.global === true
            && node.id !== targetNode?.id
            && refs.has(String(node.name ?? "")));
        },
        isStateNode,
        getModelNodeById: (model, id) => model?.nodes?.find((node) => node.id === id) || null,
        isSubmodelNode,
        normalizeSubmodelPath: runtimeShared.normalizeSubmodelPath,
        normalizeReadDataPath: runtimeShared.normalizeReadDataPath,
        readDataFromWorkbook: readDataCore.readDataFromWorkbook,
        normalizeEdgeColor: runtimeShared.normalizeEdgeColor,
        normalizeEdgeInfluence: runtimeShared.normalizeEdgeInfluence,
        parseModelPropertyStoredValue: runtimeShared.parseModelPropertyStoredValue,
        serializeModelPropertyStoredValue: runtimeShared.serializeModelPropertyStoredValue,
        parseNodePropertyStoredValue: runtimeShared.parseNodePropertyStoredValue,
        serializeNodePropertyStoredValue: runtimeShared.serializeNodePropertyStoredValue,
        submodelBindingReferences: (node) => {
          const bindings = node?.inputBindings && typeof node.inputBindings === "object" ? node.inputBindings : {};
          return new Map(
            Object.entries(bindings).map(([inputName, expression]) => [
              String(inputName ?? "").trim(),
              collectExpressionIdentifierReferences(String(expression ?? "")),
            ]),
          );
        },
        applyRuntimeModelInputOverrides: (model, inputValueMap = new Map()) => {
          (model?.nodes || []).forEach((node) => {
            node.externalValueEnabled = false;
            node.externalValue = null;
          });
          inputValueMap.forEach((value, name) => {
            const node = nodeByName(model, name);
            if (!node) {
              return;
            }
            node.externalValueEnabled = true;
            node.externalValue = value;
            node.computedValue = value;
            node.computedError = "";
          });
        },
        getSubmodelTemplate: (modelPath) => {
          const normalized = runtimeShared.normalizeSubmodelPath(modelPath);
          return normalized ? submodelTemplates.get(normalized) || null : null;
        },
      });

      const runtimeLoader = runtimeLoaderApi.createRuntimeLoader({
        t: this.t.bind(this),
        normalizeReadDataPath: runtimeShared.normalizeReadDataPath,
        expressionUsesReadData: readDataCore.expressionUsesReadData,
        validateReadDataExpressionUsage: (expression, options = {}) => readDataCore.validateReadDataExpressionUsage(expression, {
          ...options,
          normalizeReadDataPath: runtimeShared.normalizeReadDataPath,
        }),
        extractReadDataPaths: (expression) => readDataCore.extractReadDataPaths(expression, runtimeShared.normalizeReadDataPath),
        parseXlsxWorkbook: readDataCore.parseXlsxWorkbook,
        normalizeSubmodelPath: runtimeShared.normalizeSubmodelPath,
        isSubmodelNode,
        getSubmodelTemplate: (modelPath) => {
          const normalized = runtimeShared.normalizeSubmodelPath(modelPath);
          return normalized ? submodelTemplates.get(normalized) || null : null;
        },
        getDirectoryHandleForModel: async (model) => this.createUrlDirectoryHandle(String(model?.__playerBaseUrl ?? rootUrl)),
      });

      const loadRecursive = async (url) => {
        const text = await fetch(url).then((response) => {
          if (!response.ok) {
            throw new Error(`Failed to load model: ${response.status}`);
          }
          return response.text();
        });
        const data = runtimeLoader.parseJsonText(text);
        const runtimeModel = runtimeCore.buildRuntimeModelFromData(data, {
          directoryPath: new URL(".", url).href,
        });
        runtimeModel.__playerBaseUrl = new URL(".", url).href;
        for (const node of data.nodes || []) {
          if (String(node?.type ?? "") !== "submodel") {
            continue;
          }
          const normalized = runtimeShared.normalizeSubmodelPath(node.modelPath);
          if (!normalized || submodelTemplates.has(normalized)) {
            continue;
          }
          const childUrl = new URL(String(node.modelPath), new URL(".", url)).href;
          const child = await loadRecursive(childUrl);
          submodelTemplates.set(normalized, child.runtimeModel);
        }
        return { data, runtimeModel };
      };

      const root = await loadRecursive(rootUrl);
      await runtimeLoader.prepareReadDataCachesForModelTree(root.runtimeModel);
      this._state.srcUrl = rootUrl;
      this._state.rawModel = {
        ...root.data,
        edges: (root.data.edges || []).map((edge) => ({
          ...edge,
          color: runtimeShared.normalizeEdgeColor(edge?.color),
          influence: runtimeShared.normalizeEdgeInfluence(edge?.influence),
        })),
        widgets: sanitizeWidgetList(root.data.widgets),
      };
      this._state.runtimeModel = root.runtimeModel;
      this._state.runtimeCore = runtimeCore;
      this._state.runtimeLoader = runtimeLoader;
      this._state.submodelTemplates = submodelTemplates;
      this._state.pendingViewport = root.data?.view
        ? {
          scrollLeft: Math.max(0, Number(root.data.view.scrollLeft) || 0),
          scrollTop: Math.max(0, Number(root.data.view.scrollTop) || 0),
        }
        : null;
      if (!this.hasAttribute("zoom")) {
        const savedZoom = Number(root.data?.view?.zoom);
        this._zoom = normalizeZoom(savedZoom, this._zoom);
      }
    }

    createUrlDirectoryHandle(baseUrl) {
      return {
        async getFileHandle(relativePath) {
          const absoluteUrl = new URL(String(relativePath), baseUrl).href;
          return {
            name: String(relativePath),
            async getFile() {
              return {
                async arrayBuffer() {
                  const response = await fetch(absoluteUrl);
                  if (!response.ok) {
                    throw new Error(`Failed to load ${relativePath}`);
                  }
                  return response.arrayBuffer();
                },
              };
            },
          };
        },
      };
    }

    scene2DImageAsset(path) {
      const normalizedPath = scene2dCore.normalizeImagePath?.(path) || "";
      if (!normalizedPath) return { status: "invalid", image: null };
      const baseUrl = String(this._state.srcUrl || document.baseURI);
      const url = new URL(normalizedPath, baseUrl).href;
      this._scene2DImageAssets ||= new Map();
      const existing = this._scene2DImageAssets.get(url);
      if (existing) return existing;
      const asset = { status: "loading", image: null };
      this._scene2DImageAssets.set(url, asset);
      const image = new Image();
      image.onload = () => {
        asset.status = "ready";
        asset.image = image;
        this.renderAll();
      };
      image.onerror = () => {
        asset.status = "error";
        this.renderAll();
      };
      image.src = url;
      return asset;
    }

    initializeRuntime() {
      const runtimeModel = this._state.runtimeModel;
      const inputValues = this._state.inputValues;
      const runtimeSession = global.STGraphXRuntimeSession.createRuntimeSession({
        core: this._state.runtimeCore,
        model: runtimeModel,
        rootExecution: runtimeModel.execution,
        isStateNode,
        beforeEvaluate: () => {
          this._state.runtimeCore && this._state.runtimeCore;
          (runtimeModel?.nodes || []).forEach((node) => {
            node.externalValueEnabled = false;
            node.externalValue = null;
          });
          inputValues.forEach((value, name) => {
            const node = nodeByName(runtimeModel, name);
            if (!node) {
              return;
            }
            node.externalValueEnabled = true;
            node.externalValue = value;
            node.computedValue = value;
            node.computedError = "";
          });
        },
        afterEvaluate: ({ timeValue }) => {
          if (!this._state.suppressWidgetHistory) {
            this.recordWidgetState(timeValue);
          }
          this.syncRuntimeToView({ updateUi: !this._timedState.batchingVisualRefresh });
        },
      });

      const watchDebuggerCore = global.STGraphXWatchDebuggerCore?.createWatchDebuggerCoreHelpers({
        t: this.t.bind(this),
        getGraph: () => runtimeModel,
        getNodeByName: (name) => nodeByName(runtimeModel, name),
        isStateNode,
        buildExecutionGlobals: (timeValue) => this._state.runtimeCore.buildExecutionGlobalsForModel(
          runtimeModel,
          runtimeModel.execution,
          timeValue,
        ),
        localFunctionsForSemantics: (model) => Array.isArray(model?.localFunctions) ? model.localFunctions : [],
        semantics: global.GraphSemantics || globalThis.GraphSemantics,
      });

      const runtimeController = global.STGraphXRuntimeController.createRuntimeController({
        session: runtimeSession,
        getExecution: () => runtimeModel.execution,
        timedState: this._timedState,
        t: this.t.bind(this),
        enforceStrictDefinitions: () => true,
        ensureBreakpointReady: () => true,
        prepareForExecution: async () => true,
        isExecutionEnded: (cfg) => {
          if (runtimeModel.execution.currentTime == null) {
            return false;
          }
          const nextTime = runtimeModel.execution.currentTime + cfg.dt;
          return !isTimeWithinBounds(nextTime, cfg.t0, cfg.dt, cfg.t1);
        },
        refreshRuntimeView: ({ force = false } = {}) => {
          this.renderAll({
            preserveInputWidgetId: force ? null : this._activeInputWidgetId,
          });
        },
        render: () => this.renderAll(),
        updateEditingLockUi: () => this.updateControlState(),
        setStatusKey: (key, vars) => this.setStatus(this.t(key, vars)),
        setStatus: (message, isError) => this.setStatus(message, isError),
        formatNumberValue: (value) => formatNumberValue(runtimeModel.execution, value),
        formatExecutionDuration: (ms) => formatDuration(runtimeModel.execution, ms),
        evalReasonText: (reason) => this.t(`error.evalReason.${reason || "runtime"}`),
        evaluateBreakpointConditionAtTime: (timeValue) => (
          watchDebuggerCore?.evaluateBreakpointConditionAtTime(timeValue) || { hit: false, invalid: false }
        ),
        openWatchDebugger: () => {},
        openSemanticBreakpointMessage: (message) => this.openSemanticBreakpointMessage(message),
        clearVisualHistory: () => this.clearWidgetHistory(),
        clearSimulationHistory: () => this.clearWidgetHistory(),
        onTimedExecutionStarted: ({ delay }) => {
          this.dispatchPlayerEvent("stgraphx-run-start", {
            mode: "timed",
            delay,
            time: this.currentDisplayTime(),
          });
        },
        onTimedExecutionStopped: ({ reason }) => {
          this.dispatchPlayerEvent("stgraphx-run-stop", {
            mode: "timed",
            reason,
            time: this.currentDisplayTime(),
          });
        },
        hasStrictExecutionBlock: () => false,
        buildEvaluationEnv: () => ({ rootExecution: runtimeModel.execution, stack: [] }),
      });

      this._state.runtimeSession = runtimeSession;
      this._state.runtimeController = runtimeController;
    }

    dispatchPlayerEvent(name, detail = {}) {
      this.dispatchEvent(new CustomEvent(name, {
        detail,
        bubbles: true,
        composed: true,
      }));
    }

    seedInputValues() {
      this._state.inputValues.clear();
      (this._state.rawModel?.widgets || []).forEach((widget) => {
        if (!widget?.source) {
          return;
        }
        if (widget.type === "slider" || widget.type === "select") {
          this._state.inputValues.set(widget.source, Number(widget.value));
        } else if (widget.type === "numeric") {
          this._state.inputValues.set(widget.source, normalizeNumericWidgetValue(widget.value, widget.inputRows, widget.inputCols));
        } else if (widget.type === "button") {
          this._state.inputValues.set(widget.source, widget.value ? 1 : 0);
        }
      });
    }

    clearWidgetHistory() {
      this._state.widgetState = new Map();
      (this._state.rawModel?.widgets || []).forEach((widget) => {
        if (widget.type === "table" && widget.showHistory) {
          this._state.widgetState.set(widget.id, { rows: [] });
        } else if (widget.type === "xychart") {
          this._state.widgetState.set(widget.id, {
            pairs: widget.xyPairs.map((pair) => ({
              ...pair,
              points: [],
              seriesData: [],
              instantSeriesData: [],
            })),
          });
        }
      });
    }

    recordWidgetState(timeValue) {
      const model = this._state.runtimeModel;
      const nodeMap = buildNodeMap(model);
      (this._state.rawModel?.widgets || []).forEach((widget) => {
        if (widget.type === "table") {
          const state = this._state.widgetState.get(widget.id) || { rows: [] };
          const row = {};
          widget.columns.forEach((name) => {
            if (name === "time") {
              row[name] = Number(timeValue);
              return;
            }
            const node = nodeMap.get(name);
            row[name] = node ? node.computedValue : null;
          });
          state.rows.push({ time: timeValue, values: row });
          this._state.widgetState.set(widget.id, state);
        } else if (widget.type === "xychart") {
          const state = this._state.widgetState.get(widget.id) || {
            pairs: widget.xyPairs.map((pair) => ({
              ...pair,
              points: [],
              seriesData: [],
              instantSeriesData: [],
            })),
          };
          state.pairs.forEach((pair) => {
            if (pair.sourceMode === "matrix") {
              const matrix = nodeMap.get(pair.matrixSource)?.computedValue;
              if (pair.showInstantProfile) {
                pair.instantSeriesData = buildChartMatrixInstantSeriesDefinitions(pair, matrix);
              } else {
                pair.instantSeriesData = [];
              }
              if (pair.showTimeSeries) {
                const seriesDefinitions = buildChartMatrixSeriesDefinitions(pair, matrix);
                seriesDefinitions.forEach((definition, index) => {
                  if (!pair.seriesData[index] || pair.seriesData[index].label !== definition.label) {
                    pair.seriesData[index] = { label: definition.label, points: [] };
                  }
                  appendChartSeriesPoint(pair.seriesData[index], definition.point);
                });
                if (pair.seriesData.length > seriesDefinitions.length) {
                  pair.seriesData = pair.seriesData.slice(0, seriesDefinitions.length);
                }
              } else {
                pair.seriesData = [];
              }
              return;
            }
            const xValue = pair.xSource === "time"
              ? Number(timeValue)
              : nodeMap.get(pair.xSource)?.computedValue;
            const yValue = pair.ySource === "time"
              ? Number(timeValue)
              : nodeMap.get(pair.ySource)?.computedValue;
            if (pair.showInstantProfile) {
              pair.instantSeriesData = buildChartPairInstantSeriesDefinitions(pair, xValue, yValue);
            } else {
              pair.instantSeriesData = [];
            }
            if (pair.showTimeSeries) {
              const seriesDefinitions = buildChartPairSeriesDefinitions(pair, xValue, yValue);
              seriesDefinitions.forEach((definition, index) => {
                if (!pair.seriesData[index] || pair.seriesData[index].label !== definition.label) {
                  pair.seriesData[index] = { label: definition.label, points: [] };
                }
                appendChartSeriesPoint(pair.seriesData[index], definition.point);
              });
              if (pair.seriesData.length > seriesDefinitions.length) {
                pair.seriesData = pair.seriesData.slice(0, seriesDefinitions.length);
              }
            } else {
              pair.seriesData = [];
            }
          });
          this._state.widgetState.set(widget.id, state);
        }
      });
    }

    syncRuntimeToView({ updateUi = true } = {}) {
      const rawNodes = this._state.rawModel?.nodes || [];
      const runtimeByName = buildNodeMap(this._state.runtimeModel);
      rawNodes.forEach((node) => {
        const runtimeNode = runtimeByName.get(String(node?.name ?? ""));
        node.__runtimeValue = runtimeNode?.computedValue;
        node.__runtimeError = runtimeNode?.computedError;
      });
      if (updateUi) {
        this.updateControlState();
      }
    }

    updateControlState() {
      const busy = Boolean(this._timedState.timedStepRunning);
      const hasController = Boolean(this._state.runtimeController);
      this.$run.disabled = !hasController || busy;
      this.$step.disabled = !hasController || busy || this._view.controls === "minimal" || this._view.controls === "none";
      this.$reset.disabled = !hasController || busy || this._view.controls === "none";
      this.$timed.disabled = !hasController || this._view.controls === "minimal" || this._view.controls === "none";
      this.$timed.textContent = this._timedState.timedRunHandle == null
        ? this.t("action.timedStart")
        : this.t("action.timedStop");
      this.applyViewOptions();
      this.syncParameterInputLocks();
    }

    isExecutionFrozen() {
      if (this._timedState.timedRunHandle != null || this._timedState.timedStepRunning) {
        return true;
      }
      const execution = this._state.runtimeModel?.execution;
      if (execution?.currentTime == null) {
        return false;
      }
      const t0 = Number(execution.t0);
      const dt = Number(execution.dt);
      const t1 = Number(execution.t1);
      if (!Number.isFinite(t0) || !Number.isFinite(dt) || !Number.isFinite(t1) || dt === 0) {
        return false;
      }
      return isTimeWithinBounds(Number(execution.currentTime) + dt, t0, dt, t1);
    }

    isParameterInputLocked(source) {
      const node = nodeByName(this._state.runtimeModel, source);
      return node?.shape === "diamond" && this.isExecutionFrozen();
    }

    syncParameterInputLocks() {
      (this.shadowRoot?.querySelectorAll?.("[data-stgraphx-input-source]") || []).forEach((control) => {
        control.disabled = this.isParameterInputLocked(control.dataset.stgraphxInputSource);
      });
    }

    setBusy(busy) {
      [this.$run, this.$step, this.$timed, this.$reset].forEach((button) => {
        if (button) {
          button.disabled = busy;
        }
      });
    }

    setStatus(message, isError = false) {
      this._state.statusMessage = String(message ?? "");
      this._state.statusIsError = Boolean(isError);
      this.applyStatus();
    }

    applyStatus() {
      if (!this.$status) {
        return;
      }
      const base = String(this._state.statusMessage ?? "");
      let text = base;
      const execution = this._state.runtimeModel?.execution;
      const time = this.currentDisplayTime();
      if (execution && time != null && Number.isFinite(Number(time)) && !this._state.statusIsError) {
        const timeLabel = this.t("menu.time", { time: formatNumberValue(execution, time) });
        text = base ? `${base} · ${timeLabel}` : timeLabel;
      }
      this.$status.textContent = text;
      this.$status.classList.toggle("error", this._state.statusIsError);
    }

    applyViewOptions() {
      if (!this.$run) {
        return;
      }
      const controls = this._view.controls;
      this.$run.style.display = controls === "none" ? "none" : "";
      this.$step.style.display = controls === "full" ? "" : "none";
      this.$timed.style.display = controls === "full" ? "" : "none";
      this.$reset.style.display = controls === "none" ? "none" : "";
      if (this.$svg) {
        this.$svg.style.display = this._view.showGraph ? "" : "none";
      }
      if (this.$widgets) {
        this.$widgets.style.display = this._view.showWidgets ? "" : "none";
      }
      if (this.$canvasTextLayer) {
        this.$canvasTextLayer.style.display = this._view.showWidgets ? "" : "none";
      }
    }

    async run() {
      if (!this._state.runtimeController) {
        return;
      }
      this.dispatchPlayerEvent("stgraphx-run-start", { mode: "full" });
      try {
        await this._state.runtimeController.executeAll();
        this.dispatchPlayerEvent("stgraphx-run-stop", {
          mode: "full",
          time: this.currentDisplayTime(),
        });
      } catch (err) {
        this.dispatchPlayerEvent("stgraphx-error", {
          phase: "run",
          message: err?.message || "run failed",
        });
        throw err;
      }
    }

    async runUntil(targetTime) {
      const numericTarget = Number(targetTime);
      if (!Number.isFinite(numericTarget)) {
        throw new Error("runUntil requires a finite target time");
      }
      const execution = this._state.runtimeModel?.execution;
      if (!execution) {
        throw new Error("Runtime is not initialized");
      }
      const dt = Number(execution.dt);
      const t0 = Number(execution.t0);
      const t1 = Number(execution.t1);
      const epsilon = Math.max(1e-12, Math.abs(dt) * 1e-9);
      if ((dt > 0 && (numericTarget < t0 - epsilon || numericTarget > t1 + epsilon))
        || (dt < 0 && (numericTarget > t0 + epsilon || numericTarget < t1 - epsilon))) {
        throw new Error("Target time is outside the model time bounds");
      }
      while (true) {
        const current = this.currentDisplayTime();
        if (current != null) {
          if ((dt > 0 && current >= numericTarget - epsilon) || (dt < 0 && current <= numericTarget + epsilon)) {
            break;
          }
        }
        const next = current == null ? t0 : current + dt;
        if ((dt > 0 && next > numericTarget + epsilon) || (dt < 0 && next < numericTarget - epsilon)) {
          break;
        }
        await this.step();
      }
      return this.getOutputs();
    }

    async step() {
      if (!this._state.runtimeController) {
        return;
      }
      this.dispatchPlayerEvent("stgraphx-run-start", { mode: "step" });
      try {
        await this._state.runtimeController.runManualStep();
        this.dispatchPlayerEvent("stgraphx-run-stop", {
          mode: "step",
          time: this.currentDisplayTime(),
        });
      } catch (err) {
        this.dispatchPlayerEvent("stgraphx-error", {
          phase: "step",
          message: err?.message || "step failed",
        });
        throw err;
      }
    }

    async reset() {
      if (!this._state.runtimeController) {
        return;
      }
      await this._state.runtimeController.resetExecution();
      await this.refreshPreview();
      this.dispatchPlayerEvent("stgraphx-run-stop", {
        mode: "reset",
        time: this.currentDisplayTime(),
      });
    }

    async toggleTimed() {
      if (!this._state.runtimeController) {
        return;
      }
      try {
        await this._state.runtimeController.toggleTimedExecution();
      } catch (err) {
        this.dispatchPlayerEvent("stgraphx-error", {
          phase: "timed",
          message: err?.message || "timed run failed",
        });
        throw err;
      }
    }

    async setZoom(value) {
      this._zoom = normalizeZoom(value, this._zoom);
      this.renderAll();
    }

    async evaluate() {
      await this.refreshPreview({ resetHistory: false });
      this.renderAll();
      return this.getOutputs();
    }

    async setValue(name, value, options = {}) {
      const node = nodeByName(this._state.runtimeModel, name);
      if (!node) {
        throw new Error(`Unknown node: ${name}`);
      }
      if (!isExternallySettableNode(node)) {
        throw new Error(`Node is not externally settable: ${name}`);
      }
      this._state.inputValues.set(String(name), value);
      if (options.evaluate) {
        await this.evaluate();
      } else {
        this.renderAll();
      }
      return this;
    }

    async setValues(values = {}, options = {}) {
      Object.entries(values || {}).forEach(([name, value]) => {
        const node = nodeByName(this._state.runtimeModel, name);
        if (!node) {
          throw new Error(`Unknown node: ${name}`);
        }
        if (!isExternallySettableNode(node)) {
          throw new Error(`Node is not externally settable: ${name}`);
        }
        this._state.inputValues.set(String(name), value);
      });
      if (options.evaluate) {
        await this.evaluate();
      } else {
        this.renderAll();
      }
      return this;
    }

    getValue(name) {
      const node = nodeByName(this._state.runtimeModel, name);
      if (!node) {
        throw new Error(`Unknown node: ${name}`);
      }
      return node.computedValue;
    }

    getValues(names = []) {
      const result = {};
      names.forEach((name) => {
        result[name] = this.getValue(name);
      });
      return result;
    }

    getOutputs() {
      const result = {};
      (this._state.runtimeModel?.nodes || []).forEach((node) => {
        if (!node?.output) {
          return;
        }
        result[node.name] = this.getValue(node.name);
      });
      return result;
    }

    getTime() {
      return this.currentDisplayTime();
    }

    currentDisplayTime() {
      const execution = this._state.runtimeModel?.execution;
      if (!execution) {
        return null;
      }
      return execution.currentTime == null ? Number(execution.t0) : Number(execution.currentTime);
    }

    visibleGraphNodeIds() {
      const model = this._state.rawModel;
      const nodes = Array.isArray(model?.nodes) ? model.nodes : [];
      const validNodeIds = new Set(nodes.map((node) => node.id));
      const memberships = new Map();
      (Array.isArray(model?.presentationGroups) ? model.presentationGroups : []).forEach((group) => {
        (Array.isArray(group?.nodeIds) ? group.nodeIds : []).forEach((nodeId) => {
          if (!validNodeIds.has(nodeId)) {
            return;
          }
          const items = memberships.get(nodeId) || [];
          items.push(group);
          memberships.set(nodeId, items);
        });
      });
      return new Set(nodes.filter((node) => {
        const groups = memberships.get(node.id);
        return !groups || groups.some((group) => group.visible !== false);
      }).map((node) => node.id));
    }

    presentationGroupBounds(group, visibleNodeIds) {
      const nodes = (group?.nodeIds || [])
        .filter((nodeId) => visibleNodeIds.has(nodeId))
        .map((nodeId) => this._state.rawModel?.nodes?.find((node) => node.id === nodeId))
        .filter(Boolean);
      if (!nodes.length) {
        return null;
      }
      const padding = 22;
      const minX = Math.min(...nodes.map((node) => node.x - node.width / 2)) - padding;
      const minY = Math.min(...nodes.map((node) => node.y - node.height / 2)) - padding;
      const maxX = Math.max(...nodes.map((node) => node.x + node.width / 2)) + padding;
      const maxY = Math.max(...nodes.map((node) => node.y + node.height / 2)) + padding;
      return { minX, minY, width: maxX - minX, height: maxY - minY };
    }

    dashboard() {
      const dashboard = this._state.rawModel?.dashboard;
      return dashboard && Array.isArray(dashboard.pages) && dashboard.pages.length ? dashboard : null;
    }

    isDashboardItemVisible(item) {
      const pageId = Number(item?.dashboardPageId);
      if (!Number.isInteger(pageId) || pageId < 1) return true;
      const dashboard = this.dashboard();
      return Boolean(dashboard && dashboard.visible !== false && Number(dashboard.activePageId) === pageId);
    }

    dashboardItemPosition(item) {
      const pageId = Number(item?.dashboardPageId);
      if (!Number.isInteger(pageId) || pageId < 1) {
        return { x: Number(item?.x) || 0, y: Number(item?.y) || 0 };
      }
      const dashboard = this.dashboard();
      return {
        x: (Number(dashboard?.x) || 0) + 16 + (Number(item?.x) || 0),
        y: (Number(dashboard?.y) || 0) + 76 + (Number(item?.y) || 0),
      };
    }

    graphBounds() {
      const model = this._state.rawModel;
      const visibleNodeIds = this.visibleGraphNodeIds();
      let minX = 0;
      let minY = 0;
      let maxX = 800;
      let maxY = 600;
      (model?.nodes || []).filter((node) => visibleNodeIds.has(node.id)).forEach((node) => {
        const w = Number(node?.width) || 120;
        const h = Number(node?.height) || 70;
        const x = Number(node?.x) || 0;
        const y = Number(node?.y) || 0;
        minX = Math.min(minX, x - w / 2 - 40);
        minY = Math.min(minY, y - h / 2 - 40);
        maxX = Math.max(maxX, x + w / 2 + 40);
        const formulaHeight = this._view.showGraph && this._view.showFormulas
          ? nodeFormulaLines(node).length * 13
          : 0;
        maxY = Math.max(maxY, y + h / 2 + 40 + formulaHeight);
      });
      (model?.widgets || []).forEach((widget) => {
        if (!this.isDashboardItemVisible(widget)) return;
        const position = this.dashboardItemPosition(widget);
        minX = Math.min(minX, position.x - 20);
        minY = Math.min(minY, position.y - 20);
        maxX = Math.max(maxX, position.x + widget.width + 20);
        maxY = Math.max(maxY, position.y + widget.height + 20);
      });
      (model?.textItems || []).forEach((item) => {
        if (!this.isDashboardItemVisible(item)) return;
        const position = this.dashboardItemPosition(item);
        minX = Math.min(minX, position.x - 20);
        minY = Math.min(minY, position.y - 20);
        maxX = Math.max(maxX, position.x + (Number(item.width) || 220) + 20);
        maxY = Math.max(maxY, position.y + (Number(item.height) || 120) + 20);
      });
      const dashboard = this.dashboard();
      if (dashboard && dashboard.visible !== false) {
        minX = Math.min(minX, Number(dashboard.x) || 0);
        minY = Math.min(minY, Number(dashboard.y) || 0);
        maxX = Math.max(maxX, (Number(dashboard.x) || 0) + (Number(dashboard.width) || 760));
        maxY = Math.max(maxY, (Number(dashboard.y) || 0) + (Number(dashboard.height) || 520));
      }
      return { minX, minY, width: maxX - minX, height: maxY - minY };
    }

    renderAll({ preserveInputWidgetId = null } = {}) {
      if (!this.$svg || !this._state.rawModel) {
        return;
      }
      this.refreshStaticTexts();
      this.refreshModelNotes();
      this.applyStatus();
      this.renderGraph();
      this.renderWidgets({ preserveInputWidgetId });
      this.updateControlState();
      this.applyPendingViewport();
    }

    async refreshPreview(options = {}) {
      const { resetHistory = false } = options;
      const runtimeModel = this._state.runtimeModel;
      const runtimeSession = this._state.runtimeSession;
      if (!runtimeModel || !runtimeSession) {
        return;
      }
      const execution = runtimeModel.execution;
      const previewTime = execution.currentTime == null ? Number(execution.t0) : Number(execution.currentTime);
      if (!Number.isFinite(previewTime)) {
        return;
      }
      const originalTime = execution.currentTime;
      if (resetHistory) {
        this.clearWidgetHistory();
      }
      this._state.suppressWidgetHistory = true;
      try {
        if (originalTime == null) {
          runtimeSession.clearSubmodelState();
          runtimeSession.initializeAt(previewTime);
        }
        runtimeSession.evaluateAtTime(previewTime, {
          rootExecution: execution,
          stack: [],
        });
      } finally {
        execution.currentTime = originalTime;
        this._state.suppressWidgetHistory = false;
      }
      this.syncRuntimeToView();
    }

    queuePreviewRefresh(phase = "input") {
      if (this._timedState.timedRunHandle != null) {
        // The next timed step reads inputValues. A preview would overwrite the
        // active runtime state and can interrupt a native range drag.
        return;
      }
      void this.refreshPreview()
        .then(() => this.renderAll())
        .catch((err) => {
          const message = err?.message || this.t("error.evalReason.runtime");
          this.setStatus(message, true);
          this.dispatchPlayerEvent("stgraphx-error", { phase, message });
        });
    }

    applyPendingViewport() {
      const viewport = this._state.pendingViewport;
      if (!viewport || !this.$canvas) {
        return;
      }
      this._state.pendingViewport = null;
      requestAnimationFrame(() => {
        if (!this.$canvas) {
          return;
        }
        this.$canvas.scrollLeft = viewport.scrollLeft;
        this.$canvas.scrollTop = viewport.scrollTop;
      });
    }

    renderGraph() {
      const model = this._state.rawModel;
      const submodelTemplates = this._state.submodelTemplates;
      (model?.nodes || []).forEach((node) => {
        if (node?.type !== "submodel") {
          return;
        }
        const path = String(node.modelPath ?? "").trim();
        node.__isAlgebraicSubmodel = isAlgebraicSubmodelTemplate(
          submodelTemplates?.get(path),
          submodelTemplates,
        );
      });
      const visibleNodeIds = this.visibleGraphNodeIds();
      const bounds = this.graphBounds();
      const zoom = this._zoom;
      const runtimeNodes = new Map((this._state.runtimeModel?.nodes || []).map((node) => [node.id, node]));
      const showRuntimeValues = model.view?.showNodeValues === true
        && this._state.runtimeModel?.execution?.currentTime != null;
      this.$canvasContent.style.width = `${bounds.width * zoom}px`;
      this.$canvasContent.style.height = `${bounds.height * zoom}px`;
      this.$svg.setAttribute("viewBox", `${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}`);
      this.$svg.setAttribute("width", String(bounds.width * zoom));
      this.$svg.setAttribute("height", String(bounds.height * zoom));
      this.$svg.innerHTML = "";
      this.$canvasTextLayer?.replaceChildren();

      const defs = document.createElementNS(SVG_NS, "defs");
      const createArrowMarker = (id, color) => {
        const marker = document.createElementNS(SVG_NS, "marker");
        marker.setAttribute("id", id);
        marker.setAttribute("viewBox", "0 0 10 10");
        marker.setAttribute("refX", "9");
        marker.setAttribute("refY", "5");
        marker.setAttribute("markerWidth", "8");
        marker.setAttribute("markerHeight", "8");
        marker.setAttribute("orient", "auto-start-reverse");
        const arrowPath = document.createElementNS(SVG_NS, "path");
        arrowPath.setAttribute("d", "M 0 0 L 10 5 L 0 10 z");
        arrowPath.setAttribute("fill", color);
        marker.appendChild(arrowPath);
        defs.appendChild(marker);
      };
      createArrowMarker("player-arrow", "#3b4e61");
      const edgeArrowMarkerId = (color) => {
        const normalized = /^#[0-9a-fA-F]{6}$/.test(String(color ?? "")) ? String(color) : "";
        if (!normalized) {
          return "player-arrow";
        }
        const id = `player-arrow-color-${normalized.slice(1).toLowerCase()}`;
        if (!defs.querySelector(`#${id}`)) {
          createArrowMarker(id, normalized);
        }
        return id;
      };
      this.$svg.appendChild(defs);
      const dashboardLayer = document.createElementNS(SVG_NS, "g");

      (model.presentationGroups || []).forEach((group) => {
        if (group?.visible === false || group?.showFrame === false) {
          return;
        }
        const groupBounds = this.presentationGroupBounds(group, visibleNodeIds);
        if (!groupBounds) {
          return;
        }
        const frame = document.createElementNS(SVG_NS, "rect");
        frame.setAttribute("class", "presentation-group-frame");
        frame.setAttribute("x", groupBounds.minX);
        frame.setAttribute("y", groupBounds.minY);
        frame.setAttribute("width", groupBounds.width);
        frame.setAttribute("height", groupBounds.height);
        frame.setAttribute("rx", "12");
        this.$svg.appendChild(frame);
        const label = document.createElementNS(SVG_NS, "text");
        label.setAttribute("class", "presentation-group-label");
        label.setAttribute("x", groupBounds.minX + 10);
        label.setAttribute("y", groupBounds.minY + 16);
        label.textContent = String(group?.name || "");
        this.$svg.appendChild(label);
      });

      const dashboard = this.dashboard();
      if (dashboard && dashboard.visible !== false) {
        const x = Number(dashboard.x) || 0;
        const y = Number(dashboard.y) || 0;
        const frame = document.createElementNS(SVG_NS, "rect");
        frame.setAttribute("class", "dashboard-frame");
        frame.setAttribute("x", x);
        frame.setAttribute("y", y);
        frame.setAttribute("width", String(Number(dashboard.width) || 760));
        frame.setAttribute("height", String(Number(dashboard.height) || 520));
        frame.setAttribute("rx", "12");
        dashboardLayer.appendChild(frame);
        const header = document.createElementNS(SVG_NS, "rect");
        header.setAttribute("class", "dashboard-header");
        header.setAttribute("x", x + 1);
        header.setAttribute("y", y + 1);
        header.setAttribute("width", String(Math.max(0, (Number(dashboard.width) || 760) - 2)));
        header.setAttribute("height", "32");
        header.setAttribute("rx", "11");
        dashboardLayer.appendChild(header);
        const title = document.createElementNS(SVG_NS, "text");
        title.setAttribute("class", "dashboard-title");
        title.setAttribute("x", x + 16);
        title.setAttribute("y", y + 24);
        title.textContent = this.t("dashboard.canvasTitle");
        dashboardLayer.appendChild(title);
        const tabsBar = document.createElementNS(SVG_NS, "rect");
        tabsBar.setAttribute("class", "dashboard-tabs-bar");
        tabsBar.setAttribute("x", x + 1);
        tabsBar.setAttribute("y", y + 33);
        tabsBar.setAttribute("width", String(Math.max(0, (Number(dashboard.width) || 760) - 2)));
        tabsBar.setAttribute("height", "33");
        dashboardLayer.appendChild(tabsBar);
        let tabX = x + 14;
        dashboard.pages.forEach((page) => {
          const label = String(page?.title || this.t("dashboard.defaultPage"));
          const tabWidth = Math.max(88, Math.min(190, 24 + label.length * 7));
          const tab = document.createElementNS(SVG_NS, "rect");
          tab.setAttribute("class", `dashboard-tab${Number(page.id) === Number(dashboard.activePageId) ? " active" : ""}`);
          tab.setAttribute("x", tabX);
          tab.setAttribute("y", y + 37);
          tab.setAttribute("width", tabWidth);
          tab.setAttribute("height", "25");
          tab.setAttribute("rx", "6");
          tab.addEventListener("click", () => {
            dashboard.activePageId = page.id;
            this.renderAll();
          });
          dashboardLayer.appendChild(tab);
          const tabText = document.createElementNS(SVG_NS, "text");
          tabText.setAttribute("class", "dashboard-tab-label");
          tabText.setAttribute("x", tabX + 10);
          tabText.setAttribute("y", y + 54);
          tabText.textContent = label;
          dashboardLayer.appendChild(tabText);
          tabX += tabWidth + 6;
        });
      }

      (model.edges || []).forEach((edge) => {
        const from = (model.nodes || []).find((node) => node.id === edge.from);
        const to = (model.nodes || []).find((node) => node.id === edge.to);
        if (!from || !to || !visibleNodeIds.has(from.id) || !visibleNodeIds.has(to.id)) {
          return;
        }
        const controlPoints = Array.isArray(edge.controlPoints) ? edge.controlPoints : [];
        const firstTarget = controlPoints[0] || to;
        const lastTarget = controlPoints[controlPoints.length - 1] || from;
        const points = [
          nodeBoundaryPoint(from, firstTarget.x, firstTarget.y),
          ...controlPoints,
          nodeBoundaryPoint(to, lastTarget.x, lastTarget.y),
        ];
        const path = document.createElementNS(SVG_NS, "path");
        path.setAttribute("d", buildSplinePath(points));
        path.setAttribute("class", "edge");
        const edgeColor = /^#[0-9a-fA-F]{6}$/.test(String(edge.color ?? "")) ? String(edge.color) : "";
        if (edgeColor) {
          path.style.setProperty("--edge-stroke", edgeColor);
        }
        path.setAttribute("marker-end", `url(#${edgeArrowMarkerId(edgeColor)})`);
        this.$svg.appendChild(path);
        const influenceSymbol = edgeInfluenceSymbol(edge.influence);
        if (influenceSymbol) {
          const position = edgeInfluenceLabelPosition(points);
          if (position) {
            const label = document.createElementNS(SVG_NS, "text");
            label.setAttribute("class", "edge-influence-label");
            if (edgeColor) {
              label.style.setProperty("--edge-stroke", edgeColor);
            }
            label.setAttribute("x", position.x);
            label.setAttribute("y", position.y);
            if (String(edge.influence ?? "").trim().toLowerCase() === "negative") {
              label.setAttribute("textLength", "24");
              label.setAttribute("lengthAdjust", "spacingAndGlyphs");
            }
            label.textContent = influenceSymbol;
            this.$svg.appendChild(label);
          }
        }
      });

      (model.nodes || []).filter((node) => visibleNodeIds.has(node.id)).forEach((node) => {
        const g = document.createElementNS(SVG_NS, "g");
        g.dataset.playerNodeId = String(node.id);
        const submodelIcon = node.type === "submodel" ? normalizeSubmodelIcon(node.submodelIcon) : null;
        const algebraicSubmodel = isAlgebraicSubmodelNode(node);
        g.setAttribute("class", `node ${node.type || "state"}${node.__runtimeError ? " error" : ""}${node.output ? " output" : ""}${submodelIcon ? " submodel-icon-node" : ""}${algebraicSubmodel ? " algebraic-submodel" : ""}`);
        const tooltipText = nodeTooltipText(node, runtimeNodes.get(node.id), this._state.runtimeModel?.execution, this.t.bind(this));
        if (tooltipText) {
          const title = document.createElementNS(SVG_NS, "title");
          title.textContent = tooltipText;
          g.appendChild(title);
          g.setAttribute("aria-label", tooltipText);
        }
        if (typeof node.fillColor === "string" && node.fillColor.trim()) {
          g.style.setProperty("--node-fill", node.fillColor);
        }
        if (typeof node.strokeColor === "string" && node.strokeColor.trim()) {
          g.style.setProperty("--node-stroke", node.strokeColor);
        }
        let shape;
        if (node.type === "algebraic" || node.type === "draft" || algebraicSubmodel) {
          shape = document.createElementNS(SVG_NS, "ellipse");
          shape.setAttribute("cx", node.x);
          shape.setAttribute("cy", node.y);
          shape.setAttribute("rx", (node.width || 120) / 2);
          shape.setAttribute("ry", (node.height || 70) / 2);
        } else if (node.type === "parameter") {
          shape = document.createElementNS(SVG_NS, "polygon");
          const hw = (node.width || 120) / 2;
          const hh = (node.height || 70) / 2;
          shape.setAttribute("points", `${node.x},${node.y - hh} ${node.x + hw},${node.y} ${node.x},${node.y + hh} ${node.x - hw},${node.y}`);
        } else {
          shape = document.createElementNS(SVG_NS, "rect");
          shape.setAttribute("x", String(node.x - (node.width || 120) / 2));
          shape.setAttribute("y", String(node.y - (node.height || 70) / 2));
          shape.setAttribute("width", String(node.width || 120));
          shape.setAttribute("height", String(node.height || 70));
          shape.setAttribute("rx", node.type === "submodel" ? "4" : "8");
        }
        shape.setAttribute("class", "node-shape");
        if (node.type === "draft") {
          shape.setAttribute("fill", "transparent");
          shape.setAttribute("stroke", "transparent");
        }
        const label = document.createElementNS(SVG_NS, "text");
        label.setAttribute("class", "node-label");
        if (node.type === "draft") {
          label.setAttribute("fill", "#71808c");
          label.setAttribute("font-style", "italic");
        }
        label.setAttribute("x", node.x);
        label.setAttribute("y", submodelIcon
          ? node.y + (node.height || 70) / 2 + 14
          : (showRuntimeValues ? node.y - 8 : node.y));
        label.textContent = node.name;
        g.appendChild(shape);
        if (algebraicSubmodel) {
          const innerShape = document.createElementNS(SVG_NS, "ellipse");
          innerShape.setAttribute("class", "node-shape-inner");
          innerShape.setAttribute("cx", node.x);
          innerShape.setAttribute("cy", node.y);
          innerShape.setAttribute("rx", Math.max(4, (node.width || 120) / 2 - 6));
          innerShape.setAttribute("ry", Math.max(4, (node.height || 70) / 2 - 6));
          g.appendChild(innerShape);
        }
        if (submodelIcon?.type === "library") {
          const icon = document.createElementNS(SVG_NS, "text");
          icon.setAttribute("class", "node-submodel-icon-glyph");
          icon.setAttribute("x", node.x);
          icon.setAttribute("y", node.y);
          icon.textContent = SUBMODEL_LIBRARY_ICONS[submodelIcon.value];
          g.appendChild(icon);
        } else if (submodelIcon?.type === "image") {
          const iconSize = Math.max(20, Math.min((node.width || 120) - 18, (node.height || 70) - 18));
          const icon = document.createElementNS(SVG_NS, "image");
          icon.setAttribute("class", "node-submodel-icon-image");
          icon.setAttribute("x", String(node.x - iconSize / 2));
          icon.setAttribute("y", String(node.y - iconSize / 2));
          icon.setAttribute("width", String(iconSize));
          icon.setAttribute("height", String(iconSize));
          icon.setAttribute("preserveAspectRatio", "xMidYMid meet");
          icon.setAttribute("href", submodelIcon.value);
          g.appendChild(icon);
        }
        g.appendChild(label);
        if (showRuntimeValues) {
          const runtimeValue = summarizeNodeRuntimeValue(runtimeNodes.get(node.id), this._state.runtimeModel.execution, this.t.bind(this));
          const valueLabel = document.createElementNS(SVG_NS, "text");
          valueLabel.setAttribute("class", `node-runtime-value${runtimeValue.error ? " node-runtime-value-error" : ""}`);
          valueLabel.setAttribute("x", node.x);
          valueLabel.setAttribute("y", submodelIcon ? node.y + (node.height || 70) / 2 + 29 : node.y + 11);
          valueLabel.textContent = runtimeValue.text;
          g.appendChild(valueLabel);
        }
        if (this._view.showFormulas) {
          const formulaLines = nodeFormulaLines(node);
          const formulaStartY = node.y + (node.height || 70) / 2 + 16;
          formulaLines.forEach((formula, index) => {
            const formulaLabel = document.createElementNS(SVG_NS, "text");
            formulaLabel.setAttribute("class", "node-formula");
            formulaLabel.setAttribute("x", node.x);
            formulaLabel.setAttribute("y", formulaStartY + index * 13);
            formulaLabel.textContent = abbreviatedFormulaText(formula.text);
            const title = document.createElementNS(SVG_NS, "title");
            title.textContent = formula.fullText;
            formulaLabel.appendChild(title);
            g.appendChild(formulaLabel);
          });
        }
        this.$svg.appendChild(g);
      });

      if (dashboardLayer.childNodes.length) {
        this.$svg.appendChild(dashboardLayer);
      }

      (model.textItems || []).forEach((item) => {
        if (!this.isDashboardItemVisible(item)) return;
        const position = this.dashboardItemPosition(item);
        const g = document.createElementNS(SVG_NS, "g");
        g.setAttribute("transform", `translate(${position.x}, ${position.y})`);
        const frame = document.createElementNS(SVG_NS, "rect");
        frame.setAttribute("class", "canvas-text-frame");
        frame.setAttribute("x", "0");
        frame.setAttribute("y", "0");
        frame.setAttribute("width", String(Number(item.width) || 220));
        frame.setAttribute("height", String(Number(item.height) || 120));
        frame.setAttribute("rx", "6");
        frame.setAttribute("ry", "6");
        let foreignObject = null;
        if (!usesSafariCanvasTextOverlay()) {
          foreignObject = document.createElementNS(SVG_NS, "foreignObject");
          foreignObject.setAttribute("x", "0");
          foreignObject.setAttribute("y", "0");
          foreignObject.setAttribute("width", String(Number(item.width) || 220));
          foreignObject.setAttribute("height", String(Number(item.height) || 120));
          foreignObject.setAttribute("class", "canvas-text-fo");
          const div = document.createElement("div");
          div.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
          div.className = "canvas-text-content";
          div.innerHTML = canvasTextDisplayHtml(item, this._model, this.t.bind(this));
          foreignObject.appendChild(div);
        }
        g.appendChild(frame);
        if (foreignObject) g.appendChild(foreignObject);
        this.$svg.appendChild(g);
      });

      if (usesSafariCanvasTextOverlay() && this.$canvasTextLayer) {
        (model.textItems || []).forEach((item) => {
          if (!this.isDashboardItemVisible(item)) return;
          const position = this.dashboardItemPosition(item);
          const root = document.createElement("div");
          root.className = "canvas-text-html-overlay";
          root.style.left = `${(position.x - bounds.minX) * zoom}px`;
          root.style.top = `${(position.y - bounds.minY) * zoom}px`;
          root.style.width = `${(Number(item.width) || 220) * zoom}px`;
          root.style.height = `${(Number(item.height) || 120) * zoom}px`;
          root.style.setProperty("--canvas-text-scale", String(zoom));
          const div = document.createElement("div");
          div.className = "canvas-text-content";
          div.innerHTML = canvasTextDisplayHtml(item, this._model, this.t.bind(this));
          root.appendChild(div);
          this.$canvasTextLayer.appendChild(root);
        });
      }
    }

    renderWidgets({ preserveInputWidgetId = null } = {}) {
      const model = this._state.rawModel;
      const bounds = this.graphBounds();
      const zoom = this._zoom;
      const existingRoots = new Map(
        [...this.$widgets.children].map((root) => [String(root.dataset.playerWidgetId ?? ""), root]),
      );
      const fragment = document.createDocumentFragment();
      (model.widgets || []).forEach((widget) => {
        if (!this.isDashboardItemVisible(widget)) return;
        const widgetId = String(widget.id);
        const existingRoot = existingRoots.get(widgetId);
        if (preserveInputWidgetId != null && String(preserveInputWidgetId) === widgetId && existingRoot) {
          fragment.appendChild(existingRoot);
          return;
        }
        const position = this.dashboardItemPosition(widget);
        const root = document.createElement("div");
        root.className = "widget";
        root.dataset.playerWidgetId = widgetId;
        root.classList.toggle("title-bar-hidden", widget.showTitleBar === false);
        root.style.setProperty("--widget-scale", String(zoom));
        root.style.setProperty("--widget-font-size", `${widget.fontSize}px`);
        root.style.left = `${(position.x - bounds.minX) * zoom}px`;
        root.style.top = `${(position.y - bounds.minY) * zoom}px`;
        root.style.width = `${widget.width * zoom}px`;
        root.style.height = `${widget.height * zoom}px`;
        const inputDescription = inputWidgetNodeDescription(model, widget);
        if (inputDescription) {
          root.title = inputDescription;
        }
        const header = document.createElement("div");
        header.className = "widget-header";
        header.textContent = widgetTitle(widget, this.t.bind(this));
        header.title = inputDescription || header.textContent;
        const body = document.createElement("div");
        body.className = "widget-body";
        this.renderWidgetBody(body, widget);
        if (widget.showTitleBar !== false) {
          root.appendChild(header);
        }
        root.appendChild(body);
        fragment.appendChild(root);
      });
      this.$widgets.replaceChildren(fragment);
    }

    renderWidgetBody(body, widget) {
      const model = this._state.runtimeModel;
      const execution = model.execution;
      const nodeMap = buildNodeMap(model);
      const widgetState = this._state.widgetState.get(widget.id) || null;
      if (widget.type === "text") {
        const node = nodeMap.get(widget.source);
        const wrap = document.createElement("div");
        wrap.className = "text-widget-wrap";
        const content = document.createElement("div");
        content.className = "text-widget-display";
        if (!node) {
          content.textContent = this.t("widget.noneOption");
        } else if (node.computedError) {
          content.textContent = this.t(`error.evalReason.${node.computedError || "runtime"}`);
        } else {
          const mapped = textWidgetMappedLabel(widget, node.computedValue);
          content.textContent = mapped || formatValue(execution, node.computedValue);
        }
        wrap.appendChild(content);
        body.appendChild(wrap);
        return;
      }
      if (widget.type === "led") {
        const node = nodeMap.get(widget.source);
        const wrap = document.createElement("div");
        wrap.className = "led-wrap";
        const stack = document.createElement("div");
        stack.className = "led-stack";
        const led = document.createElement("div");
        led.className = "led";
        const label = document.createElement("div");
        label.className = "led-label";
        const text = document.createElement("div");
        text.className = "led-message";
        let overlayText = "";
        let messageText = "";
        if (!node) {
          led.classList.add("invalid");
          messageText = this.t("widget.noneOption");
        } else if (node.computedError) {
          led.classList.add("invalid");
          messageText = this.t(`error.evalReason.${node.computedError || "runtime"}`);
        } else if (node.computedValue != null) {
          const coerced = coerceLedState(node.computedValue);
          if (coerced.ok) {
            led.classList.toggle("on", coerced.value);
            led.classList.toggle("off", !coerced.value);
            if (coerced.value) {
              applyLedOnColor(led, widget.onColor);
            }
            overlayText = widgetBinaryStateLabel(widget, coerced.value, this.t.bind(this));
          } else {
            led.classList.add("invalid");
            messageText = this.t("widget.ledInvalid");
          }
        }
        label.textContent = overlayText;
        label.hidden = !overlayText;
        text.textContent = messageText;
        text.hidden = !messageText;
        stack.appendChild(led);
        stack.appendChild(label);
        wrap.appendChild(stack);
        wrap.appendChild(text);
        body.appendChild(wrap);
        return;
      }
      if (widget.type === "matrix") {
        const node = nodeMap.get(widget.source);
        if (!node || !widget.source) {
          body.innerHTML = `<div class="empty">${this.t("widget.matrixEmpty")}</div>`;
          return;
        }
        if (node.computedError) {
          if (Array.isArray(widget.lastMatrixValue)) {
            const fallbackMatrix = widget.lastMatrixValue;
            const fallbackGrid = document.createElement("div");
            fallbackGrid.className = "empty";
            fallbackGrid.textContent = this.t("text.valueError", { reason: this.t(`error.evalReason.${node.computedError || "runtime"}`) });
            body.appendChild(fallbackGrid);
          } else {
            body.innerHTML = `<div class="empty">${this.t("text.valueError", { reason: this.t(`error.evalReason.${node.computedError || "runtime"}`) })}</div>`;
          }
          return;
        }
        const matrix = coerceMatrixValue(node?.computedValue);
        if (!matrix.length) {
          body.innerHTML = `<div class="empty">—</div>`;
          return;
        }
        widget.lastMatrixValue = matrix;
        const canvas = document.createElement("canvas");
        canvas.style.display = "block";
        canvas.style.imageRendering = "pixelated";
        canvas.style.background = "#ffffff";
        canvas.style.border = "1px solid #e1e9f1";
        canvas.style.boxSizing = "border-box";
        if (widget.viewMode === "surface") {
          if (!drawMatrixSurfaceWidgetCanvas(canvas, widget, matrix, this._zoom)) {
            body.innerHTML = `<div class="empty">${this.t("widget.matrixSurfaceNotNumeric")}</div>`;
            return;
          }
          global.STGraphXMatrixSurfaceInteraction?.bind(canvas, {
            label: this.t("widget.matrixSurfaceRotate"),
            read: () => ({ azimuth: widget.surfaceAzimuth, elevation: widget.surfaceElevation }),
            onStart: () => { this._activeInputWidgetId = widget.id; },
            onChange: ({ azimuth, elevation }) => {
              widget.surfaceAzimuth = azimuth;
              widget.surfaceElevation = elevation;
              drawMatrixSurfaceWidgetCanvas(canvas, widget, matrix, this._zoom);
            },
            onEnd: () => { if (this._activeInputWidgetId === widget.id) this._activeInputWidgetId = null; },
          });
        } else {
          drawMatrixWidgetCanvas(canvas, widget, matrix, execution, this._zoom);
        }
        body.appendChild(canvas);
        return;
      }
      if (widget.type === "table") {
        const rows = Array.isArray(widgetState?.rows) ? widgetState.rows : [];
        const table = document.createElement("table");
        table.className = "widget-table";
        table.style.setProperty("--table-value-font-size", `${widget.fontSize}px`);
        table.style.setProperty("--table-value-align", widget.tableTextAlign);
        const displayedColumns = widget.outputOnly
          ? widget.columns.filter((name) => name === "time" || nodeMap.get(name)?.output)
          : widget.columns.slice();
        const matrixNode = widget.expandNonScalarValues && displayedColumns.length === 1 && displayedColumns[0] !== "time"
          ? nodeMap.get(displayedColumns[0])
          : null;
        const matrixValue = matrixNode?.computedValue;
        const isMatrix = !matrixNode?.computedError
          && Array.isArray(matrixValue)
          && matrixValue.length > 0
          && matrixValue.every(Array.isArray)
          && matrixValue.every((row) => row.length === matrixValue[0].length);
        if (isMatrix) {
          const matrixColumnNames = graphFunctionHelpers.getMatrixColumnNames?.(matrixValue) || null;
          const thead = document.createElement("thead");
          const headRow = document.createElement("tr");
          const corner = document.createElement("th");
          corner.textContent = displayedColumns[0];
          corner.style.textAlign = tableColumnFormat(widget, displayedColumns[0]).align;
          headRow.appendChild(corner);
          for (let column = 0; column < matrixValue[0].length; column += 1) {
            const th = document.createElement("th");
            th.textContent = matrixColumnNames?.[column] || `[${column}]`;
            headRow.appendChild(th);
          }
          thead.appendChild(headRow);
          table.appendChild(thead);
          const tbody = document.createElement("tbody");
          matrixValue.forEach((matrixRow, rowIndex) => {
            const tr = document.createElement("tr");
            const rowHeader = document.createElement("th");
            rowHeader.textContent = `[${rowIndex}]`;
            tr.appendChild(rowHeader);
            matrixRow.forEach((value) => {
              const td = document.createElement("td");
              td.style.textAlign = tableColumnFormat(widget, displayedColumns[0]).align;
              td.textContent = formatTableValue(execution, widget, value, displayedColumns[0]);
              tr.appendChild(td);
            });
            tbody.appendChild(tr);
          });
          table.appendChild(tbody);
          body.appendChild(table);
          return;
        }
        const flattenValues = (value, indexPath = []) => {
          if (!Array.isArray(value)) {
            return [{ indexPath, value }];
          }
          if (value.length === 0) {
            return [{ indexPath, value: null, empty: true }];
          }
          return value.flatMap((item, index) => flattenValues(item, [...indexPath, index]));
        };
        const expandedCells = () => displayedColumns.flatMap((name) => {
          if (name === "time") {
            return [{ label: "time", source: "time", value: this.currentDisplayTime() }];
          }
          const node = nodeMap.get(name);
          if (!node) {
            return [{ label: name, value: null, missing: true }];
          }
          if (node.computedError) {
            return [{ label: name, error: node.computedError }];
          }
          return flattenValues(node.computedValue).map((cell) => ({
            label: `${name}${cell.indexPath.map((index) => `[${index}]`).join("")}`,
            source: name,
            value: cell.value,
            empty: cell.empty,
          }));
        });
        const cells = widget.expandNonScalarValues ? expandedCells() : null;
        const thead = document.createElement("thead");
        const headRow = document.createElement("tr");
        (cells || displayedColumns).forEach((entry) => {
          const th = document.createElement("th");
          th.textContent = cells ? entry.label : entry;
          th.style.textAlign = tableColumnFormat(widget, cells ? entry.source : entry).align;
          headRow.appendChild(th);
        });
        thead.appendChild(headRow);
        table.appendChild(thead);
        const tbody = document.createElement("tbody");
        const renderedRows = widget.showHistory ? rows.slice(-50) : [{ values: {} }];
        renderedRows.forEach((row) => {
          const tr = document.createElement("tr");
          (cells || displayedColumns).forEach((entry) => {
            const td = document.createElement("td");
            const columnName = cells ? entry.source : entry;
            td.style.textAlign = tableColumnFormat(widget, columnName).align;
            if (cells) {
              td.textContent = entry.error
                ? this.t(`error.evalReason.${entry.error || "runtime"}`)
                : (entry.empty || entry.missing ? "-" : formatTableValue(execution, widget, entry.value, columnName));
            } else {
              td.textContent = entry === "time"
                ? formatTableValue(execution, widget, Number(widget.showHistory ? row.time : this.currentDisplayTime()), columnName)
                : (widget.showHistory
                  ? formatTableValue(execution, widget, row.values?.[entry], columnName)
                  : formatTableValue(execution, widget, nodeMap.get(entry)?.computedValue, columnName));
            }
            tr.appendChild(td);
          });
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        body.appendChild(table);
        return;
      }
      if (widget.type === "scene2d") {
        const canvas = document.createElement("canvas");
        canvas.className = "scene2d-canvas";
        canvas.style.display = "block";
        canvas.width = Math.max(160, Math.floor(widget.width * this._zoom - 24));
        canvas.height = Math.max(120, Math.floor(widget.height * this._zoom - 54));
        scene2dCore.drawScene2D?.(
          canvas,
          playerSceneObjects(widget, this._state.runtimeModel, this.currentDisplayTime(), (path) => this.scene2DImageAsset(path)),
          widget,
        );
        body.appendChild(canvas);
        return;
      }
      if (widget.type === "xychart") {
        const canvas = document.createElement("canvas");
        canvas.style.display = "block";
        canvas.width = Math.max(160, Math.floor(widget.width * this._zoom - 24));
        canvas.height = Math.max(120, Math.floor(widget.height * this._zoom - 54));
        drawSimpleXYChart(canvas, chartSeriesForWidget(widget, widgetState), execution, widget.fontSize, widget,
          (x, y) => this.t("widget.xyCursorCoordinates", { x: formatNumberValue(execution, x), y: formatNumberValue(execution, y) }));
        body.appendChild(canvas);
        return;
      }
      if (widget.type === "slider") {
        const wrap = document.createElement("div");
        wrap.className = "input-wrap";
        const minLabel = document.createElement("span");
        minLabel.className = "slider-bound slider-bound-min";
        minLabel.textContent = formatNumberValue(execution, Number(widget.min));
        const range = document.createElement("input");
        range.type = "range";
        range.min = String(widget.min);
        range.max = String(widget.max);
        range.step = String(widget.step);
        range.value = String(this._state.inputValues.get(widget.source) ?? widget.value ?? 0);
        const maxLabel = document.createElement("span");
        maxLabel.className = "slider-bound slider-bound-max";
        maxLabel.textContent = formatNumberValue(execution, Number(widget.max));
        const number = document.createElement("input");
        number.type = "number";
        number.min = String(widget.min);
        number.max = String(widget.max);
        number.step = String(widget.step);
        number.value = range.value;
        number.className = "slider-widget-number";
        const lockedForRun = this.isParameterInputLocked(widget.source);
        range.dataset.stgraphxInputSource = widget.source;
        number.dataset.stgraphxInputSource = widget.source;
        const commit = (nextValue) => {
          const numeric = Number(nextValue);
          this._state.inputValues.set(widget.source, numeric);
          widget.value = numeric;
          range.value = String(numeric);
          number.value = String(numeric);
        };
        const commitAndRefresh = (nextValue) => {
          commit(nextValue);
          this.queuePreviewRefresh("input");
        };
        range.disabled = lockedForRun;
        number.disabled = lockedForRun;
        range.addEventListener("pointerdown", () => {
          this._activeInputWidgetId = widget.id;
        });
        range.addEventListener("pointerup", () => {
          this._activeInputWidgetId = null;
          this.renderAll();
        });
        range.addEventListener("pointercancel", () => {
          this._activeInputWidgetId = null;
          this.renderAll();
        });
        number.addEventListener("pointerdown", () => {
          this._activeInputWidgetId = widget.id;
        });
        number.addEventListener("focus", () => {
          this._activeInputWidgetId = widget.id;
        });
        number.addEventListener("blur", () => {
          if (this._activeInputWidgetId === widget.id) {
            this._activeInputWidgetId = null;
            this.renderAll();
          }
        });
        range.addEventListener("input", () => commit(range.value));
        range.addEventListener("change", () => commitAndRefresh(range.value));
        number.addEventListener("change", () => commitAndRefresh(number.value));
        const rangeLine = document.createElement("div");
        rangeLine.className = "slider-range-line";
        rangeLine.appendChild(minLabel);
        rangeLine.appendChild(range);
        rangeLine.appendChild(number);
        rangeLine.appendChild(maxLabel);
        wrap.appendChild(rangeLine);
        body.appendChild(wrap);
        return;
      }
      if (widget.type === "numeric") {
        const wrap = document.createElement("div");
        wrap.className = "numeric-widget-wrap";
        const grid = document.createElement("div");
        grid.className = "numeric-widget-grid";
        grid.style.gridTemplateColumns = `repeat(${widget.inputCols}, minmax(64px, 1fr))`;
        const matrix = numericWidgetMatrix(this._state.inputValues.get(widget.source) ?? widget.value, widget.inputRows, widget.inputCols);
        const lockedForRun = this.isParameterInputLocked(widget.source);
        const commit = (refresh = false) => {
          widget.value = widget.inputCols === 1
            ? (widget.inputRows === 1 ? matrix[0][0] : matrix.map((row) => row[0]))
            : matrix;
          this._state.inputValues.set(widget.source, normalizeNumericWidgetValue(widget.value, widget.inputRows, widget.inputCols));
          if (refresh) this.queuePreviewRefresh("input");
        };
        for (let row = 0; row < widget.inputRows; row += 1) {
          for (let col = 0; col < widget.inputCols; col += 1) {
            const input = document.createElement("input");
            // Keep the model's invariant decimal point instead of letting
            // browsers localize type=number with a decimal comma.
            input.type = "text";
            input.inputMode = "decimal";
            input.autocomplete = "off";
            input.spellcheck = false;
            input.value = String(matrix[row][col]);
            input.dataset.stgraphxInputSource = widget.source;
            input.disabled = lockedForRun;
            input.addEventListener("pointerdown", () => { this._activeInputWidgetId = widget.id; });
            input.addEventListener("focus", () => { this._activeInputWidgetId = widget.id; });
            input.addEventListener("input", () => {
              const value = Number(String(input.value ?? "").trim().replace(",", "."));
              if (Number.isFinite(value)) {
                matrix[row][col] = value;
                commit(false);
              }
            });
            input.addEventListener("change", () => commit(true));
            input.addEventListener("blur", () => {
              if (this._activeInputWidgetId === widget.id) this._activeInputWidgetId = null;
              commit(true);
              this.renderAll();
            });
            grid.appendChild(input);
          }
        }
        wrap.appendChild(grid);
        body.appendChild(wrap);
        return;
      }
      if (widget.type === "button") {
        const wrap = document.createElement("div");
        wrap.className = "button-widget-wrap";
        const button = document.createElement("button");
        const current = Boolean(this._state.inputValues.get(widget.source) ?? (widget.value ? 1 : 0));
        button.type = "button";
        button.className = `button-widget-toggle${current ? " is-on" : " is-off"}`;
        button.textContent = widgetBinaryStateLabel(widget, current, this.t.bind(this));
        button.dataset.stgraphxInputSource = widget.source;
        button.disabled = this.isParameterInputLocked(widget.source);
        button.addEventListener("click", () => {
          const next = current ? 0 : 1;
          this._state.inputValues.set(widget.source, next);
          widget.value = next === 1;
          button.classList.toggle("is-on", next === 1);
          button.classList.toggle("is-off", next !== 1);
          button.textContent = widgetBinaryStateLabel(widget, next === 1, this.t.bind(this));
          this.queuePreviewRefresh("input");
        });
        wrap.appendChild(button);
        body.appendChild(wrap);
        return;
      }
      if (widget.type === "select") {
        const wrap = document.createElement("div");
        wrap.className = "select-widget-wrap";
        const select = document.createElement("select");
        select.className = "select-widget-input";
        const current = Number(this._state.inputValues.get(widget.source) ?? widget.value ?? 0);
        widget.options.forEach((option) => {
          const opt = document.createElement("option");
          opt.value = String(option.value);
          opt.textContent = option.label;
          select.appendChild(opt);
        });
        select.value = String(current);
        select.dataset.stgraphxInputSource = widget.source;
        select.disabled = this.isParameterInputLocked(widget.source);
        select.addEventListener("pointerdown", () => {
          this._activeInputWidgetId = widget.id;
        });
        select.addEventListener("change", () => {
          const next = Number(select.value);
          this._state.inputValues.set(widget.source, next);
          widget.value = next;
          this._activeInputWidgetId = null;
          this.queuePreviewRefresh("input");
          if (this._timedState.timedRunHandle != null) {
            this.renderAll();
          }
        });
        select.addEventListener("blur", () => {
          if (this._activeInputWidgetId === widget.id) {
            this._activeInputWidgetId = null;
            this.renderAll();
          }
        });
        wrap.appendChild(select);
        body.appendChild(wrap);
        return;
      }
      body.innerHTML = `<div class="empty">${widget.type}</div>`;
    }
  }

  if (!global.customElements.get("stgraphx-player")) {
    global.customElements.define("stgraphx-player", STGraphXPlayer);
  }
})(window);
