/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 * Copyright (c) 2026 Luca Mari
 */

(() => {

const graphFunctionHelpers = globalThis.GraphFunctions?.helpers || {};
const scene2dCore = globalThis.STGraphXScene2D || {};
const scene2DImageAssets = new Map();

function scene2DImageMimeType(path) {
  const extension = String(path ?? "").trim().split(".").pop()?.toLowerCase();
  return {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    svg: "image/svg+xml",
    avif: "image/avif",
  }[extension] || "application/octet-stream";
}

async function scene2DImageBlob(file, path) {
  const mimeType = String(file?.type ?? "").trim() || scene2DImageMimeType(path);
  if (typeof Blob !== "undefined" && file instanceof Blob) {
    return file.type ? file : new Blob([file], { type: mimeType });
  }
  return new Blob([await file.arrayBuffer()], { type: mimeType });
}

function requestScene2DImageAsset(path) {
  const normalizedPath = scene2dCore.normalizeImagePath?.(path) || "";
  if (!normalizedPath) return { status: "invalid", image: null };
  if (ui.loadingModel) return { status: "waiting", image: null };
  const directoryPath = String(currentModelDirectoryHandle?.path ?? graph.__directoryPath ?? "");
  const key = `${directoryPath}\u0000${normalizedPath}`;
  const existing = scene2DImageAssets.get(key);
  if (existing) return existing;
  const asset = { status: "loading", image: null };
  scene2DImageAssets.set(key, asset);
  (async () => {
    try {
      const directoryHandle = await getModelDirectoryHandleForExternalAsset(graph);
      const fileHandle = await directoryHandle.getFileHandle(normalizedPath);
      const file = await fileHandle.getFile();
      const objectUrl = URL.createObjectURL(await scene2DImageBlob(file, normalizedPath));
      const image = new Image();
      image.onload = () => {
        asset.status = "ready";
        asset.image = image;
        URL.revokeObjectURL(objectUrl);
        render();
      };
      image.onerror = () => {
        asset.status = "error";
        URL.revokeObjectURL(objectUrl);
        render();
      };
      image.src = objectUrl;
    } catch (_err) {
      asset.status = "error";
      render();
    }
  })();
  return asset;
}

// Unit "1" is the internal notation for a dimensionless value and should not
// consume space in widget labels intended for model readers.
function displayWidgetUnit(value, scalarValue = null) {
  const unit = String(value ?? "").trim();
  if (unit === "1") return "";
  const formatUnitForValue = globalThis.STGraphXValueFormatting?.formatUnitForValue;
  return typeof formatUnitForValue === "function"
    ? formatUnitForValue(unit, scalarValue, graph.unitDefinitions)
    : unit;
}

function addTableWidget(at = null) {
  const id = widgetCounter++;
  const { x, y } = getSmartCanvasInsertionPoint({ width: 320, height: 160, anchor: at });
  graph.widgets.push({
    id,
    type: "table",
    customTitle: "",
    x,
    y,
    width: 320,
    height: 160,
    minimized: false,
    showTitleBar: true,
    fontSize: 13,
    outputOnly: false,
    showHistory: false,
    expandNonScalarValues: false,
    tableTextAlign: "left",
    tableDecimalDigits: null,
    tableColumnFormats: {},
    rows: [],
    columns: [],
  });
  selectWidget(id);
}

function addCanvasText(at = null) {
  const id = textItemCounter++;
  const { x, y } = getSmartCanvasInsertionPoint({ width: 240, height: 90, anchor: at });
  graph.textItems.push({
    id,
    x,
    y,
    width: 240,
    height: 90,
    fillColor: "",
    strokeColor: "",
    markdown: `**${t("menu.insert.text")}**\n\n${t("text.defaultCanvasText")}`,
    html: "",
  });
  selectTextItem(id);
}

function addMatrixWidget(at = null) {
  const id = widgetCounter++;
  const { x, y } = getSmartCanvasInsertionPoint({ width: 260, height: 190, anchor: at });
  graph.widgets.push({
    id,
    type: "matrix",
    customTitle: "",
    x,
    y,
    width: 260,
    height: 190,
    minimized: false,
    showTitleBar: true,
    fontSize: 13,
    outputOnly: true,
    source: "",
    showNumericValues: true,
    showIndices: true,
    autoFitCells: true,
    cellSize: 28,
    colorScheme: "blue",
    viewMode: "grid",
    surfaceStyle: "solid",
    surfaceAzimuth: 45,
    surfaceElevation: 32,
    surfaceHeightScale: 1,
    valueMin: null,
    valueMax: null,
    displayRows: null,
    displayCols: null,
    rows: [],
    columns: [],
    xyPairs: [],
  });
  selectWidget(id);
}

function sortedWidgetNodeNames(nodes) {
  return nodes
    .map((node) => String(node?.name ?? "").trim())
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" }));
}

function outputWidgetNodeNames() {
  return sortedWidgetNodeNames(graph.nodes.filter((node) => node.output));
}

function addLedWidget(at = null) {
  const id = widgetCounter++;
  const { x, y } = getSmartCanvasInsertionPoint({ width: 170, height: 96, anchor: at });
  const outputNames = outputWidgetNodeNames();
  graph.widgets.push({
    id,
    type: "led",
    customTitle: "",
    x,
    y,
    width: 170,
    height: 96,
    minimized: false,
    showTitleBar: true,
    fontSize: 13,
    outputOnly: true,
    source: outputNames[0] || "",
    falseLabel: "",
    trueLabel: "",
    onColor: "#42b772",
    rows: [],
    columns: [],
    xyPairs: [],
  });
  selectWidget(id);
}

function addSliderWidget(at = null) {
  const id = widgetCounter++;
  const { x, y } = getSmartCanvasInsertionPoint({ width: 260, height: 96, anchor: at });
  const bindableNames = sliderBindableNodeNames(null, "");
  graph.widgets.push({
    id,
    type: "slider",
    customTitle: "",
    x,
    y,
    width: 260,
    height: 96,
    minimized: false,
    showTitleBar: true,
    fontSize: 13,
    outputOnly: false,
    source: bindableNames[0] || "",
    min: 0,
    max: 100,
    step: 1,
    value: 0,
    rows: [],
    columns: [],
    xyPairs: [],
  });
  selectWidget(id);
}

function addNumericWidget(at = null) {
  const id = widgetCounter++;
  const { x, y } = getSmartCanvasInsertionPoint({ width: 240, height: 130, anchor: at });
  const bindableNames = sliderBindableNodeNames(null, "");
  graph.widgets.push({
    id,
    type: "numeric",
    customTitle: "",
    x,
    y,
    width: 240,
    height: 130,
    minimized: false,
    showTitleBar: true,
    fontSize: 13,
    outputOnly: false,
    source: bindableNames[0] || "",
    inputRows: 1,
    inputCols: 1,
    value: 0,
    columns: [],
    xyPairs: [],
  });
  selectWidget(id);
}

function addButtonWidget(at = null) {
  const id = widgetCounter++;
  const { x, y } = getSmartCanvasInsertionPoint({ width: 190, height: 88, anchor: at });
  const bindableNames = buttonBindableNodeNames(null, "");
  graph.widgets.push({
    id,
    type: "button",
    customTitle: "",
    x,
    y,
    width: 190,
    height: 88,
    minimized: false,
    showTitleBar: true,
    fontSize: 13,
    outputOnly: false,
    source: bindableNames[0] || "",
    value: false,
    initialValue: false,
    falseLabel: "",
    trueLabel: "",
    rows: [],
    columns: [],
    xyPairs: [],
  });
  selectWidget(id);
}

function addSelectWidget(at = null) {
  const id = widgetCounter++;
  const { x, y } = getSmartCanvasInsertionPoint({ width: 240, height: 92, anchor: at });
  const bindableNames = selectBindableNodeNames(null, "");
  graph.widgets.push({
    id,
    type: "select",
    customTitle: "",
    x,
    y,
    width: 240,
    height: 92,
    minimized: false,
    showTitleBar: true,
    fontSize: 13,
    outputOnly: false,
    source: bindableNames[0] || "",
    value: 0,
    options: [
      { label: t("widget.selectOption.1"), value: 0 },
      { label: t("widget.selectOption.2"), value: 1 },
    ],
    rows: [],
    columns: [],
    xyPairs: [],
  });
  selectWidget(id);
}

function addTextWidget(at = null) {
  const id = widgetCounter++;
  const { x, y } = getSmartCanvasInsertionPoint({ width: 220, height: 92, anchor: at });
  const outputNames = outputWidgetNodeNames();
  graph.widgets.push({
    id,
    type: "text",
    customTitle: "",
    x,
    y,
    width: 220,
    height: 92,
    minimized: false,
    showTitleBar: true,
    fontSize: 13,
    outputOnly: true,
    source: outputNames[0] || "",
    mappings: [],
    rows: [],
    columns: [],
    xyPairs: [],
  });
  selectWidget(id);
}

function addXYChartWidget(at = null) {
  const id = widgetCounter++;
  const { x, y } = getSmartCanvasInsertionPoint({ width: 320, height: 210, anchor: at });
  const nodeNames = outputWidgetNodeNames();
  graph.widgets.push({
    id,
    type: "xychart",
    customTitle: "",
    x,
    y,
    width: 320,
    height: 210,
    minimized: false,
    showTitleBar: true,
    fontSize: 13,
    outputOnly: false,
    xMin: null,
    xMax: null,
    yMin: null,
    yMax: null,
    xGridStep: null,
    yGridStep: null,
    xAxisLabel: "",
    yAxisLabel: "",
    showGrid: true,
    showAxes: true,
    legendPosition: "top-right",
    xyPairs: [
      {
        xSource: "time",
        ySource: nodeNames[0] || "",
        showTimeSeries: true,
        showInstantProfile: false,
        color: defaultChartSeriesColor(0),
        pointColor: defaultChartSeriesColor(0),
        showLine: true,
        lineWidth: 2.2,
        lineStyle: "solid",
        barMode: "none",
        showBars: false,
        barColor: defaultChartSeriesColor(0),
        barWidth: 2.2,
        showArea: false,
        areaColor: defaultChartSeriesColor(0),
        pointMode: "all",
        pointShape: "circle",
        pointSize: 2.4,
        points: [],
      },
    ],
    columns: [],
  });
  selectWidget(id);
}

function addScene2DWidget(at = null) {
  const id = widgetCounter++;
  const { x, y } = getSmartCanvasInsertionPoint({ width: 320, height: 230, anchor: at });
  graph.widgets.push({
    id,
    type: "scene2d",
    customTitle: "",
    x,
    y,
    width: 320,
    height: 230,
    minimized: false,
    showTitleBar: true,
    fontSize: 13,
    outputOnly: true,
    xMin: null,
    xMax: null,
    yMin: null,
    yMax: null,
    xGridStep: null,
    yGridStep: null,
    xAxisLabel: "",
    yAxisLabel: "",
    showGrid: false,
    showAxes: false,
    equalScale: true,
    objects: [],
    rows: [],
    columns: [],
    xyPairs: [],
  });
  selectWidget(id);
}

function getNodeByName(name) {
  return graph.nodes.find((n) => n.name === name);
}

function buildNodeNameMap() {
  return new Map(graph.nodes.map((node) => [String(node.name ?? ""), node]));
}

function getModelNodeByName(model, name) {
  return model?.nodes?.find((node) => node.name === name) || null;
}

function getModelNodeById(model, id) {
  return model?.nodes?.find((node) => node.id === id) || null;
}

function buildModelNodeNameMap(model) {
  return new Map((model?.nodes || []).map((node) => [String(node.name ?? ""), node]));
}

function defaultChartSeriesColor(index = 0) {
  return CHART_SERIES_PALETTE[Math.abs(Number(index) || 0) % CHART_SERIES_PALETTE.length];
}

function automaticChartAxisLabel(configuredLabel, sources, nodeMap = null) {
  const configured = String(configuredLabel ?? "").trim();
  if (configured) {
    return configured;
  }
  const uniqueSources = [...new Set((Array.isArray(sources) ? sources : [])
    .map((source) => String(source ?? "").trim())
    .filter(Boolean))];
  if (!uniqueSources.length) {
    return "";
  }
  const entries = uniqueSources.map((source) => {
    const componentMatch = source.match(/^(.*)\[(0|1)\]$/);
    const nodeName = componentMatch ? componentMatch[1] : source;
    const node = nodeName === "time" ? null : (nodeMap?.get?.(nodeName) || getNodeByName(nodeName));
    const unit = displayWidgetUnit(source === "time"
      ? graph.execution?.timeUnit || "s"
      : node?.unit || node?.inferredUnit);
    return { source, unit };
  });
  const commonUnit = entries[0]?.unit || "";
  if (commonUnit && entries.every((entry) => entry.unit === commonUnit)) {
    return `${entries.map((entry) => entry.source).join(", ")} [${commonUnit}]`;
  }
  return entries.map((entry) => (entry.unit ? `${entry.source} [${entry.unit}]` : entry.source)).join(", ");
}

function normalizeChartPointMode(value, legacyShowPoints = null) {
  if (value === "none" || value === "last" || value === "all") {
    return value;
  }
  if (legacyShowPoints === false) {
    return "none";
  }
  return "all";
}

function normalizeChartPointShape(value) {
  return ["circle", "cross", "square", "diamond", "triangle"].includes(value) ? value : "circle";
}

function normalizeChartSeriesToggle(value, fallback = false) {
  return value == null ? Boolean(fallback) : value !== false;
}

function normalizeChartLineStyle(value) {
  if (value === "solid" || value === "dashed" || value === "dotted") {
    return value;
  }
  return "solid";
}

function normalizeChartBarMode(value, legacyShowBars = false) {
  if (value === "none" || value === "last" || value === "all") {
    return value;
  }
  // "stems" and "columns" were used by the first implementation.
  if (value === "stems" || value === "columns" || legacyShowBars === true) {
    return "all";
  }
  return "none";
}

function chartLineDash(style) {
  if (style === "dashed") {
    return [8, 5];
  }
  if (style === "dotted") {
    return [2, 4];
  }
  return [];
}

function sanitizeWidgetColumns(widget) {
  if (!Array.isArray(widget.columns)) {
    widget.columns = [];
    return;
  }
  widget.columns = widget.columns.map((col) => {
    if (typeof col === "string") {
      return col;
    }
    if (col && typeof col === "object") {
      if (typeof col.source === "string") {
        return col.source;
      }
      if (typeof col.name === "string") {
        return col.name;
      }
      if (typeof col.label === "string") {
        return col.label;
      }
    }
    return String(col ?? "");
  });
}

function sanitizeTableWidgetOptions(widget) {
  sanitizeWidgetPresentationOptions(widget);
  widget.showHistory = Boolean(widget.showHistory);
  widget.expandNonScalarValues = Boolean(widget.expandNonScalarValues);
  widget.tableTextAlign = ["left", "center", "right"].includes(String(widget.tableTextAlign ?? ""))
    ? String(widget.tableTextAlign)
    : "left";
  widget.tableDecimalDigits = Number.isInteger(Number(widget.tableDecimalDigits))
    && Number(widget.tableDecimalDigits) >= 0
    && Number(widget.tableDecimalDigits) <= 12
    ? Number(widget.tableDecimalDigits)
    : null;
  const rawColumnFormats = widget.tableColumnFormats && typeof widget.tableColumnFormats === "object"
    && !Array.isArray(widget.tableColumnFormats)
    ? widget.tableColumnFormats
    : {};
  const columns = new Set(Array.isArray(widget.columns) ? widget.columns : []);
  widget.tableColumnFormats = Object.fromEntries(Object.entries(rawColumnFormats)
    .filter(([name]) => columns.has(name))
    .map(([name, format]) => {
      const align = ["left", "center", "right"].includes(String(format?.align ?? ""))
        ? String(format.align)
        : widget.tableTextAlign;
      const hasDecimalDigits = Object.prototype.hasOwnProperty.call(format || {}, "decimalDigits");
      const decimalDigits = hasDecimalDigits && format?.decimalDigits != null
        && Number.isInteger(Number(format.decimalDigits))
        && Number(format.decimalDigits) >= 0
        && Number(format.decimalDigits) <= 12
        ? Number(format.decimalDigits)
        : (hasDecimalDigits ? null : widget.tableDecimalDigits);
      return [name, { align, decimalDigits }];
    }));
  if (!Array.isArray(widget.rows)) {
    widget.rows = [];
  }
}

function sanitizeWidgetPresentationOptions(widget) {
  const legacyFontSize = Number(widget.tableFontSize);
  widget.fontSize = Number.isFinite(Number(widget.fontSize))
    ? clamp(Math.round(Number(widget.fontSize)), 8, 32)
    : (Number.isFinite(legacyFontSize) ? clamp(Math.round(legacyFontSize), 8, 32) : 13);
  widget.showTitleBar = widget.showTitleBar !== false;
}

function sanitizeMatrixWidgetOptions(widget) {
  const allowedNames = new Set(graph.nodes.filter((n) => n.output).map((n) => n.name));
  widget.source = String(widget.source ?? "");
  if (widget.source && !allowedNames.has(widget.source)) {
    widget.source = "";
  }
  widget.showNumericValues = widget.showNumericValues !== false;
  widget.showIndices = widget.showIndices !== false;
  widget.autoFitCells = widget.autoFitCells !== false;
  widget.cellSize = Number.isFinite(Number(widget.cellSize)) ? clamp(Number(widget.cellSize), 2, 96) : 28;
  const allowedPalettes = new Set(["blue", "heat", "grayscale", "diverging", "viridis", "plasma", "terrain", "categorical", "none"]);
  widget.colorScheme = allowedPalettes.has(String(widget.colorScheme ?? "")) ? String(widget.colorScheme) : "blue";
  widget.viewMode = ["grid", "surface"].includes(String(widget.viewMode ?? "")) ? String(widget.viewMode) : "grid";
  widget.surfaceStyle = ["solid", "wireframe"].includes(String(widget.surfaceStyle ?? ""))
    ? String(widget.surfaceStyle)
    : "solid";
  widget.surfaceAzimuth = Number.isFinite(Number(widget.surfaceAzimuth))
    ? clamp(Number(widget.surfaceAzimuth), -180, 180)
    : 45;
  widget.surfaceElevation = Number.isFinite(Number(widget.surfaceElevation))
    ? clamp(Number(widget.surfaceElevation), 5, 85)
    : 32;
  widget.surfaceHeightScale = Number.isFinite(Number(widget.surfaceHeightScale))
    ? clamp(Number(widget.surfaceHeightScale), 0.1, 10)
    : 1;
  const parseNullableNumber = (value) => {
    if (value === "" || value == null) {
      return null;
    }
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  };
  const parseNullablePositiveInt = (value) => {
    if (value === "" || value == null) {
      return null;
    }
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  widget.valueMin = parseNullableNumber(widget.valueMin);
  widget.valueMax = parseNullableNumber(widget.valueMax);
  if (widget.valueMin != null && widget.valueMax != null && widget.valueMax < widget.valueMin) {
    const tmp = widget.valueMin;
    widget.valueMin = widget.valueMax;
    widget.valueMax = tmp;
  }
  widget.displayRows = parseNullablePositiveInt(widget.displayRows);
  widget.displayCols = parseNullablePositiveInt(widget.displayCols);
}

function sanitizeLedWidgetOptions(widget) {
  const allowedNames = new Set(graph.nodes.filter((n) => n.output).map((n) => n.name));
  widget.source = String(widget.source ?? "");
  if (widget.source && !allowedNames.has(widget.source)) {
    widget.source = "";
  }
  widget.falseLabel = String(widget.falseLabel ?? "").trim();
  widget.trueLabel = String(widget.trueLabel ?? "").trim();
  widget.onColor = normalizeLedOnColor(widget.onColor);
}

function sanitizeWidgetXYPairs(widget) {
  if (!Array.isArray(widget.xyPairs)) {
    widget.xyPairs = [];
  }
  widget.xyPairs = widget.xyPairs
    .map((pair, idx) => ({
      sourceMode: pair?.sourceMode === "matrix" ? "matrix" : "xy",
      xSource: String(pair?.xSource ?? "time"),
      ySource: String(pair?.ySource ?? ""),
      matrixSource: String(pair?.matrixSource ?? ""),
      showTimeSeries: normalizeChartSeriesToggle(pair?.showTimeSeries, pair?.seriesMode !== "instant"),
      showInstantProfile: normalizeChartSeriesToggle(pair?.showInstantProfile, pair?.seriesMode === "instant" ? true : false),
      color: /^#[0-9a-fA-F]{6}$/.test(String(pair?.color ?? "")) ? String(pair.color) : defaultChartSeriesColor(idx),
      pointColor: /^#[0-9a-fA-F]{6}$/.test(String(pair?.pointColor ?? "")) ? String(pair.pointColor) : (/^#[0-9a-fA-F]{6}$/.test(String(pair?.color ?? "")) ? String(pair.color) : defaultChartSeriesColor(idx)),
      showLine: pair?.showLine !== false,
      lineWidth: Number.isFinite(Number(pair?.lineWidth)) ? clamp(Number(pair.lineWidth), 1, 8) : 2.2,
      lineStyle: normalizeChartLineStyle(pair?.lineStyle),
      barMode: normalizeChartBarMode(pair?.barMode, pair?.showBars),
      showBars: normalizeChartBarMode(pair?.barMode, pair?.showBars) !== "none",
      barColor: /^#[0-9a-fA-F]{6}$/.test(String(pair?.barColor ?? "")) ? String(pair.barColor) : (/^#[0-9a-fA-F]{6}$/.test(String(pair?.color ?? "")) ? String(pair.color) : defaultChartSeriesColor(idx)),
      barWidth: Number.isFinite(Number(pair?.barWidth)) ? clamp(Number(pair.barWidth), 1, 40) : 2.2,
      showArea: pair?.showArea === true,
      areaColor: /^#[0-9a-fA-F]{6}$/.test(String(pair?.areaColor ?? "")) ? String(pair.areaColor) : (/^#[0-9a-fA-F]{6}$/.test(String(pair?.color ?? "")) ? String(pair.color) : defaultChartSeriesColor(idx)),
      pointMode: normalizeChartPointMode(pair?.pointMode, pair?.showPoints),
      pointShape: normalizeChartPointShape(pair?.pointShape),
      pointSize: Number.isFinite(Number(pair?.pointSize)) ? clamp(Number(pair.pointSize), 1, 12) : 2.4,
      seriesData: Array.isArray(pair?.seriesData)
        ? pair.seriesData.map((series) => ({
          label: String(series?.label ?? ""),
          points: Array.isArray(series?.points)
            ? series.points
              .map((p) => ({ x: Number(p?.x), y: Number(p?.y), colorCode: p?.colorCode != null && Number.isFinite(Number(p.colorCode)) ? Number(p.colorCode) : null }))
              .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
            : [],
        }))
        : [],
      instantSeriesData: Array.isArray(pair?.instantSeriesData)
        ? pair.instantSeriesData.map((series) => ({
          label: String(series?.label ?? ""),
          points: Array.isArray(series?.points)
            ? series.points
              .map((p) => ({ x: Number(p?.x), y: Number(p?.y), colorCode: p?.colorCode != null && Number.isFinite(Number(p.colorCode)) ? Number(p.colorCode) : null }))
              .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
            : [],
        }))
        : [],
      points: Array.isArray(pair?.points)
        ? pair.points
          .map((p) => ({ x: Number(p?.x), y: Number(p?.y), colorCode: p?.colorCode != null && Number.isFinite(Number(p.colorCode)) ? Number(p.colorCode) : null }))
          .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
        : [],
    }))
    .filter((pair) => pair.sourceMode === "matrix" ? pair.matrixSource : pair.ySource);
}

// Runtime updates append points at every model step. Full sanitization is
// deliberately reserved for loading and editing: cloning the accumulated
// history here would otherwise make long simulations quadratic in size.
function ensureWidgetXYRuntimeData(widget) {
  if (!Array.isArray(widget.xyPairs)
    || widget.xyPairs.some((pair) => !pair || typeof pair !== "object")) {
    sanitizeWidgetXYPairs(widget);
    return;
  }
  widget.xyPairs.forEach((pair) => {
    if (!Array.isArray(pair.seriesData)) {
      pair.seriesData = [];
    }
    if (!Array.isArray(pair.instantSeriesData)) {
      pair.instantSeriesData = [];
    }
    if (!Array.isArray(pair.points)) {
      pair.points = [];
    }
  });
}

function sanitizeXYChartOptions(widget) {
  const parseNumOrNull = (value) => {
    if (value == null) {
      return null;
    }
    if (typeof value === "string") {
      const trimmed = value.trim().toLowerCase();
      if (!trimmed || trimmed === "auto") {
        return null;
      }
    }
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  };
  widget.xMin = parseNumOrNull(widget.xMin);
  widget.xMax = parseNumOrNull(widget.xMax);
  widget.yMin = parseNumOrNull(widget.yMin);
  widget.yMax = parseNumOrNull(widget.yMax);
  widget.xGridStep = parseNumOrNull(widget.xGridStep);
  widget.yGridStep = parseNumOrNull(widget.yGridStep);
  if (!(widget.xGridStep > 0)) widget.xGridStep = null;
  if (!(widget.yGridStep > 0)) widget.yGridStep = null;
  widget.xAxisLabel = String(widget.xAxisLabel ?? "").trim();
  widget.yAxisLabel = String(widget.yAxisLabel ?? "").trim();
  widget.showGrid = widget.showGrid !== false;
  widget.showAxes = widget.showAxes !== false;
  widget.legendPosition = ["none", "top-right", "top-left", "bottom-right", "bottom-left"].includes(String(widget.legendPosition ?? ""))
    ? String(widget.legendPosition)
    : "top-right";
}

function sanitizeScene2DWidgetOptions(widget) {
  sanitizeWidgetPresentationOptions(widget);
  const normalized = scene2dCore.normalizeSceneOptions?.(widget) || {};
  const parseAxisValue = (value) => {
    if (value == null || String(value).trim() === "") return null;
    return Number.isFinite(Number(value)) ? Number(value) : null;
  };
  widget.xMin = parseAxisValue(normalized.xMin);
  widget.xMax = parseAxisValue(normalized.xMax);
  widget.yMin = parseAxisValue(normalized.yMin);
  widget.yMax = parseAxisValue(normalized.yMax);
  if (widget.xMin != null && widget.xMax != null && widget.xMax <= widget.xMin) {
    [widget.xMin, widget.xMax] = [widget.xMax, widget.xMin];
  }
  if (widget.yMin != null && widget.yMax != null && widget.yMax <= widget.yMin) {
    [widget.yMin, widget.yMax] = [widget.yMax, widget.yMin];
  }
  widget.xGridStep = Number(normalized.xGridStep) > 0 ? Number(normalized.xGridStep) : null;
  widget.yGridStep = Number(normalized.yGridStep) > 0 ? Number(normalized.yGridStep) : null;
  widget.xAxisLabel = String(normalized.xAxisLabel ?? "");
  widget.yAxisLabel = String(normalized.yAxisLabel ?? "");
  widget.showGrid = normalized.showGrid !== false;
  widget.showAxes = normalized.showAxes !== false;
  widget.equalScale = normalized.equalScale !== false;
  widget.objects = Array.isArray(normalized.objects) ? normalized.objects : [];
}

function isFiniteScalar(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function isFiniteVector(value) {
  return Array.isArray(value) && value.every((item) => isFiniteScalar(item));
}

function isFiniteChartMatrix(value) {
  return Array.isArray(value) && value.every((row) => (
    Array.isArray(row)
    && (row.length === 2 || row.length === 3)
    && isFiniteScalar(row[0])
    && isFiniteScalar(row[1])
    && (row.length < 3 || isFiniteScalar(row[2]))
  ));
}

function chartPairUsesMatrix(pair) {
  return pair?.sourceMode === "matrix";
}

function chartPairLabel(pair) {
  return chartPairUsesMatrix(pair)
    ? String(pair?.matrixSource ?? "")
    : `${pair?.xSource ?? "time"} -> ${pair?.ySource ?? ""}`;
}

function chartSourceValueKind(value) {
  if (isFiniteScalar(value)) return "xy";
  if (!Array.isArray(value)) return null;
  if (value.every((item) => isFiniteScalar(item))) return "xy";
  if (isFiniteChartMatrix(value)) return "matrix";
  return null;
}

function chartPairAxisSource(pair, axis) {
  if (chartPairUsesMatrix(pair)) {
    return `${String(pair?.matrixSource ?? "")}[${axis === "x" ? 0 : 1}]`;
  }
  return axis === "x" ? String(pair?.xSource ?? "time") : String(pair?.ySource ?? "");
}

function chartPointFromMatrixRow(row) {
  return {
    x: row[0],
    y: row[1],
    colorCode: row.length >= 3 ? row[2] : null,
  };
}

function buildChartPairSeriesDefinitions(pair, xValue, yValue) {
  if (isFiniteScalar(xValue) && isFiniteScalar(yValue)) {
    return [
      {
        label: `${pair.xSource} -> ${pair.ySource}`,
        point: { x: xValue, y: yValue },
      },
    ];
  }

  if (isFiniteScalar(xValue) && isFiniteVector(yValue)) {
    return yValue.map((item) => ({
      label: `${pair.xSource} -> ${pair.ySource}`,
      point: { x: xValue, y: item },
    }));
  }

  if (isFiniteVector(xValue) && isFiniteVector(yValue) && xValue.length === yValue.length) {
    return xValue.map((xItem, idx) => ({
      label: `${pair.xSource} -> ${pair.ySource}`,
      point: { x: xItem, y: yValue[idx] },
    }));
  }

  return [];
}

function buildChartPairInstantSeriesDefinitions(pair, xValue, yValue) {
  if (isFiniteScalar(xValue) && isFiniteVector(yValue)) {
    return [
      {
        label: `${pair.xSource} -> ${pair.ySource}`,
        points: yValue.map((item) => ({ x: xValue, y: item })),
      },
    ];
  }

  if (isFiniteVector(xValue) && isFiniteVector(yValue) && xValue.length === yValue.length) {
    return [
      {
        label: `${pair.xSource} -> ${pair.ySource}`,
        points: xValue.map((xItem, idx) => ({ x: xItem, y: yValue[idx] })),
      },
    ];
  }

  return [];
}

function buildChartMatrixSeriesDefinitions(pair, matrix) {
  if (!isFiniteChartMatrix(matrix)) {
    return [];
  }
  const label = chartPairLabel(pair);
  return matrix.map((row, index) => ({
    label: `${label}${matrix.length > 1 ? ` [${index}]` : ""}`,
    point: chartPointFromMatrixRow(row),
  }));
}

function buildChartMatrixInstantSeriesDefinitions(pair, matrix) {
  if (!isFiniteChartMatrix(matrix)) {
    return [];
  }
  return [{
    label: chartPairLabel(pair),
    points: matrix.map(chartPointFromMatrixRow),
  }];
}

function chartPairIsAllowed(pair, nodeMap, outputOnly = false) {
  if (chartPairUsesMatrix(pair)) {
    const node = nodeMap.get(pair.matrixSource);
    return Boolean(node && !node.computedError && (!outputOnly || node.output));
  }
  const xAllowed = pair.xSource === "time" || nodeMap.get(pair.xSource)?.output || !outputOnly;
  const yAllowed = pair.ySource === "time" || nodeMap.get(pair.ySource)?.output || !outputOnly;
  if (!xAllowed || !yAllowed) return false;
  const xNode = pair.xSource === "time" ? null : nodeMap.get(pair.xSource);
  const yNode = pair.ySource === "time" ? null : nodeMap.get(pair.ySource);
  return Boolean((pair.xSource === "time" || (xNode && !xNode.computedError))
    && (pair.ySource === "time" || (yNode && !yNode.computedError)));
}

function chartSeriesListFromPairs(pairs) {
  return pairs.flatMap((pair) => {
    const out = [];
    const pairLabel = chartPairLabel(pair);
    if (pair.showTimeSeries) {
      const seriesData = Array.isArray(pair.seriesData) && pair.seriesData.length > 0
        ? pair.seriesData
        : [{ label: pairLabel, points: pair.points || [] }];
      out.push(...seriesData.map((series, idx) => ({
        label: series.label || `${pairLabel}${seriesData.length > 1 ? ` [${idx}]` : ""}`,
        color: pair.color,
        pointColor: pair.pointColor,
        showLine: pair.showLine,
        lineWidth: pair.lineWidth,
        lineStyle: pair.lineStyle,
        barMode: pair.barMode,
        showBars: pair.showBars,
        barColor: pair.barColor,
        barWidth: pair.barWidth,
        showArea: pair.showArea,
        areaColor: pair.areaColor,
        pointMode: pair.pointMode,
        pointShape: pair.pointShape,
        pointSize: pair.pointSize,
        points: series.points || [],
      })));
    }
    if (pair.showInstantProfile) {
      const instantSeriesData = Array.isArray(pair.instantSeriesData) ? pair.instantSeriesData : [];
      out.push(...instantSeriesData.map((series) => ({
        label: series.label || pairLabel,
        color: pair.color,
        pointColor: pair.pointColor,
        showLine: pair.showLine,
        lineWidth: pair.lineWidth,
        lineStyle: pair.lineStyle,
        barMode: pair.barMode,
        showBars: pair.showBars,
        barColor: pair.barColor,
        barWidth: pair.barWidth,
        showArea: pair.showArea,
        areaColor: pair.areaColor,
        pointMode: pair.pointMode === "last" ? "all" : pair.pointMode,
        pointShape: pair.pointShape,
        pointSize: pair.pointSize,
        points: series.points || [],
      })));
    }
    return out;
  });
}

function appendChartSeriesPoint(series, point) {
  const previous = series.points[series.points.length - 1];
  // A chart is a visual trace, not a simulation data store. Consecutive
  // identical coordinates add no visible information, but can occur at every
  // step for vector-valued profiles and grow the trace by millions of points.
  if (previous && previous.x === point.x && previous.y === point.y && previous.colorCode === point.colorCode) {
    return;
  }
  series.points.push(point);
}

function sanitizeSliderWidgetOptions(widget) {
  const parseFinite = (value, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };
  const allowedNames = new Set(sliderBindableNodeNames(widget.id, widget.source));
  widget.source = String(widget.source ?? "");
  if (widget.source && !allowedNames.has(widget.source)) {
    widget.source = "";
  }
  widget.min = parseFinite(widget.min, 0);
  widget.max = parseFinite(widget.max, 100);
  if (widget.max < widget.min) {
    const tmp = widget.min;
    widget.min = widget.max;
    widget.max = tmp;
  }
  widget.step = Math.abs(parseFinite(widget.step, 1));
  if (!Number.isFinite(widget.step) || widget.step <= 0) {
    widget.step = 1;
  }
  widget.value = parseFinite(widget.value, widget.min);
  if (widget.value < widget.min) {
    widget.value = widget.min;
  }
  if (widget.value > widget.max) {
    widget.value = widget.max;
  }
}

function numericWidgetDimension(value, fallback = 1) {
  const numeric = Math.floor(Number(value));
  return Number.isFinite(numeric) ? clamp(numeric, 1, 100) : fallback;
}

function numericWidgetMatrix(value, rows, cols) {
  const numberOrZero = (candidate) => Number.isFinite(Number(candidate)) ? Number(candidate) : 0;
  return Array.from({ length: rows }, (_row, row) => Array.from({ length: cols }, (_col, col) => {
    if (Array.isArray(value)) {
      if (Array.isArray(value[row])) {
        return numberOrZero(value[row][col]);
      }
      if (col === 0) {
        return numberOrZero(value[row]);
      }
      return 0;
    }
    return row === 0 && col === 0 ? numberOrZero(value) : 0;
  }));
}

function numericWidgetValueFromMatrix(matrix, rows, cols) {
  if (rows === 1 && cols === 1) {
    return matrix[0][0];
  }
  if (cols === 1) {
    return matrix.map((row) => row[0]);
  }
  return matrix;
}

function normalizeNumericWidgetValue(value, rows, cols) {
  return numericWidgetValueFromMatrix(numericWidgetMatrix(value, rows, cols), rows, cols);
}

function sanitizeNumericWidgetOptions(widget) {
  const allowedNames = new Set(sliderBindableNodeNames(widget.id, widget.source));
  widget.source = String(widget.source ?? "");
  if (widget.source && !allowedNames.has(widget.source)) {
    widget.source = "";
  }
  widget.inputRows = numericWidgetDimension(widget.inputRows);
  widget.inputCols = numericWidgetDimension(widget.inputCols);
  widget.value = normalizeNumericWidgetValue(widget.value, widget.inputRows, widget.inputCols);
}

function sanitizeButtonWidgetOptions(widget) {
  const allowedNames = new Set(buttonBindableNodeNames(widget.id, widget.source));
  widget.source = String(widget.source ?? "");
  if (widget.source && !allowedNames.has(widget.source)) {
    widget.source = "";
  }
  const normalizedValue = widget.value === true || widget.value === "true" || widget.value === 1 || widget.value === "1";
  const normalizedInitialValue = widget.initialValue === true || widget.initialValue === "true" || widget.initialValue === 1 || widget.initialValue === "1";
  widget.value = normalizedValue;
  widget.initialValue = normalizedInitialValue;
  widget.falseLabel = String(widget.falseLabel ?? "").trim();
  widget.trueLabel = String(widget.trueLabel ?? "").trim();
}

function normalizeSelectWidgetOptions(options) {
  const normalized = Array.isArray(options)
    ? options.map((option, idx) => ({
      label: String(option?.label ?? "").trim() || t("widget.selectOption.n", { index: idx + 1 }),
      value: Number.isFinite(Number(option?.value)) ? Number(option.value) : idx,
    }))
    : [];
  if (normalized.length === 0) {
    normalized.push(
      { label: t("widget.selectOption.1"), value: 0 },
      { label: t("widget.selectOption.2"), value: 1 },
    );
  }
  return normalized;
}

function sanitizeSelectWidgetOptions(widget) {
  const allowedNames = new Set(selectBindableNodeNames(widget.id, widget.source));
  widget.source = String(widget.source ?? "");
  if (widget.source && !allowedNames.has(widget.source)) {
    widget.source = "";
  }
  widget.options = normalizeSelectWidgetOptions(widget.options);
  const allowedValues = new Set(widget.options.map((option) => option.value));
  const numericValue = Number(widget.value);
  widget.value = allowedValues.has(numericValue) ? numericValue : widget.options[0].value;
}

function sanitizeTextWidgetOptions(widget) {
  const allowedNames = new Set(graph.nodes.filter((n) => n.output).map((n) => n.name));
  widget.source = String(widget.source ?? "");
  if (widget.source && !allowedNames.has(widget.source)) {
    widget.source = "";
  }
  widget.mappings = Array.isArray(widget.mappings)
    ? widget.mappings.map((mapping) => ({
      value: Number.isFinite(Number(mapping?.value)) ? Number(mapping.value) : 0,
      label: String(mapping?.label ?? ""),
    }))
    : [];
}

function isFiniteMatrix(value) {
  return Array.isArray(value)
    && value.length >= 0
    && value.every((row) => Array.isArray(row))
    && (value.length === 0 || value.every((row) => row.length === value[0].length))
    && value.every((row) => row.every((item) => isFiniteScalar(item)));
}

function snapSliderValue(value, min, max, step) {
  const raw = Number(value);
  const minVal = Number(min);
  const maxVal = Number(max);
  const stepVal = Math.abs(Number(step));
  if (!Number.isFinite(raw) || !Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    return 0;
  }
  const clamped = clamp(raw, minVal, maxVal);
  if (!Number.isFinite(stepVal) || stepVal <= 0) {
    return clamped;
  }
  const snapped = minVal + Math.round((clamped - minVal) / stepVal) * stepVal;
  const stepText = String(stepVal);
  const dotIndex = stepText.indexOf(".");
  const decimals = dotIndex >= 0 ? stepText.length - dotIndex - 1 : 0;
  return Number(clamp(snapped, minVal, maxVal).toFixed(Math.min(10, decimals)));
}

function applyWidgetDrivenNodeValues() {
  graph.nodes.forEach((node) => {
    node.externalValueEnabled = false;
    node.externalValue = null;
  });
  graph.widgets.forEach((widget) => {
    if (widget.type === "slider") {
      applySliderWidgetValueToNode(widget);
    } else if (widget.type === "button") {
      applyButtonWidgetValueToNode(widget);
    } else if (widget.type === "select") {
      applySelectWidgetValueToNode(widget);
    } else if (widget.type === "numeric") {
      applyNumericWidgetValueToNode(widget);
    }
  });
}

function applyNumericWidgetValueToNode(widget) {
  if (!widget || widget.type !== "numeric") {
    return;
  }
  sanitizeNumericWidgetOptions(widget);
  if (!widget.source) {
    return;
  }
  const node = getNodeByName(widget.source);
  if (!canBindSliderToNode(node)) {
    return;
  }
  node.externalValueEnabled = true;
  node.externalValue = widget.value;
  node.computedValue = widget.value;
  node.computedError = "";
}

function applySliderWidgetValueToNode(widget) {
  if (!widget || widget.type !== "slider") {
    return;
  }
  sanitizeSliderWidgetOptions(widget);
  if (!widget.source) {
    return;
  }
  const node = getNodeByName(widget.source);
  if (!canBindSliderToNode(node)) {
    return;
  }
  const value = Number(widget.value);
  node.externalValueEnabled = true;
  node.externalValue = value;
  node.computedValue = value;
  node.computedError = "";
}

function applyButtonWidgetValueToNode(widget) {
  if (!widget || widget.type !== "button") {
    return;
  }
  sanitizeButtonWidgetOptions(widget);
  if (!widget.source) {
    return;
  }
  const node = getNodeByName(widget.source);
  if (!canBindButtonToNode(node)) {
    return;
  }
  const value = widget.value ? 1 : 0;
  node.externalValueEnabled = true;
  node.externalValue = value;
  node.computedValue = value;
  node.computedError = "";
}

function applySelectWidgetValueToNode(widget) {
  if (!widget || widget.type !== "select") {
    return;
  }
  sanitizeSelectWidgetOptions(widget);
  if (!widget.source) {
    return;
  }
  const node = getNodeByName(widget.source);
  if (!canBindSliderToNode(node)) {
    return;
  }
  const value = Number(widget.value);
  node.externalValueEnabled = true;
  node.externalValue = value;
  node.computedValue = value;
  node.computedError = "";
}

function resetModelExternalValues(model) {
  (model?.nodes || []).forEach((node) => {
    node.externalValueEnabled = false;
    node.externalValue = null;
  });
}

function applyRuntimeModelInputOverrides(model, inputValueMap = new Map()) {
  resetModelExternalValues(model);
  inputValueMap.forEach((value, name) => {
    const node = getModelNodeByName(model, name);
    if (!node) {
      return;
    }
    node.externalValueEnabled = true;
    node.externalValue = value;
    node.computedValue = value;
    node.computedError = "";
  });
}

function drawXYChart(canvas, seriesList = [], options = null) {
  const coordinateText = (x, y) => t("widget.xyCursorCoordinates", { x: formatNumberValue(x), y: formatNumberValue(y) });
  globalThis.STGraphXXYChartTooltip?.update(canvas, null, coordinateText);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }
  const drawRoundedRectPath = (x, y, w, h, r) => {
    const radius = Math.max(0, Math.min(r, w / 2, h / 2));
    if (typeof ctx.roundRect === "function") {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, radius);
      return;
    }
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
  };
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  const activeSeries = (Array.isArray(seriesList) ? seriesList : [])
    .map((s, idx) => ({
      label: String(s?.label ?? ""),
      color: /^#[0-9a-fA-F]{6}$/.test(String(s?.color ?? "")) ? String(s.color) : defaultChartSeriesColor(idx),
      pointColor: /^#[0-9a-fA-F]{6}$/.test(String(s?.pointColor ?? "")) ? String(s.pointColor) : (/^#[0-9a-fA-F]{6}$/.test(String(s?.color ?? "")) ? String(s.color) : defaultChartSeriesColor(idx)),
      showLine: s?.showLine !== false,
      lineWidth: Number.isFinite(Number(s?.lineWidth)) ? clamp(Number(s.lineWidth), 1, 8) : 2.2,
      lineStyle: normalizeChartLineStyle(s?.lineStyle),
      barMode: normalizeChartBarMode(s?.barMode, s?.showBars),
      showBars: normalizeChartBarMode(s?.barMode, s?.showBars) !== "none",
      barColor: /^#[0-9a-fA-F]{6}$/.test(String(s?.barColor ?? "")) ? String(s.barColor) : (/^#[0-9a-fA-F]{6}$/.test(String(s?.color ?? "")) ? String(s.color) : defaultChartSeriesColor(idx)),
      barWidth: Number.isFinite(Number(s?.barWidth)) ? clamp(Number(s.barWidth), 1, 40) : 2.2,
      showArea: s?.showArea === true,
      areaColor: /^#[0-9a-fA-F]{6}$/.test(String(s?.areaColor ?? "")) ? String(s.areaColor) : (/^#[0-9a-fA-F]{6}$/.test(String(s?.color ?? "")) ? String(s.color) : defaultChartSeriesColor(idx)),
      pointMode: normalizeChartPointMode(s?.pointMode, s?.showPoints),
      pointShape: normalizeChartPointShape(s?.pointShape),
      pointSize: Number.isFinite(Number(s?.pointSize)) ? clamp(Number(s.pointSize), 1, 12) : 2.4,
      // Series points are normalized when the widget is loaded or edited.
      // Keep their identity while drawing: copying every point for every
      // refresh makes a long chart needlessly expensive.
      points: Array.isArray(s?.points) ? s.points : [],
    }))
    .filter((s) => s.points.length > 0 && (s.showLine || s.showBars || s.showArea || s.pointMode !== "none"));

  if (activeSeries.length < 1) {
    return;
  }

  const parseAxisLimit = (value) => {
    if (value == null) {
      return null;
    }
    if (typeof value === "string") {
      const trimmed = value.trim().toLowerCase();
      if (!trimmed || trimmed === "auto") {
        return null;
      }
    }
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  };

  const cfg = {
    xMin: parseAxisLimit(options?.xMin),
    xMax: parseAxisLimit(options?.xMax),
    yMin: parseAxisLimit(options?.yMin),
    yMax: parseAxisLimit(options?.yMax),
    xGridStep: parseAxisLimit(options?.xGridStep),
    yGridStep: parseAxisLimit(options?.yGridStep),
    xAxisLabel: String(options?.xAxisLabel ?? "").trim(),
    yAxisLabel: String(options?.yAxisLabel ?? "").trim(),
    showGrid: options?.showGrid !== false,
    showAxes: options?.showAxes !== false,
    legendPosition: ["none", "top-right", "top-left", "bottom-right", "bottom-left"].includes(String(options?.legendPosition ?? ""))
      ? String(options.legendPosition)
      : "top-right",
  };
  const fontSize = Number.isFinite(Number(options?.fontSize))
    ? clamp(Math.round(Number(options.fontSize)), 8, 24)
    : 11;
  const chartFont = `${fontSize}px "Noto Sans", "DejaVu Sans", "Liberation Sans", Arial, sans-serif`;

  let minX = activeSeries[0].points[0].x;
  let maxX = activeSeries[0].points[0].x;
  let minY = activeSeries[0].points[0].y;
  let maxY = activeSeries[0].points[0].y;
  activeSeries.forEach((series) => {
    series.points.forEach((p) => {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    });
  });
  if (activeSeries.some((series) => series.showBars || series.showArea)) {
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
  [minX, maxX] = applyAxisBounds(minX, maxX, cfg.xMin, cfg.xMax);
  [minY, maxY] = applyAxisBounds(minY, maxY, cfg.yMin, cfg.yMax);
  if (minX === maxX) {
    minX -= 1;
    maxX += 1;
  }
  if (minY === maxY) {
    minY -= 1;
    maxY += 1;
  }

  const niceStep = (span, approxTicks = 5) => {
    const raw = Math.abs(span) / Math.max(1, approxTicks);
    if (!Number.isFinite(raw) || raw <= 0) {
      return 1;
    }
    const power = 10 ** Math.floor(Math.log10(raw));
    const scaled = raw / power;
    let base = 1;
    if (scaled <= 1) {
      base = 1;
    } else if (scaled <= 2) {
      base = 2;
    } else if (scaled <= 5) {
      base = 5;
    } else {
      base = 10;
    }
    return base * power;
  };

  const buildTicks = (min, max, approxTicks = 5, requestedStep = null) => {
    const span = max - min;
    if (!Number.isFinite(span) || span <= 0) {
      return [min];
    }
    const step = Number.isFinite(requestedStep) && requestedStep > 0
      ? requestedStep
      : niceStep(span, approxTicks);
    const start = Math.ceil(min / step) * step;
    const ticks = [min];
    const maxTickCount = 500;
    for (let value = start, count = 0; value < max && count < maxTickCount; value += step, count += 1) {
      if (Math.abs(value - min) < step * 0.25 || Math.abs(value - max) < step * 0.25) {
        continue;
      }
      ticks.push(Number(value.toFixed(12)));
    }
    ticks.push(max);
    return ticks.filter((value, index, arr) => index === 0 || Math.abs(value - arr[index - 1]) > step * 0.25);
  };

  ctx.font = chartFont;
  const provisionalXTicks = buildTicks(minX, maxX, Math.max(4, Math.floor((width - 48) / 90)), cfg.xGridStep);
  const provisionalYTicks = buildTicks(minY, maxY, Math.max(4, Math.floor((height - 48) / 60)), cfg.yGridStep);
  const maxYLabelWidth = provisionalYTicks.reduce((max, tick) => {
    const label = formatNumberValue(tick);
    return Math.max(max, ctx.measureText(label).width);
  }, 0);
  const leftPad = Math.max(30, Math.ceil(maxYLabelWidth) + 14 + (cfg.yAxisLabel ? fontSize + 8 : 0));
  const rightPad = 24;
  const topPad = 24;
  const bottomPad = Math.max(30, fontSize + (cfg.xAxisLabel ? 36 : 19));
  const plotW = Math.max(10, width - leftPad - rightPad);
  const plotH = Math.max(10, height - topPad - bottomPad);
  globalThis.STGraphXXYChartTooltip?.update(canvas, { leftPad, topPad, plotW, plotH, minX, maxX, minY, maxY }, coordinateText);

  if (cfg.showAxes) {
    ctx.strokeStyle = "#c4d3df";
    ctx.lineWidth = 1;
    ctx.strokeRect(leftPad, topPad, plotW, plotH);
  }

  const sx = (x) => leftPad + ((x - minX) / (maxX - minX)) * plotW;
  const sy = (y) => topPad + plotH - ((y - minY) / (maxY - minY)) * plotH;
  const xTicks = buildTicks(minX, maxX, Math.max(4, Math.floor(plotW / 90)), cfg.xGridStep);
  const yTicks = buildTicks(minY, maxY, Math.max(4, Math.floor(plotH / 60)), cfg.yGridStep);
  const chartPointBudget = Math.max(200, Math.floor(plotW * 2));
  const sampleSeriesPoints = (points) => {
    if (!Array.isArray(points) || points.length <= chartPointBudget) {
      return points;
    }
    const stride = Math.max(1, Math.ceil(points.length / chartPointBudget));
    const sampled = [];
    for (let i = 0; i < points.length; i += stride) {
      sampled.push(points[i]);
    }
    if (sampled[sampled.length - 1] !== points[points.length - 1]) {
      sampled.push(points[points.length - 1]);
    }
    return sampled;
  };
  const denseScatterThreshold = Math.max(2_000, Math.floor(plotW * plotH * 0.12));
  const drawPointMarker = (x, y, size, shape) => {
    if (size <= 1) { ctx.fillRect(Math.round(x - 1), Math.round(y - 1), 2, 2); return; }
    if (shape === "cross") {
      ctx.beginPath(); ctx.lineWidth = Math.max(1, size * 0.45);
      ctx.strokeStyle = ctx.fillStyle;
      ctx.moveTo(x - size, y - size); ctx.lineTo(x + size, y + size);
      ctx.moveTo(x + size, y - size); ctx.lineTo(x - size, y + size); ctx.stroke(); return;
    }
    if (shape === "square") { ctx.fillRect(x - size, y - size, size * 2, size * 2); return; }
    ctx.beginPath();
    if (shape === "diamond") { ctx.moveTo(x, y - size); ctx.lineTo(x + size, y); ctx.lineTo(x, y + size); ctx.lineTo(x - size, y); ctx.closePath(); ctx.fill(); return; }
    if (shape === "triangle") { ctx.moveTo(x, y - size); ctx.lineTo(x + size, y + size); ctx.lineTo(x - size, y + size); ctx.closePath(); ctx.fill(); return; }
    ctx.arc(x, y, size, 0, Math.PI * 2); ctx.fill();
  };
  const drawScatterPoints = (series) => {
    const points = series.points;
    if (points.length <= denseScatterThreshold) {
      points.forEach((p) => {
        ctx.fillStyle = Number.isFinite(p.colorCode)
          ? defaultChartSeriesColor(Math.trunc(p.colorCode))
          : (series.pointColor || series.color);
        const x = sx(p.x);
        const y = sy(p.y);
        drawPointMarker(x, y, series.pointSize, series.pointShape);
      });
      return;
    }

    // At this density individual discs cannot be distinguished. Draw one
    // marker per occupied pixel instead, retaining the visible distribution
    // while avoiding a canvas operation for every historical observation.
    const occupiedPixels = new Map();
    points.forEach((p) => {
      const x = Math.round(sx(p.x));
      const y = Math.round(sy(p.y));
      if (x >= leftPad && x <= leftPad + plotW && y >= topPad && y <= topPad + plotH) {
        occupiedPixels.set(y * width + x, Number.isFinite(p.colorCode)
          ? defaultChartSeriesColor(Math.trunc(p.colorCode))
          : (series.pointColor || series.color));
      }
    });
    occupiedPixels.forEach((pointColor, pixel) => {
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      ctx.fillStyle = pointColor;
      ctx.fillRect(x, y, 1, 1);
    });
  };

  if (cfg.showGrid) {
    ctx.strokeStyle = "#d3dee8";
    ctx.lineWidth = 1;
    xTicks.slice(1, -1).forEach((tick) => {
      const gx = sx(tick);
      ctx.beginPath();
      ctx.moveTo(gx, topPad);
      ctx.lineTo(gx, topPad + plotH);
      ctx.stroke();
    });
    yTicks.slice(1, -1).forEach((tick) => {
      const gy = sy(tick);
      ctx.beginPath();
      ctx.moveTo(leftPad, gy);
      ctx.lineTo(leftPad + plotW, gy);
      ctx.stroke();
    });
  }

  if (cfg.showAxes) {
    ctx.strokeStyle = "#aebfd0";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(leftPad, topPad + plotH);
    ctx.lineTo(leftPad + plotW, topPad + plotH);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(leftPad, topPad);
    ctx.lineTo(leftPad, topPad + plotH);
    ctx.stroke();
  }

  activeSeries.forEach((series, s) => {
    const color = series.color || defaultChartSeriesColor(s);
    // Decimation is appropriate for a continuous path. Dense scatter plots
    // instead use a pixel representation, which retains the distribution
    // without discarding the underlying samples.
    const linePoints = (series.showLine || series.showArea) ? sampleSeriesPoints(series.points) : [];
    if (series.showArea && linePoints.length > 0) {
      const baseline = sy(0);
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = series.areaColor || color;
      ctx.beginPath();
      ctx.moveTo(sx(linePoints[0].x), baseline);
      linePoints.forEach((p) => ctx.lineTo(sx(p.x), sy(p.y)));
      ctx.lineTo(sx(linePoints[linePoints.length - 1].x), baseline);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    if (series.showBars) {
      ctx.strokeStyle = series.barColor || color;
      ctx.lineWidth = series.barWidth;
      ctx.setLineDash([]);
      const baseline = sy(0);
      const barPoints = series.barMode === "last"
        ? [series.points[series.points.length - 1]].filter(Boolean)
        : sampleSeriesPoints(series.points);
      barPoints.forEach((p) => {
        const x = sx(p.x);
        const y = sy(p.y);
        ctx.beginPath();
        ctx.moveTo(x, baseline);
        ctx.lineTo(x, y);
        ctx.stroke();
      });
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = series.lineWidth;
    ctx.setLineDash(chartLineDash(series.lineStyle));
    if (series.showLine) {
      ctx.beginPath();
      let moved = false;
      linePoints.forEach((p) => {
        const x = sx(p.x);
        const y = sy(p.y);
        if (!moved) {
          ctx.moveTo(x, y);
          moved = true;
        } else {
          ctx.lineTo(x, y);
        }
      });
      if (moved) {
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    if (series.pointMode !== "none") {
      ctx.fillStyle = series.pointColor || color;
      if (series.pointMode === "last") {
        const p = series.points[series.points.length - 1];
        if (!p) {
          return;
        }
        const x = sx(p.x);
        const y = sy(p.y);
        ctx.fillStyle = Number.isFinite(p.colorCode)
          ? defaultChartSeriesColor(Math.trunc(p.colorCode))
          : (series.pointColor || color);
        drawPointMarker(x, y, series.pointSize, series.pointShape);
      } else {
        drawScatterPoints(series);
      }
    }
  });

  if (cfg.showAxes) {
    ctx.strokeStyle = "#b8c8d8";
    ctx.lineWidth = 1;
    xTicks.forEach((tick) => {
      const x = sx(tick);
      ctx.beginPath();
      ctx.moveTo(x, topPad + plotH);
      ctx.lineTo(x, topPad + plotH + 4);
      ctx.stroke();
    });
    yTicks.forEach((tick) => {
      const y = sy(tick);
      ctx.beginPath();
      ctx.moveTo(leftPad - 4, y);
      ctx.lineTo(leftPad, y);
      ctx.stroke();
    });

    ctx.fillStyle = "#4e6072";
    ctx.textBaseline = "top";
    ctx.textAlign = "center";
    xTicks.forEach((tick, index) => {
      const label = formatNumberValue(tick);
      const x = sx(tick);
      if (index === 0) {
        ctx.textAlign = "left";
        ctx.fillText(label, leftPad, topPad + plotH + 8);
      } else if (index === xTicks.length - 1) {
        ctx.textAlign = "right";
        ctx.fillText(label, leftPad + plotW, topPad + plotH + 8);
      } else {
        ctx.textAlign = "center";
        ctx.fillText(label, x, topPad + plotH + 8);
      }
    });
    ctx.textAlign = "right";
    yTicks.forEach((tick, index) => {
      const label = formatNumberValue(tick);
      const y = sy(tick);
      if (index === 0) {
        ctx.fillText(label, leftPad - 8, topPad + plotH - 6);
      } else if (index === yTicks.length - 1) {
        ctx.fillText(label, leftPad - 8, topPad - 6);
      } else {
        ctx.fillText(label, leftPad - 8, y - 6);
      }
    });
    if (cfg.xAxisLabel) {
      ctx.textAlign = "center";
      ctx.fillText(cfg.xAxisLabel, leftPad + plotW / 2, topPad + plotH + fontSize + 16);
    }
    if (cfg.yAxisLabel) {
      ctx.save();
      ctx.translate(fontSize, topPad + plotH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = "center";
      ctx.fillText(cfg.yAxisLabel, 0, 0);
      ctx.restore();
    }
  }

  const legendSeries = [];
  const seenLegendLabels = new Set();
  activeSeries.forEach((series, idx) => {
    const key = String(series.label || `s${idx + 1}`);
    if (seenLegendLabels.has(key)) {
      return;
    }
    seenLegendLabels.add(key);
    legendSeries.push({ ...series, legendIndex: idx });
  });
  const visibleLegend = legendSeries.slice(0, 10);
  if (cfg.legendPosition !== "none" && visibleLegend.length > 0) {
  ctx.font = chartFont;
    const sampleWidth = 18;
    const sampleGap = 8;
    const rowHeight = Math.max(18, fontSize + 7);
    const legendPaddingX = 10;
    const legendPaddingY = 8;
    const maxLabelWidth = visibleLegend.reduce((max, series, idx) => {
      return Math.max(max, ctx.measureText(series.label || `s${idx + 1}`).width);
    }, 0);
    const legendWidth = Math.ceil(legendPaddingX * 2 + sampleWidth + sampleGap + maxLabelWidth);
    const legendHeight = Math.ceil(legendPaddingY * 2 + visibleLegend.length * rowHeight);
    let legendLeft = leftPad + plotW - legendWidth - 8;
    let legendTop = topPad + 8;
    if (cfg.legendPosition === "top-left") {
      legendLeft = leftPad + 8;
      legendTop = topPad + 8;
    } else if (cfg.legendPosition === "bottom-right") {
      legendLeft = leftPad + plotW - legendWidth - 8;
      legendTop = topPad + plotH - legendHeight - 8;
    } else if (cfg.legendPosition === "bottom-left") {
      legendLeft = leftPad + 8;
      legendTop = topPad + plotH - legendHeight - 8;
    }

    ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
    ctx.strokeStyle = "#d2dde7";
    ctx.lineWidth = 1;
    drawRoundedRectPath(legendLeft, legendTop, legendWidth, legendHeight, 8);
    ctx.fill();
    ctx.stroke();

    visibleLegend.forEach((series, idx) => {
      const rowY = legendTop + legendPaddingY + idx * rowHeight + rowHeight / 2;
      const sampleX = legendLeft + legendPaddingX;
      ctx.strokeStyle = series.color || defaultChartSeriesColor(series.legendIndex ?? idx);
      ctx.lineWidth = series.lineWidth || 2.2;
      ctx.setLineDash(chartLineDash(series.lineStyle));
      ctx.beginPath();
      ctx.moveTo(sampleX, rowY);
      ctx.lineTo(sampleX + sampleWidth, rowY);
      ctx.stroke();
      ctx.setLineDash([]);
      if (series.pointMode !== "none") {
        ctx.fillStyle = series.pointColor || series.color || defaultChartSeriesColor(series.legendIndex ?? idx);
        ctx.beginPath();
        ctx.arc(sampleX + sampleWidth / 2, rowY, Math.min(3, series.pointSize || 2.4), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "#334b60";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(series.label || `s${idx + 1}`, sampleX + sampleWidth + sampleGap, rowY);
    });
    ctx.textBaseline = "top";
  }
}

function updateXYWidgetsFromComputedValues(timeValue = null, nodeMap = buildNodeNameMap()) {
  const currentTime = Number(
    Number.isFinite(Number(timeValue)) ? timeValue : graph.execution.currentTime,
  );
  graph.widgets.forEach((widget) => {
    if (widget.type !== "xychart") {
      return;
    }
    ensureWidgetXYRuntimeData(widget);
    widget.xyPairs.forEach((pair) => {
      if (!chartPairIsAllowed(pair, nodeMap, widget.outputOnly)) return;
      if (chartPairUsesMatrix(pair)) {
        const matrix = nodeMap.get(pair.matrixSource)?.computedValue;
        pair.instantSeriesData = pair.showInstantProfile
          ? buildChartMatrixInstantSeriesDefinitions(pair, matrix)
          : [];
        if (pair.showTimeSeries) {
          const seriesDefs = buildChartMatrixSeriesDefinitions(pair, matrix);
          seriesDefs.forEach((seriesDef, idx) => {
            if (!pair.seriesData[idx] || pair.seriesData[idx].label !== seriesDef.label) {
              pair.seriesData[idx] = { label: seriesDef.label, points: [] };
            }
            appendChartSeriesPoint(pair.seriesData[idx], seriesDef.point);
          });
          if (pair.seriesData.length > seriesDefs.length) {
            pair.seriesData = pair.seriesData.slice(0, seriesDefs.length);
          }
        } else {
          pair.seriesData = [];
        }
        return;
      }
      const xVal = pair.xSource === "time"
        ? currentTime
        : nodeMap.get(pair.xSource)?.computedValue;
      const yVal = pair.ySource === "time"
        ? currentTime
        : nodeMap.get(pair.ySource)?.computedValue;
      if (pair.showInstantProfile) {
        pair.instantSeriesData = buildChartPairInstantSeriesDefinitions(pair, xVal, yVal);
      } else {
        pair.instantSeriesData = [];
      }
      if (pair.showTimeSeries) {
        const seriesDefs = buildChartPairSeriesDefinitions(pair, xVal, yVal);
        if (seriesDefs.length === 0) {
          return;
        }
        if (!Array.isArray(pair.seriesData)) {
          pair.seriesData = [];
        }
        seriesDefs.forEach((seriesDef, idx) => {
          if (!pair.seriesData[idx] || pair.seriesData[idx].label !== seriesDef.label) {
            pair.seriesData[idx] = { label: seriesDef.label, points: [] };
          }
          appendChartSeriesPoint(pair.seriesData[idx], seriesDef.point);
        });
        if (pair.seriesData.length > seriesDefs.length) {
          pair.seriesData = pair.seriesData.slice(0, seriesDefs.length);
        }
      } else {
        pair.seriesData = [];
      }
    });
  });
}

function updateTableWidgetsFromComputedValues(timeValue = null, nodeMap = buildNodeNameMap()) {
  const currentTime = Number(
    Number.isFinite(Number(timeValue)) ? timeValue : graph.execution.currentTime,
  );
  graph.widgets.forEach((widget) => {
    if (widget.type !== "table") {
      return;
    }
    sanitizeWidgetColumns(widget);
    sanitizeTableWidgetOptions(widget);
    if (!widget.showHistory) {
      return;
    }
    const displayedCols = widget.outputOnly
      ? widget.columns.filter((name) => name === "time" || nodeMap.get(name)?.output)
      : widget.columns.slice();
    const values = {};
    displayedCols.forEach((colName) => {
      if (colName === "time") {
        values.time = { value: currentTime };
        return;
      }
      const node = nodeMap.get(colName);
      if (!node) {
        values[colName] = { value: null };
        return;
      }
      if (node.computedError) {
        values[colName] = { error: node.computedError };
        return;
      }
      values[colName] = { value: cloneTableHistoryValue(node.computedValue) };
    });
    // A preview and the first timed evaluation can target the same instant.
    // Keep a history row per simulation time, updating it if that instant is
    // evaluated again instead of displaying a duplicate first value.
    const previousRow = widget.rows[widget.rows.length - 1];
    const previousTime = Number(previousRow?.timeValue ?? previousRow?.values?.time?.value);
    if (Number.isFinite(currentTime) && previousTime === currentTime) {
      previousRow.values = values;
      previousRow.timeValue = currentTime;
    } else {
      widget.rows.push({ timeValue: currentTime, values });
    }
  });
}

function clearAllXYChartPoints() {
  graph.widgets.forEach((widget) => {
    if (widget.type === "xychart") {
      sanitizeWidgetXYPairs(widget);
      widget.xyPairs.forEach((pair) => {
        pair.points = [];
        pair.seriesData = [];
        pair.instantSeriesData = [];
      });
    }
  });
}

function clearAllTableWidgetRows() {
  graph.widgets.forEach((widget) => {
    if (widget.type === "table") {
      sanitizeTableWidgetOptions(widget);
      widget.rows = [];
    }
  });
}

function copyTextToClipboard(text) {
  const content = String(text ?? "");
  if (!content) {
    return Promise.resolve(false);
  }
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    return navigator.clipboard.writeText(content).then(() => true).catch(() => false);
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = content;
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return Promise.resolve(Boolean(ok));
  } catch (_err) {
    return Promise.resolve(false);
  }
}

async function copyCanvasImageToClipboard(canvas) {
  if (!canvas?.toBlob || !navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    return false;
  }
  let blob = null;
  try {
    blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  } catch (_err) {
    return false;
  }
  if (!blob) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return true;
  } catch (_err) {
    return false;
  }
}

function renderMatrixGrid(body, widget, matrix) {
  const rowCount = matrix.length;
  const colCount = rowCount > 0 ? matrix[0].length : 0;
  const displayRows = widget.displayRows ?? rowCount;
  const displayCols = widget.displayCols ?? colCount;
  const grid = document.createElement("div");
  grid.className = "matrix-widget-grid";
  const showIndices = widget.showIndices !== false;
  const headerOffset = showIndices ? 1 : 0;
  const availableWidth = Math.max(40, Math.floor(widget.width - 16));
  const availableHeight = Math.max(40, Math.floor(widget.height - 44));
  const fitSize = Math.floor(Math.min(
    availableWidth / Math.max(1, displayCols + headerOffset),
    availableHeight / Math.max(1, displayRows + headerOffset),
  ));
  const cellSize = widget.autoFitCells
    ? clamp(fitSize || widget.cellSize, 2, 96)
    : clamp(Number(widget.cellSize) || 28, 2, 96);
  grid.style.setProperty("--matrix-cell-size", `${cellSize}px`);
  grid.style.setProperty("--matrix-font-size", `${Math.min(widget.fontSize, Math.max(0, Math.floor(cellSize * 0.45)))}px`);
  grid.style.gridTemplateColumns = `repeat(${Math.max(1, displayCols + headerOffset)}, ${cellSize}px)`;
  grid.style.width = `${Math.max(1, displayCols + headerOffset) * cellSize}px`;
  if (showIndices) {
    const corner = document.createElement("div");
    corner.className = "matrix-widget-cell matrix-widget-index";
    corner.textContent = "";
    grid.appendChild(corner);
    for (let colIdx = 0; colIdx < displayCols; colIdx += 1) {
      const th = document.createElement("div");
      th.className = "matrix-widget-cell matrix-widget-index";
      th.textContent = String(colIdx);
      grid.appendChild(th);
    }
  }

  const valueRange = matrixValueRange(matrix, rowCount, colCount, widget);
  for (let rowIdx = 0; rowIdx < displayRows; rowIdx += 1) {
    if (showIndices) {
      const rowHeader = document.createElement("div");
      rowHeader.className = "matrix-widget-cell matrix-widget-index";
      rowHeader.textContent = String(rowIdx);
      grid.appendChild(rowHeader);
    }
    for (let colIdx = 0; colIdx < displayCols; colIdx += 1) {
      const value = rowIdx < rowCount && colIdx < colCount ? matrix[rowIdx][colIdx] : null;
      const td = document.createElement("div");
      td.className = "matrix-widget-cell matrix-widget-value";
      td.textContent = widget.showNumericValues && value != null ? formatComputedValue(value) : "";
      const bg = value != null
        ? matrixCellBackgroundColor(
          value,
          valueRange.min,
          valueRange.max,
          widget.colorScheme,
          valueRange.fixed,
        )
        : "";
      if (bg) {
        td.style.backgroundColor = bg;
      }
      grid.appendChild(td);
    }
  }
  body.appendChild(grid);
}

function matrixSurfaceDimensions(matrix, widget) {
  return {
    rows: Math.min(matrix.length, widget.displayRows ?? matrix.length),
    cols: Math.min(matrix[0]?.length ?? 0, widget.displayCols ?? (matrix[0]?.length ?? 0)),
  };
}

function matrixSurfaceRange(matrix, rows, cols, widget) {
  return matrixValueRange(matrix, rows, cols, widget);
}

function matrixValueRange(matrix, rows, cols, widget) {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const value = matrix[row]?.[col];
      if (Number.isFinite(value)) {
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { min: 0, max: 0, fixed: false };
  }
  const hasMin = Number.isFinite(widget.valueMin);
  const hasMax = Number.isFinite(widget.valueMax);
  return {
    min: hasMin ? widget.valueMin : min,
    max: hasMax ? widget.valueMax : max,
    fixed: hasMin || hasMax,
  };
}

function sampledIndices(length, limit = 72) {
  if (length <= limit) {
    return Array.from({ length }, (_unused, index) => index);
  }
  const step = Math.ceil((length - 1) / (limit - 1));
  const indices = [];
  for (let index = 0; index < length; index += step) {
    indices.push(index);
  }
  if (indices[indices.length - 1] !== length - 1) {
    indices.push(length - 1);
  }
  return indices;
}

function drawMatrixSurfaceCanvas(canvas, widget, matrix) {
  const ctx = canvas.getContext("2d");
  const { rows, cols } = matrixSurfaceDimensions(matrix, widget);
  const range = matrixSurfaceRange(matrix, rows, cols, widget);
  if (!ctx || rows < 2 || cols < 2 || !range) {
    return false;
  }
  const width = Math.max(80, Math.floor(widget.width - 16));
  const height = Math.max(80, Math.floor(widget.height - (widget.showTitleBar === false ? 16 : 44)));
  canvas.width = width;
  canvas.height = height;
  canvas.className = "matrix-surface-canvas";

  const azimuth = (widget.surfaceAzimuth * Math.PI) / 180;
  const elevation = (widget.surfaceElevation * Math.PI) / 180;
  const cosAzimuth = Math.cos(azimuth);
  const sinAzimuth = Math.sin(azimuth);
  const cosElevation = Math.cos(elevation);
  const sinElevation = Math.sin(elevation);
  const rowIndices = sampledIndices(rows);
  const colIndices = sampledIndices(cols);
  const points = [];
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const span = range.max - range.min || 1;

  rowIndices.forEach((row, rowIndex) => {
    points[rowIndex] = [];
    colIndices.forEach((col, colIndex) => {
      const rawValue = Number(matrix[row]?.[col]);
      const value = Number.isFinite(rawValue) ? rawValue : range.min;
      const normalized = (value - range.min) / span;
      const x = cols > 1 ? (col / (cols - 1)) - 0.5 : 0;
      const y = rows > 1 ? (row / (rows - 1)) - 0.5 : 0;
      const z = (normalized - 0.5) * widget.surfaceHeightScale;
      const rotatedX = x * cosAzimuth - y * sinAzimuth;
      const rotatedY = x * sinAzimuth + y * cosAzimuth;
      const projectedY = rotatedY * sinElevation - z * cosElevation;
      const depth = rotatedY * cosElevation + z * sinElevation;
      points[rowIndex][colIndex] = { x: rotatedX, y: projectedY, depth, value };
      minX = Math.min(minX, rotatedX);
      maxX = Math.max(maxX, rotatedX);
      minY = Math.min(minY, projectedY);
      maxY = Math.max(maxY, projectedY);
    });
  });
  const scale = Math.min(
    (width - 24) / Math.max(0.01, maxX - minX),
    (height - 24) / Math.max(0.01, maxY - minY),
  );
  const project = (point) => ({
    x: width / 2 + point.x * scale,
    y: height / 2 + point.y * scale,
  });
  const cells = [];
  for (let row = 0; row < points.length - 1; row += 1) {
    for (let col = 0; col < points[row].length - 1; col += 1) {
      const corners = [points[row][col], points[row][col + 1], points[row + 1][col + 1], points[row + 1][col]];
      cells.push({ corners, depth: corners.reduce((sum, point) => sum + point.depth, 0) / 4 });
    }
  }
  cells.sort((first, second) => first.depth - second.depth);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  cells.forEach(({ corners }) => {
    const path = corners.map(project);
    const average = corners.reduce((sum, point) => sum + point.value, 0) / corners.length;
    ctx.beginPath();
    ctx.moveTo(path[0].x, path[0].y);
    path.slice(1).forEach((point) => ctx.lineTo(point.x, point.y));
    ctx.closePath();
    if (widget.surfaceStyle === "solid") {
      ctx.fillStyle = matrixCellBackgroundColor(average, range.min, range.max, widget.colorScheme, range.fixed) || "#8ca7c1";
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
      ctx.lineWidth = 0.65;
    } else {
      ctx.strokeStyle = matrixCellBackgroundColor(average, range.min, range.max, widget.colorScheme, range.fixed) || "#426983";
      ctx.lineWidth = 1;
    }
    ctx.stroke();
  });
  return true;
}

function renderMatrixSurface(body, widget, matrix) {
  const canvas = document.createElement("canvas");
  if (drawMatrixSurfaceCanvas(canvas, widget, matrix)) {
    globalThis.STGraphXMatrixSurfaceInteraction?.bind(canvas, {
      label: t("widget.matrixSurfaceRotate"),
      read: () => ({ azimuth: widget.surfaceAzimuth, elevation: widget.surfaceElevation }),
      onStart: () => {
        // Playmode permits changing the surface viewpoint, but no other running mode does.
        const playmodeRunning = ui.timedRunHandle != null && ui.timedRunMode === "play";
        if ((!playmodeRunning && isEditingUiLocked())
          || (typeof isTabletCanvasPanMode === "function" && isTabletCanvasPanMode())) return false;
        selectWidget(widget.id);
        if (ui.selected?.type !== "widget" || ui.selected.id !== widget.id) return false;
        widgetLayer.querySelectorAll(".value-widget.selected").forEach((root) => root.classList.remove("selected"));
        canvas.closest(".value-widget")?.classList.add("selected");
        ui.matrixSurfaceInteraction = { widgetId: widget.id };
        beginTransaction();
        return true;
      },
      onChange: ({ azimuth, elevation }) => {
        widget.surfaceAzimuth = azimuth;
        widget.surfaceElevation = elevation;
        drawMatrixSurfaceCanvas(canvas, widget, matrix);
      },
      onEnd: (cancelled) => {
        if (ui.matrixSurfaceInteraction?.widgetId === widget.id) {
          ui.matrixSurfaceInteraction = null;
        }
        if (cancelled) cancelTransaction(); else commitTransaction();
        refreshSidebar();
      },
    });
    body.appendChild(canvas);
    return;
  }
  const msg = document.createElement("div");
  msg.className = "empty-props";
  msg.textContent = t("widget.matrixSurfaceNotNumeric");
  body.appendChild(msg);
}

function widgetDefaultTitle(widget) {
  if (widget.type === "xychart") {
    return t("widget.chartTitle", { id: widget.id });
  }
  if (widget.type === "scene2d") {
    return t("widget.scene2dTitle", { id: widget.id });
  }
  if (widget.type === "matrix") {
    return t("widget.matrixTitle", { id: widget.id });
  }
  if (widget.type === "slider") {
    return t("widget.sliderTitle", { id: widget.id });
  }
  if (widget.type === "numeric") {
    return t("widget.numericTitle", { id: widget.id });
  }
  if (widget.type === "select") {
    return t("widget.selectTitle", { id: widget.id });
  }
  if (widget.type === "button") {
    return t("widget.buttonTitle", { id: widget.id });
  }
  if (widget.type === "text") {
    return t("widget.textTitle", { id: widget.id });
  }
  if (widget.type === "led") {
    return t("widget.ledTitle", { id: widget.id });
  }
  return t("widget.tableTitle", { id: widget.id });
}

function widgetTitleBindingLabel(widget) {
  const source = String(widget?.source ?? "").trim();
  if (["slider", "numeric", "select", "button", "text", "led", "matrix"].includes(widget?.type)) {
    if (widget?.type === "numeric" && source) {
      const node = getNodeByName(source);
      const unit = displayWidgetUnit(node?.unit || node?.inferredUnit);
      return unit ? `${source} [${unit}]` : source;
    }
    return source;
  }
  if (widget?.type === "table") {
    const columns = Array.isArray(widget.columns)
      ? [...new Set(widget.columns.map((name) => String(name ?? "").trim()).filter((name) => name && name !== "time"))]
      : [];
    return columns.length === 1 ? columns[0] : "";
  }
  if (widget?.type === "xychart") {
    const pairs = Array.isArray(widget.xyPairs)
      ? widget.xyPairs.filter((pair) => String(pair?.ySource ?? "").trim())
      : [];
    if (pairs.length === 1) {
      const xSource = String(pairs[0]?.xSource ?? "").trim();
      const ySource = String(pairs[0]?.ySource ?? "").trim();
      if (!ySource) {
        return "";
      }
      return !xSource || xSource === "time" ? ySource : `${xSource} -> ${ySource}`;
    }
  }
  return "";
}

function widgetDisplayTitle(widget) {
  const custom = String(widget.customTitle ?? "").trim();
  const binding = widgetTitleBindingLabel(widget);
  if (custom && binding) {
    return `${custom} · ${binding}`;
  }
  if (binding) {
    return binding;
  }
  return custom || widgetDefaultTitle(widget);
}

function widgetDisplayedTableColumns(widget, nodeMap = buildNodeNameMap()) {
  return widget.outputOnly
    ? widget.columns.filter((name) => name === "time" || nodeMap.get(name)?.output)
    : widget.columns.slice();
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

function formatTableNumber(value, widget, columnName = "") {
  const numeric = Number(value);
  const { decimalDigits } = tableColumnFormat(widget, columnName);
  if (!Number.isFinite(numeric) || decimalDigits == null) {
    return formatNumberValue(numeric);
  }
  return numeric.toFixed(decimalDigits);
}

function formatTableValue(value, widget, columnName = "") {
  if (value === null || value === undefined) {
    return "-";
  }
  if (typeof value === "number") {
    return formatTableNumber(value, widget, columnName);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => formatTableValue(item, widget, columnName)).join(", ")}]`;
  }
  return formatComputedValue(value);
}

function applyTableDisplayStyle(table, widget) {
  table.classList.add("table-widget-table");
  table.style.setProperty("--table-value-font-size", `${widget.fontSize}px`);
  table.style.setProperty("--table-value-align", widget.tableTextAlign);
}

function buildTableRowElement(displayedCols, entry, widget) {
  const row = document.createElement("tr");
  displayedCols.forEach((colName) => {
    const td = document.createElement("td");
    td.style.textAlign = tableColumnFormat(widget, colName).align;
    const cell = entry?.values?.[colName];
    if (cell?.error) {
      td.textContent = t("text.valueError", { reason: evalReasonText(cell.error) });
    } else if (Object.prototype.hasOwnProperty.call(entry?.values || {}, colName)) {
      td.textContent = formatTableValue(cell?.value ?? null, widget, colName);
    } else {
      td.textContent = "-";
    }
    row.appendChild(td);
  });
  return row;
}

function flattenTableScalarValues(value, indexPath = []) {
  if (!Array.isArray(value)) {
    return [{ indexPath, value }];
  }
  if (value.length === 0) {
    return [{ indexPath, value: null, empty: true }];
  }
  return value.flatMap((item, index) => flattenTableScalarValues(item, [...indexPath, index]));
}

function cloneTableHistoryValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => cloneTableHistoryValue(item));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value)
      .map(([key, item]) => [key, cloneTableHistoryValue(item)]));
  }
  return value;
}

function isTableValueDictionary(value) {
  return Boolean(value)
    && typeof value === "object"
    && !Array.isArray(value);
}

function flattenExpandedTableValue(value, path = [], entries = []) {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      entries.push({ path, value: null, empty: true });
      return entries;
    }
    value.forEach((item, index) => {
      flattenExpandedTableValue(item, [...path, { type: "index", value: index }], entries);
    });
    return entries;
  }
  if (isTableValueDictionary(value)) {
    const members = Object.entries(value);
    if (members.length === 0) {
      entries.push({ path, value: null, empty: true });
      return entries;
    }
    members.forEach(([key, item]) => {
      flattenExpandedTableValue(item, [...path, { type: "key", value: key }], entries);
    });
    return entries;
  }
  entries.push({ path, value });
  return entries;
}

function expandedTablePathLabel(path) {
  return path.map((segment, index) => (segment.type === "index"
    ? `[${segment.value}]`
    : (index === 0 ? String(segment.value) : `.${segment.value}`)))
    .join("");
}

function expandedTableCells(widget, nodeMap = buildNodeNameMap()) {
  const displayedCols = widgetDisplayedTableColumns(widget, nodeMap);
  const currentTime = graph.execution.currentTime == null ? graph.execution.t0 : graph.execution.currentTime;
  return displayedCols.flatMap((colName) => {
    if (colName === "time") {
      return [{ label: "time", source: "time", value: Number(currentTime) }];
    }
    const node = nodeMap.get(colName);
    if (!node) {
      return [{ label: colName || t("widget.columnEmpty"), value: null, missing: true }];
    }
    if (node.computedError) {
      return [{ label: colName, error: node.computedError }];
    }
    return flattenTableScalarValues(node.computedValue).map((cell) => ({
      label: `${colName}${cell.indexPath.map((index) => `[${index}]`).join("")}`,
      source: colName,
      value: cell.value,
      empty: cell.empty,
    }));
  });
}

function expandedTableMatrix(widget, nodeMap = buildNodeNameMap()) {
  const displayedCols = widgetDisplayedTableColumns(widget, nodeMap);
  if (displayedCols.length !== 1 || displayedCols[0] === "time") {
    return null;
  }
  const node = nodeMap.get(displayedCols[0]);
  const matrix = node?.computedValue;
  if (node?.computedError || !Array.isArray(matrix) || matrix.length === 0 || !matrix.every(Array.isArray)) {
    return null;
  }
  const columnCount = matrix[0].length;
  if (!matrix.every((row) => row.length === columnCount)) {
    return null;
  }
  return {
    name: displayedCols[0],
    matrix,
    columnCount,
    columnNames: graphFunctionHelpers.getMatrixColumnNames?.(matrix) || null,
  };
}

function expandedTableVector(widget, nodeMap = buildNodeNameMap()) {
  const displayedCols = widgetDisplayedTableColumns(widget, nodeMap);
  if (displayedCols.length !== 1 || displayedCols[0] === "time") {
    return null;
  }
  const node = nodeMap.get(displayedCols[0]);
  const vector = node?.computedValue;
  if (node?.computedError || !Array.isArray(vector) || vector.some(Array.isArray)) {
    return null;
  }
  return { name: displayedCols[0], vector };
}

function expandedTableDictionary(widget, nodeMap = buildNodeNameMap()) {
  const displayedCols = widgetDisplayedTableColumns(widget, nodeMap);
  if (displayedCols.length !== 1 || displayedCols[0] === "time") {
    return null;
  }
  const node = nodeMap.get(displayedCols[0]);
  const dictionary = node?.computedValue;
  if (node?.computedError || !isTableValueDictionary(dictionary)) {
    return null;
  }
  return {
    name: displayedCols[0],
    entries: flattenExpandedTableValue(dictionary),
  };
}

function expandedTableHistory(widget, nodeMap = buildNodeNameMap()) {
  const displayedCols = widgetDisplayedTableColumns(widget, nodeMap)
    .filter((name) => name !== "time");
  const columns = [];
  const columnsByKey = new Map();
  const rows = widget.rows.map((entry) => {
    const cells = new Map();
    displayedCols.forEach((source) => {
      const sourceCell = entry?.values?.[source];
      if (sourceCell?.error) {
        const key = `${source}\u0000`;
        if (!columnsByKey.has(key)) {
          const column = { key, label: source, source };
          columnsByKey.set(key, column);
          columns.push(column);
        }
        cells.set(key, { error: sourceCell.error });
        return;
      }
      const entries = flattenExpandedTableValue(sourceCell?.value ?? null);
      entries.forEach((valueEntry) => {
        const pathLabel = expandedTablePathLabel(valueEntry.path);
        const key = `${source}\u0000${pathLabel}`;
        if (!columnsByKey.has(key)) {
          const column = {
            key,
            label: `${source}${pathLabel ? (pathLabel.startsWith("[") ? pathLabel : `.${pathLabel}`) : ""}`,
            source,
          };
          columnsByKey.set(key, column);
          columns.push(column);
        }
        cells.set(key, valueEntry);
      });
    });
    return {
      time: Number(entry?.timeValue ?? entry?.values?.time?.value),
      cells,
    };
  });
  return { columns, rows };
}

function renderExpandedTableHistoryBody(body, widget, nodeMap = buildNodeNameMap()) {
  const history = expandedTableHistory(widget, nodeMap);
  const table = document.createElement("table");
  applyTableDisplayStyle(table, widget);
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  const timeHead = document.createElement("th");
  timeHead.textContent = "time";
  timeHead.style.textAlign = tableColumnFormat(widget, "time").align;
  headRow.appendChild(timeHead);
  history.columns.forEach((column) => {
    const th = document.createElement("th");
    th.textContent = column.label;
    th.style.textAlign = tableColumnFormat(widget, column.source).align;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  history.rows.forEach((historyRow) => {
    const row = document.createElement("tr");
    const timeCell = document.createElement("th");
    timeCell.textContent = Number.isFinite(historyRow.time)
      ? formatTableNumber(historyRow.time, widget, "time")
      : "-";
    row.appendChild(timeCell);
    history.columns.forEach((column) => {
      const td = document.createElement("td");
      td.style.textAlign = tableColumnFormat(widget, column.source).align;
      const cell = historyRow.cells.get(column.key);
      if (cell?.error) {
        td.textContent = t("text.valueError", { reason: evalReasonText(cell.error) });
      } else if (!cell || cell.empty) {
        td.textContent = "-";
      } else {
        td.textContent = formatTableValue(cell.value, widget, column.source);
      }
      row.appendChild(td);
    });
    tbody.appendChild(row);
  });
  table.appendChild(tbody);
  body.appendChild(table);
  window.requestAnimationFrame(() => {
    body.scrollTop = body.scrollHeight;
  });
}

function renderExpandedTableWidgetBody(body, widget, nodeMap = buildNodeNameMap()) {
  if (widget.showHistory) {
    renderExpandedTableHistoryBody(body, widget, nodeMap);
    return;
  }
  const expandedMatrix = expandedTableMatrix(widget, nodeMap);
  if (expandedMatrix) {
    const table = document.createElement("table");
    applyTableDisplayStyle(table, widget);
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    const corner = document.createElement("th");
    corner.textContent = expandedMatrix.name;
    corner.style.textAlign = tableColumnFormat(widget, expandedMatrix.name).align;
    headRow.appendChild(corner);
    for (let column = 0; column < expandedMatrix.columnCount; column += 1) {
      const th = document.createElement("th");
      th.textContent = expandedMatrix.columnNames?.[column] || `[${column}]`;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = document.createElement("tbody");
    expandedMatrix.matrix.forEach((matrixRow, rowIndex) => {
      const row = document.createElement("tr");
      const rowHeader = document.createElement("th");
      rowHeader.textContent = `[${rowIndex}]`;
      row.appendChild(rowHeader);
      for (let column = 0; column < expandedMatrix.columnCount; column += 1) {
        const td = document.createElement("td");
        td.style.textAlign = tableColumnFormat(widget, expandedMatrix.name).align;
        td.textContent = formatTableValue(matrixRow[column], widget, expandedMatrix.name);
        row.appendChild(td);
      }
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    body.appendChild(table);
    return;
  }
  const expandedVector = expandedTableVector(widget, nodeMap);
  if (expandedVector) {
    const table = document.createElement("table");
    applyTableDisplayStyle(table, widget);
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    const indexHead = document.createElement("th");
    indexHead.textContent = expandedVector.name;
    indexHead.style.textAlign = tableColumnFormat(widget, expandedVector.name).align;
    headRow.appendChild(indexHead);
    const valueHead = document.createElement("th");
    valueHead.textContent = t("widget.value");
    valueHead.style.textAlign = tableColumnFormat(widget, expandedVector.name).align;
    headRow.appendChild(valueHead);
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = document.createElement("tbody");
    expandedVector.vector.forEach((value, index) => {
      const row = document.createElement("tr");
      const rowHeader = document.createElement("th");
      rowHeader.textContent = `[${index}]`;
      row.appendChild(rowHeader);
      const td = document.createElement("td");
      td.style.textAlign = tableColumnFormat(widget, expandedVector.name).align;
      td.textContent = formatTableValue(value, widget, expandedVector.name);
      row.appendChild(td);
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    body.appendChild(table);
    return;
  }
  const expandedDictionary = expandedTableDictionary(widget, nodeMap);
  if (expandedDictionary) {
    const table = document.createElement("table");
    applyTableDisplayStyle(table, widget);
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    const keyHead = document.createElement("th");
    keyHead.textContent = expandedDictionary.name;
    keyHead.style.textAlign = tableColumnFormat(widget, expandedDictionary.name).align;
    headRow.appendChild(keyHead);
    const valueHead = document.createElement("th");
    valueHead.textContent = t("widget.value");
    valueHead.style.textAlign = tableColumnFormat(widget, expandedDictionary.name).align;
    headRow.appendChild(valueHead);
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = document.createElement("tbody");
    expandedDictionary.entries.forEach((entry) => {
      const row = document.createElement("tr");
      const key = document.createElement("th");
      key.textContent = expandedTablePathLabel(entry.path);
      row.appendChild(key);
      const td = document.createElement("td");
      td.style.textAlign = tableColumnFormat(widget, expandedDictionary.name).align;
      td.textContent = entry.empty ? "-" : formatTableValue(entry.value, widget, expandedDictionary.name);
      row.appendChild(td);
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    body.appendChild(table);
    return;
  }
  const cells = expandedTableCells(widget, nodeMap);
  const table = document.createElement("table");
  applyTableDisplayStyle(table, widget);
  const colgroup = document.createElement("colgroup");
  const columnWidth = cells.length > 0 ? `${100 / cells.length}%` : "100%";
  cells.forEach(() => {
    const col = document.createElement("col");
    col.style.width = columnWidth;
    colgroup.appendChild(col);
  });
  table.appendChild(colgroup);
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  cells.forEach((cell) => {
    const th = document.createElement("th");
    th.textContent = cell.label;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  const row = document.createElement("tr");
  cells.forEach((cell) => {
    const td = document.createElement("td");
    td.style.textAlign = tableColumnFormat(widget, cell.source || cell.label).align;
    if (cell.error) {
      td.textContent = t("text.valueError", { reason: evalReasonText(cell.error) });
    } else if (cell.empty || cell.missing) {
      td.textContent = "-";
    } else {
      td.textContent = formatTableValue(cell.value, widget, cell.source || cell.label);
    }
    row.appendChild(td);
  });
  tbody.appendChild(row);
  table.appendChild(tbody);
  body.appendChild(table);
}

function matrixPaletteColor(scheme, ratio) {
  const tValue = clamp(Number(ratio) || 0, 0, 1);
  const interpolate = (stops) => {
    const scaled = tValue * (stops.length - 1);
    const index = Math.min(stops.length - 2, Math.floor(scaled));
    const local = scaled - index;
    const parse = (hex) => [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
    const from = parse(stops[index]);
    const to = parse(stops[index + 1]);
    const mix = (start, end) => Math.round(start + ((end - start) * local));
    return `rgb(${mix(from[0], to[0])}, ${mix(from[1], to[1])}, ${mix(from[2], to[2])})`;
  };
  if (scheme === "heat") {
    const hue = 44 - (44 * tValue);
    const sat = 90;
    const light = 94 - (46 * tValue);
    return `hsl(${hue.toFixed(1)} ${sat}% ${light.toFixed(1)}%)`;
  }
  if (scheme === "grayscale") {
    const light = 98 - (68 * tValue);
    return `hsl(210 10% ${light.toFixed(1)}%)`;
  }
  if (scheme === "diverging") {
    const hue = tValue < 0.5 ? 210 : 12;
    const distance = Math.abs(tValue - 0.5) * 2;
    const sat = 68;
    const light = 96 - (44 * distance);
    return `hsl(${hue} ${sat}% ${light.toFixed(1)}%)`;
  }
  if (scheme === "viridis") {
    return interpolate(["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"]);
  }
  if (scheme === "plasma") {
    return interpolate(["#0d0887", "#7e03a8", "#cc4778", "#f89540", "#f0f921"]);
  }
  if (scheme === "terrain") {
    return interpolate(["#1a9850", "#91cf60", "#fee08b", "#fc8d59", "#8c510a"]);
  }
  return `hsl(204 76% ${94 - (38 * tValue)}%)`;
}

function matrixCellBackgroundColor(value, minValue, maxValue, scheme, fixedRange = false) {
  if (scheme === "none" || !isFiniteScalar(value)) {
    return "";
  }
  if (scheme === "categorical") {
    const colors = ["#f4f7fa", "#2f7fd6", "#d84a3a", "#2fa36b", "#8c62bd", "#c58b25"];
    const base = Number.isInteger(minValue) ? minValue : 0;
    const index = Math.round(value) - base;
    return colors[((index % colors.length) + colors.length) % colors.length];
  }
  const range = maxValue - minValue;
  if (range > 0) {
    const useDiscreteSteps = fixedRange
      && Number.isInteger(value)
      && Number.isInteger(minValue)
      && Number.isInteger(maxValue);
    const denominator = useDiscreteSteps ? (range + 1) : range;
    return matrixPaletteColor(scheme, (value - minValue) / denominator);
  }
  if (value === 0) {
    return "";
  }
  return matrixPaletteColor(scheme, 0.55);
}

function widgetBinaryStateLabel(widget, state, fallbackKey) {
  const explicit = state ? String(widget?.trueLabel ?? "").trim() : String(widget?.falseLabel ?? "").trim();
  if (explicit) {
    return explicit;
  }
  return fallbackKey ? t(fallbackKey) : "";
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
  return /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : DEFAULT_LED_ON_COLOR;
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

function ledOnColorRgba(color, alpha) {
  return `rgba(${ledOnColorChannels(color).join(", ")}, ${alpha})`;
}

function applyLedOnColor(lamp, color) {
  const normalized = normalizeLedOnColor(color);
  lamp.style.setProperty("--led-on-highlight", mixLedOnColor(normalized, [255, 255, 255], 0.82));
  lamp.style.setProperty("--led-on-color", mixLedOnColor(normalized, [255, 255, 255], 0.22));
  lamp.style.setProperty("--led-on-border", mixLedOnColor(normalized, [0, 0, 0], 0.24));
  lamp.style.setProperty("--led-on-shadow", mixLedOnColor(normalized, [0, 0, 0], 0.44));
  lamp.style.setProperty("--led-on-glow", ledOnColorRgba(normalized, 0.48));
}

function renderLedWidgetBody(body, widget, nodeMap = buildNodeNameMap()) {
  body.innerHTML = "";
  const sourceNode = nodeMap.get(widget.source) || null;
  const wrap = document.createElement("div");
  wrap.className = "led-widget-wrap";

  const display = document.createElement("div");
  display.className = "led-widget-display";
  const stack = document.createElement("div");
  stack.className = "led-widget-stack";
  const lamp = document.createElement("div");
  lamp.className = "led-widget-lamp";
  const label = document.createElement("div");
  label.className = "led-widget-label";
  const message = document.createElement("div");
  message.className = "led-widget-message";

  let overlayText = "";
  let messageText = "";
  if (!sourceNode) {
    lamp.classList.add("is-invalid");
    messageText = t("widget.noneOption");
  } else if (sourceNode.computedError) {
    lamp.classList.add("is-invalid");
    messageText = localizeExpressionErrorMessage(String(sourceNode.computedError || ""));
  } else if (sourceNode.computedValue == null) {
    // Keep the LED neutral until the source node has produced a value.
  } else {
    const coerced = coerceLedState(sourceNode.computedValue);
    if (coerced.ok) {
      lamp.classList.toggle("is-on", coerced.value);
      lamp.classList.toggle("is-off", !coerced.value);
      if (coerced.value) {
        applyLedOnColor(lamp, widget.onColor);
      }
      overlayText = widgetBinaryStateLabel(widget, coerced.value, "");
    } else {
      lamp.classList.add("is-invalid");
      messageText = t("widget.ledInvalid");
    }
  }

  label.textContent = overlayText;
  label.hidden = !overlayText;
  message.textContent = messageText;
  message.hidden = !messageText;

  stack.appendChild(lamp);
  stack.appendChild(label);
  display.appendChild(stack);
  display.appendChild(message);
  wrap.appendChild(display);
  body.appendChild(wrap);
}

function textWidgetMappedLabel(widget, rawValue) {
  const value = Number(rawValue);
  if (!Number.isFinite(value) || !Array.isArray(widget?.mappings)) {
    return "";
  }
  const hit = widget.mappings.find((mapping) => Number(mapping?.value) === value && String(mapping?.label ?? "").trim());
  return hit ? String(hit.label) : "";
}

function renderTextWidgetBody(body, widget, nodeMap = buildNodeNameMap()) {
  body.innerHTML = "";
  sanitizeTextWidgetOptions(widget);
  const sourceNode = nodeMap.get(widget.source) || null;
  const wrap = document.createElement("div");
  wrap.className = "text-widget-wrap";

  const display = document.createElement("div");
  display.className = "text-widget-display";
  if (!sourceNode) {
    display.textContent = t("widget.noneOption");
  } else if (sourceNode.computedError) {
    display.textContent = localizeExpressionErrorMessage(String(sourceNode.computedError || ""));
  } else {
    const mapped = textWidgetMappedLabel(widget, sourceNode.computedValue);
    display.textContent = mapped || formatComputedValue(sourceNode.computedValue);
  }
  wrap.appendChild(display);
  body.appendChild(wrap);
}

function matrixWidgetRenderableMatrix(value) {
  if (Array.isArray(value) && value.every((row) => Array.isArray(row))) {
    const rowCount = value.length;
    const colCount = rowCount > 0 ? value[0].length : 0;
    if (value.every((row) => row.length === colCount)) {
      return value;
    }
    return null;
  }
  if (value && typeof value === "object" && value.kind === "agentSpace") {
    return graphFunctionHelpers.agentSpaceToMatrix?.(value) || null;
  }
  return null;
}

function renderMatrixWidgetBody(body, widget, nodeMap = buildNodeNameMap()) {
  body.innerHTML = "";
  sanitizeMatrixWidgetOptions(widget);
  const sourceNode = nodeMap.get(widget.source);
  if (!sourceNode || !widget.source) {
    const msg = document.createElement("div");
    msg.className = "empty-props";
    msg.textContent = t("widget.matrixEmpty");
    body.appendChild(msg);
    return;
  }
  if (sourceNode.computedValue == null && !Array.isArray(widget.lastMatrixValue)) {
    return;
  }
  if (sourceNode.computedError) {
    if (Array.isArray(widget.lastMatrixValue)) {
      widget.viewMode === "surface" ? renderMatrixSurface(body, widget, widget.lastMatrixValue) : renderMatrixGrid(body, widget, widget.lastMatrixValue);
      return;
    }
    const msg = document.createElement("div");
    msg.className = "empty-props error";
    msg.textContent = t("text.valueError", { reason: evalReasonText(sourceNode.computedError) });
    body.appendChild(msg);
    return;
  }
  const matrix = matrixWidgetRenderableMatrix(sourceNode.computedValue);
  if (!Array.isArray(matrix)) {
    if (Array.isArray(widget.lastMatrixValue)) {
      widget.viewMode === "surface" ? renderMatrixSurface(body, widget, widget.lastMatrixValue) : renderMatrixGrid(body, widget, widget.lastMatrixValue);
      return;
    }
    const msg = document.createElement("div");
    msg.className = "empty-props";
    msg.textContent = sourceNode.computedValue == null
      ? t("widget.matrixEmpty")
      : t("widget.matrixNotMatrix");
    body.appendChild(msg);
    return;
  }
  widget.lastMatrixValue = deepClone(matrix);
  if (widget.viewMode === "surface") {
    renderMatrixSurface(body, widget, matrix);
  } else {
    renderMatrixGrid(body, widget, matrix);
  }
}

function scene2DExpressionContext(nodeMap = buildNodeNameMap()) {
  const execution = graph.execution || {};
  const time = Number.isFinite(Number(execution.currentTime))
    ? Number(execution.currentTime)
    : Number(execution.t0) || 0;
  const context = {
    time,
    t0: Number(execution.t0) || 0,
    t1: Number(execution.t1) || 0,
    dt: Number(execution.dt) || 0,
  };
  nodeMap.forEach((node, name) => {
    if (node?.output && !node?.computedError && node?.computedValue != null) {
      context[name] = node.computedValue;
    }
  });
  return context;
}

function evaluateScene2DExpression(expression, context) {
  const result = globalThis.GraphSemantics?.evaluateValueExpression?.(expression, context, {
    localFunctions: Array.isArray(graph.localFunctions) ? graph.localFunctions : [],
  });
  const value = result?.ok ? Number(result.value) : NaN;
  return Number.isFinite(value) ? value : NaN;
}

function evaluateScene2DText(template, context) {
  return String(template ?? "").replace(/\{\{([^{}\n]+)\}\}/gu, (_match, expression) => {
    const value = evaluateScene2DExpression(expression, context);
    return Number.isFinite(value) ? formatNumberValue(value) : "?";
  });
}

function evaluatedScene2DObjects(widget, nodeMap = buildNodeNameMap()) {
  sanitizeScene2DWidgetOptions(widget);
  const context = scene2DExpressionContext(nodeMap);
  return widget.objects.map((object) => {
    const out = { ...object };
    if (object.type === "segment") {
      ["x1", "y1", "x2", "y2"].forEach((key) => { out[key] = evaluateScene2DExpression(object[key], context); });
    } else if (object.type === "circle") {
      ["x", "y", "radius", "rotation", "pivotX", "pivotY"].forEach((key) => { out[key] = evaluateScene2DExpression(object[key], context); });
    } else if (object.type === "text") {
      ["x", "y", "rotation"].forEach((key) => { out[key] = evaluateScene2DExpression(object[key], context); });
      out.pivotX = out.x;
      out.pivotY = out.y;
      out.text = evaluateScene2DText(object.text, context);
    } else if (object.type === "image") {
      ["x", "y", "width", "height", "rotation"].forEach((key) => { out[key] = evaluateScene2DExpression(object[key], context); });
      out.pivotX = out.x;
      out.pivotY = out.y;
      const asset = requestScene2DImageAsset(object.imagePath);
      out.image = asset.image;
      out.imageStatus = asset.status;
    }
    return out;
  });
}

function renderScene2DWidgetBody(body, widget, nodeMap = buildNodeNameMap()) {
  body.innerHTML = "";
  const canvas = document.createElement("canvas");
  canvas.className = "scene2d-canvas";
  canvas.width = Math.max(160, Math.floor(widget.width - 18));
  canvas.height = Math.max(120, Math.floor(widget.height - 52));
  scene2dCore.drawScene2D?.(canvas, evaluatedScene2DObjects(widget, nodeMap), widget);
  body.appendChild(canvas);
}

function renderTableWidgetBody(body, widget, nodeMap = buildNodeNameMap()) {
  body.innerHTML = "";
  sanitizeTableWidgetOptions(widget);
  if (widget.expandNonScalarValues) {
    renderExpandedTableWidgetBody(body, widget, nodeMap);
    return;
  }
  const table = document.createElement("table");
  applyTableDisplayStyle(table, widget);
  const displayedCols = widgetDisplayedTableColumns(widget, nodeMap);
  const colgroup = document.createElement("colgroup");
  const columnWidth = displayedCols.length > 0 ? `${100 / displayedCols.length}%` : "100%";
  displayedCols.forEach(() => {
    const col = document.createElement("col");
    col.style.width = columnWidth;
    colgroup.appendChild(col);
  });
  table.appendChild(colgroup);

  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  displayedCols.forEach((colName) => {
    const th = document.createElement("th");
    const unit = displayWidgetUnit(colName === "time"
      ? graph.execution?.timeUnit || "s"
      : nodeMap.get(colName)?.unit || nodeMap.get(colName)?.inferredUnit);
    th.textContent = colName ? (unit ? `${colName} [${unit}]` : colName) : t("widget.columnEmpty");
    th.style.textAlign = tableColumnFormat(widget, colName).align;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  table.dataset.columns = JSON.stringify(displayedCols);
  if (widget.showHistory) {
    sanitizeTableWidgetOptions(widget);
    widget.rows.forEach((entry) => {
      tbody.appendChild(buildTableRowElement(displayedCols, entry, widget));
    });
    table.dataset.rowCount = String(widget.rows.length);
  } else {
    const row = document.createElement("tr");
    displayedCols.forEach((colName) => {
      const td = document.createElement("td");
      td.style.textAlign = tableColumnFormat(widget, colName).align;
      if (colName === "time") {
        const tVal = graph.execution.currentTime == null ? graph.execution.t0 : graph.execution.currentTime;
        td.textContent = formatTableNumber(Number(tVal), widget, colName);
      } else {
        const node = nodeMap.get(colName);
        if (!node) {
          td.textContent = "-";
        } else if (node.computedError) {
          td.textContent = t("text.valueError", { reason: evalReasonText(node.computedError) });
        } else {
          td.textContent = formatTableValue(node.computedValue, widget, colName);
        }
      }
      row.appendChild(td);
    });
    tbody.appendChild(row);
    table.dataset.rowCount = "1";
  }
  table.appendChild(tbody);
  body.appendChild(table);
  if (widget.showHistory) {
    window.requestAnimationFrame(() => {
      body.scrollTop = body.scrollHeight;
    });
  }
}

function matrixWidgetStructuredText(widget, nodeMap = buildNodeNameMap()) {
  sanitizeMatrixWidgetOptions(widget);
  const sourceNode = nodeMap.get(widget.source);
  let matrix = null;
  if (sourceNode && !sourceNode.computedError) {
    matrix = matrixWidgetRenderableMatrix(sourceNode.computedValue);
  }
  if (!matrix && Array.isArray(widget.lastMatrixValue)) {
    matrix = widget.lastMatrixValue;
  }
  if (!Array.isArray(matrix)) {
    return "";
  }
  return matrix
    .map((row) => row.map((value) => formatComputedValue(value)).join("\t"))
    .join("\n")
    .trim();
}

function widgetRenderedText(widget) {
  if (widget?.type === "matrix") {
    return matrixWidgetStructuredText(widget);
  }
  const root = widgetLayer.querySelector(`.value-widget[data-widget-id="${widget.id}"]`);
  const body = root?.querySelector(".value-widget-body");
  return String(body?.innerText || "").trim();
}

function refreshTableWidgetRuntimeBody(root, widget, nodeMap = buildNodeNameMap()) {
  const body = root.querySelector(".value-widget-body");
  sanitizeTableWidgetOptions(widget);
  if (widget.expandNonScalarValues) {
    renderTableWidgetBody(body, widget, nodeMap);
    return;
  }
  const table = body?.querySelector("table");
  const displayedCols = widgetDisplayedTableColumns(widget, nodeMap);
  const columnsKey = JSON.stringify(displayedCols);
  if (!body || !table || table.dataset.columns !== columnsKey) {
    renderTableWidgetBody(body || root.querySelector(".value-widget-body"), widget, nodeMap);
    return;
  }
  const tbody = table.querySelector("tbody");
  if (!tbody) {
    renderTableWidgetBody(body, widget, nodeMap);
    return;
  }
  if (widget.showHistory) {
    sanitizeTableWidgetOptions(widget);
    const renderedRows = Number(table.dataset.rowCount || 0);
    if (renderedRows > widget.rows.length) {
      renderTableWidgetBody(body, widget, nodeMap);
      return;
    }
    for (let i = renderedRows; i < widget.rows.length; i += 1) {
      tbody.appendChild(buildTableRowElement(displayedCols, widget.rows[i], widget));
    }
    table.dataset.rowCount = String(widget.rows.length);
    window.requestAnimationFrame(() => {
      body.scrollTop = body.scrollHeight;
    });
    return;
  }
  renderTableWidgetBody(body, widget, nodeMap);
}

function refreshMatrixWidgetRuntimeBody(root, widget, nodeMap = buildNodeNameMap()) {
  const body = root.querySelector(".value-widget-body");
  if (!body) {
    renderWidgets();
    return;
  }
  renderMatrixWidgetBody(body, widget, nodeMap);
}

function refreshChartWidgetRuntimeBody(root, widget, nodeMap = buildNodeNameMap()) {
  const canvas = root.querySelector("canvas.xy-chart-canvas");
  if (!canvas) {
    renderWidgets();
    return;
  }
  const displayedPairs = widget.outputOnly
    ? widget.xyPairs.filter((pair) => chartPairIsAllowed(pair, nodeMap, true))
    : widget.xyPairs;
  const seriesList = chartSeriesListFromPairs(displayedPairs);
  const axisPairs = displayedPairs.length ? displayedPairs : (widget.xyPairs || []);
  drawXYChart(canvas, seriesList, {
    ...widget,
    xAxisLabel: automaticChartAxisLabel(widget.xAxisLabel, axisPairs.map((pair) => chartPairAxisSource(pair, "x")), nodeMap),
    yAxisLabel: automaticChartAxisLabel(widget.yAxisLabel, axisPairs.map((pair) => chartPairAxisSource(pair, "y")), nodeMap),
  });
}

function refreshScene2DWidgetRuntimeBody(root, widget, nodeMap = buildNodeNameMap()) {
  const body = root.querySelector(".value-widget-body");
  if (!body) {
    renderWidgets();
    return;
  }
  renderScene2DWidgetBody(body, widget, nodeMap);
}

function refreshSliderWidgetRuntimeBody(root, widget) {
  const rangeInput = root.querySelector("input[type='range']");
  const valueInput = root.querySelector(".slider-widget-number");
  const minLabel = root.querySelector(".slider-bound-min");
  const maxLabel = root.querySelector(".slider-bound-max");
  const sourceNode = getNodeByName(widget.source);
  const lockedForRun = sourceNode?.shape === "diamond" && isExecutionFrozen();
  if (rangeInput) {
    rangeInput.min = String(widget.min);
    rangeInput.max = String(widget.max);
    rangeInput.step = String(widget.step);
    rangeInput.value = String(widget.value);
    rangeInput.disabled = lockedForRun;
  }
  if (valueInput) {
    valueInput.min = String(widget.min);
    valueInput.max = String(widget.max);
    valueInput.step = String(widget.step);
    valueInput.value = String(widget.value);
    valueInput.disabled = lockedForRun;
  }
  if (minLabel) {
    minLabel.textContent = formatNumberValue(Number(widget.min));
  }
  if (maxLabel) {
    maxLabel.textContent = formatNumberValue(Number(widget.max));
  }
}

function refreshButtonWidgetRuntimeBody(root, widget) {
  sanitizeButtonWidgetOptions(widget);
  const body = root.querySelector(".value-widget-body");
  const toggleBtn = body?.querySelector(".button-widget-toggle");
  if (!body || !toggleBtn) {
    renderWidgets();
    return;
  }
  const sourceNode = getNodeByName(widget.source);
  const lockedForRun = sourceNode?.shape === "diamond" && isExecutionFrozen();
  toggleBtn.disabled = lockedForRun;
  toggleBtn.classList.toggle("is-on", Boolean(widget.value));
  toggleBtn.classList.toggle("is-off", !Boolean(widget.value));
  toggleBtn.textContent = widgetBinaryStateLabel(widget, Boolean(widget.value), "");
}

function refreshSelectWidgetRuntimeBody(root, widget) {
  sanitizeSelectWidgetOptions(widget);
  const body = root.querySelector(".value-widget-body");
  const selectInput = body?.querySelector(".select-widget-input");
  if (!body || !selectInput) {
    renderWidgets();
    return;
  }
  const sourceNode = getNodeByName(widget.source);
  const lockedForRun = sourceNode?.shape === "diamond" && isExecutionFrozen();
  const optionsKey = JSON.stringify(widget.options);
  if (selectInput.dataset.options !== optionsKey) {
    selectInput.innerHTML = "";
    widget.options.forEach((option) => {
      const opt = document.createElement("option");
      opt.value = String(option.value);
      opt.textContent = option.label;
      selectInput.appendChild(opt);
    });
    selectInput.dataset.options = optionsKey;
  }
  selectInput.value = String(widget.value);
  selectInput.disabled = lockedForRun;
}

function refreshLedWidgetRuntimeBody(root, widget, nodeMap = buildNodeNameMap()) {
  sanitizeLedWidgetOptions(widget);
  const body = root.querySelector(".value-widget-body");
  if (!body) {
    renderWidgets();
    return;
  }
  renderLedWidgetBody(body, widget, nodeMap);
}

function refreshTextWidgetRuntimeBody(root, widget, nodeMap = buildNodeNameMap()) {
  sanitizeTextWidgetOptions(widget);
  const body = root.querySelector(".value-widget-body");
  if (!body) {
    renderWidgets();
    return;
  }
  renderTextWidgetBody(body, widget, nodeMap);
}

function refreshRuntimeWidgetContents(excludeWidgetId = null) {
  const roots = [...widgetLayer.querySelectorAll(".value-widget[data-widget-id]")];
  const visibleWidgets = graph.widgets.filter((widget) => typeof isDashboardItemVisible !== "function" || isDashboardItemVisible(widget));
  if (roots.length !== visibleWidgets.length) {
    renderWidgets();
    return;
  }
  const rootMap = new Map(roots.map((root) => [Number(root.dataset.widgetId), root]));
  const nodeMap = buildNodeNameMap();
  for (const widget of visibleWidgets) {
    if (widget.id === excludeWidgetId) {
      continue;
    }
    const root = rootMap.get(widget.id);
    if (!root) {
      renderWidgets();
      return;
    }
    if (widget.type === "table") {
      refreshTableWidgetRuntimeBody(root, widget, nodeMap);
    } else if (widget.type === "matrix") {
      refreshMatrixWidgetRuntimeBody(root, widget, nodeMap);
    } else if (widget.type === "xychart") {
      refreshChartWidgetRuntimeBody(root, widget, nodeMap);
    } else if (widget.type === "scene2d") {
      refreshScene2DWidgetRuntimeBody(root, widget, nodeMap);
    } else if (widget.type === "slider") {
      refreshSliderWidgetRuntimeBody(root, widget);
    } else if (widget.type === "numeric") {
      continue;
    } else if (widget.type === "select") {
      refreshSelectWidgetRuntimeBody(root, widget);
    } else if (widget.type === "button") {
      refreshButtonWidgetRuntimeBody(root, widget);
    } else if (widget.type === "text") {
      refreshTextWidgetRuntimeBody(root, widget, nodeMap);
    } else if (widget.type === "led") {
      refreshLedWidgetRuntimeBody(root, widget, nodeMap);
    } else {
      renderWidgets();
      return;
    }
  }
}

function refreshRuntimeView() {
  clearStrictInvalidNodeValues();
  updateModelRunButtons();
  updateMenuTimeLabel();
  render({ preserveWidgets: true });
  applyWidgetDrivenNodeValues();
  // Preserve the native control being manipulated, while keeping all output
  // widgets live during the same timed execution.
  const activeInputWidgetId = ui.sliderInteraction?.widgetId
    ?? ui.matrixSurfaceInteraction?.widgetId
    ?? null;
  refreshRuntimeWidgetContents(activeInputWidgetId);
  refreshRenderedNodeTooltipElements();
  refreshSidebar();
  refreshActiveTooltip();
  updateEditingLockUi();
}

function refreshWidgetFrame(widget) {
  const root = widgetLayer.querySelector(`.value-widget[data-widget-id="${widget?.id}"]`);
  if (!root || !widget) {
    return false;
  }
  const view = svg.viewBox.baseVal;
  const zoom = Math.max(0.0001, ui.zoom || 1);
  const displayZoom = typeof isCompactTabletLayout === "function" && isCompactTabletLayout()
    ? Math.max(0.8, zoom)
    : zoom;
  const viewMinX = view?.x ?? 0;
  const viewMinY = view?.y ?? 0;
  const displayedPosition = typeof dashboardItemPosition === "function"
    ? dashboardItemPosition(widget)
    : { x: widget.x, y: widget.y };
  root.style.left = `${(displayedPosition.x - viewMinX) * zoom}px`;
  root.style.top = `${(displayedPosition.y - viewMinY) * zoom}px`;
  root.style.width = `${widget.width}px`;
  root.style.height = widget.minimized ? "36px" : `${widget.height}px`;
  root.style.transform = `scale(${displayZoom})`;
  root.classList.toggle("selected", ui.selected?.type === "widget" && ui.selected.id === widget.id);
  return true;
}

function renderWidgets() {
  widgetLayer.innerHTML = "";
  applyWidgetDrivenNodeValues();
  const view = svg.viewBox.baseVal;
  const viewMinX = view?.x ?? 0;
  const viewMinY = view?.y ?? 0;
  const startWidgetDrag = (widget, evt) => {
    if (typeof isTabletCanvasPanMode === "function" && isTabletCanvasPanMode()) {
      return false;
    }
    if (isEditingUiLocked()) {
      if (!(ui.selected?.type === "widget" && ui.selected.id === widget.id)) {
        selectWidget(widget.id);
        render();
      }
      return false;
    }
    if (!(ui.selected?.type === "widget" && ui.selected.id === widget.id)) {
      selectWidget(widget.id);
    }
    ui.widgetDrag = {
      widgetId: widget.id,
      pointerId: evt.pointerId,
      startClientX: evt.clientX,
      startClientY: evt.clientY,
      startX: widget.x,
      startY: widget.y,
      snapOnRelease: Boolean(evt.pointerType === "touch" && typeof isCompactTabletLayout === "function" && isCompactTabletLayout()),
    };
    evt.currentTarget?.setPointerCapture?.(evt.pointerId);
    beginTransaction();
    return true;
  };

  graph.widgets.forEach((widget) => {
    if (widget.type !== "table" && widget.type !== "xychart" && widget.type !== "scene2d" && widget.type !== "slider" && widget.type !== "numeric" && widget.type !== "matrix" && widget.type !== "button" && widget.type !== "led" && widget.type !== "select" && widget.type !== "text") {
      return;
    }
    if (typeof isDashboardItemVisible === "function" && !isDashboardItemVisible(widget)) {
      return;
    }
    sanitizeWidgetPresentationOptions(widget);
    if (widget.type === "table") {
      sanitizeWidgetColumns(widget);
      sanitizeTableWidgetOptions(widget);
    } else if (widget.type === "matrix") {
      sanitizeMatrixWidgetOptions(widget);
    } else if (widget.type === "xychart") {
      sanitizeWidgetXYPairs(widget);
      sanitizeXYChartOptions(widget);
    } else if (widget.type === "scene2d") {
      sanitizeScene2DWidgetOptions(widget);
    } else if (widget.type === "button") {
      sanitizeButtonWidgetOptions(widget);
    } else if (widget.type === "select") {
      sanitizeSelectWidgetOptions(widget);
    } else if (widget.type === "numeric") {
      sanitizeNumericWidgetOptions(widget);
    } else if (widget.type === "text") {
      sanitizeTextWidgetOptions(widget);
    } else if (widget.type === "led") {
      sanitizeLedWidgetOptions(widget);
    } else {
      sanitizeSliderWidgetOptions(widget);
    }
    const root = document.createElement("div");
    root.className = `value-widget widget-type-${widget.type}`;
    if (ui.selected?.type === "widget" && ui.selected.id === widget.id) {
      root.classList.add("selected");
    }
    if (typeof isAnalysisFocusActive === "function" && isAnalysisFocusActive("widget", widget.id)) {
      root.classList.add("analysis-focus");
    }
    if (widget.minimized) {
      root.classList.add("minimized");
    }
    const z = Math.max(0.0001, ui.zoom || 1);
    // Widgets are interactive controls: on a compact touch layout avoid
    // shrinking them below a usable visual scale when the canvas is zoomed out.
    const displayZoom = typeof isCompactTabletLayout === "function" && isCompactTabletLayout()
      ? Math.max(0.8, z)
      : z;
    const displayedPosition = typeof dashboardItemPosition === "function"
      ? dashboardItemPosition(widget)
      : { x: widget.x, y: widget.y };
    root.style.left = `${(displayedPosition.x - viewMinX) * z}px`;
    root.style.top = `${(displayedPosition.y - viewMinY) * z}px`;
    root.style.width = `${widget.width}px`;
    root.style.height = widget.minimized ? "36px" : `${widget.height}px`;
    root.style.transform = `scale(${displayZoom})`;
    root.style.transformOrigin = "top left";
    root.style.setProperty("--widget-font-size", `${widget.fontSize}px`);
    root.classList.toggle("title-bar-hidden", widget.showTitleBar === false && !widget.minimized);
    root.dataset.widgetId = String(widget.id);
    if (["slider", "numeric", "select", "button"].includes(widget.type)) {
      const description = getNodeDescription(getNodeByName(widget.source));
      if (description) {
        setTooltipText(root, description);
      }
    }
    root.addEventListener("pointerdown", (evt) => {
      if (typeof isTabletCanvasPanMode === "function" && isTabletCanvasPanMode()) {
        return;
      }
      evt.stopPropagation();
      if (!(ui.selected?.type === "widget" && ui.selected.id === widget.id)) {
        selectWidget(widget.id);
        render();
      }
      if (
        widget.showTitleBar === false
        && !widget.minimized
        && evt.pointerType !== "touch"
        && !isEditingUiLocked()
        && !evt.target.closest("input, select, button, textarea")
      ) {
        if (startWidgetDrag(widget, evt)) {
          render();
        }
        return;
      }
      const touchDragAllowed =
        evt.pointerType === "touch"
        && typeof isCompactTabletLayout === "function"
        && isCompactTabletLayout()
        && !evt.target.closest("input, select, button, textarea");
      if (touchDragAllowed) {
        if (typeof startTouchHold === "function") {
          startTouchHold(evt, ({ clientX, clientY, pointerId }) => {
            if (ui.widgetDrag && ui.widgetDrag.pointerId === pointerId) {
              ui.widgetDrag = null;
              cancelTransaction();
            }
            openWidgetContextMenu({ preventDefault() {}, stopPropagation() {}, clientX, clientY }, widget);
            render();
          });
        }
        startWidgetDrag(widget, evt);
      }
    });
    root.addEventListener("contextmenu", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      if (isEditingUiLocked()) {
        return;
      }
      if (!(ui.selected?.type === "widget" && ui.selected.id === widget.id)) {
        selectWidget(widget.id);
        render();
      }
      openWidgetContextMenu(evt, widget);
    });

    const header = document.createElement("div");
    header.className = "value-widget-header";
    const dragHandle = document.createElement("button");
    dragHandle.type = "button";
    dragHandle.className = "value-widget-drag-handle";
    dragHandle.textContent = "⋮⋮";
    dragHandle.setAttribute("aria-label", "Sposta widget");
    setTooltipText(dragHandle, "Sposta widget");
    const title = document.createElement("span");
    title.className = "value-widget-title";
    title.textContent = widgetDisplayTitle(widget);
    const actions = document.createElement("div");
    actions.className = "value-widget-actions";
    const minBtn = document.createElement("button");
    minBtn.type = "button";
    minBtn.textContent = widget.minimized ? "+" : "_";
    setTooltipText(minBtn, widget.minimized ? t("widget.restore") : t("widget.minimize"));
    minBtn.addEventListener("pointerdown", (evt) => {
      evt.stopPropagation();
    });
    minBtn.addEventListener("click", (evt) => {
      if (isEditingUiLocked()) {
        return;
      }
      evt.stopPropagation();
      runAction(() => {
        widget.minimized = !widget.minimized;
      });
      setStatusKey(widget.minimized ? "status.widgetMinimized" : "status.widgetRestored");
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.textContent = "x";
    delBtn.addEventListener("pointerdown", (evt) => {
      evt.stopPropagation();
    });
    delBtn.addEventListener("click", (evt) => {
      if (isEditingUiLocked()) {
        return;
      }
      evt.stopPropagation();
      runAction(() => {
        graph.widgets = graph.widgets.filter((w) => w.id !== widget.id);
      });
      setStatusKey("status.widgetDeleted");
    });
    dragHandle.addEventListener("pointerdown", (evt) => {
      evt.stopPropagation();
      startWidgetDrag(widget, evt);
      render();
    });
    header.appendChild(dragHandle);
    header.appendChild(title);
    actions.appendChild(minBtn);
    actions.appendChild(delBtn);
    header.appendChild(actions);
    header.addEventListener("pointerdown", (evt) => {
      if (typeof isTabletCanvasPanMode === "function" && isTabletCanvasPanMode()) {
        return;
      }
      if (evt.target.closest("button")) {
        return;
      }
      evt.stopPropagation();
      if (startWidgetDrag(widget, evt)) {
        render();
      }
    });

    const body = document.createElement("div");
    body.className = "value-widget-body";
    if (widget.type === "table") {
      renderTableWidgetBody(body, widget);
    } else if (widget.type === "matrix") {
      renderMatrixWidgetBody(body, widget);
    } else if (widget.type === "led") {
      renderLedWidgetBody(body, widget);
    } else if (widget.type === "xychart") {
      const canvasWrap = document.createElement("div");
      canvasWrap.className = "xy-chart-canvas-wrap";
      const canvas = document.createElement("canvas");
      canvas.className = "xy-chart-canvas";
      const cw = Math.max(140, Math.floor(widget.width - 18));
      const ch = Math.max(100, Math.floor(widget.height - 52));
      canvas.width = cw;
      canvas.height = ch;
      const displayedPairs = widget.outputOnly
        ? widget.xyPairs.filter((pair) => chartPairIsAllowed(pair, buildNodeNameMap(), true))
        : widget.xyPairs;
      const seriesList = chartSeriesListFromPairs(displayedPairs);
      const axisPairs = displayedPairs.length ? displayedPairs : (widget.xyPairs || []);
      drawXYChart(canvas, seriesList, {
        ...widget,
        xAxisLabel: automaticChartAxisLabel(widget.xAxisLabel, axisPairs.map((pair) => chartPairAxisSource(pair, "x"))),
        yAxisLabel: automaticChartAxisLabel(widget.yAxisLabel, axisPairs.map((pair) => chartPairAxisSource(pair, "y"))),
      });
      canvasWrap.appendChild(canvas);
      body.appendChild(canvasWrap);
    } else if (widget.type === "scene2d") {
      renderScene2DWidgetBody(body, widget);
    } else if (widget.type === "slider") {
      const sliderWrap = document.createElement("div");
      sliderWrap.className = "slider-widget-wrap";

      const sourceNode = getNodeByName(widget.source);
      const lockedForRun = sourceNode?.shape === "diamond" && isExecutionFrozen();

      const slider = document.createElement("input");
      slider.type = "range";
      slider.min = String(widget.min);
      slider.max = String(widget.max);
      slider.step = String(widget.step);
      slider.value = String(widget.value);
      slider.disabled = lockedForRun;
      slider.addEventListener("pointerdown", (evt) => {
        if ((typeof isTabletCanvasPanMode === "function" && isTabletCanvasPanMode()) || lockedForRun) {
          return;
        }
        evt.stopPropagation();
        ui.sliderInteraction = { widgetId: widget.id, mode: "range" };
        if (!(ui.selected?.type === "widget" && ui.selected.id === widget.id)) {
          selectWidget(widget.id);
        }
      });
      slider.addEventListener("mousedown", (evt) => {
        evt.stopPropagation();
      });

      const minLabel = document.createElement("span");
      minLabel.className = "slider-bound slider-bound-min";
      minLabel.textContent = formatNumberValue(Number(widget.min));

      const maxLabel = document.createElement("span");
      maxLabel.className = "slider-bound slider-bound-max";
      maxLabel.textContent = formatNumberValue(Number(widget.max));

      const valueInput = document.createElement("input");
      valueInput.type = "number";
      valueInput.step = String(widget.step);
      valueInput.min = String(widget.min);
      valueInput.max = String(widget.max);
      valueInput.value = String(widget.value);
      valueInput.className = "slider-widget-number";
      valueInput.disabled = lockedForRun;
      valueInput.addEventListener("pointerdown", (evt) => {
        if ((typeof isTabletCanvasPanMode === "function" && isTabletCanvasPanMode()) || lockedForRun) {
          return;
        }
        evt.stopPropagation();
        ui.sliderInteraction = { widgetId: widget.id, mode: "number" };
      });
      valueInput.addEventListener("mousedown", (evt) => {
        evt.stopPropagation();
      });
      valueInput.addEventListener("focus", () => {
        if (lockedForRun) {
          return;
        }
        ui.sliderInteraction = { widgetId: widget.id, mode: "number" };
      });

      const rangeLine = document.createElement("div");
      rangeLine.className = "slider-range-line";
      rangeLine.appendChild(minLabel);
      rangeLine.appendChild(slider);
      rangeLine.appendChild(valueInput);
      rangeLine.appendChild(maxLabel);

      const syncSliderDisplay = (nextValue = slider.value, commit = false) => {
        const snapped = snapSliderValue(nextValue, widget.min, widget.max, widget.step);
        widget.value = snapped;
        slider.value = String(snapped);
        valueInput.value = String(snapped);
        applySliderWidgetValueToNode(widget);
        if (commit) {
          refreshSidebar();
          scheduleFileStatusRefresh();
        }
      };

      slider.addEventListener("input", (evt) => {
        evt.stopPropagation();
        syncSliderDisplay();
      });
      slider.addEventListener("change", (evt) => {
        evt.stopPropagation();
        syncSliderDisplay(slider.value, true);
      });
      slider.addEventListener("pointerup", (evt) => {
        evt.stopPropagation();
        ui.sliderInteraction = null;
        render();
      });
      slider.addEventListener("pointercancel", () => {
        ui.sliderInteraction = null;
        render();
      });
      valueInput.addEventListener("input", (evt) => {
        evt.stopPropagation();
        syncSliderDisplay(valueInput.value);
      });
      valueInput.addEventListener("change", (evt) => {
        evt.stopPropagation();
        syncSliderDisplay(valueInput.value, true);
        render();
      });
      valueInput.addEventListener("blur", () => {
        ui.sliderInteraction = null;
        syncSliderDisplay(valueInput.value, true);
        render();
      });

      sliderWrap.appendChild(rangeLine);
      body.appendChild(sliderWrap);
    } else if (widget.type === "numeric") {
      const numericWrap = document.createElement("div");
      numericWrap.className = "numeric-widget-wrap";
      const sourceNode = getNodeByName(widget.source);
      const lockedForRun = sourceNode?.shape === "diamond" && isExecutionFrozen();
      const grid = document.createElement("div");
      grid.className = "numeric-widget-grid";
      grid.style.gridTemplateColumns = `repeat(${widget.inputCols}, minmax(64px, 1fr))`;
      const matrix = numericWidgetMatrix(widget.value, widget.inputRows, widget.inputCols);
      const commit = (refresh = false) => {
        widget.value = numericWidgetValueFromMatrix(matrix, widget.inputRows, widget.inputCols);
        applyNumericWidgetValueToNode(widget);
        if (refresh) {
          refreshSidebar();
          scheduleFileStatusRefresh();
        }
      };
      for (let row = 0; row < widget.inputRows; row += 1) {
        for (let col = 0; col < widget.inputCols; col += 1) {
          const input = document.createElement("input");
          // Browsers can localize type=number to a decimal comma. Model
          // expressions and JSON use an invariant decimal point instead.
          input.type = "text";
          input.inputMode = "decimal";
          input.autocomplete = "off";
          input.spellcheck = false;
          input.value = String(matrix[row][col]);
          input.disabled = lockedForRun;
          input.setAttribute("aria-label", `${row + 1}, ${col + 1}`);
          input.addEventListener("pointerdown", (evt) => {
            if (lockedForRun) return;
            evt.stopPropagation();
            ui.sliderInteraction = { widgetId: widget.id, mode: "numeric" };
          });
          input.addEventListener("focus", () => {
            if (!lockedForRun) ui.sliderInteraction = { widgetId: widget.id, mode: "numeric" };
          });
          input.addEventListener("input", (evt) => {
            evt.stopPropagation();
            const value = Number(String(input.value ?? "").trim().replace(",", "."));
            if (Number.isFinite(value)) {
              matrix[row][col] = value;
              commit(false);
            }
          });
          input.addEventListener("change", () => commit(true));
          input.addEventListener("blur", () => {
            if (ui.sliderInteraction?.widgetId === widget.id) ui.sliderInteraction = null;
            commit(true);
            renderWidgets();
          });
          grid.appendChild(input);
        }
      }
      numericWrap.appendChild(grid);
      body.appendChild(numericWrap);
    } else if (widget.type === "select") {
      const selectWrap = document.createElement("div");
      selectWrap.className = "select-widget-wrap";

      const sourceNode = getNodeByName(widget.source);
      const lockedForRun = sourceNode?.shape === "diamond" && isExecutionFrozen();

      const selectInput = document.createElement("select");
      selectInput.className = "select-widget-input";
      widget.options.forEach((option) => {
        const opt = document.createElement("option");
        opt.value = String(option.value);
        opt.textContent = option.label;
        selectInput.appendChild(opt);
      });
      selectInput.dataset.options = JSON.stringify(widget.options);
      selectInput.value = String(widget.value);
      selectInput.disabled = lockedForRun;
      selectInput.addEventListener("pointerdown", (evt) => {
        if ((typeof isTabletCanvasPanMode === "function" && isTabletCanvasPanMode()) || lockedForRun) {
          return;
        }
        evt.stopPropagation();
        ui.sliderInteraction = { widgetId: widget.id, mode: "select" };
        if (!(ui.selected?.type === "widget" && ui.selected.id === widget.id)) {
          selectWidget(widget.id);
        }
      });
      selectInput.addEventListener("mousedown", (evt) => {
        evt.stopPropagation();
      });
      selectInput.addEventListener("focus", () => {
        if (lockedForRun) {
          return;
        }
        ui.sliderInteraction = { widgetId: widget.id, mode: "select" };
      });
      selectInput.addEventListener("change", (evt) => {
        evt.stopPropagation();
        widget.value = Number(selectInput.value);
        applySelectWidgetValueToNode(widget);
        refreshSidebar();
        scheduleFileStatusRefresh();
        ui.sliderInteraction = null;
        renderWidgets();
      });
      selectInput.addEventListener("blur", () => {
        if (ui.sliderInteraction?.widgetId === widget.id && ui.sliderInteraction?.mode === "select") {
          ui.sliderInteraction = null;
        }
      });

      selectWrap.appendChild(selectInput);
      body.appendChild(selectWrap);
    } else if (widget.type === "button") {
      const buttonWrap = document.createElement("div");
      buttonWrap.className = "button-widget-wrap";

      const sourceNode = getNodeByName(widget.source);
      const lockedForRun = sourceNode?.shape === "diamond" && isExecutionFrozen();

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "button-widget-toggle";
      toggleBtn.disabled = lockedForRun;
      const syncButtonDisplay = (commit = false) => {
        toggleBtn.classList.toggle("is-on", Boolean(widget.value));
        toggleBtn.classList.toggle("is-off", !Boolean(widget.value));
        toggleBtn.textContent = widgetBinaryStateLabel(widget, Boolean(widget.value), "");
        applyButtonWidgetValueToNode(widget);
        if (commit) {
          refreshSidebar();
          scheduleFileStatusRefresh();
        }
      };
      syncButtonDisplay();
      let pointerDownToggled = false;
      const clearButtonInteraction = () => {
        if (ui.sliderInteraction?.widgetId === widget.id && ui.sliderInteraction?.mode === "button") {
          ui.sliderInteraction = null;
        }
      };
      toggleBtn.addEventListener("pointerdown", (evt) => {
        if ((typeof isTabletCanvasPanMode === "function" && isTabletCanvasPanMode()) || lockedForRun) {
          return;
        }
        evt.stopPropagation();
        ui.sliderInteraction = { widgetId: widget.id, mode: "button" };
        if (!(ui.selected?.type === "widget" && ui.selected.id === widget.id)) {
          selectWidget(widget.id);
        }
        const timedRunning = typeof isTimedExecutionActive === "function" && isTimedExecutionActive();
        if (timedRunning) {
          pointerDownToggled = true;
          widget.value = !widget.value;
          syncButtonDisplay(true);
        } else {
          pointerDownToggled = false;
        }
      });
      toggleBtn.addEventListener("pointerup", () => {
        clearButtonInteraction();
      });
      toggleBtn.addEventListener("pointercancel", () => {
        pointerDownToggled = false;
        clearButtonInteraction();
      });
      toggleBtn.addEventListener("blur", () => {
        clearButtonInteraction();
      });
      toggleBtn.addEventListener("click", (evt) => {
        if (lockedForRun) {
          return;
        }
        evt.stopPropagation();
        if (pointerDownToggled) {
          pointerDownToggled = false;
          return;
        }
        widget.value = !widget.value;
        syncButtonDisplay(true);
        clearButtonInteraction();
        renderWidgets();
      });

      buttonWrap.appendChild(toggleBtn);
      body.appendChild(buttonWrap);
    } else if (widget.type === "text") {
      renderTextWidgetBody(body, widget);
    }

    const resize = document.createElement("div");
    resize.className = "value-widget-resize";
    resize.addEventListener("pointerdown", (evt) => {
      if (typeof isTabletCanvasPanMode === "function" && isTabletCanvasPanMode()) {
        return;
      }
      evt.stopPropagation();
      if (isEditingUiLocked()) {
        return;
      }
      ui.widgetResize = {
        widgetId: widget.id,
        pointerId: evt.pointerId,
        startClientX: evt.clientX,
        startClientY: evt.clientY,
        startWidth: widget.width,
        startHeight: widget.height,
      };
      evt.currentTarget?.setPointerCapture?.(evt.pointerId);
      beginTransaction();
    });

    root.appendChild(header);
    root.appendChild(body);
    root.appendChild(resize);
    widgetLayer.appendChild(root);
  });
}

function startEdgeCreateFromNode(nodeId, pointerId, p) {
  const node = getNodeById(nodeId);
  if (!node) {
    return;
  }
  selectSingleNode(node.id);
  ui.edgeCreate = {
    fromId: node.id,
    pointerId,
    current: p || { x: node.x, y: node.y },
  };
  ui.edgeCreateLastPoint = p || { x: node.x, y: node.y };
  ui.edgeCreateHoverId = null;
  setStatus(t("hint.edge.4"));
}

function startEdgeCreateFromMouse(nodeId, evt) {
  startEdgeCreateFromNode(nodeId, "mouse", svgPointFromClient(evt.clientX, evt.clientY));
  render();
}

function updateEdgeCreateFromClient(clientX, clientY) {
  if (!ui.edgeCreate) {
    return;
  }
  const pRaw = svgPointFromClient(clientX, clientY);
  ui.edgeCreate.current = snapPoint(pRaw);
  ui.edgeCreateLastPoint = pRaw;
  ui.edgeCreateHoverId = nodeIdAtClient(clientX, clientY) ?? nodeIdAtGraphPoint(pRaw);
}

function finishEdgeCreateFromClient(clientX, clientY) {
  if (!ui.edgeCreate) {
    return;
  }
  const dropPoint = ui.edgeCreateLastPoint || svgPointFromClient(clientX, clientY);
  const toId =
    ui.edgeCreateHoverId ??
    nodeIdAtClient(clientX, clientY) ??
    nodeIdAtGraphPoint(dropPoint);
  const fromId = ui.edgeCreate.fromId;
  ui.edgeCreate = null;
  ui.edgeCreateHoverId = null;
  ui.edgeCreateLastPoint = null;

  if (toId != null) {
    let created = false;
    runAction(() => {
      created = Boolean(addEdge(fromId, toId));
    });
    if (created) {
      setStatusKey("status.edgeCreated");
    }
  } else {
    setStatusKey("status.edgeCanceled");
    render();
  }
}

function removeControlPoint(edgeId, cpIndex) {
  const edge = getEdgeById(edgeId);
  if (!edge || !edge.controlPoints[cpIndex]) {
    return;
  }

  edge.controlPoints.splice(cpIndex, 1);
  if (
    ui.selectedControlPoint &&
    ui.selectedControlPoint.edgeId === edgeId &&
    ui.selectedControlPoint.index === cpIndex
  ) {
    ui.selectedControlPoint = null;
  }
}

function removeSelected() {
  if (ui.selectedControlPoint) {
    runAction(() => {
      removeControlPoint(ui.selectedControlPoint.edgeId, ui.selectedControlPoint.index);
    });
    return;
  }

  if (ui.selectedNodes.size > 0) {
    runAction(() => {
      const selectedIds = new Set(ui.selectedNodes);
      graph.nodes
        .filter((n) => selectedIds.has(n.id))
        .forEach((n) => {
          removeNodeFromAllWidgetDisplays(n.name);
          removeNodeFromInputWidgetBindings(n.name);
          removeNodeFromSubmodelInputBindings(n.name);
        });
      graph.nodes = graph.nodes.filter((n) => !selectedIds.has(n.id));
      graph.edges = graph.edges.filter((e) => !selectedIds.has(e.from) && !selectedIds.has(e.to));
      clearAllSelection();
      setStatusKey("status.nodesDeleted");
    });
    return;
  }

  if (ui.selected?.type === "edge") {
    runAction(() => {
      const edge = getEdgeById(ui.selected.id);
      if (edge) {
        removeSubmodelInputBindingsForRemovedEdge(edge);
      }
      graph.edges = graph.edges.filter((e) => e.id !== ui.selected.id);
      clearAllSelection();
      setStatusKey("status.edgeDeleted");
    });
    return;
  }

  if (ui.selected?.type === "widget") {
    runAction(() => {
      graph.widgets = graph.widgets.filter((w) => w.id !== ui.selected.id);
      clearAllSelection();
      setStatusKey("status.widgetDeleted");
    });
    return;
  }

  if (ui.selected?.type === "text") {
    runAction(() => {
      graph.textItems = graph.textItems.filter((item) => item.id !== ui.selected.id);
      clearAllSelection();
      setStatusKey("status.textDeleted");
    });
  }
}

function distancePointToSegment(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const ab2 = abx * abx + aby * aby || 1;
  const t = clamp((apx * abx + apy * aby) / ab2, 0, 1);
  const qx = a.x + t * abx;
  const qy = a.y + t * aby;
  const dx = p.x - qx;
  const dy = p.y - qy;
  return { distance: Math.hypot(dx, dy), t };
}

function addControlPointAt(edge, p) {
  const geom = buildEdgeGeometry(edge);
  if (!geom) {
    return;
  }

  let insertAt = edge.controlPoints.length;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < geom.points.length - 1; i += 1) {
    const d = distancePointToSegment(p, geom.points[i], geom.points[i + 1]);
    if (d.distance < bestDistance) {
      bestDistance = d.distance;
      insertAt = i;
    }
  }

  const snapped = snapPoint(p);
  edge.controlPoints.splice(insertAt, 0, { x: snapped.x, y: snapped.y });
  ui.selectedControlPoint = { edgeId: edge.id, index: insertAt };
}

function nodeIdAtClient(clientX, clientY) {
  const elements = document.elementsFromPoint(clientX, clientY);
  for (const el of elements) {
    const group = el.closest?.(".node");
    if (group) {
      return Number(group.dataset.nodeId);
    }
  }
  return null;
}

function pointInsideNode(node, p) {
  const dx = p.x - node.x;
  const dy = p.y - node.y;
  const hw = node.width / 2;
  const hh = node.height / 2;

  if (node.shape === "ellipse" || node.shape === "draft") {
    const v = (dx * dx) / (hw * hw) + (dy * dy) / (hh * hh);
    return v <= 1;
  }
  if (node.shape === "diamond") {
    const v = Math.abs(dx) / hw + Math.abs(dy) / hh;
    return v <= 1;
  }
  return Math.abs(dx) <= hw && Math.abs(dy) <= hh;
}

function nodeIdAtGraphPoint(p) {
  for (let i = graph.nodes.length - 1; i >= 0; i -= 1) {
    const node = graph.nodes[i];
    if (pointInsideNode(node, p)) {
      return node.id;
    }
  }
  return null;
}

function openBackgroundContextMenu(evt) {
  if (isEditingUiLocked()) {
    return;
  }
  const p = svgPointFromClient(evt.clientX, evt.clientY);
  showContextMenu(evt.clientX, evt.clientY, [
    {
      title: true,
      label: t("menu.insert.group.nodes"),
    },
    {
      label: t("context.bg.newDraft"),
      icon: "┄",
      action: () => {
        runAction(() => addNode("draft", p));
        setStatusKey("status.nodeCreated");
      },
    },
    {
      label: t("context.bg.newRect"),
      icon: "▭",
      action: () => {
        runAction(() => addNode("rect", p));
        setStatusKey("status.nodeCreated");
      },
    },
    {
      label: t("context.bg.newEllipse"),
      icon: "○",
      action: () => {
        runAction(() => addNode("ellipse", p));
        setStatusKey("status.nodeCreated");
      },
    },
    {
      label: t("context.bg.newDiamond"),
      icon: "◇",
      action: () => {
        runAction(() => addNode("diamond", p));
        setStatusKey("status.nodeCreated");
      },
    },
    {
      label: t("context.bg.newSubmodel"),
      icon: "▣",
      action: () => {
        runAction(() => addNode("submodel", p));
        setStatusKey("status.nodeCreated");
      },
    },
    { separator: true },
    {
      title: true,
      label: t("menu.insert.group.inputWidgets"),
    },
    {
      label: t("context.bg.newButtonWidget"),
      icon: "◉",
      action: () => {
        runAction(() => addButtonWidget({ x: p.x, y: p.y }));
        setStatusKey("status.widgetButtonCreated");
      },
    },
    {
      label: t("context.bg.newSelectWidget"),
      icon: "▾",
      action: () => {
        runAction(() => addSelectWidget({ x: p.x, y: p.y }));
        setStatusKey("status.widgetSelectCreated");
      },
    },
    {
      label: t("context.bg.newSliderWidget"),
      icon: "━●",
      action: () => {
        runAction(() => addSliderWidget({ x: p.x, y: p.y }));
        setStatusKey("status.widgetSliderCreated");
      },
    },
    {
      label: t("context.bg.newNumericWidget"),
      icon: "▦",
      action: () => {
        runAction(() => addNumericWidget({ x: p.x, y: p.y }));
        setStatusKey("status.widgetNumericCreated");
      },
    },
    { separator: true },
    {
      title: true,
      label: t("menu.insert.group.outputWidgets"),
    },
    {
      label: t("context.bg.newLedWidget"),
      icon: "●",
      action: () => {
        runAction(() => addLedWidget({ x: p.x, y: p.y }));
        setStatusKey("status.widgetLedCreated");
      },
    },
    {
      label: t("context.bg.newTextWidget"),
      icon: "¶",
      action: () => {
        runAction(() => addTextWidget({ x: p.x, y: p.y }));
        setStatusKey("status.widgetTextCreated");
      },
    },
    {
      label: t("context.bg.newMatrixWidget"),
      icon: "▦",
      action: () => {
        runAction(() => addMatrixWidget({ x: p.x, y: p.y }));
        setStatusKey("status.widgetMatrixCreated");
      },
    },
    {
      label: t("context.bg.newTableWidget"),
      icon: "▤",
      action: () => {
        runAction(() => addTableWidget({ x: p.x, y: p.y }));
        setStatusKey("status.widgetCreated");
      },
    },
    {
      label: t("context.bg.newXYChartWidget"),
      icon: "⌁",
      action: () => {
        runAction(() => addXYChartWidget({ x: p.x, y: p.y }));
        setStatusKey("status.widgetChartCreated");
      },
    },
    {
      label: t("context.bg.newScene2DWidget"),
      icon: "◌",
      action: () => {
        runAction(() => addScene2DWidget({ x: p.x, y: p.y }));
        setStatusKey("status.widgetScene2DCreated");
      },
    },
    { separator: true },
    {
      title: true,
      label: t("menu.insert.group.content"),
    },
    {
      label: t("context.bg.newText"),
      icon: "T",
      action: () => {
        runAction(() => addCanvasText({ x: p.x, y: p.y }));
        setStatusKey("status.textCreated");
      },
    },
  ]);
}

function nodeWidgetAnchor(node) {
  return {
    x: Number(node?.x || 0) + Number(node?.width || 0) / 2 + 36,
    y: Number(node?.y || 0),
  };
}

function initializeInputWidgetFromNode(widget, node) {
  if (!widget || !node) {
    return;
  }
  const value = node.computedValue;
  if (widget.type === "slider" && Number.isFinite(Number(value))) {
    const numericValue = Number(value);
    widget.min = Math.min(Number(widget.min) || 0, numericValue);
    widget.max = Math.max(Number(widget.max) || 100, numericValue);
    widget.value = numericValue;
    sanitizeSliderWidgetOptions(widget);
  } else if (widget.type === "numeric") {
    if (Array.isArray(value) && value.every((row) => Array.isArray(row))) {
      widget.inputRows = Math.max(1, value.length);
      widget.inputCols = Math.max(1, ...value.map((row) => row.length));
    } else if (Array.isArray(value)) {
      widget.inputRows = Math.max(1, value.length);
      widget.inputCols = 1;
    }
    widget.value = deepClone(value == null ? 0 : value);
    sanitizeNumericWidgetOptions(widget);
  } else if (widget.type === "button") {
    widget.value = Boolean(value);
    widget.initialValue = widget.value;
    sanitizeButtonWidgetOptions(widget);
  } else if (widget.type === "select" && Number.isFinite(Number(value))) {
    const numericValue = Number(value);
    if (!widget.options.some((option) => Number(option.value) === numericValue)) {
      widget.options.unshift({ label: String(numericValue), value: numericValue });
    }
    widget.value = numericValue;
    sanitizeSelectWidgetOptions(widget);
  }
}

function addInputWidgetForNode(node, type) {
  if (!node || !canBindSliderToNode(node) || hasInputWidgetBinding(node)) {
    return false;
  }
  const anchor = nodeWidgetAnchor(node);
  if (type === "slider") {
    addSliderWidget(anchor);
  } else if (type === "numeric") {
    addNumericWidget(anchor);
  } else if (type === "button") {
    addButtonWidget(anchor);
  } else if (type === "select") {
    addSelectWidget(anchor);
  } else {
    return false;
  }
  const widget = graph.widgets.at(-1);
  widget.source = node.name;
  initializeInputWidgetFromNode(widget, node);
  return true;
}

function addOutputWidgetForNode(node, type) {
  if (!node || isDraftNode(node)) {
    return false;
  }
  const target = getNodeById(node.id);
  if (!target) {
    return false;
  }
  target.output = true;
  const anchor = nodeWidgetAnchor(target);
  if (type === "led") {
    addLedWidget(anchor);
  } else if (type === "text") {
    addTextWidget(anchor);
  } else if (type === "matrix") {
    addMatrixWidget(anchor);
  } else if (type === "table") {
    addTableWidget(anchor);
  } else if (type === "xychart") {
    addXYChartWidget(anchor);
  } else if (type === "scene2d") {
    addScene2DWidget(anchor);
  } else {
    return false;
  }
  const widget = graph.widgets.at(-1);
  if (type === "table") {
    widget.columns = [target.name];
    widget.tableColumnFormats = { [target.name]: { align: "left", decimalDigits: null } };
    sanitizeTableWidgetOptions(widget);
  } else if (type === "xychart") {
    widget.xyPairs[0].ySource = target.name;
    sanitizeXYChartOptions(widget);
  } else if (type === "scene2d") {
    widget.objects = [scene2dCore.normalizeObject?.({
      type: "text",
      x: "0",
      y: "0",
      text: `${target.name}: {{${target.name}}}`,
      fontSize: 18,
    }) || {
      type: "text",
      x: "0",
      y: "0",
      text: `${target.name}: {{${target.name}}}`,
      fontSize: 18,
    }];
    sanitizeScene2DWidgetOptions(widget);
  } else {
    widget.source = target.name;
    if (type === "led") sanitizeLedWidgetOptions(widget);
    if (type === "text") sanitizeTextWidgetOptions(widget);
    if (type === "matrix") sanitizeMatrixWidgetOptions(widget);
  }
  return true;
}

function openNodeContextMenu(evt, node) {
  if (isEditingUiLocked()) {
    return;
  }
  const useSelectionDelete = ui.selectedNodes.has(node.id) && ui.selectedNodes.size > 0;
  const nodeTypeItems = [
    ["draft", "shape.draft"],
    ["ellipse", "shape.ellipse"],
    ["diamond", "shape.diamond"],
    ["rect", "shape.rect"],
    ["submodel", "shape.submodel"],
  ].map(([shape, labelKey]) => ({
    label: t(labelKey),
    action: () => {
      const target = getNodeById(node.id);
      if (!target) return;
      selectSingleNode(target.id);
      changeNodeShape(target, shape);
    },
  }));
  const canCreateInputWidget = canBindSliderToNode(node) && !hasInputWidgetBinding(node);
  const inputWidgetItems = [
    ["slider", "menu.insert.sliderWidget", "status.widgetSliderCreated"],
    ["numeric", "menu.insert.numericWidget", "status.widgetNumericCreated"],
    ["button", "menu.insert.buttonWidget", "status.widgetButtonCreated"],
    ["select", "menu.insert.selectWidget", "status.widgetSelectCreated"],
  ].map(([type, labelKey, statusKey]) => ({
    label: t(labelKey),
    action: () => {
      runAction(() => addInputWidgetForNode(node, type));
      setStatusKey(statusKey);
    },
  }));
  const outputWidgetItems = [
    ["led", "menu.insert.ledWidget", "status.widgetLedCreated"],
    ["text", "menu.insert.textWidget", "status.widgetTextCreated"],
    ["matrix", "menu.insert.matrixWidget", "status.widgetMatrixCreated"],
    ["table", "menu.insert.tableWidget", "status.widgetCreated"],
    ["xychart", "menu.insert.xyChartWidget", "status.widgetChartCreated"],
    ["scene2d", "menu.insert.scene2dWidget", "status.widgetScene2DCreated"],
  ].map(([type, labelKey, statusKey]) => ({
    label: t(labelKey),
    action: () => {
      runAction(() => addOutputWidgetForNode(node, type));
      setStatusKey(statusKey);
    },
  }));
  showContextMenu(evt.clientX, evt.clientY, [
    {
      label: t("context.node.rename"),
      action: () => {
        selectSingleNode(node.id);
        render();
        nodeNameInput.focus();
        nodeNameInput.select();
        setStatusKey("status.renameNode");
      },
    },
    {
      label: t("context.node.changeType"),
      children: nodeTypeItems,
    },
    ...(isSubmodelNode(node)
      ? [{
        label: t("action.openSubmodel"),
        action: () => {
          void openSubmodelNodeInNewTab(node);
        },
      }, {
        label: t("action.createSubmodelInterfaceNodes"),
        action: () => {
          void createSubmodelInterfaceNodes(node);
        },
      }]
      : []),
    ...(canCreateInputWidget
      ? [{
        label: t("context.node.readValuesFromWidget"),
        children: inputWidgetItems,
      }]
      : []),
    ...(!isDraftNode(node)
      ? [{
        label: t("context.node.showValuesInWidget"),
        children: outputWidgetItems,
      }]
      : []),
    {
      label: t("context.node.newLinked"),
      action: () => {
        runAction(() => {
          const p = { x: node.x + 180, y: node.y };
          addNode("rect", p);
          const createdNodeId = [...ui.selectedNodes][0];
          addEdge(node.id, createdNodeId);
        });
        setStatusKey("status.linkedNodeCreated");
      },
    },
    {
      label: useSelectionDelete ? t("menu.edit.delete") : t("context.node.delete"),
      action: () => {
        if (useSelectionDelete) {
          removeSelected();
          return;
        }
        runAction(() => {
          removeNodeFromAllWidgetDisplays(node.name);
          removeNodeFromInputWidgetBindings(node.name);
          removeNodeFromSubmodelInputBindings(node.name);
          graph.nodes = graph.nodes.filter((n) => n.id !== node.id);
          graph.edges = graph.edges.filter((e) => e.from !== node.id && e.to !== node.id);
          clearAllSelection();
        });
        setStatusKey("status.nodeDeleted");
      },
    },
  ]);
}

function openWidgetContextMenu(evt, widget) {
  if (isEditingUiLocked()) {
    return;
  }
  const wasMinimized = Boolean(widget.minimized);
  const items = [];
  if (widget.type === "table" || widget.type === "matrix") {
    items.push({
      label: t("context.widget.copy"),
      action: async () => {
        const content = widgetRenderedText(widget);
        const ok = await copyTextToClipboard(content);
        setStatusKey(ok ? "status.widgetCopied" : "status.clipboardEmpty");
      },
      disabled: !widgetRenderedText(widget),
    });
  }
  if (widget.type === "xychart" || widget.type === "scene2d") {
    const canvas = widgetLayer.querySelector(`.value-widget[data-widget-id="${widget.id}"] canvas`);
    items.push({
      label: t("context.widget.copyImage"),
      action: async () => {
        const ok = await copyCanvasImageToClipboard(canvas);
        setStatusKey(ok ? "status.widgetImageCopied" : "error.widgetImageCopyFailed");
      },
      disabled: !canvas,
    });
  }
  items.push(
    {
      label: widget.showTitleBar === false ? t("context.widget.showTitleBar") : t("context.widget.hideTitleBar"),
      action: () => {
        runAction(() => {
          const target = graph.widgets.find((w) => w.id === widget.id);
          if (target) {
            target.showTitleBar = target.showTitleBar === false;
          }
        });
      },
    },
    {
      label: wasMinimized ? t("context.widget.restore") : t("context.widget.minimize"),
      action: () => {
        runAction(() => {
          const target = graph.widgets.find((w) => w.id === widget.id);
          if (target) {
            target.minimized = !target.minimized;
          }
        });
        setStatusKey(wasMinimized ? "status.widgetRestored" : "status.widgetMinimized");
      },
    },
    {
      label: t("context.widget.delete"),
      action: () => {
        runAction(() => {
          graph.widgets = graph.widgets.filter((w) => w.id !== widget.id);
          clearAllSelection();
        });
        setStatusKey("status.widgetDeleted");
      },
    },
  );
  showContextMenu(evt.clientX, evt.clientY, items);
}

function openTextContextMenu(evt, item) {
  if (isEditingUiLocked()) {
    return;
  }
  showContextMenu(evt.clientX, evt.clientY, [
    {
      label: t("context.text.edit"),
      action: () => {
        selectTextItem(item.id);
        render();
        window.requestAnimationFrame(() => {
          const editorModal = document.getElementById("textEditorModal");
          const editorInput = document.getElementById("textEditorInput");
          if (editorModal) {
            editorModal.classList.remove("hidden");
          }
          if (editorInput) {
            editorInput.value = typeof item.markdown === "string"
              ? item.markdown
              : (globalThis.STGraphXMarkdown?.legacyHtmlToMarkdown(item.html ?? "") ?? String(item.html ?? ""));
            editorInput.focus();
            editorInput.select();
          }
        });
      },
    },
    {
      label: t("context.text.delete"),
      action: () => {
        runAction(() => {
          graph.textItems = graph.textItems.filter((entry) => entry.id !== item.id);
          clearAllSelection();
        });
        setStatusKey("status.textDeleted");
      },
    },
  ]);
}

function openEdgeContextMenu(evt, edgeId, atPoint) {
  const edge = getEdgeById(edgeId);
  if (!edge) {
    return;
  }

  showContextMenu(evt.clientX, evt.clientY, [
    {
      label: t("context.edge.addCp"),
      action: () => {
        runAction(() => {
          const target = getEdgeById(edgeId);
          if (!target) {
            return;
          }
          selectEdge(edgeId);
          addControlPointAt(target, atPoint);
        });
        setStatusKey("status.cpAdded");
      },
    },
    {
      label: t("context.edge.clearCp"),
      action: () => {
        runAction(() => {
          const target = getEdgeById(edgeId);
          if (!target) {
            return;
          }
          target.controlPoints = [];
          selectEdge(edgeId);
        });
        setStatusKey("status.cpCleared");
      },
      disabled: edge.controlPoints.length === 0,
    },
    { separator: true },
    {
      label: t("context.edge.reverse"),
      action: () => {
        runAction(() => {
          const target = getEdgeById(edgeId);
          if (!target) {
            return;
          }
          // A binding only applies when this edge enters a submodel.
          removeSubmodelInputBindingsForRemovedEdge(target);
          [target.from, target.to] = [target.to, target.from];
          target.controlPoints = (target.controlPoints || []).slice().reverse();
          ui.selectedControlPoint = null;
          selectEdge(edgeId);
        });
        setStatusKey("status.edgeReversed");
      },
    },
    {
      label: t("context.edge.delete"),
      action: () => {
        runAction(() => {
          removeSubmodelInputBindingsForRemovedEdge(edge);
          graph.edges = graph.edges.filter((e) => e.id !== edgeId);
          clearAllSelection();
        });
        setStatusKey("status.edgeDeleted");
      },
    },
  ]);
}

function openControlPointContextMenu(evt, edgeId, cpIndex) {
  const edge = getEdgeById(edgeId);
  if (!edge || !edge.controlPoints[cpIndex]) {
    return;
  }

  showContextMenu(evt.clientX, evt.clientY, [
    {
      label: t("context.edge.removeCp"),
      action: () => {
        runAction(() => {
          removeControlPoint(edgeId, cpIndex);
          selectEdge(edgeId);
        });
        setStatusKey("status.cpRemoved");
      },
    },
  ]);
}

function marqueeRect(m) {
  const x = Math.min(m.start.x, m.current.x);
  const y = Math.min(m.start.y, m.current.y);
  const width = Math.abs(m.current.x - m.start.x);
  const height = Math.abs(m.current.y - m.start.y);
  return { x, y, width, height };
}

function nodesInRect(rect) {
  return graph.nodes
    .filter((n) => n.x >= rect.x && n.x <= rect.x + rect.width && n.y >= rect.y && n.y <= rect.y + rect.height)
    .map((n) => n.id);
}

function normalizeNodeDescriptionProperty(node) {
  if (!node) {
    return null;
  }
  if (!Array.isArray(node.properties)) {
    node.properties = [];
  }
  const canonicalKey = descriptionPropertyKey();
  const acceptedKeys = descriptionPropertyKeys();
  const legacyValue = node.description == null ? "" : String(node.description);
  const matches = node.properties.filter((prop) => acceptedKeys.has(String(prop?.key ?? "").trim().toLowerCase()));
  let target = matches[0] || null;
  if (!target) {
    target = { key: canonicalKey, value: legacyValue };
    node.properties.unshift(target);
  } else {
    target.key = canonicalKey;
    if ((target.value == null || target.value === "") && legacyValue) {
      target.value = legacyValue;
    }
  }
  for (let i = node.properties.length - 1; i >= 0; i -= 1) {
    const prop = node.properties[i];
    if (prop !== target && acceptedKeys.has(String(prop?.key ?? "").trim().toLowerCase())) {
      node.properties.splice(i, 1);
    }
  }
  delete node.description;
  return target;
}

function getNodeDescription(node) {
  return String(normalizeNodeDescriptionProperty(node)?.value ?? "").trim();
}

function normalizeNodeFormulaNotesProperty(node) {
  if (!node) {
    return null;
  }
  if (!Array.isArray(node.properties)) {
    node.properties = [];
  }
  const canonicalKey = formulaNotesPropertyKey();
  const acceptedKeys = formulaNotesPropertyKeys();
  const matches = node.properties.filter((prop) => acceptedKeys.has(String(prop?.key ?? "").trim().toLowerCase()));
  let target = matches[0] || null;
  if (!target) {
    target = { key: canonicalKey, value: "" };
    node.properties.unshift(target);
  } else {
    target.key = canonicalKey;
  }
  for (let i = node.properties.length - 1; i >= 0; i -= 1) {
    const prop = node.properties[i];
    if (prop !== target && acceptedKeys.has(String(prop?.key ?? "").trim().toLowerCase())) {
      node.properties.splice(i, 1);
    }
  }
  return target;
}

function getNodeFormulaNotes(node) {
  return String(normalizeNodeFormulaNotesProperty(node)?.value ?? "").trim();
}

function buildNodeTooltipText(node) {
  if (!node) {
    return { text: "", tone: "" };
  }
  const description = getNodeDescription(node);
  const submodelTitle = node.shape === "submodel"
    ? String(node?.interfaceCache?.modelTitle ?? "").trim()
    : "";
  const analysisIssue = String(
    node.analysisIssue?.message
      || node.unitAnalysisError
      || node._definitionIssueMessage
      || node._rangeViolationMessage
      || "",
  ).trim();
  const prefix = [
    submodelTitle ? t("text.submodelTooltipTitle", { title: submodelTitle }) : "",
    description,
    analysisIssue,
  ].filter(Boolean).join(" | ");
  const unit = displayWidgetUnit(node.unit || node.inferredUnit, node.computedValue);
  if (node.computedValue != null) {
    const valueText = summarizeTooltipValue(node.computedValue);
    const valueWithUnit = unit
      ? (/^\s*[+-]?(?:\d|\.\d)/.test(valueText) ? `${valueText} ${unit}` : `${valueText} [${unit}]`)
      : valueText;
    return { text: prefix ? `${prefix}: ${valueWithUnit}` : valueWithUnit, tone: analysisIssue ? "error" : "value" };
  }
  if (String(node.computedError || "").trim()) {
    const errorText = localizeExpressionErrorMessage(node.computedError);
    return { text: prefix ? `${prefix}: ${errorText}` : errorText, tone: "error" };
  }
  return { text: prefix, tone: analysisIssue ? "error" : "" };
}

function canvasTextDisplayHtml(item) {
  if (typeof item?.markdown === "string") {
    return globalThis.STGraphXMarkdown?.renderMarkdownToHtml(item.markdown, {
      // Safari does not reliably apply the document's KaTeX stylesheet to
      // XHTML inside an SVG foreignObject. Its native MathML renderer avoids
      // that dependency; other browsers keep KaTeX's more consistent HTML.
      latexOutput: canvasTextLatexOutput(),
      resolveVariable(name) {
        const node = getNodeByName(name);
        if (!node) return null;
        if (node.computedError) {
          return { text: localizeExpressionErrorMessage(node.computedError), error: true, title: name };
        }
        return { text: formatComputedValue(node.computedValue), title: name };
      },
    }) || "";
  }
  const sanitized = sanitizeRichTextHtml(item?.html ?? "");
  return sanitized || `<p>${t("text.defaultCanvasText")}</p>`;
}

function canvasTextLatexOutput() {
  const userAgent = typeof navigator === "undefined" ? "" : String(navigator.userAgent || "");
  const isSafari = /Safari\//u.test(userAgent) && !/(?:Chrome|Chromium|CriOS|Edg|OPR)\//u.test(userAgent);
  return isSafari ? "mathml" : "html";
}

function updateSelectedTextHtml(nextValue) {
  const item = ui.selected?.type === "text" ? getTextItemById(ui.selected.id) : null;
  const panelInput = document.getElementById("textHtmlInput");
  const editorInput = document.getElementById("textEditorInput");
  if (!item || (!panelInput && !editorInput)) {
    return false;
  }
  if (panelInput && document.activeElement !== panelInput) {
    panelInput.value = nextValue;
  }
  if (editorInput && document.activeElement !== editorInput) {
    editorInput.value = nextValue;
  }
  item.markdown = String(nextValue ?? "");
  item.html = "";
  sanitizeTextItem(item);
  dirtySinceLastSave = true;
  updateFileStatusLabel(true);
  render();
  return true;
}

function activeTextHtmlInput() {
  const panelInput = document.getElementById("textHtmlInput");
  const editorInput = document.getElementById("textEditorInput");
  const editorModal = document.getElementById("textEditorModal");
  if (document.activeElement === editorInput || (editorModal && editorModal.contains(document.activeElement))) {
    return editorInput;
  }
  return panelInput || editorInput;
}

function wrapTextSelection(startTag, endTag, placeholder = "testo") {
  const input = activeTextHtmlInput();
  if (!input) {
    return;
  }
  const start = input.selectionStart ?? 0;
  const end = input.selectionEnd ?? 0;
  const current = input.value || "";
  const selected = start === end ? placeholder : current.slice(start, end);
  const nextValue = `${current.slice(0, start)}${startTag}${selected}${endTag}${current.slice(end)}`;
  if (!updateSelectedTextHtml(nextValue)) {
    return;
  }
  const nextStart = start + startTag.length;
  const nextEnd = nextStart + selected.length;
  input.focus();
  input.value = nextValue;
  input.setSelectionRange(nextStart, nextEnd);
}

function insertTextHtmlSnippet(snippet) {
  const input = activeTextHtmlInput();
  if (!input) {
    return;
  }
  const start = input.selectionStart ?? 0;
  const end = input.selectionEnd ?? 0;
  const current = input.value || "";
  const nextValue = `${current.slice(0, start)}${snippet}${current.slice(end)}`;
  if (!updateSelectedTextHtml(nextValue)) {
    return;
  }
  const caret = start + snippet.length;
  input.focus();
  input.value = nextValue;
  input.setSelectionRange(caret, caret);
}

function renderPropertiesEditor(container, items, ownerKey, deleteHandler, options = {}) {
  const activeEl = document.activeElement;
  const activeInPropsEditor =
    container.contains(activeEl) &&
    (activeEl?.tagName === "INPUT" || activeEl?.tagName === "TEXTAREA" || activeEl?.tagName === "SELECT");
  if (activeInPropsEditor && container.dataset.ownerKey === ownerKey) {
    return true;
  }

  container.innerHTML = "";
  container.dataset.ownerKey = ownerKey;
  if (!Array.isArray(items) || items.length === 0) {
    const msg = document.createElement("div");
    msg.className = "empty-props";
    msg.textContent = t("text.noneProps");
    container.appendChild(msg);
    return false;
  }

  const isLockedKey = typeof options.isLockedKey === "function" ? options.isLockedKey : () => false;
  items.forEach((prop, idx) => {
    const row = document.createElement("div");
    row.className = "prop-row";
    const locked = isLockedKey(prop, idx);
    if (locked) {
      row.classList.add("prop-row-locked");
    }

    const keyInput = document.createElement("input");
    keyInput.placeholder = t("prop.keyPlaceholder");
    keyInput.value = prop.key;
    setTooltipText(keyInput, t("tooltip.property.key"));
    if (locked) {
      keyInput.readOnly = true;
      keyInput.tabIndex = -1;
      keyInput.classList.add("display-only-input");
    } else {
      keyInput.addEventListener("input", () => {
        prop.key = keyInput.value;
      });
    }

    const valueInput = document.createElement("input");
    valueInput.placeholder = t("prop.valuePlaceholder");
    valueInput.value = prop.value;
    setTooltipText(valueInput, t("tooltip.property.value"));
    valueInput.addEventListener("input", () => {
      prop.value = valueInput.value;
    });
    if (locked) {
      setTooltipText(valueInput, t("tooltip.node.description"));
    }

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.textContent = "X";
    setTooltipText(delBtn, t("tooltip.property.remove"));
    if (locked) {
      delBtn.disabled = true;
      delBtn.classList.add("hidden");
    } else {
      delBtn.addEventListener("click", () => {
        delete container.dataset.ownerKey;
        runAction(() => {
          deleteHandler(idx);
        });
      });
    }

    row.appendChild(keyInput);
    row.appendChild(valueInput);
    row.appendChild(delBtn);
    container.appendChild(row);
  });
  return false;
}

function refreshWidgetConfigPanel(widget) {
  widgetConfig.innerHTML = "";
  widgetConfig.className = "widget-config-grid";
  sanitizeWidgetPresentationOptions(widget);

  const createWidgetSection = (advanced = false) => {
    const section = document.createElement("div");
    section.className = "panel-section compact-panel-section";
    if (advanced) {
      section.classList.add("tablet-advanced-details");
    }
    widgetConfig.appendChild(section);
    return section;
  };

  const appendWidgetSectionTitle = (section, labelKey) => {
    const title = document.createElement("h4");
    title.className = "widget-section-title";
    title.textContent = t(labelKey);
    section.appendChild(title);
    return title;
  };

  const setConfigTooltip = (element, tooltipKey, fallbackKey = tooltipKey) => {
    if (!element) {
      return;
    }
    setTooltipText(element, t(tooltipKey || fallbackKey));
  };

  const compactFieldTooltipKeys = {
    "widget.sliderMin": "tooltip.widget.sliderMin",
    "widget.sliderStep": "tooltip.widget.sliderStep",
    "widget.sliderMax": "tooltip.widget.sliderMax",
    "widget.binaryFalseLabel": "tooltip.widget.binaryFalseLabel",
    "widget.binaryTrueLabel": "tooltip.widget.binaryTrueLabel",
    "widget.ledOnColor": "tooltip.widget.ledOnColor",
    "widget.matrixViewMode": "tooltip.widget.matrixViewMode",
    "widget.matrixCellSize": "tooltip.widget.matrixCellSize",
    "widget.matrixColorSchemeLabel": "tooltip.widget.matrixColorScheme",
    "widget.matrixSurfaceStyle": "tooltip.widget.matrixSurfaceStyle",
    "widget.matrixSurfaceHeightScale": "tooltip.widget.matrixSurfaceHeightScale",
    "widget.matrixSurfaceAzimuth": "tooltip.widget.matrixSurfaceAzimuth",
    "widget.matrixSurfaceElevation": "tooltip.widget.matrixSurfaceElevation",
    "widget.matrixValueMin": "tooltip.widget.matrixValueMin",
    "widget.matrixValueMax": "tooltip.widget.matrixValueMax",
    "widget.matrixDisplayRows": "tooltip.widget.matrixDisplayRows",
    "widget.matrixDisplayCols": "tooltip.widget.matrixDisplayCols",
    "widget.tableAlign": "tooltip.widget.tableAlign",
    "widget.tableDecimals": "tooltip.widget.tableDecimals",
    "widget.lineStyle": "tooltip.widget.lineStyle",
    "widget.lineWidthShort": "tooltip.widget.lineWidth",
    "widget.seriesPoints": "tooltip.widget.seriesPoints",
    "widget.pointSizeShort": "tooltip.widget.pointSize",
    "widget.lineColor": "tooltip.widget.lineColor",
    "widget.pointColor": "tooltip.widget.pointColor",
    "widget.barColor": "tooltip.widget.barColor",
    "widget.areaColor": "tooltip.widget.areaColor",
    "widget.barMode": "tooltip.widget.barMode",
    "widget.barWidthShort": "tooltip.widget.barWidth",
    "widget.axisXMin": "tooltip.widget.axisXMin",
    "widget.axisXMax": "tooltip.widget.axisXMax",
    "widget.axisXGridStep": "tooltip.widget.axisXGridStep",
    "widget.axisXLabel": "tooltip.widget.axisXLabel",
    "widget.axisYMin": "tooltip.widget.axisYMin",
    "widget.axisYMax": "tooltip.widget.axisYMax",
    "widget.axisYGridStep": "tooltip.widget.axisYGridStep",
    "widget.axisYLabel": "tooltip.widget.axisYLabel",
    "widget.legendPosition": "tooltip.widget.legendPosition",
    "widget.scene2dX": "tooltip.widget.scene2dX",
    "widget.scene2dY": "tooltip.widget.scene2dY",
    "widget.scene2dX1": "tooltip.widget.scene2dX1",
    "widget.scene2dY1": "tooltip.widget.scene2dY1",
    "widget.scene2dX2": "tooltip.widget.scene2dX2",
    "widget.scene2dY2": "tooltip.widget.scene2dY2",
    "widget.scene2dRadius": "tooltip.widget.scene2dRadius",
    "widget.scene2dImage": "tooltip.widget.scene2dImage",
    "widget.scene2dImageWidth": "tooltip.widget.scene2dImageWidth",
    "widget.scene2dImageHeight": "tooltip.widget.scene2dImageHeight",
    "widget.scene2dRotation": "tooltip.widget.scene2dRotation",
    "widget.scene2dPivotX": "tooltip.widget.scene2dPivotX",
    "widget.scene2dPivotY": "tooltip.widget.scene2dPivotY",
    "widget.scene2dText": "tooltip.widget.scene2dText",
    "widget.scene2dFill": "tooltip.widget.scene2dFill",
    "widget.scene2dStroke": "tooltip.widget.scene2dStroke",
    "widget.scene2dColor": "tooltip.widget.scene2dColor",
    "widget.scene2dWidth": "tooltip.widget.scene2dWidth",
    "widget.scene2dFontSize": "tooltip.widget.scene2dFontSize",
    "widget.scene2dAlign": "tooltip.widget.scene2dAlign",
  };

  const createCompactField = (labelKey, inputEl, tooltipKey = labelKey) => {
    const wrap = document.createElement("label");
    wrap.className = "compact-field";
    const text = document.createElement("span");
    text.textContent = t(labelKey);
    wrap.appendChild(text);
    wrap.appendChild(inputEl);
    const resolvedTooltipKey = tooltipKey === labelKey
      ? (compactFieldTooltipKeys[labelKey] || labelKey)
      : tooltipKey;
    setConfigTooltip(wrap, resolvedTooltipKey, labelKey);
    setConfigTooltip(inputEl, resolvedTooltipKey, labelKey);
    return wrap;
  };

  const mainSection = createWidgetSection(true);

  const titleRow = document.createElement("div");
  titleRow.className = "widget-title-row";
  const titleLabel = document.createElement("span");
  titleLabel.textContent = t("widget.customTitleLabel");
  const titleInput = document.createElement("input");
  titleInput.type = "text";
  titleInput.placeholder = t("widget.customTitlePlaceholder");
  titleInput.value = String(widget.customTitle ?? "");
  titleInput.addEventListener("change", () => {
    runAction(() => {
      widget.customTitle = titleInput.value;
    });
  });
  setConfigTooltip(titleInput, "tooltip.widget.customTitle");
  const fontSizeInput = document.createElement("input");
  fontSizeInput.type = "number";
  fontSizeInput.min = "8";
  fontSizeInput.max = "32";
  fontSizeInput.step = "1";
  fontSizeInput.value = String(widget.fontSize);
  fontSizeInput.addEventListener("change", () => {
    runAction(() => {
      widget.fontSize = Number(fontSizeInput.value);
      sanitizeWidgetPresentationOptions(widget);
    });
    fontSizeInput.value = String(widget.fontSize);
  });
  const titleBarLabel = document.createElement("label");
  titleBarLabel.className = "menu-check compact-bool";
  const titleBarInput = document.createElement("input");
  titleBarInput.type = "checkbox";
  titleBarInput.checked = widget.showTitleBar !== false;
  titleBarInput.addEventListener("change", () => {
    runAction(() => {
      widget.showTitleBar = titleBarInput.checked;
    });
  });
  const titleBarText = document.createElement("span");
  titleBarText.textContent = t("widget.showTitleBar");
  titleBarLabel.appendChild(titleBarInput);
  titleBarLabel.appendChild(titleBarText);
  setConfigTooltip(titleBarLabel, "tooltip.widget.showTitleBar");
  titleRow.appendChild(titleLabel);
  titleRow.appendChild(titleBarLabel);
  mainSection.appendChild(titleRow);
  mainSection.appendChild(titleInput);
  if (widget.type !== "matrix" && widget.type !== "xychart" && widget.type !== "table") {
    const fontRow = document.createElement("div");
    fontRow.className = "widget-font-row";
    const fontLabel = document.createElement("span");
    fontLabel.textContent = t("widget.fontSize");
    fontRow.appendChild(fontLabel);
    fontRow.appendChild(fontSizeInput);
    setConfigTooltip(fontRow, "tooltip.widget.fontSize");
    mainSection.appendChild(fontRow);
  }

  const outputNodeNames = outputWidgetNodeNames();
  const nodeNames = outputNodeNames;

  if (widget.type === "scene2d") {
    sanitizeScene2DWidgetOptions(widget);
    const sceneOutputNames = outputWidgetNodeNames();
    const validateSceneExpression = (expression) => globalThis.GraphSemantics?.validateExpressionSyntax?.(
      String(expression ?? ""),
      sceneOutputNames,
      { localFunctions: Array.isArray(graph.localFunctions) ? graph.localFunctions : [] },
    ) || { ok: false, message: t("widget.scene2dOutputOnly") };
    const validateSceneText = (template) => {
      let result = { ok: true };
      String(template ?? "").replace(/\{\{([^{}\n]+)\}\}/gu, (_match, expression) => {
        const validation = validateSceneExpression(expression);
        if (!validation.ok) result = validation;
        return _match;
      });
      return result;
    };
    const axesSection = createWidgetSection(true);
    appendWidgetSectionTitle(axesSection, "widget.axisLimitsLabel");
    const parseAxisValue = (value) => {
      const text = String(value ?? "").trim();
      if (!text || text.toLowerCase() === "auto") return null;
      const numeric = Number(text.replace(",", "."));
      return Number.isFinite(numeric) ? numeric : null;
    };
    const limitsRow = document.createElement("div");
    limitsRow.className = "row2-exec";
    [
      ["widget.axisXMin", "xMin"], ["widget.axisXMax", "xMax"],
      ["widget.axisYMin", "yMin"], ["widget.axisYMax", "yMax"],
    ].forEach(([label, property]) => {
      const input = document.createElement("input");
      input.type = "text";
      input.inputMode = "decimal";
      input.placeholder = t("widget.autoOption");
      input.value = widget[property] == null ? "" : String(widget[property]);
      input.addEventListener("change", () => runAction(() => {
        widget[property] = parseAxisValue(input.value);
        sanitizeScene2DWidgetOptions(widget);
      }));
      limitsRow.appendChild(createCompactField(label, input));
    });
    axesSection.appendChild(limitsRow);

    const axisLabelsRow = document.createElement("div");
    axisLabelsRow.className = "row2-exec";
    [["widget.axisXLabel", "xAxisLabel"], ["widget.axisYLabel", "yAxisLabel"]].forEach(([label, property]) => {
      const input = document.createElement("input");
      input.type = "text";
      input.value = widget[property] || "";
      input.addEventListener("change", () => runAction(() => {
        widget[property] = String(input.value ?? "").trim();
      }));
      axisLabelsRow.appendChild(createCompactField(label, input));
    });
    axesSection.appendChild(axisLabelsRow);

    const toggles = document.createElement("div");
    toggles.className = "chart-axis-toggles";
    [
      ["widget.showAxes", "showAxes"], ["widget.showGrid", "showGrid"], ["widget.scene2dEqualScale", "equalScale"],
    ].forEach(([label, property]) => {
      const control = document.createElement("label");
      control.className = "menu-check compact-bool";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = widget[property] !== false;
      input.addEventListener("change", () => runAction(() => { widget[property] = input.checked; }));
      const text = document.createElement("span");
      text.textContent = t(label);
      control.append(input, text);
      setConfigTooltip(control, property === "equalScale" ? "tooltip.widget.scene2dEqualScale" : `tooltip.${label}`);
      toggles.appendChild(control);
    });
    axesSection.appendChild(toggles);

    const objectsSection = createWidgetSection();
    appendWidgetSectionTitle(objectsSection, "widget.scene2dObjects");
    const addObjectBtn = document.createElement("button");
    addObjectBtn.type = "button";
    addObjectBtn.className = "small-btn";
    addObjectBtn.textContent = t("widget.scene2dAddObject");
    addObjectBtn.addEventListener("click", () => runAction(() => {
      widget.objects.push(scene2dCore.normalizeObject?.({ type: "segment" }) || { type: "segment" });
    }));
    setConfigTooltip(addObjectBtn, "tooltip.widget.scene2dAddObject");
    objectsSection.appendChild(addObjectBtn);

    const addExpressionField = (row, label, object, property) => {
      const input = document.createElement("input");
      input.type = "text";
      input.value = String(object[property] ?? "");
      const updateValidation = () => {
        const validation = property === "text"
          ? validateSceneText(input.value)
          : validateSceneExpression(input.value);
        input.classList.toggle("invalid", !validation.ok);
        if (validation.ok) {
          setConfigTooltip(input, compactFieldTooltipKeys[label] || label);
        } else {
          setTooltipText(input, `${t("widget.scene2dOutputOnly")} ${validation.message || ""}`.trim());
        }
        return validation.ok;
      };
      input.addEventListener("input", updateValidation);
      input.addEventListener("change", () => runAction(() => { object[property] = String(input.value ?? ""); }));
      row.appendChild(createCompactField(label, input));
      updateValidation();
    };
    const addImagePathField = (row, object) => {
      const input = document.createElement("input");
      input.type = "text";
      input.value = String(object.imagePath ?? "");
      const updateValidation = () => {
        const hasValue = Boolean(input.value.trim());
        const valid = !hasValue || Boolean(scene2dCore.normalizeImagePath?.(input.value));
        input.classList.toggle("invalid", !valid);
        setConfigTooltip(input, valid ? "tooltip.widget.scene2dImage" : "tooltip.widget.scene2dImageInvalid");
      };
      input.addEventListener("input", updateValidation);
      input.addEventListener("change", () => runAction(() => { object.imagePath = String(input.value ?? ""); }));
      row.appendChild(createCompactField("widget.scene2dImage", input));
      updateValidation();
    };
    const addColorField = (row, label, object, property, fallback) => {
      const input = document.createElement("input");
      input.type = "color";
      const rawColor = String(object[property] ?? "").trim();
      const shortHex = /^#([0-9a-f]{3})$/iu.exec(rawColor);
      input.value = shortHex
        ? `#${shortHex[1].split("").map((digit) => `${digit}${digit}`).join("")}`
        : /^#[0-9a-f]{6}$/iu.test(rawColor) ? rawColor : fallback;
      input.addEventListener("change", () => runAction(() => { object[property] = input.value; }));
      row.appendChild(createCompactField(label, input));
    };
    const sceneRow = (columns) => {
      const row = document.createElement("div");
      row.className = `scene2d-object-row scene2d-object-row-${columns}`;
      return row;
    };
    widget.objects.forEach((object, index) => {
      const objectSection = document.createElement("div");
      objectSection.className = "scene2d-object-config";
      const header = document.createElement("div");
      header.className = "scene2d-object-header";
      const typeSelect = document.createElement("select");
      ["segment", "circle", "text", "image"].forEach((type) => {
        const option = document.createElement("option");
        option.value = type;
        option.textContent = t(`widget.scene2dObject.${type}`);
        typeSelect.appendChild(option);
      });
      typeSelect.value = object.type;
      typeSelect.addEventListener("change", () => runAction(() => {
        widget.objects[index] = scene2dCore.normalizeObject?.({ ...object, type: typeSelect.value }) || { ...object, type: typeSelect.value };
      }));
      setConfigTooltip(typeSelect, "tooltip.widget.scene2dObjectType");
      header.appendChild(typeSelect);
      const expanded = object.collapsed !== true;
      const toggleDetails = document.createElement("button");
      toggleDetails.type = "button";
      toggleDetails.className = "icon-btn";
      toggleDetails.textContent = expanded ? "▾" : "▸";
      setConfigTooltip(toggleDetails, expanded ? "tooltip.widget.scene2dCollapseObject" : "tooltip.widget.scene2dExpandObject");
      toggleDetails.addEventListener("click", () => runAction(() => {
        object.collapsed = expanded;
      }));
      header.appendChild(toggleDetails);
      [["↑", -1, "widget.moveUp"], ["↓", 1, "widget.moveDown"], ["×", 0, "action.delete"]].forEach(([symbol, direction, label]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "icon-btn";
        button.textContent = symbol;
        button.title = t(label);
        button.disabled = direction < 0 ? index === 0 : direction > 0 ? index === widget.objects.length - 1 : false;
        button.addEventListener("click", () => runAction(() => {
          if (direction === 0) {
            widget.objects.splice(index, 1);
          } else {
            const nextIndex = index + direction;
            if (nextIndex >= 0 && nextIndex < widget.objects.length) {
              [widget.objects[index], widget.objects[nextIndex]] = [widget.objects[nextIndex], widget.objects[index]];
            }
          }
        }));
        header.appendChild(button);
      });
      objectSection.appendChild(header);
      if (!expanded) {
        objectsSection.appendChild(objectSection);
        return;
      }
      if (object.type === "segment") {
        const row = sceneRow(4);
        [["widget.scene2dX1", "x1"], ["widget.scene2dY1", "y1"], ["widget.scene2dX2", "x2"], ["widget.scene2dY2", "y2"]].forEach(([label, property]) => addExpressionField(row, label, object, property));
        objectSection.appendChild(row);
        const style = sceneRow(2);
        addColorField(style, "widget.scene2dColor", object, "color", "#334e68");
        addExpressionField(style, "widget.scene2dWidth", object, "lineWidth");
        objectSection.appendChild(style);
      } else if (object.type === "circle") {
        const row = sceneRow(3);
        [["widget.scene2dX", "x"], ["widget.scene2dY", "y"], ["widget.scene2dRadius", "radius"]].forEach(([label, property]) => addExpressionField(row, label, object, property));
        objectSection.appendChild(row);
        const style = sceneRow(3);
        addColorField(style, "widget.scene2dFill", object, "fill", "#d64545");
        addColorField(style, "widget.scene2dStroke", object, "stroke", "#7f1d1d");
        addExpressionField(style, "widget.scene2dWidth", object, "lineWidth");
        objectSection.appendChild(style);
      } else if (object.type === "text") {
        const row = sceneRow(3);
        [["widget.scene2dX", "x"], ["widget.scene2dY", "y"], ["widget.scene2dRotation", "rotation"]]
          .forEach(([label, property]) => addExpressionField(row, label, object, property));
        objectSection.appendChild(row);
        const textRow = sceneRow(1);
        addExpressionField(textRow, "widget.scene2dText", object, "text");
        objectSection.appendChild(textRow);
        const style = sceneRow(2);
        addColorField(style, "widget.scene2dColor", object, "color", "#334e68");
        addExpressionField(style, "widget.scene2dFontSize", object, "fontSize");
        objectSection.appendChild(style);
      } else {
        const pathRow = sceneRow(2);
        pathRow.classList.add("scene2d-image-source-row");
        addImagePathField(pathRow, object);
        addExpressionField(pathRow, "widget.scene2dRotation", object, "rotation");
        objectSection.appendChild(pathRow);
        const row = sceneRow(4);
        [["widget.scene2dX", "x"], ["widget.scene2dY", "y"], ["widget.scene2dImageWidth", "width"], ["widget.scene2dImageHeight", "height"]]
          .forEach(([label, property]) => addExpressionField(row, label, object, property));
        objectSection.appendChild(row);
      }
      objectsSection.appendChild(objectSection);
    });
    return;
  }

  if (widget.type === "slider") {
    sanitizeSliderWidgetOptions(widget);
    const sliderSection = createWidgetSection();
    const sourceLabel = document.createElement("label");
    sourceLabel.textContent = t("widget.sliderSourceLabel");
    const sourceSelect = document.createElement("select");
    const sliderChoices = ["", ...sliderBindableNodeNames(widget.id, widget.source)];
    sliderChoices.forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name || t("widget.noneOption");
      sourceSelect.appendChild(opt);
    });
    sourceSelect.value = sliderChoices.includes(widget.source) ? widget.source : "";
    sourceSelect.addEventListener("change", () => {
      runAction(() => {
        widget.source = sourceSelect.value;
      });
    });
    sliderSection.appendChild(sourceLabel);
    sliderSection.appendChild(sourceSelect);
    setConfigTooltip(sourceLabel, "tooltip.widget.inputSource");
    setConfigTooltip(sourceSelect, "tooltip.widget.inputSource");

    const limitsLabel = document.createElement("label");
    limitsLabel.textContent = t("widget.sliderRangeLabel");
    sliderSection.appendChild(limitsLabel);
    setConfigTooltip(limitsLabel, "tooltip.widget.sliderRange");

    const rangeRow = document.createElement("div");
    rangeRow.className = "row3-exec";
    // Number inputs are localized by some browsers (for example, `0.5` is
    // rendered as `0,5` in an Italian locale). Slider bounds use the same
    // invariant decimal notation as model expressions and JSON instead.
    const createSliderDecimalInput = (value) => {
      const input = document.createElement("input");
      input.type = "text";
      input.inputMode = "decimal";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.value = String(value);
      return input;
    };
    const minInput = createSliderDecimalInput(widget.min);
    const stepInput = createSliderDecimalInput(widget.step);
    const maxInput = createSliderDecimalInput(widget.max);
    const sliderRangeInputs = { min: minInput, step: stepInput, max: maxInput };
    const syncSliderRangeInputs = () => {
      Object.entries(sliderRangeInputs).forEach(([property, input]) => {
        input.value = String(widget[property]);
      });
    };
    const commitSliderRangeInput = (property, input) => {
      const rawValue = String(input.value ?? "").trim();
      const value = rawValue ? Number(rawValue.replace(",", ".")) : NaN;
      if (Number.isFinite(value)) {
        runAction(() => {
          widget[property] = value;
          sanitizeSliderWidgetOptions(widget);
        });
      }
      syncSliderRangeInputs();
    };
    Object.entries(sliderRangeInputs).forEach(([property, input]) => {
      input.addEventListener("change", () => commitSliderRangeInput(property, input));
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") input.blur();
      });
    });
    rangeRow.appendChild(createCompactField("widget.sliderMin", minInput));
    rangeRow.appendChild(createCompactField("widget.sliderStep", stepInput));
    rangeRow.appendChild(createCompactField("widget.sliderMax", maxInput));
    sliderSection.appendChild(rangeRow);
    return;
  }

  if (widget.type === "numeric") {
    sanitizeNumericWidgetOptions(widget);
    const section = createWidgetSection();
    const sourceLabel = document.createElement("label");
    sourceLabel.textContent = t("widget.numericSourceLabel");
    const sourceSelect = document.createElement("select");
    const choices = ["", ...sliderBindableNodeNames(widget.id, widget.source)];
    choices.forEach((name) => {
      const option = document.createElement("option");
      option.value = name;
      option.textContent = name || t("widget.noneOption");
      sourceSelect.appendChild(option);
    });
    sourceSelect.value = choices.includes(widget.source) ? widget.source : "";
    sourceSelect.addEventListener("change", () => runAction(() => {
      widget.source = sourceSelect.value;
      sanitizeNumericWidgetOptions(widget);
    }));
    section.appendChild(sourceLabel);
    section.appendChild(sourceSelect);
    setConfigTooltip(sourceLabel, "tooltip.widget.inputSource");
    setConfigTooltip(sourceSelect, "tooltip.widget.inputSource");

    const dimensions = document.createElement("div");
    dimensions.className = "row2";
    const rowsInput = document.createElement("input");
    rowsInput.type = "number";
    rowsInput.min = "1";
    rowsInput.max = "100";
    rowsInput.step = "1";
    rowsInput.value = String(widget.inputRows);
    const colsInput = document.createElement("input");
    colsInput.type = "number";
    colsInput.min = "1";
    colsInput.max = "100";
    colsInput.step = "1";
    colsInput.value = String(widget.inputCols);
    const updateDimensions = () => runAction(() => {
      widget.inputRows = numericWidgetDimension(rowsInput.value, widget.inputRows);
      widget.inputCols = numericWidgetDimension(colsInput.value, widget.inputCols);
      sanitizeNumericWidgetOptions(widget);
    });
    rowsInput.addEventListener("change", updateDimensions);
    colsInput.addEventListener("change", updateDimensions);
    dimensions.appendChild(createCompactField("widget.numericRows", rowsInput));
    dimensions.appendChild(createCompactField("widget.numericCols", colsInput));
    section.appendChild(dimensions);
    setConfigTooltip(dimensions, "tooltip.widget.numericDimensions");
    return;
  }

  if (widget.type === "button") {
    sanitizeButtonWidgetOptions(widget);
    const buttonSection = createWidgetSection();
    const sourceLabel = document.createElement("label");
    sourceLabel.textContent = t("widget.buttonSourceLabel");
    const sourceSelect = document.createElement("select");
    const buttonChoices = ["", ...buttonBindableNodeNames(widget.id, widget.source)];
    buttonChoices.forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name || t("widget.noneOption");
      sourceSelect.appendChild(opt);
    });
    sourceSelect.value = buttonChoices.includes(widget.source) ? widget.source : "";
    sourceSelect.addEventListener("change", () => {
      runAction(() => {
        widget.source = sourceSelect.value;
        sanitizeButtonWidgetOptions(widget);
      });
    });
    buttonSection.appendChild(sourceLabel);
    buttonSection.appendChild(sourceSelect);
    setConfigTooltip(sourceLabel, "tooltip.widget.inputSource");
    setConfigTooltip(sourceSelect, "tooltip.widget.inputSource");

    const valueLabel = document.createElement("label");
    valueLabel.className = "menu-check compact-bool";
    const valueInput = document.createElement("input");
    valueInput.type = "checkbox";
    valueInput.checked = widget.initialValue === true;
    valueInput.addEventListener("change", () => {
      runAction(() => {
        widget.initialValue = valueInput.checked;
        if (!isEditingUiLocked()) {
          widget.value = widget.initialValue;
        }
        sanitizeButtonWidgetOptions(widget);
      });
      valueInput.checked = widget.initialValue === true;
    });
    const valueText = document.createElement("span");
    valueText.textContent = t("widget.buttonValueLabel");
    valueLabel.appendChild(valueInput);
    valueLabel.appendChild(valueText);
    setConfigTooltip(valueLabel, "tooltip.widget.buttonInitialValue");
    buttonSection.appendChild(valueLabel);

    const labelsRow = document.createElement("div");
    labelsRow.className = "row2-exec";
    const falseLabelInput = document.createElement("input");
    falseLabelInput.type = "text";
    falseLabelInput.placeholder = t("widget.binaryLabelPlaceholder");
    falseLabelInput.value = String(widget.falseLabel ?? "");
    falseLabelInput.addEventListener("change", () => {
      runAction(() => {
        widget.falseLabel = falseLabelInput.value;
        sanitizeButtonWidgetOptions(widget);
      });
      falseLabelInput.value = String(widget.falseLabel ?? "");
    });
    const trueLabelInput = document.createElement("input");
    trueLabelInput.type = "text";
    trueLabelInput.placeholder = t("widget.binaryLabelPlaceholder");
    trueLabelInput.value = String(widget.trueLabel ?? "");
    trueLabelInput.addEventListener("change", () => {
      runAction(() => {
        widget.trueLabel = trueLabelInput.value;
        sanitizeButtonWidgetOptions(widget);
      });
      trueLabelInput.value = String(widget.trueLabel ?? "");
    });
    labelsRow.appendChild(createCompactField("widget.binaryFalseLabel", falseLabelInput));
    labelsRow.appendChild(createCompactField("widget.binaryTrueLabel", trueLabelInput));
    buttonSection.appendChild(labelsRow);
    return;
  }

  if (widget.type === "select") {
    sanitizeSelectWidgetOptions(widget);
    const selectSection = createWidgetSection();
    const sourceLabel = document.createElement("label");
    sourceLabel.textContent = t("widget.selectSourceLabel");
    const sourceSelect = document.createElement("select");
    const selectChoices = ["", ...selectBindableNodeNames(widget.id, widget.source)];
    selectChoices.forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name || t("widget.noneOption");
      sourceSelect.appendChild(opt);
    });
    sourceSelect.value = selectChoices.includes(widget.source) ? widget.source : "";
    sourceSelect.addEventListener("change", () => {
      runAction(() => {
        widget.source = sourceSelect.value;
        sanitizeSelectWidgetOptions(widget);
      });
    });
    selectSection.appendChild(sourceLabel);
    selectSection.appendChild(sourceSelect);
    setConfigTooltip(sourceLabel, "tooltip.widget.inputSource");
    setConfigTooltip(sourceSelect, "tooltip.widget.inputSource");

    appendWidgetSectionTitle(selectSection, "widget.selectOptions");
    const list = document.createElement("div");
    list.className = "props-list";
    widget.options.forEach((option, idx) => {
      const row = document.createElement("div");
      row.className = "prop-row";
      row.style.gridTemplateColumns = "1fr 120px auto";

      const labelInput = document.createElement("input");
      labelInput.type = "text";
      labelInput.value = option.label;
      setConfigTooltip(labelInput, "tooltip.widget.selectOptionLabel");
      labelInput.addEventListener("change", () => {
        runAction(() => {
          widget.options[idx].label = labelInput.value;
          sanitizeSelectWidgetOptions(widget);
        });
      });

      const valueInput = document.createElement("input");
      valueInput.type = "number";
      valueInput.step = "any";
      valueInput.value = String(option.value);
      setConfigTooltip(valueInput, "tooltip.widget.selectOptionValue");
      valueInput.addEventListener("change", () => {
        runAction(() => {
          widget.options[idx].value = Number(valueInput.value);
          sanitizeSelectWidgetOptions(widget);
        });
      });

      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "×";
      setConfigTooltip(del, "tooltip.widget.removeOption");
      del.addEventListener("click", () => {
        runAction(() => {
          widget.options.splice(idx, 1);
          sanitizeSelectWidgetOptions(widget);
        });
      });

      row.appendChild(labelInput);
      row.appendChild(valueInput);
      row.appendChild(del);
      list.appendChild(row);
    });
    selectSection.appendChild(list);

    const add = document.createElement("button");
    add.type = "button";
    add.textContent = t("action.addOption");
    setConfigTooltip(add, "tooltip.widget.addOption");
    add.addEventListener("click", () => {
      runAction(() => {
        const nextValue = widget.options.reduce((max, option) => Math.max(max, Number(option.value) || 0), -1) + 1;
        widget.options.push({
          label: t("widget.selectOption.n", { index: widget.options.length + 1 }),
          value: nextValue,
        });
        sanitizeSelectWidgetOptions(widget);
      });
    });
    selectSection.appendChild(add);
    return;
  }

  if (widget.type === "matrix") {
    sanitizeMatrixWidgetOptions(widget);
    const matrixSection = createWidgetSection();
    const sourceLabel = document.createElement("label");
    sourceLabel.textContent = t("widget.matrixSourceLabel");
    const sourceSelect = document.createElement("select");
    const matrixChoices = ["", ...outputNodeNames];
    matrixChoices.forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name || t("widget.noneOption");
      sourceSelect.appendChild(opt);
    });
    sourceSelect.value = matrixChoices.includes(widget.source) ? widget.source : "";
    sourceSelect.addEventListener("change", () => {
      runAction(() => {
        widget.source = sourceSelect.value;
        widget.lastMatrixValue = null;
        sanitizeMatrixWidgetOptions(widget);
      });
    });
    matrixSection.appendChild(sourceLabel);
    matrixSection.appendChild(sourceSelect);
    setConfigTooltip(sourceLabel, "tooltip.widget.outputSource");
    setConfigTooltip(sourceSelect, "tooltip.widget.outputSource");

    const valuesLabel = document.createElement("label");
    valuesLabel.className = "menu-check compact-bool";
    const valuesInput = document.createElement("input");
    valuesInput.type = "checkbox";
    valuesInput.checked = widget.showNumericValues !== false;
    valuesInput.addEventListener("change", () => {
      runAction(() => {
        widget.showNumericValues = valuesInput.checked;
      });
    });
    const valuesText = document.createElement("span");
    valuesText.textContent = t("widget.matrixShowValues");
    valuesLabel.appendChild(valuesInput);
    valuesLabel.appendChild(valuesText);
    setConfigTooltip(valuesLabel, "tooltip.widget.matrixShowValues");
    if (widget.viewMode === "grid") {
      matrixSection.appendChild(valuesLabel);
    }

    const indicesLabel = document.createElement("label");
    indicesLabel.className = "menu-check compact-bool";
    const indicesInput = document.createElement("input");
    indicesInput.type = "checkbox";
    indicesInput.checked = widget.showIndices !== false;
    indicesInput.addEventListener("change", () => {
      runAction(() => {
        widget.showIndices = indicesInput.checked;
      });
    });
    const indicesText = document.createElement("span");
    indicesText.textContent = t("widget.matrixShowIndices");
    indicesLabel.appendChild(indicesInput);
    indicesLabel.appendChild(indicesText);
    setConfigTooltip(indicesLabel, "tooltip.widget.matrixShowIndices");
    if (widget.viewMode === "grid") {
      matrixSection.appendChild(indicesLabel);
    }

    const fitLabel = document.createElement("label");
    fitLabel.className = "menu-check compact-bool";
    const fitInput = document.createElement("input");
    fitInput.type = "checkbox";
    fitInput.checked = widget.autoFitCells !== false;
    fitInput.addEventListener("change", () => {
      runAction(() => {
        widget.autoFitCells = fitInput.checked;
      });
      cellSizeInput.disabled = fitInput.checked;
    });
    const fitText = document.createElement("span");
    fitText.textContent = t("widget.matrixAutoFitCells");
    fitLabel.appendChild(fitInput);
    fitLabel.appendChild(fitText);
    setConfigTooltip(fitLabel, "tooltip.widget.matrixAutoFitCells");
    if (widget.viewMode === "grid") {
      matrixSection.appendChild(fitLabel);
    }

    const matrixAdvancedSection = createWidgetSection(true);

    const matrixOptionsRow = document.createElement("div");
    matrixOptionsRow.className = "row3-exec";

    const viewModeSelect = document.createElement("select");
    ["grid", "surface"].forEach((mode) => {
      const opt = document.createElement("option");
      opt.value = mode;
      opt.textContent = t(`widget.matrixViewMode.${mode}`);
      viewModeSelect.appendChild(opt);
    });
    viewModeSelect.value = widget.viewMode;
    viewModeSelect.addEventListener("change", () => {
      runAction(() => {
        widget.viewMode = viewModeSelect.value;
        sanitizeMatrixWidgetOptions(widget);
        refreshWidgetConfigPanel(widget);
      });
    });

    const cellSizeInput = document.createElement("input");
    cellSizeInput.type = "number";
    cellSizeInput.min = "2";
    cellSizeInput.max = "96";
    cellSizeInput.step = "1";
    cellSizeInput.value = String(widget.cellSize ?? 28);
    cellSizeInput.disabled = widget.autoFitCells !== false;
    cellSizeInput.addEventListener("change", () => {
      runAction(() => {
        widget.cellSize = clamp(Number(cellSizeInput.value) || 28, 2, 96);
      });
      cellSizeInput.value = String(widget.cellSize);
    });

    const colorSelect = document.createElement("select");
    ["blue", "viridis", "plasma", "heat", "terrain", "grayscale", "diverging", "categorical", "none"].forEach((scheme) => {
      const opt = document.createElement("option");
      opt.value = scheme;
      opt.textContent = t(`widget.matrixColorScheme.${scheme}`);
      colorSelect.appendChild(opt);
    });
    colorSelect.value = widget.colorScheme;
    colorSelect.addEventListener("change", () => {
      runAction(() => {
        widget.colorScheme = colorSelect.value;
      });
    });

    matrixOptionsRow.appendChild(createCompactField("widget.matrixViewMode", viewModeSelect));
    if (widget.viewMode === "grid") {
      matrixOptionsRow.appendChild(createCompactField("widget.matrixCellSize", cellSizeInput));
    }
    matrixOptionsRow.appendChild(createCompactField("widget.matrixColorSchemeLabel", colorSelect));
    matrixAdvancedSection.appendChild(matrixOptionsRow);

    if (widget.viewMode === "surface") {
      const surfaceOptionsRow = document.createElement("div");
      surfaceOptionsRow.className = "row2-exec";
      const surfaceStyleSelect = document.createElement("select");
      ["solid", "wireframe"].forEach((style) => {
        const opt = document.createElement("option");
        opt.value = style;
        opt.textContent = t(`widget.matrixSurfaceStyle.${style}`);
        surfaceStyleSelect.appendChild(opt);
      });
      surfaceStyleSelect.value = widget.surfaceStyle;
      surfaceStyleSelect.addEventListener("change", () => {
        runAction(() => { widget.surfaceStyle = surfaceStyleSelect.value; });
      });
      const heightScaleInput = document.createElement("input");
      heightScaleInput.type = "number";
      heightScaleInput.min = "0.1";
      heightScaleInput.max = "10";
      heightScaleInput.step = "0.1";
      heightScaleInput.value = String(widget.surfaceHeightScale);
      heightScaleInput.addEventListener("change", () => {
        runAction(() => {
          widget.surfaceHeightScale = Number(heightScaleInput.value);
          sanitizeMatrixWidgetOptions(widget);
        });
        heightScaleInput.value = String(widget.surfaceHeightScale);
      });
      surfaceOptionsRow.appendChild(createCompactField("widget.matrixSurfaceStyle", surfaceStyleSelect));
      surfaceOptionsRow.appendChild(createCompactField("widget.matrixSurfaceHeightScale", heightScaleInput));
      matrixAdvancedSection.appendChild(surfaceOptionsRow);

      const surfaceViewRow = document.createElement("div");
      surfaceViewRow.className = "row2-exec";
      const addAngleInput = (label, property, min, max) => {
        const input = document.createElement("input");
        input.type = "number";
        input.min = String(min);
        input.max = String(max);
        input.step = "1";
        input.value = formatNumberValue(widget[property]);
        input.addEventListener("change", () => {
          runAction(() => {
            widget[property] = Number(input.value);
            sanitizeMatrixWidgetOptions(widget);
          });
          input.value = formatNumberValue(widget[property]);
        });
        surfaceViewRow.appendChild(createCompactField(label, input));
      };
      addAngleInput("widget.matrixSurfaceAzimuth", "surfaceAzimuth", -180, 180);
      addAngleInput("widget.matrixSurfaceElevation", "surfaceElevation", 5, 85);
      matrixAdvancedSection.appendChild(surfaceViewRow);
    }

    const matrixRangeRow = document.createElement("div");
    matrixRangeRow.className = "row2-exec";

    const valueMinInput = document.createElement("input");
    valueMinInput.type = "number";
    valueMinInput.step = "any";
    valueMinInput.placeholder = t("widget.autoOption");
    valueMinInput.value = Number.isFinite(widget.valueMin) ? String(widget.valueMin) : "";
    valueMinInput.addEventListener("change", () => {
      runAction(() => {
        widget.valueMin = valueMinInput.value.trim() === "" ? null : Number(valueMinInput.value);
        sanitizeMatrixWidgetOptions(widget);
      });
      valueMinInput.value = Number.isFinite(widget.valueMin) ? String(widget.valueMin) : "";
      valueMaxInput.value = Number.isFinite(widget.valueMax) ? String(widget.valueMax) : "";
    });

    const valueMaxInput = document.createElement("input");
    valueMaxInput.type = "number";
    valueMaxInput.step = "any";
    valueMaxInput.placeholder = t("widget.autoOption");
    valueMaxInput.value = Number.isFinite(widget.valueMax) ? String(widget.valueMax) : "";
    valueMaxInput.addEventListener("change", () => {
      runAction(() => {
        widget.valueMax = valueMaxInput.value.trim() === "" ? null : Number(valueMaxInput.value);
        sanitizeMatrixWidgetOptions(widget);
      });
      valueMinInput.value = Number.isFinite(widget.valueMin) ? String(widget.valueMin) : "";
      valueMaxInput.value = Number.isFinite(widget.valueMax) ? String(widget.valueMax) : "";
    });

    matrixRangeRow.appendChild(createCompactField("widget.matrixValueMin", valueMinInput));
    matrixRangeRow.appendChild(createCompactField("widget.matrixValueMax", valueMaxInput));
    matrixAdvancedSection.appendChild(matrixRangeRow);

    const matrixDimsRow = document.createElement("div");
    matrixDimsRow.className = "row2-exec";

    const displayRowsInput = document.createElement("input");
    displayRowsInput.type = "number";
    displayRowsInput.min = "1";
    displayRowsInput.step = "1";
    displayRowsInput.placeholder = t("widget.autoOption");
    displayRowsInput.value = Number.isInteger(widget.displayRows) ? String(widget.displayRows) : "";
    displayRowsInput.addEventListener("change", () => {
      runAction(() => {
        widget.displayRows = displayRowsInput.value.trim() === "" ? null : Number(displayRowsInput.value);
        sanitizeMatrixWidgetOptions(widget);
      });
      displayRowsInput.value = Number.isInteger(widget.displayRows) ? String(widget.displayRows) : "";
    });

    const displayColsInput = document.createElement("input");
    displayColsInput.type = "number";
    displayColsInput.min = "1";
    displayColsInput.step = "1";
    displayColsInput.placeholder = t("widget.autoOption");
    displayColsInput.value = Number.isInteger(widget.displayCols) ? String(widget.displayCols) : "";
    displayColsInput.addEventListener("change", () => {
      runAction(() => {
        widget.displayCols = displayColsInput.value.trim() === "" ? null : Number(displayColsInput.value);
        sanitizeMatrixWidgetOptions(widget);
      });
      displayColsInput.value = Number.isInteger(widget.displayCols) ? String(widget.displayCols) : "";
    });

    matrixDimsRow.appendChild(createCompactField("widget.matrixDisplayRows", displayRowsInput));
    matrixDimsRow.appendChild(createCompactField("widget.matrixDisplayCols", displayColsInput));
    matrixAdvancedSection.appendChild(matrixDimsRow);
    return;
  }

  if (widget.type === "led") {
    sanitizeLedWidgetOptions(widget);
    const ledSection = createWidgetSection();
    const sourceLabel = document.createElement("label");
    sourceLabel.textContent = t("widget.ledSourceLabel");
    const sourceSelect = document.createElement("select");
    const ledChoices = ["", ...outputNodeNames];
    ledChoices.forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name || t("widget.noneOption");
      sourceSelect.appendChild(opt);
    });
    sourceSelect.value = ledChoices.includes(widget.source) ? widget.source : "";
    sourceSelect.addEventListener("change", () => {
      runAction(() => {
        widget.source = sourceSelect.value;
        sanitizeLedWidgetOptions(widget);
      });
    });
    ledSection.appendChild(sourceLabel);
    ledSection.appendChild(sourceSelect);
    setConfigTooltip(sourceLabel, "tooltip.widget.outputSource");
    setConfigTooltip(sourceSelect, "tooltip.widget.outputSource");

    const onColorInput = document.createElement("input");
    onColorInput.type = "color";
    onColorInput.value = widget.onColor;
    onColorInput.addEventListener("change", () => {
      runAction(() => {
        widget.onColor = onColorInput.value;
        sanitizeLedWidgetOptions(widget);
      });
      onColorInput.value = widget.onColor;
    });
    ledSection.appendChild(createCompactField("widget.ledOnColor", onColorInput));

    const labelsRow = document.createElement("div");
    labelsRow.className = "row2-exec";
    const falseLabelInput = document.createElement("input");
    falseLabelInput.type = "text";
    falseLabelInput.placeholder = t("widget.binaryLabelPlaceholder");
    falseLabelInput.value = String(widget.falseLabel ?? "");
    falseLabelInput.addEventListener("change", () => {
      runAction(() => {
        widget.falseLabel = falseLabelInput.value;
        sanitizeLedWidgetOptions(widget);
      });
      falseLabelInput.value = String(widget.falseLabel ?? "");
    });
    const trueLabelInput = document.createElement("input");
    trueLabelInput.type = "text";
    trueLabelInput.placeholder = t("widget.binaryLabelPlaceholder");
    trueLabelInput.value = String(widget.trueLabel ?? "");
    trueLabelInput.addEventListener("change", () => {
      runAction(() => {
        widget.trueLabel = trueLabelInput.value;
        sanitizeLedWidgetOptions(widget);
      });
      trueLabelInput.value = String(widget.trueLabel ?? "");
    });
    labelsRow.appendChild(createCompactField("widget.binaryFalseLabel", falseLabelInput));
    labelsRow.appendChild(createCompactField("widget.binaryTrueLabel", trueLabelInput));
    ledSection.appendChild(labelsRow);
    return;
  }

  if (widget.type === "text") {
    sanitizeTextWidgetOptions(widget);
    const textSection = createWidgetSection();
    const sourceLabel = document.createElement("label");
    sourceLabel.textContent = t("widget.textSourceLabel");
    const sourceSelect = document.createElement("select");
    const textChoices = ["", ...outputNodeNames];
    textChoices.forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name || t("widget.noneOption");
      sourceSelect.appendChild(opt);
    });
    sourceSelect.value = textChoices.includes(widget.source) ? widget.source : "";
    sourceSelect.addEventListener("change", () => {
      runAction(() => {
        widget.source = sourceSelect.value;
        sanitizeTextWidgetOptions(widget);
      });
    });
    textSection.appendChild(sourceLabel);
    textSection.appendChild(sourceSelect);
    setConfigTooltip(sourceLabel, "tooltip.widget.outputSource");
    setConfigTooltip(sourceSelect, "tooltip.widget.outputSource");

    const mappingsSection = createWidgetSection(true);
    appendWidgetSectionTitle(mappingsSection, "widget.textMappings");
    const list = document.createElement("div");
    list.className = "props-list";
    widget.mappings.forEach((mapping, idx) => {
      const row = document.createElement("div");
      row.className = "prop-row";
      row.style.gridTemplateColumns = "120px 1fr auto";

      const valueInput = document.createElement("input");
      valueInput.type = "number";
      valueInput.step = "any";
      valueInput.value = String(mapping.value);
      setConfigTooltip(valueInput, "tooltip.widget.mappingValue");
      valueInput.addEventListener("change", () => {
        runAction(() => {
          widget.mappings[idx].value = Number(valueInput.value);
          sanitizeTextWidgetOptions(widget);
        });
      });

      const labelInput = document.createElement("input");
      labelInput.type = "text";
      labelInput.value = mapping.label;
      setConfigTooltip(labelInput, "tooltip.widget.mappingText");
      labelInput.addEventListener("change", () => {
        runAction(() => {
          widget.mappings[idx].label = labelInput.value;
          sanitizeTextWidgetOptions(widget);
        });
      });

      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "×";
      setConfigTooltip(del, "tooltip.widget.removeMapping");
      del.addEventListener("click", () => {
        runAction(() => {
          widget.mappings.splice(idx, 1);
          sanitizeTextWidgetOptions(widget);
        });
      });

      row.appendChild(valueInput);
      row.appendChild(labelInput);
      row.appendChild(del);
      list.appendChild(row);
    });
    mappingsSection.appendChild(list);

    const add = document.createElement("button");
    add.type = "button";
    add.textContent = t("action.addMapping");
    setConfigTooltip(add, "tooltip.widget.addMapping");
    add.addEventListener("click", () => {
      runAction(() => {
        widget.mappings.push({ value: 0, label: "" });
        sanitizeTextWidgetOptions(widget);
      });
    });
    mappingsSection.appendChild(add);
    return;
  }

  if (widget.type === "table") {
    sanitizeWidgetColumns(widget);
    sanitizeTableWidgetOptions(widget);

    const tableOptionsSection = createWidgetSection(true);
    const fontRow = document.createElement("div");
    fontRow.className = "widget-font-row";
    const fontLabel = document.createElement("span");
    fontLabel.textContent = t("widget.fontSize");
    fontRow.appendChild(fontLabel);
    fontRow.appendChild(fontSizeInput);
    setConfigTooltip(fontRow, "tooltip.widget.fontSize");
    tableOptionsSection.appendChild(fontRow);

    const tableSection = createWidgetSection();
    const list = document.createElement("div");
    list.className = "props-list";
    const tableChoices = ["time", ...nodeNames];
    widget.columns.forEach((colName, idx) => {
      const columnEntry = document.createElement("div");
      columnEntry.className = "props-list table-column-entry";
      if (idx > 0) {
        columnEntry.classList.add("table-column-entry-separated");
      }
      columnEntry.style.gap = "3px";
      const sourceRow = document.createElement("div");
      sourceRow.className = "prop-row table-column-source-row";
      sourceRow.style.gridTemplateColumns = "minmax(0, 1fr) auto auto auto";
      const sel = document.createElement("select");
      tableChoices.forEach((name) => {
        const opt = document.createElement("option");
        opt.value = name || "";
        opt.textContent = name === "time" ? t("widget.xSourceTime") : name;
        sel.appendChild(opt);
      });
      sel.value = tableChoices.includes(colName) ? colName : "time";
      setConfigTooltip(sel, "tooltip.widget.tableColumn");
      sel.addEventListener("change", () => {
        runAction(() => {
          const previousName = widget.columns[idx];
          widget.columns[idx] = sel.value;
          if (previousName !== sel.value) {
            delete widget.tableColumnFormats[previousName];
          }
          sanitizeTableWidgetOptions(widget);
        });
      });
      const columnFormat = tableColumnFormat(widget, colName);
      const alignInput = document.createElement("select");
      ["left", "center", "right"].forEach((value) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = t(`widget.tableAlign.${value}`);
        alignInput.appendChild(option);
      });
      alignInput.value = columnFormat.align;
      setConfigTooltip(alignInput, "tooltip.widget.tableAlign");
      alignInput.addEventListener("change", () => {
        runAction(() => {
          widget.tableColumnFormats[colName] = {
            ...tableColumnFormat(widget, colName),
            align: alignInput.value,
          };
          sanitizeTableWidgetOptions(widget);
        });
      });
      const decimalsInput = document.createElement("select");
      const autoOption = document.createElement("option");
      autoOption.value = "";
      autoOption.textContent = t("widget.tableDecimalsModel");
      decimalsInput.appendChild(autoOption);
      for (let digits = 0; digits <= 12; digits += 1) {
        const option = document.createElement("option");
        option.value = String(digits);
        option.textContent = String(digits);
        decimalsInput.appendChild(option);
      }
      decimalsInput.value = columnFormat.decimalDigits == null ? "" : String(columnFormat.decimalDigits);
      setConfigTooltip(decimalsInput, "tooltip.widget.tableDecimals");
      decimalsInput.addEventListener("change", () => {
        runAction(() => {
          widget.tableColumnFormats[colName] = {
            ...tableColumnFormat(widget, colName),
            decimalDigits: decimalsInput.value === "" ? null : Number(decimalsInput.value),
          };
          sanitizeTableWidgetOptions(widget);
        });
      });
      const del = document.createElement("button");
      del.type = "button";
      del.className = "table-column-action-btn";
      del.textContent = "-";
      setConfigTooltip(del, "tooltip.widget.removeColumn");
      del.addEventListener("click", () => {
        runAction(() => {
          if (widget.columns.length > 0) {
            widget.columns.splice(idx, 1);
          }
        });
      });
      const upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "table-column-action-btn";
      upBtn.textContent = "↑";
      setConfigTooltip(upBtn, "tooltip.widget.moveUp");
      upBtn.disabled = idx === 0;
      upBtn.addEventListener("click", () => {
        runAction(() => {
          if (idx <= 0 || idx >= widget.columns.length) {
            return;
          }
          const tmp = widget.columns[idx - 1];
          widget.columns[idx - 1] = widget.columns[idx];
          widget.columns[idx] = tmp;
        });
      });
      const downBtn = document.createElement("button");
      downBtn.type = "button";
      downBtn.className = "table-column-action-btn";
      downBtn.textContent = "↓";
      setConfigTooltip(downBtn, "tooltip.widget.moveDown");
      downBtn.disabled = idx >= widget.columns.length - 1;
      downBtn.addEventListener("click", () => {
        runAction(() => {
          if (idx < 0 || idx >= widget.columns.length - 1) {
            return;
          }
          const tmp = widget.columns[idx + 1];
          widget.columns[idx + 1] = widget.columns[idx];
          widget.columns[idx] = tmp;
        });
      });
      sourceRow.appendChild(sel);
      sourceRow.appendChild(upBtn);
      sourceRow.appendChild(downBtn);
      sourceRow.appendChild(del);
      const sourceField = createCompactField("widget.tableNode", sel, "tooltip.widget.tableColumn");
      sourceRow.replaceChildren(sourceField, upBtn, downBtn, del);
      const formatRow = document.createElement("div");
      formatRow.className = "row2-exec table-display-options";
      formatRow.appendChild(createCompactField("widget.tableAlign", alignInput, "tooltip.widget.tableAlign"));
      formatRow.appendChild(createCompactField("widget.tableDecimals", decimalsInput, "tooltip.widget.tableDecimals"));
      columnEntry.appendChild(sourceRow);
      columnEntry.appendChild(formatRow);
      list.appendChild(columnEntry);
    });
    const add = document.createElement("button");
    add.type = "button";
    add.className = "small-btn";
    add.textContent = t("widget.addColumn");
    setConfigTooltip(add, "tooltip.widget.addColumn");
    add.addEventListener("click", () => {
      runAction(() => {
        widget.columns.push("time");
        widget.tableColumnFormats.time = tableColumnFormat(widget, "time");
        sanitizeTableWidgetOptions(widget);
      });
    });
    tableSection.appendChild(list);
    tableSection.insertBefore(add, list);
    const modeLabel = document.createElement("label");
    modeLabel.className = "menu-check compact-bool";
    const modeInput = document.createElement("input");
    modeInput.type = "checkbox";
    modeInput.checked = Boolean(widget.showHistory);
    modeInput.addEventListener("change", () => {
      runAction(() => {
        if (!widget.showHistory && modeInput.checked) {
          widget.rows = [];
        }
        widget.showHistory = modeInput.checked;
      });
    });
    const modeText = document.createElement("span");
    modeText.textContent = t("widget.showHistory");
    modeLabel.appendChild(modeInput);
    modeLabel.appendChild(modeText);
    setConfigTooltip(modeLabel, "tooltip.widget.showHistory");
    const expandLabel = document.createElement("label");
    expandLabel.className = "menu-check compact-bool";
    const expandInput = document.createElement("input");
    expandInput.type = "checkbox";
    expandInput.checked = Boolean(widget.expandNonScalarValues);
    expandInput.addEventListener("change", () => {
      runAction(() => {
        widget.expandNonScalarValues = expandInput.checked;
      });
    });
    const expandText = document.createElement("span");
    expandText.textContent = t("widget.expandNonScalarValues");
    expandLabel.appendChild(expandInput);
    expandLabel.appendChild(expandText);
    setConfigTooltip(expandLabel, "tooltip.widget.expandNonScalarValues");
    tableOptionsSection.appendChild(modeLabel);
    tableOptionsSection.appendChild(expandLabel);

    return;
  }

  sanitizeWidgetXYPairs(widget);
  sanitizeXYChartOptions(widget);
  const chartOutputNodes = graph.nodes.filter((node) => node.output);
  const xyChartNodeNames = sortedWidgetNodeNames(chartOutputNodes.filter((node) => (
    chartSourceValueKind(node.computedValue) === "xy"
  )));
  const matrixChartNodeNames = sortedWidgetNodeNames(chartOutputNodes.filter((node) => (
    chartSourceValueKind(node.computedValue) === "matrix"
  )));
  const choices = ["time", ...xyChartNodeNames];
  const chartPairsSection = createWidgetSection();
  appendWidgetSectionTitle(chartPairsSection, "widget.xyPairsLabel");

  const pairList = document.createElement("div");
  pairList.className = "chart-pair-list";
  const currentPairCount = widget.xyPairs.length;
  const currentActivePair = ui.activeChartPairByWidgetId.get(widget.id) ?? 0;
  const activePairIndex = currentPairCount > 0
    ? clamp(currentActivePair, 0, currentPairCount - 1)
    : -1;
  if (currentPairCount > 0) {
    ui.activeChartPairByWidgetId.set(widget.id, activePairIndex);
  } else {
    ui.activeChartPairByWidgetId.delete(widget.id);
  }

  widget.xyPairs.forEach((pair, idx) => {
    const row = document.createElement("div");
    row.className = "chart-pair-list-row";

    const selectBtn = document.createElement("button");
    selectBtn.type = "button";
    selectBtn.className = "chart-pair-select-btn";
    if (idx === activePairIndex) {
      selectBtn.classList.add("active");
    }
    selectBtn.textContent = chartPairLabel(pair);
    setConfigTooltip(selectBtn, "tooltip.widget.selectPair");
    selectBtn.addEventListener("click", () => {
      ui.activeChartPairByWidgetId.set(widget.id, idx);
      refreshWidgetConfigPanel(widget);
    });

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.textContent = "↑";
    upBtn.className = "chart-pair-order-btn";
    upBtn.disabled = idx === 0;
    setConfigTooltip(upBtn, "tooltip.widget.movePairUp");
    upBtn.addEventListener("click", () => {
      runAction(() => {
        if (idx <= 0 || idx >= widget.xyPairs.length) {
          return;
        }
        const previous = widget.xyPairs[idx - 1];
        widget.xyPairs[idx - 1] = widget.xyPairs[idx];
        widget.xyPairs[idx] = previous;
        ui.activeChartPairByWidgetId.set(widget.id, idx - 1);
      });
    });

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.textContent = "↓";
    downBtn.className = "chart-pair-order-btn";
    downBtn.disabled = idx >= widget.xyPairs.length - 1;
    setConfigTooltip(downBtn, "tooltip.widget.movePairDown");
    downBtn.addEventListener("click", () => {
      runAction(() => {
        if (idx < 0 || idx >= widget.xyPairs.length - 1) {
          return;
        }
        const next = widget.xyPairs[idx + 1];
        widget.xyPairs[idx + 1] = widget.xyPairs[idx];
        widget.xyPairs[idx] = next;
        ui.activeChartPairByWidgetId.set(widget.id, idx + 1);
      });
    });

    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "-";
    del.className = "chart-pair-delete-btn";
    setConfigTooltip(del, "tooltip.widget.removePair");
    del.addEventListener("click", () => {
      runAction(() => {
        if (widget.xyPairs.length > 0) {
          widget.xyPairs.splice(idx, 1);
          const nextIndex = Math.max(0, Math.min(idx, widget.xyPairs.length - 1));
          if (widget.xyPairs.length > 0) {
            ui.activeChartPairByWidgetId.set(widget.id, nextIndex);
          } else {
            ui.activeChartPairByWidgetId.delete(widget.id);
          }
        }
      });
    });

    row.appendChild(selectBtn);
    row.appendChild(upBtn);
    row.appendChild(downBtn);
    row.appendChild(del);
    pairList.appendChild(row);
  });
  chartPairsSection.appendChild(pairList);

  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "small-btn";
  addBtn.textContent = t("widget.addPair");
  setConfigTooltip(addBtn, "tooltip.widget.addPair");
  addBtn.addEventListener("click", () => {
    runAction(() => {
      const defaultY = xyChartNodeNames[0] || "time";
        widget.xyPairs.push({
          xSource: "time",
          ySource: defaultY,
          showTimeSeries: true,
          showInstantProfile: false,
          color: defaultChartSeriesColor(widget.xyPairs.length),
          pointColor: defaultChartSeriesColor(widget.xyPairs.length),
          showLine: true,
          lineWidth: 2.2,
          lineStyle: "solid",
          barMode: "none",
          showBars: false,
          barColor: defaultChartSeriesColor(widget.xyPairs.length),
          barWidth: 2.2,
          showArea: false,
          areaColor: defaultChartSeriesColor(widget.xyPairs.length),
          pointMode: "all",
          pointShape: "circle",
          pointSize: 2.4,
          points: [],
        });
      ui.activeChartPairByWidgetId.set(widget.id, widget.xyPairs.length - 1);
    });
  });
  chartPairsSection.insertBefore(addBtn, pairList);

  if (activePairIndex >= 0 && widget.xyPairs[activePairIndex]) {
    const activePairSection = createWidgetSection(true);
    appendWidgetSectionTitle(activePairSection, "widget.activePairLabel");

    const pair = widget.xyPairs[activePairIndex];

    const topRow = document.createElement("div");
    topRow.className = "chart-pair-top";

    const sourceModeSelect = document.createElement("select");
    ["xy", "matrix"].forEach((mode) => {
      const opt = document.createElement("option");
      opt.value = mode;
      opt.textContent = t(`widget.seriesSourceMode.${mode}`);
      sourceModeSelect.appendChild(opt);
    });
    sourceModeSelect.value = chartPairUsesMatrix(pair) ? "matrix" : "xy";
    setConfigTooltip(sourceModeSelect, "tooltip.widget.seriesSourceMode");
    sourceModeSelect.addEventListener("change", () => {
      runAction(() => {
        const target = widget.xyPairs[activePairIndex];
        target.sourceMode = sourceModeSelect.value;
        if (target.sourceMode === "matrix" && !target.matrixSource) {
          target.matrixSource = matrixChartNodeNames[0] || "";
        }
        target.points = [];
        target.seriesData = [];
        target.instantSeriesData = [];
      });
    });
    topRow.appendChild(sourceModeSelect);

    if (chartPairUsesMatrix(pair)) {
      const matrixSel = document.createElement("select");
      matrixChartNodeNames.forEach((name) => {
        const opt = document.createElement("option");
        opt.value = name;
        opt.textContent = name;
        matrixSel.appendChild(opt);
      });
      matrixSel.value = matrixChartNodeNames.includes(pair.matrixSource) ? pair.matrixSource : (matrixChartNodeNames[0] || "");
      setConfigTooltip(matrixSel, "tooltip.widget.matrixSeriesSource");
      matrixSel.addEventListener("change", () => {
        runAction(() => {
          const target = widget.xyPairs[activePairIndex];
          target.matrixSource = matrixSel.value;
          target.points = [];
          target.seriesData = [];
          target.instantSeriesData = [];
        });
      });
      topRow.appendChild(matrixSel);
      activePairSection.appendChild(topRow);
    } else {
      const xSel = document.createElement("select");
      choices.forEach((name) => {
        const opt = document.createElement("option");
        opt.value = name;
        opt.textContent = name === "time" ? t("widget.xSourceTime") : name;
        xSel.appendChild(opt);
      });
      xSel.value = choices.includes(pair.xSource) ? pair.xSource : "time";
      setConfigTooltip(xSel, "tooltip.widget.xSource");
      xSel.addEventListener("change", () => {
        runAction(() => {
          widget.xyPairs[activePairIndex].xSource = xSel.value;
          widget.xyPairs[activePairIndex].points = [];
          widget.xyPairs[activePairIndex].seriesData = [];
          widget.xyPairs[activePairIndex].instantSeriesData = [];
        });
      });

      const ySel = document.createElement("select");
      choices.forEach((name) => {
        const opt = document.createElement("option");
        opt.value = name;
        opt.textContent = name === "time" ? t("widget.xSourceTime") : name;
        ySel.appendChild(opt);
      });
      ySel.value = choices.includes(pair.ySource) ? pair.ySource : "time";
      setConfigTooltip(ySel, "tooltip.widget.ySource");
      ySel.addEventListener("change", () => {
        runAction(() => {
          widget.xyPairs[activePairIndex].ySource = ySel.value;
          widget.xyPairs[activePairIndex].points = [];
          widget.xyPairs[activePairIndex].seriesData = [];
          widget.xyPairs[activePairIndex].instantSeriesData = [];
        });
      });

      topRow.appendChild(xSel);
      topRow.appendChild(ySel);
      activePairSection.appendChild(topRow);
    }

    const modesRow = document.createElement("div");
    modesRow.className = "chart-pair-modes";

    const timeSeriesLabel = document.createElement("label");
    timeSeriesLabel.className = "menu-check compact-bool";
    setConfigTooltip(timeSeriesLabel, "tooltip.widget.showTimeSeries");
    const timeSeriesInput = document.createElement("input");
    timeSeriesInput.type = "checkbox";
    timeSeriesInput.checked = pair.showTimeSeries !== false;
    timeSeriesInput.addEventListener("change", () => {
      runAction(() => {
        widget.xyPairs[activePairIndex].showTimeSeries = timeSeriesInput.checked;
        widget.xyPairs[activePairIndex].points = [];
        widget.xyPairs[activePairIndex].seriesData = [];
      });
    });
    const timeSeriesText = document.createElement("span");
    timeSeriesText.textContent = t("widget.showTimeSeries");
    timeSeriesLabel.appendChild(timeSeriesInput);
    timeSeriesLabel.appendChild(timeSeriesText);

    const instantProfileLabel = document.createElement("label");
    instantProfileLabel.className = "menu-check compact-bool";
    setConfigTooltip(instantProfileLabel, "tooltip.widget.showInstantProfile");
    const instantProfileInput = document.createElement("input");
    instantProfileInput.type = "checkbox";
    instantProfileInput.checked = pair.showInstantProfile === true;
    const updateInstantProfile = () => {
      const enabled = instantProfileInput.checked === true;
      if (pair.showInstantProfile === enabled) {
        return;
      }
      beginTransaction();
      pair.showInstantProfile = enabled;
      pair.instantSeriesData = [];
      dirtySinceLastSave = true;
      updateFileStatusLabel(true);
      commitTransaction();
      render();
    };
    instantProfileInput.addEventListener("change", updateInstantProfile);
    const instantProfileText = document.createElement("span");
    instantProfileText.textContent = t("widget.showInstantProfile");
    instantProfileLabel.appendChild(instantProfileInput);
    instantProfileLabel.appendChild(instantProfileText);

    modesRow.appendChild(timeSeriesLabel);
    modesRow.appendChild(instantProfileLabel);
    activePairSection.appendChild(modesRow);

    const lineColorInput = document.createElement("input");
    lineColorInput.type = "color";
    lineColorInput.value = /^#[0-9a-fA-F]{6}$/.test(String(pair.color ?? "")) ? String(pair.color) : defaultChartSeriesColor(activePairIndex);
    setTooltipText(lineColorInput, t("widget.lineColor"));
    lineColorInput.addEventListener("change", () => {
      runAction(() => {
        widget.xyPairs[activePairIndex].color = lineColorInput.value;
      });
    });

    const barColorInput = document.createElement("input");
    barColorInput.type = "color";
    barColorInput.value = /^#[0-9a-fA-F]{6}$/.test(String(pair.barColor ?? ""))
      ? String(pair.barColor)
      : lineColorInput.value;
    setTooltipText(barColorInput, t("widget.barColor"));
    barColorInput.addEventListener("change", () => {
      runAction(() => {
        widget.xyPairs[activePairIndex].barColor = barColorInput.value;
      });
    });

    const pointColorInput = document.createElement("input");
    pointColorInput.type = "color";
    pointColorInput.value = /^#[0-9a-fA-F]{6}$/.test(String(pair.pointColor ?? ""))
      ? String(pair.pointColor)
      : (/^#[0-9a-fA-F]{6}$/.test(String(pair.color ?? "")) ? String(pair.color) : defaultChartSeriesColor(activePairIndex));
    setTooltipText(pointColorInput, t("widget.pointColor"));
    pointColorInput.addEventListener("change", () => {
      runAction(() => {
        widget.xyPairs[activePairIndex].pointColor = pointColorInput.value;
      });
    });

    const areaColorInput = document.createElement("input");
    areaColorInput.type = "color";
    areaColorInput.value = /^#[0-9a-fA-F]{6}$/.test(String(pair.areaColor ?? ""))
      ? String(pair.areaColor)
      : lineColorInput.value;
    setTooltipText(areaColorInput, t("widget.areaColor"));
    areaColorInput.addEventListener("change", () => {
      runAction(() => {
        widget.xyPairs[activePairIndex].areaColor = areaColorInput.value;
      });
    });

    const pointsSelect = document.createElement("select");
    setTooltipText(pointsSelect, t("widget.seriesPoints"));
    ["last", "all"].forEach((mode) => {
      const opt = document.createElement("option");
      opt.value = mode;
      opt.textContent = t(`widget.seriesPointsMode.${mode}`);
      pointsSelect.appendChild(opt);
    });
    pointsSelect.value = normalizeChartPointMode(pair.pointMode, pair.showPoints) === "last" ? "last" : "all";
    pointsSelect.addEventListener("change", () => {
      runAction(() => {
        widget.xyPairs[activePairIndex].pointMode = pointsSelect.value;
      });
      updateSeriesStyleControls();
    });

    const pointSizeInput = document.createElement("input");
    pointSizeInput.type = "number";
    pointSizeInput.step = "0.2";
    pointSizeInput.min = "1";
    pointSizeInput.max = "12";
    pointSizeInput.value = String(Number(pair.pointSize ?? 2.4));
    setTooltipText(pointSizeInput, t("widget.pointSize"));
    pointSizeInput.addEventListener("change", () => {
      runAction(() => {
        widget.xyPairs[activePairIndex].pointSize = clamp(Number(pointSizeInput.value) || 2.4, 1, 12);
      });
    });

    const pointShapeSelect = document.createElement("select");
    ["circle", "cross", "square", "diamond", "triangle"].forEach((shape) => {
      const option = document.createElement("option");
      option.value = shape;
      option.textContent = t(`widget.pointShape.${shape}`);
      pointShapeSelect.appendChild(option);
    });
    pointShapeSelect.value = normalizeChartPointShape(pair.pointShape);
    setConfigTooltip(pointShapeSelect, "tooltip.widget.pointShape");
    pointShapeSelect.addEventListener("change", () => {
      runAction(() => { widget.xyPairs[activePairIndex].pointShape = normalizeChartPointShape(pointShapeSelect.value); });
    });

    const lineStyleSelect = document.createElement("select");
    setTooltipText(lineStyleSelect, t("widget.lineStyle"));
    ["solid", "dashed", "dotted"].forEach((mode) => {
      const opt = document.createElement("option");
      opt.value = mode;
      opt.textContent = t(`widget.lineStyleMode.${mode}`);
      lineStyleSelect.appendChild(opt);
    });
    lineStyleSelect.value = normalizeChartLineStyle(pair.lineStyle);
    lineStyleSelect.addEventListener("change", () => {
      runAction(() => {
        widget.xyPairs[activePairIndex].showLine = true;
        widget.xyPairs[activePairIndex].lineStyle = normalizeChartLineStyle(lineStyleSelect.value);
      });
    });

    const lineWidthInput = document.createElement("input");
    lineWidthInput.type = "number";
    lineWidthInput.step = "0.2";
    lineWidthInput.min = "1";
    lineWidthInput.max = "8";
    lineWidthInput.value = String(Number(pair.lineWidth ?? 2.2));
    setTooltipText(lineWidthInput, t("widget.lineWidth"));
    lineWidthInput.addEventListener("change", () => {
      runAction(() => {
        widget.xyPairs[activePairIndex].lineWidth = clamp(Number(lineWidthInput.value) || 2.2, 1, 8);
      });
    });

    const barModeSelect = document.createElement("select");
    setTooltipText(barModeSelect, t("widget.barMode"));
    ["last", "all"].forEach((mode) => {
      const opt = document.createElement("option");
      opt.value = mode;
      opt.textContent = t(`widget.barMode.${mode}`);
      barModeSelect.appendChild(opt);
    });
    barModeSelect.value = normalizeChartBarMode(pair.barMode, pair.showBars) === "last" ? "last" : "all";
    barModeSelect.addEventListener("change", () => {
      runAction(() => {
        widget.xyPairs[activePairIndex].barMode = barModeSelect.value;
        widget.xyPairs[activePairIndex].showBars = barModeSelect.value !== "none";
      });
      updateSeriesStyleControls();
    });

    const barWidthInput = document.createElement("input");
    barWidthInput.type = "number";
    barWidthInput.step = "0.2";
    barWidthInput.min = "1";
    barWidthInput.max = "40";
    barWidthInput.value = String(Number(pair.barWidth ?? 2.2));
    setTooltipText(barWidthInput, t("widget.barWidth"));
    barWidthInput.addEventListener("change", () => {
      runAction(() => {
        widget.xyPairs[activePairIndex].barWidth = clamp(Number(barWidthInput.value) || 2.2, 1, 40);
      });
    });

    const styleToggles = document.createElement("div");
    styleToggles.className = "chart-pair-visibility";
    const createStyleToggle = (labelKey, tooltipKey, checked, onChange) => {
      const label = document.createElement("label");
      label.className = "menu-check compact-bool";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = checked;
      input.addEventListener("change", () => {
        runAction(() => onChange(input.checked));
      });
      const text = document.createElement("span");
      text.textContent = t(labelKey);
      label.append(input, text);
      setConfigTooltip(label, tooltipKey);
      return label;
    };
    const pointsVisible = normalizeChartPointMode(pair.pointMode, pair.showPoints) !== "none";
    const barsVisible = normalizeChartBarMode(pair.barMode, pair.showBars) !== "none";
    styleToggles.append(
      createStyleToggle("widget.lineStyle", "tooltip.widget.showLine", pair.showLine !== false, (enabled) => {
        widget.xyPairs[activePairIndex].showLine = enabled;
      }),
      createStyleToggle("widget.seriesPoints", "tooltip.widget.showPoints", pointsVisible, (enabled) => {
        widget.xyPairs[activePairIndex].pointMode = enabled ? "all" : "none";
      }),
      createStyleToggle("widget.barMode", "tooltip.widget.showBars", barsVisible, (enabled) => {
        widget.xyPairs[activePairIndex].barMode = enabled ? "all" : "none";
        widget.xyPairs[activePairIndex].showBars = enabled;
      }),
      createStyleToggle("widget.fillArea", "tooltip.widget.fillArea", pair.showArea === true, (enabled) => {
        widget.xyPairs[activePairIndex].showArea = enabled;
      }),
    );
    activePairSection.appendChild(styleToggles);

    const appendStyleOptions = (fields) => {
      const row = document.createElement("div");
      row.className = `chart-pair-style-options${fields.length === 1 ? " chart-pair-style-options-single" : ""}`;
      fields.forEach(([labelKey, input, tooltipKey]) => {
        const field = createCompactField(labelKey, input, tooltipKey);
        if (input.type === "color") {
          field.classList.add("chart-pair-color-field");
        }
        row.appendChild(field);
      });
      activePairSection.appendChild(row);
    };
    if (pair.showLine !== false) {
      appendStyleOptions([
        ["widget.lineStyle", lineStyleSelect],
        ["widget.lineWidthShort", lineWidthInput],
        ["widget.color", lineColorInput, "tooltip.widget.lineColor"],
      ]);
    }
    if (pointsVisible) {
      const matrix = chartPairUsesMatrix(pair) ? getNodeByName(pair.matrixSource)?.computedValue : null;
      const usesPointColors = Array.isArray(matrix) && matrix.some((row) => Array.isArray(row) && row.length >= 3);
      appendStyleOptions([
        ["widget.seriesPoints", pointsSelect],
        ["widget.pointSizeShort", pointSizeInput],
        ["widget.pointShape", pointShapeSelect, "tooltip.widget.pointShape"],
        ...(usesPointColors ? [] : [["widget.color", pointColorInput, "tooltip.widget.pointColor"]]),
      ]);
    }
    if (barsVisible) {
      appendStyleOptions([
        ["widget.barMode", barModeSelect],
        ["widget.barWidthShort", barWidthInput],
        ["widget.color", barColorInput, "tooltip.widget.barColor"],
      ]);
    }
    if (pair.showArea === true) {
      appendStyleOptions([["widget.areaColor", areaColorInput]]);
    }
  } else {
    const emptyPairs = document.createElement("div");
    emptyPairs.className = "empty-props";
    emptyPairs.textContent = t("widget.noPairs");
    chartPairsSection.appendChild(emptyPairs);
  }

  const chartAxisSection = createWidgetSection(true);

  const fontRow = document.createElement("div");
  fontRow.className = "widget-font-row";
  const fontLabel = document.createElement("span");
  fontLabel.textContent = t("widget.fontSize");
  fontRow.appendChild(fontLabel);
  fontRow.appendChild(fontSizeInput);
  setConfigTooltip(fontRow, "tooltip.widget.fontSize");

  const gridLabel = document.createElement("label");
  gridLabel.className = "menu-check compact-bool";
  const gridInput = document.createElement("input");
  gridInput.type = "checkbox";
  gridInput.checked = widget.showGrid !== false;
  gridInput.addEventListener("change", () => {
    runAction(() => {
      widget.showGrid = gridInput.checked;
    });
  });
  const gridSpan = document.createElement("span");
  gridSpan.textContent = t("widget.showGrid");
  gridLabel.appendChild(gridInput);
  gridLabel.appendChild(gridSpan);
  setConfigTooltip(gridLabel, "tooltip.widget.showGrid");
  const axesLabel = document.createElement("label");
  axesLabel.className = "menu-check compact-bool";
  const axesInput = document.createElement("input");
  axesInput.type = "checkbox";
  axesInput.checked = widget.showAxes !== false;
  axesInput.addEventListener("change", () => {
    runAction(() => {
      widget.showAxes = axesInput.checked;
    });
  });
  const axesSpan = document.createElement("span");
  axesSpan.textContent = t("widget.showAxes");
  axesLabel.appendChild(axesInput);
  axesLabel.appendChild(axesSpan);
  setConfigTooltip(axesLabel, "tooltip.widget.showAxes");
  const axisToggles = document.createElement("div");
  axisToggles.className = "chart-axis-toggles";
  axisToggles.appendChild(axesLabel);
  axisToggles.appendChild(gridLabel);
  chartAxisSection.appendChild(axisToggles);
  if (widget.showAxes !== false) {
    chartAxisSection.appendChild(fontRow);
  }

  const parseLimitInput = (text) => {
    const trimmed = String(text ?? "").trim();
    if (!trimmed) {
      return null;
    }
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  };

  const xLimitRow = document.createElement("div");
  xLimitRow.className = "chart-axis-row";
  const xMinInput = document.createElement("input");
  xMinInput.type = "number";
  xMinInput.step = "any";
  xMinInput.placeholder = t("widget.autoOption");
  xMinInput.value = widget.xMin == null ? "" : String(widget.xMin);
  xMinInput.addEventListener("change", () => {
    runAction(() => {
      widget.xMin = parseLimitInput(xMinInput.value);
    });
  });
  const xMaxInput = document.createElement("input");
  xMaxInput.type = "number";
  xMaxInput.step = "any";
  xMaxInput.placeholder = t("widget.autoOption");
  xMaxInput.value = widget.xMax == null ? "" : String(widget.xMax);
  xMaxInput.addEventListener("change", () => {
    runAction(() => {
      widget.xMax = parseLimitInput(xMaxInput.value);
    });
  });
  const xGridStepInput = document.createElement("input");
  xGridStepInput.type = "number";
  xGridStepInput.min = "0";
  xGridStepInput.step = "any";
  xGridStepInput.placeholder = t("widget.autoOption");
  xGridStepInput.value = widget.xGridStep == null ? "" : String(widget.xGridStep);
  xGridStepInput.addEventListener("change", () => {
    runAction(() => {
      const value = parseLimitInput(xGridStepInput.value);
      widget.xGridStep = value != null && value > 0 ? value : null;
    });
  });
  xLimitRow.appendChild(createCompactField("widget.axisXMin", xMinInput));
  xLimitRow.appendChild(createCompactField("widget.axisXMax", xMaxInput));
  xLimitRow.appendChild(createCompactField("widget.axisXGridStep", xGridStepInput));
  if (widget.showAxes !== false || widget.showGrid !== false) {
    chartAxisSection.appendChild(xLimitRow);
  }

  const yLimitRow = document.createElement("div");
  yLimitRow.className = "chart-axis-row";
  const yMinInput = document.createElement("input");
  yMinInput.type = "number";
  yMinInput.step = "any";
  yMinInput.placeholder = t("widget.autoOption");
  yMinInput.value = widget.yMin == null ? "" : String(widget.yMin);
  yMinInput.addEventListener("change", () => {
    runAction(() => {
      widget.yMin = parseLimitInput(yMinInput.value);
    });
  });
  const yMaxInput = document.createElement("input");
  yMaxInput.type = "number";
  yMaxInput.step = "any";
  yMaxInput.placeholder = t("widget.autoOption");
  yMaxInput.value = widget.yMax == null ? "" : String(widget.yMax);
  yMaxInput.addEventListener("change", () => {
    runAction(() => {
      widget.yMax = parseLimitInput(yMaxInput.value);
    });
  });
  const yGridStepInput = document.createElement("input");
  yGridStepInput.type = "number";
  yGridStepInput.min = "0";
  yGridStepInput.step = "any";
  yGridStepInput.placeholder = t("widget.autoOption");
  yGridStepInput.value = widget.yGridStep == null ? "" : String(widget.yGridStep);
  yGridStepInput.addEventListener("change", () => {
    runAction(() => {
      const value = parseLimitInput(yGridStepInput.value);
      widget.yGridStep = value != null && value > 0 ? value : null;
    });
  });
  yLimitRow.appendChild(createCompactField("widget.axisYMin", yMinInput));
  yLimitRow.appendChild(createCompactField("widget.axisYMax", yMaxInput));
  yLimitRow.appendChild(createCompactField("widget.axisYGridStep", yGridStepInput));
  if (widget.showAxes !== false || widget.showGrid !== false) {
    chartAxisSection.appendChild(yLimitRow);
  }

  const axisLabelsRow = document.createElement("div");
  axisLabelsRow.className = "row2-exec";
  const xAxisLabelInput = document.createElement("input");
  xAxisLabelInput.type = "text";
  xAxisLabelInput.value = widget.xAxisLabel || "";
  xAxisLabelInput.addEventListener("change", () => {
    runAction(() => {
      widget.xAxisLabel = String(xAxisLabelInput.value ?? "").trim();
    });
  });
  const yAxisLabelInput = document.createElement("input");
  yAxisLabelInput.type = "text";
  yAxisLabelInput.value = widget.yAxisLabel || "";
  yAxisLabelInput.addEventListener("change", () => {
    runAction(() => {
      widget.yAxisLabel = String(yAxisLabelInput.value ?? "").trim();
    });
  });
  axisLabelsRow.appendChild(createCompactField("widget.axisXLabel", xAxisLabelInput));
  axisLabelsRow.appendChild(createCompactField("widget.axisYLabel", yAxisLabelInput));
  if (widget.showAxes !== false) {
    chartAxisSection.appendChild(axisLabelsRow);
  }

  const legendPositionSelect = document.createElement("select");
  ["none", "top-right", "top-left", "bottom-right", "bottom-left"].forEach((pos) => {
    const opt = document.createElement("option");
    opt.value = pos;
    opt.textContent = t(`widget.legendPositionMode.${pos}`);
    legendPositionSelect.appendChild(opt);
  });
  legendPositionSelect.value = widget.legendPosition || "top-right";
  legendPositionSelect.addEventListener("change", () => {
    runAction(() => {
      widget.legendPosition = legendPositionSelect.value;
    });
  });
  const chartLegendSection = createWidgetSection(true);
  chartLegendSection.appendChild(createCompactField("widget.legendPosition", legendPositionSelect));
}

