/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 * Copyright (c) 2026 Luca Mari
 */

(function initValueFormattingModule(globalScope, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
    return;
  }
  globalScope.STGraphXValueFormatting = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function createValueFormattingExports() {
  function formatUnitForValue(unitValue, value, unitDefinitions = []) {
    const unit = String(unitValue ?? "").trim();
    if (!unit || unit === "1" || !Number.isFinite(Number(value))) {
      return unit === "1" ? "" : unit;
    }
    const definitions = Array.isArray(unitDefinitions) ? unitDefinitions : [];
    const chooseName = (definition) => {
      const symbol = String(definition?.symbol ?? definition?.name ?? "").trim();
      const singular = String(definition?.singular ?? "").trim();
      const plural = String(definition?.plural ?? "").trim();
      return Math.abs(Number(value)) === 1
        ? (singular || symbol)
        : (plural || singular || symbol);
    };
    // The quantity determines grammatical number only for factors in the
    // numerator: 2 pezzi/giorno, not 2 pezzo/giorni.
    let numerator = true;
    return unit.split(/([*/])/u).map((part) => {
      if (part === "/") {
        numerator = false;
        return part;
      }
      if (part === "*") {
        numerator = true;
        return part;
      }
      if (!numerator) return part;
      const match = part.match(/^([^\^]+)(\^-?\d+)?$/u);
      if (!match || (match[2] && match[2] !== "^1")) return part;
      const name = match[1];
      const definition = definitions.find((entry) => {
        const symbol = String(entry?.symbol ?? entry?.name ?? "").trim();
        return name === symbol
          || name === String(entry?.singular ?? "").trim()
          || name === String(entry?.plural ?? "").trim();
      });
      return definition ? `${chooseName(definition)}${match[2] || ""}` : part;
    }).join("");
  }

  function createValueFormattingHelpers(options = {}) {
    const translate = typeof options.t === "function" ? options.t : (key) => key;
    const clamp = typeof options.clamp === "function"
      ? options.clamp
      : (value, min, max) => Math.min(max, Math.max(min, value));
    const getDecimals = typeof options.getDecimals === "function" ? options.getDecimals : () => 0;

    function clampDisplayDecimals(value) {
      return clamp(Math.round(Number(value) || 0), 0, 12);
    }

    function formatNumberValue(value) {
      if (!Number.isFinite(value)) {
        return "-";
      }
      const decimals = clampDisplayDecimals(getDecimals());
      let text = value.toFixed(decimals);
      if (decimals > 0) {
        text = text.replace(/(\.\d*?[1-9])0+$/u, "$1").replace(/\.0+$/u, "");
      }
      return text === "-0" ? "0" : text;
    }

    function isAgentSpaceValue(value) {
      return Boolean(
        value
        && typeof value === "object"
        && value.kind === "agentSpace"
        && Number.isInteger(Number(value.rowCount))
        && Number.isInteger(Number(value.colCount)),
      );
    }

    function formatAgentSpaceSummary(value) {
      return translate("text.agentSpaceSummary", {
        rows: Number(value?.rowCount) || 0,
        cols: Number(value?.colCount) || 0,
        agents: Number(value?.agentCount) || 0,
      });
    }

    function isEstimatorValue(value) {
      // Formatting also accepts serialized output snapshots, which do not carry
      // the runtime identity required by predict().
      if (value?.type !== "estimator" || value?.version !== 1 || !Number.isInteger(value?.input?.features)) return false;
      if (value.method === "kmeans") return Array.isArray(value?.learned?.centers);
      return value.method === "logistic" && Array.isArray(value?.learned?.coefficients);
    }

    function formatEstimatorSummary(value) {
      if (value.method === "logistic") {
        return translate("text.estimatorSummaryLogistic", { features: value.input.features });
      }
      return translate("text.estimatorSummary", {
        method: value.method, groups: value.learned.centers.length, features: value.input.features,
      });
    }

    function formatComputedValue(value) {
      if (isEstimatorValue(value)) return formatEstimatorSummary(value);
      if (value === null || value === undefined) {
        return "-";
      }
      if (typeof value === "number") {
        return formatNumberValue(value);
      }
      if (isAgentSpaceValue(value)) {
        return formatAgentSpaceSummary(value);
      }
      if (Array.isArray(value)) {
        return `[${value.map((item) => formatComputedValue(item)).join(", ")}]`;
      }
      if (typeof value === "object") {
        const entries = Object.entries(value);
        try {
          return `{${entries.map(([key, item]) => `${key}: ${formatComputedValue(item)}`).join(", ")}}`;
        } catch (_err) {
          return String(value);
        }
      }
      return String(value);
    }

    function matrixShape(value) {
      if (!Array.isArray(value) || value.length === 0 || !value.every((row) => Array.isArray(row))) {
        return null;
      }
      const cols = value[0]?.length ?? 0;
      return value.every((row) => row.length === cols) ? { rows: value.length, cols } : null;
    }

    function summarizeTooltipValue(value) {
      if (isAgentSpaceValue(value)) {
        return formatAgentSpaceSummary(value);
      }
      if (Array.isArray(value)) {
        const matrix = matrixShape(value);
        if (matrix && (matrix.rows * matrix.cols) > 16) {
          return translate("text.matrixSummary", matrix);
        }
        if (!matrix && value.every((item) => !Array.isArray(item)) && value.length > 8) {
          return translate("text.vectorSummary", { size: value.length });
        }
      }
      return formatComputedValue(value);
    }

    function summarizeNodeRuntimeValue(node) {
      if (node?.computedError) {
        return { text: translate("text.nodeValueError"), error: true };
      }
      const value = node?.computedValue;
      if (isEstimatorValue(value)) return { text: formatEstimatorSummary(value), error: false };
      if (isAgentSpaceValue(value)) {
        return { text: formatAgentSpaceSummary(value), error: false };
      }
      if (Array.isArray(value)) {
        const matrix = matrixShape(value);
        return matrix
          ? { text: `[${matrix.rows},${matrix.cols}]`, error: false }
          : { text: `[${value.length}]`, error: false };
      }
      if (value && typeof value === "object") {
        const keys = Object.keys(value);
        const visibleKeys = keys.slice(0, 3).join(", ");
        return { text: keys.length > 3 ? `{${visibleKeys}, ...}` : `{${visibleKeys}}`, error: false };
      }
      return { text: formatComputedValue(value), error: false };
    }

    function summarizeExpressionPreviewValue(value) {
      if (isAgentSpaceValue(value)) {
        return formatAgentSpaceSummary(value);
      }
      if (Array.isArray(value)) {
        const matrix = matrixShape(value);
        if (matrix && (matrix.rows * matrix.cols) > 25) {
          return translate("text.matrixSummary", matrix);
        }
        if (!matrix && value.every((item) => !Array.isArray(item)) && value.length > 12) {
          return translate("text.vectorSummary", { size: value.length });
        }
      }
      return formatComputedValue(value);
    }

    function describeExpressionPreviewShape(value) {
      if (isEstimatorValue(value)) return translate("expr.preview.shape.estimator");
      if (value === null || value === undefined) {
        return translate("expr.preview.shape.empty");
      }
      if (typeof value === "number" || typeof value === "boolean") {
        return translate("expr.preview.shape.scalar");
      }
      if (typeof value === "string") {
        return translate("expr.preview.shape.text");
      }
      if (Array.isArray(value)) {
        const matrix = matrixShape(value);
        if (matrix) {
          return translate("expr.preview.shape.matrix", matrix);
        }
        return value.every((item) => !Array.isArray(item))
          ? translate("expr.preview.shape.vector", { size: value.length })
          : translate("expr.preview.shape.array");
      }
      if (isAgentSpaceValue(value)) {
        return translate("expr.preview.shape.agentSpace", {
          rows: Number(value?.rowCount) || 0,
          cols: Number(value?.colCount) || 0,
        });
      }
      return typeof value === "object"
        ? translate("expr.preview.shape.object")
        : translate("expr.preview.shape.scalar");
    }

    function formatExecutionDuration(ms) {
      const value = Number(ms);
      if (!Number.isFinite(value) || value < 0) {
        return "-";
      }
      return value < 1000 ? `${Math.round(value)} ms` : `${formatNumberValue(value / 1000)} s`;
    }

    return {
      clampDisplayDecimals,
      describeExpressionPreviewShape,
      formatAgentSpaceSummary,
      formatComputedValue,
      formatExecutionDuration,
      formatNumberValue,
      formatUnitForValue,
      isAgentSpaceValue,
      summarizeExpressionPreviewValue,
      summarizeNodeRuntimeValue,
      summarizeTooltipValue,
    };
  }

  return { createValueFormattingHelpers, formatUnitForValue };
});