globalThis.Widgets = {
  addCanvasText,
  addLedWidget,
  addButtonWidget,
  addSelectWidget,
  addNumericWidget,
  addTextWidget,
  addTableWidget,
  addMatrixWidget,
  addSliderWidget,
  addXYChartWidget,
  addScene2DWidget,
  getNodeByName,
  getModelNodeById,
  buildNodeNameMap,
  defaultChartSeriesColor,
  normalizeChartPointMode,
  normalizeChartSeriesToggle,
  normalizeChartLineStyle,
  normalizeChartBarMode,
  applyWidgetDrivenNodeValues,
  applyRuntimeModelInputOverrides,
  refreshRuntimeView,
  startEdgeCreateFromNode,
  startEdgeCreateFromMouse,
  updateEdgeCreateFromClient,
  finishEdgeCreateFromClient,
  addControlPointAt,
  removeControlPoint,
  removeSelected,
  nodeIdAtGraphPoint,
  openBackgroundContextMenu,
  openNodeContextMenu,
  openTextContextMenu,
  openEdgeContextMenu,
  openControlPointContextMenu,
  marqueeRect,
  nodesInRect,
  normalizeNodeDescriptionProperty,
  getNodeDescription,
  normalizeNodeFormulaNotesProperty,
  getNodeFormulaNotes,
  buildNodeTooltipText,
  canvasTextDisplayHtml,
  wrapTextSelection,
  insertTextHtmlSnippet,
  renderPropertiesEditor,
  sanitizeWidgetColumns,
  sanitizeTableWidgetOptions,
  sanitizeMatrixWidgetOptions,
  sanitizeLedWidgetOptions,
  sanitizeSelectWidgetOptions,
  sanitizeTextWidgetOptions,
  sanitizeWidgetXYPairs,
  sanitizeXYChartOptions,
  sanitizeScene2DWidgetOptions,
  sanitizeSliderWidgetOptions,
  sanitizeNumericWidgetOptions,
  sanitizeButtonWidgetOptions,
  buildChartMatrixSeriesDefinitions,
  buildChartMatrixInstantSeriesDefinitions,
  chartPairLabel,
  chartSourceValueKind,
  chartSeriesListFromPairs,
  drawXYChart,
  renderScene2DWidgetBody,
  updateXYWidgetsFromComputedValues,
  updateTableWidgetsFromComputedValues,
  clearAllXYChartPoints,
  clearAllTableWidgetRows,
  refreshWidgetFrame,
  renderWidgets,
  refreshWidgetConfigPanel,
  copyTextToClipboard,
};

})();
