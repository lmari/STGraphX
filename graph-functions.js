/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 * Copyright (c) 2026 Luca Mari
 */

(function attachGraphFunctions(global) {
  const AGENT_SCHEMA_KEY = "__stgraphxAgentSchema";
  const NAMED_COLUMNS_KEY = "__stgraphxNamedColumns";
  const AGENT_FIELD_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
  const AGENT_FIELD_RESERVED_NAMES = new Set([
    "this",
    "self",
    "__self",
    "time",
    "t0",
    "t1",
    "dt",
    "true",
    "false",
    "null",
    "and",
    "or",
    "not",
    "$i",
    "$j",
    "$value",
  ]);
  // Expression evaluation treats arrays as immutable values. Cache validated matrix
  // shapes so neighbors() can be used efficiently inside array() expressions.
  const RECTANGULAR_SCALAR_MATRIX_CACHE = new WeakMap();

  function cloneAgentSchema(fieldNames) {
    return Array.isArray(fieldNames) ? fieldNames.slice() : null;
  }

  function cloneColumnNames(columnNames) {
    return Array.isArray(columnNames) ? columnNames.slice() : null;
  }

  function attachAgentSchema(value, fieldNames) {
    if (!Array.isArray(value) || !Array.isArray(fieldNames)) {
      return value;
    }
    Object.defineProperty(value, AGENT_SCHEMA_KEY, {
      value: cloneAgentSchema(fieldNames),
      configurable: true,
      enumerable: false,
      writable: true,
    });
    return value;
  }

  function getAgentFieldNames(value) {
    if (!Array.isArray(value) || !Array.isArray(value[AGENT_SCHEMA_KEY])) {
      return null;
    }
    return cloneAgentSchema(value[AGENT_SCHEMA_KEY]);
  }

  function attachNamedColumns(value, columnNames) {
    if (!Array.isArray(value) || !Array.isArray(columnNames)) {
      return value;
    }
    Object.defineProperty(value, NAMED_COLUMNS_KEY, {
      value: cloneColumnNames(columnNames),
      configurable: true,
      enumerable: false,
      writable: true,
    });
    return value;
  }

  function getNamedColumnNames(value) {
    if (!Array.isArray(value) || !Array.isArray(value[NAMED_COLUMNS_KEY])) {
      return null;
    }
    return cloneColumnNames(value[NAMED_COLUMNS_KEY]);
  }

  function getMatrixColumnNames(value) {
    return getNamedColumnNames(value) || getAgentFieldNames(value);
  }

  function isNamedColumnMatrix(value) {
    return Array.isArray(getNamedColumnNames(value));
  }

  function preserveMatrixColumnSchema(source, target) {
    const agentFields = getAgentFieldNames(source);
    if (agentFields) {
      return attachAgentSchema(target, agentFields);
    }
    const columnNames = getNamedColumnNames(source);
    return columnNames ? attachNamedColumns(target, columnNames) : target;
  }

  function isAgentStructuredValue(value) {
    return Array.isArray(getAgentFieldNames(value));
  }

  function cloneArrayPreservingAgentSchema(value) {
    if (!Array.isArray(value)) {
      return value;
    }
    const cloned = value.map((item) => (Array.isArray(item) ? item.slice() : item));
    return preserveMatrixColumnSchema(value, cloned);
  }

  function collectAgentFieldAliasesFromContext(context) {
    const out = {};
    Object.values(context || {}).forEach((value) => {
      const fieldNames = getAgentFieldNames(value);
      if (!fieldNames) {
        return;
      }
      fieldNames.forEach((name, index) => {
        if (!Object.prototype.hasOwnProperty.call(out, name)) {
          out[name] = index;
        }
      });
    });
    return out;
  }

  function normalizeNeighborhoodMode(value) {
    const normalized = String(value ?? "moore").trim().toLowerCase();
    if (!normalized || normalized === "moore") {
      return "moore";
    }
    if (normalized === "vonneumann" || normalized === "vonneumann" || normalized === "von_neumann" || normalized === "von-neumann") {
      return "vonNeumann";
    }
    throw new Error("agentSpace neighborhood must be 'moore' or 'vonNeumann'");
  }

  function toFiniteNumber(value, label) {
    const out = Number(value);
    if (!Number.isFinite(out)) {
      throw new Error(`${label || "value"} must be finite`);
    }
    return out;
  }

  function erfApprox(x) {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const a1 = 0.254829592;
    const a2 = -0.284496736;
    const a3 = 1.421413741;
    const a4 = -1.453152027;
    const a5 = 1.061405429;
    const y = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-ax * ax);
    return sign * y;
  }

  function inverseStandardNormal(p) {
    const prob = toFiniteNumber(p, "probability");
    if (prob <= 0 || prob >= 1) {
      throw new Error("probability must be in (0, 1)");
    }

    const a = [
      -3.969683028665376e+01,
      2.209460984245205e+02,
      -2.759285104469687e+02,
      1.38357751867269e+02,
      -3.066479806614716e+01,
      2.506628277459239e+00,
    ];
    const b = [
      -5.447609879822406e+01,
      1.615858368580409e+02,
      -1.556989798598866e+02,
      6.680131188771972e+01,
      -1.328068155288572e+01,
    ];
    const c = [
      -7.784894002430293e-03,
      -3.223964580411365e-01,
      -2.400758277161838e+00,
      -2.549732539343734e+00,
      4.374664141464968e+00,
      2.938163982698783e+00,
    ];
    const d = [
      7.784695709041462e-03,
      3.224671290700398e-01,
      2.445134137142996e+00,
      3.754408661907416e+00,
    ];
    const plow = 0.02425;
    const phigh = 1 - plow;
    let q;
    let r;

    if (prob < plow) {
      q = Math.sqrt(-2 * Math.log(prob));
      return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }

    if (prob > phigh) {
      q = Math.sqrt(-2 * Math.log(1 - prob));
      return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }

    q = prob - 0.5;
    r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }

  function parseDistributionCallArgs(argsLike, defaultParams) {
    const args = Array.from(argsLike);
    let params = defaultParams.slice();
    let valueArg;
    let modeArg = 0;

    if (Array.isArray(args[0])) {
      params = defaultParams.map((def, idx) => (
        args[0][idx] === undefined ? def : args[0][idx]
      ));
      valueArg = args[1];
      modeArg = args.length >= 3 ? args[2] : 0;
    } else {
      valueArg = args[0];
      modeArg = args.length >= 2 ? args[1] : 0;
    }

    const mode = Number(modeArg ?? 0);
    if (!Number.isFinite(mode) || ![0, 1, 2].includes(mode)) {
      throw new Error("mode must be 0 (pdf), 1 (cdf), or 2 (icdf)");
    }
    return { params, valueArg, mode };
  }

  function mapDistributionValue(value, scalarFn) {
    if (Array.isArray(value)) {
      return value.map((item) => mapDistributionValue(item, scalarFn));
    }
    return scalarFn(value);
  }

  function gaussianPdf(x, mean, sigma) {
    const xv = toFiniteNumber(x, "x");
    const mu = toFiniteNumber(mean, "mean");
    const sd = toFiniteNumber(sigma, "sigma");
    if (sd <= 0) {
      throw new Error("sigma must be > 0");
    }
    const z = (xv - mu) / sd;
    return Math.exp(-0.5 * z * z) / (sd * Math.sqrt(2 * Math.PI));
  }

  function gaussianCdf(x, mean, sigma) {
    const xv = toFiniteNumber(x, "x");
    const mu = toFiniteNumber(mean, "mean");
    const sd = toFiniteNumber(sigma, "sigma");
    if (sd <= 0) {
      throw new Error("sigma must be > 0");
    }
    const z = (xv - mu) / (sd * Math.sqrt(2));
    return 0.5 * (1 + erfApprox(z));
  }

  function gaussianIcdf(p, mean, sigma) {
    const mu = toFiniteNumber(mean, "mean");
    const sd = toFiniteNumber(sigma, "sigma");
    if (sd <= 0) {
      throw new Error("sigma must be > 0");
    }
    return mu + sd * inverseStandardNormal(p);
  }

  function randomValue(randomSource) {
    return typeof randomSource === "function" ? randomSource() : Math.random();
  }

  function gaussianSample(mean = 0, sigma = 1, randomSource = Math.random) {
    const mu = toFiniteNumber(mean, "mean");
    const sd = toFiniteNumber(sigma, "sigma");
    if (sd <= 0) {
      throw new Error("sigma must be > 0");
    }
    let u1 = 0;
    let u2 = 0;
    while (u1 <= Number.EPSILON) {
      u1 = randomValue(randomSource);
    }
    u2 = randomValue(randomSource);
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return mu + sd * z;
  }

  function gaussianWithRandom(randomSource, args) {
    const { params, valueArg, mode } = parseDistributionCallArgs(args, [0, 1]);
    const [mean, sigma] = params;
    if (valueArg === undefined) {
      return gaussianSample(mean, sigma, randomSource);
    }
    if (mode === 1) {
      return mapDistributionValue(valueArg, (item) => gaussianCdf(item, mean, sigma));
    }
    if (mode === 2) {
      return mapDistributionValue(valueArg, (item) => gaussianIcdf(item, mean, sigma));
    }
    return mapDistributionValue(valueArg, (item) => gaussianPdf(item, mean, sigma));
  }

  function uniformPdf(x, minValue, maxValue) {
    const xv = toFiniteNumber(x, "x");
    const lo = toFiniteNumber(minValue, "min");
    const hi = toFiniteNumber(maxValue, "max");
    if (hi <= lo) {
      throw new Error("max must be > min");
    }
    return xv < lo || xv > hi ? 0 : 1 / (hi - lo);
  }

  function uniformCdf(x, minValue, maxValue) {
    const xv = toFiniteNumber(x, "x");
    const lo = toFiniteNumber(minValue, "min");
    const hi = toFiniteNumber(maxValue, "max");
    if (hi <= lo) {
      throw new Error("max must be > min");
    }
    if (xv <= lo) {
      return 0;
    }
    if (xv >= hi) {
      return 1;
    }
    return (xv - lo) / (hi - lo);
  }

  function uniformIcdf(p, minValue, maxValue) {
    const prob = toFiniteNumber(p, "probability");
    const lo = toFiniteNumber(minValue, "min");
    const hi = toFiniteNumber(maxValue, "max");
    if (hi <= lo) {
      throw new Error("max must be > min");
    }
    if (prob < 0 || prob > 1) {
      throw new Error("probability must be in [0, 1]");
    }
    return lo + prob * (hi - lo);
  }

  function uniformSample(minValue = 0, maxValue = 1, randomSource = Math.random) {
    const lo = toFiniteNumber(minValue, "min");
    const hi = toFiniteNumber(maxValue, "max");
    if (hi <= lo) {
      throw new Error("max must be > min");
    }
    return lo + randomValue(randomSource) * (hi - lo);
  }

  function uniformWithRandom(randomSource, args) {
    const { params, valueArg, mode } = parseDistributionCallArgs(args, [0, 1]);
    const [minValue, maxValue] = params;
    if (valueArg === undefined) {
      return uniformSample(minValue, maxValue, randomSource);
    }
    if (mode === 1) {
      return mapDistributionValue(valueArg, (item) => uniformCdf(item, minValue, maxValue));
    }
    if (mode === 2) {
      return mapDistributionValue(valueArg, (item) => uniformIcdf(item, minValue, maxValue));
    }
    return mapDistributionValue(valueArg, (item) => uniformPdf(item, minValue, maxValue));
  }

  function exponentialPdf(x, rate) {
    const xv = toFiniteNumber(x, "x");
    const lambda = toFiniteNumber(rate, "rate");
    if (lambda <= 0) {
      throw new Error("rate must be > 0");
    }
    if (xv < 0) {
      return 0;
    }
    return lambda * Math.exp(-lambda * xv);
  }

  function exponentialCdf(x, rate) {
    const xv = toFiniteNumber(x, "x");
    const lambda = toFiniteNumber(rate, "rate");
    if (lambda <= 0) {
      throw new Error("rate must be > 0");
    }
    if (xv <= 0) {
      return 0;
    }
    return 1 - Math.exp(-lambda * xv);
  }

  function exponentialIcdf(p, rate) {
    const prob = toFiniteNumber(p, "probability");
    const lambda = toFiniteNumber(rate, "rate");
    if (lambda <= 0) {
      throw new Error("rate must be > 0");
    }
    if (prob < 0 || prob >= 1) {
      throw new Error("probability must be in [0, 1)");
    }
    return -Math.log(1 - prob) / lambda;
  }

  function exponentialSample(rate = 1, randomSource = Math.random) {
    const lambda = toFiniteNumber(rate, "rate");
    if (lambda <= 0) {
      throw new Error("rate must be > 0");
    }
    let u = 0;
    while (u <= Number.EPSILON) {
      u = randomValue(randomSource);
    }
    return -Math.log(u) / lambda;
  }

  function exponentialWithRandom(randomSource, args) {
    const { params, valueArg, mode } = parseDistributionCallArgs(args, [1]);
    const [rate] = params;
    if (valueArg === undefined) {
      return exponentialSample(rate, randomSource);
    }
    if (mode === 1) {
      return mapDistributionValue(valueArg, (item) => exponentialCdf(item, rate));
    }
    if (mode === 2) {
      return mapDistributionValue(valueArg, (item) => exponentialIcdf(item, rate));
    }
    return mapDistributionValue(valueArg, (item) => exponentialPdf(item, rate));
  }

  function probabilityParameter(value, name) {
    const probabilityValue = toFiniteNumber(value, name);
    if (probabilityValue < 0 || probabilityValue > 1) {
      throw new Error(`${name} must be in [0, 1]`);
    }
    return probabilityValue;
  }

  function nonNegativeInteger(value, name) {
    const integer = toFiniteNumber(value, name);
    if (!Number.isInteger(integer) || integer < 0) {
      throw new Error(`${name} must be a non-negative integer`);
    }
    return integer;
  }

  function logGamma(value) {
    const coefficients = [
      0.99999999999980993,
      676.5203681218851,
      -1259.1392167224028,
      771.32342877765313,
      -176.61502916214059,
      12.507343278686905,
      -0.13857109526572012,
      9.9843695780195716e-6,
      1.5056327351493116e-7,
    ];
    if (value < 0.5) {
      return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * value)) - logGamma(1 - value);
    }
    const z = value - 1;
    let series = coefficients[0];
    for (let index = 1; index < coefficients.length; index += 1) {
      series += coefficients[index] / (z + index);
    }
    const base = z + coefficients.length - 1.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(base) - base + Math.log(series);
  }

  function binomialPmf(x, trials, probabilityValue) {
    const n = nonNegativeInteger(trials, "trials");
    const p = probabilityParameter(probabilityValue, "probability");
    const k = toFiniteNumber(x, "x");
    if (!Number.isInteger(k) || k < 0 || k > n) {
      return 0;
    }
    if (p === 0) return k === 0 ? 1 : 0;
    if (p === 1) return k === n ? 1 : 0;
    return Math.exp(logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1) + k * Math.log(p) + (n - k) * Math.log1p(-p));
  }

  function binomialCdf(x, trials, probabilityValue) {
    const n = nonNegativeInteger(trials, "trials");
    const limit = Math.floor(toFiniteNumber(x, "x"));
    if (limit < 0) return 0;
    if (limit >= n) return 1;
    let total = 0;
    for (let k = 0; k <= limit; k += 1) {
      total += binomialPmf(k, n, probabilityValue);
    }
    return Math.min(1, total);
  }

  function binomialIcdf(probabilityValue, trials, successProbability) {
    const q = probabilityParameter(probabilityValue, "probability");
    const n = nonNegativeInteger(trials, "trials");
    let cumulative = 0;
    for (let k = 0; k <= n; k += 1) {
      cumulative += binomialPmf(k, n, successProbability);
      if (cumulative >= q || k === n) return k;
    }
    return n;
  }

  function binomialSample(trials = 1, probabilityValue = 0.5, randomSource = Math.random) {
    const n = nonNegativeInteger(trials, "trials");
    const p = probabilityParameter(probabilityValue, "probability");
    let successes = 0;
    for (let trial = 0; trial < n; trial += 1) {
      if (randomValue(randomSource) < p) successes += 1;
    }
    return successes;
  }

  function binomialWithRandom(randomSource, args) {
    const { params, valueArg, mode } = parseDistributionCallArgs(args, [1, 0.5]);
    const [trials, probabilityValue] = params;
    if (valueArg === undefined) return binomialSample(trials, probabilityValue, randomSource);
    if (mode === 1) return mapDistributionValue(valueArg, (item) => binomialCdf(item, trials, probabilityValue));
    if (mode === 2) return mapDistributionValue(valueArg, (item) => binomialIcdf(item, trials, probabilityValue));
    return mapDistributionValue(valueArg, (item) => binomialPmf(item, trials, probabilityValue));
  }

  function bernoulliWithRandom(randomSource, args) {
    const { params, valueArg, mode } = parseDistributionCallArgs(args, [0.5]);
    const [probabilityValue] = params;
    if (valueArg === undefined) return randomValue(randomSource) < probabilityParameter(probabilityValue, "probability") ? 1 : 0;
    if (mode === 1) return mapDistributionValue(valueArg, (item) => binomialCdf(item, 1, probabilityValue));
    if (mode === 2) return mapDistributionValue(valueArg, (item) => binomialIcdf(item, 1, probabilityValue));
    return mapDistributionValue(valueArg, (item) => binomialPmf(item, 1, probabilityValue));
  }

  function poissonPmf(x, rate) {
    const lambda = toFiniteNumber(rate, "rate");
    if (lambda < 0) throw new Error("rate must be >= 0");
    const k = toFiniteNumber(x, "x");
    if (!Number.isInteger(k) || k < 0) return 0;
    if (lambda === 0) return k === 0 ? 1 : 0;
    return Math.exp(k * Math.log(lambda) - lambda - logGamma(k + 1));
  }

  function poissonCdf(x, rate) {
    const limit = Math.floor(toFiniteNumber(x, "x"));
    if (limit < 0) return 0;
    let total = 0;
    for (let k = 0; k <= limit; k += 1) {
      total += poissonPmf(k, rate);
    }
    return Math.min(1, total);
  }

  function poissonIcdf(probabilityValue, rate) {
    const q = probabilityParameter(probabilityValue, "probability");
    const lambda = toFiniteNumber(rate, "rate");
    if (lambda < 0) throw new Error("rate must be >= 0");
    let cumulative = 0;
    const limit = Math.max(100, Math.ceil(lambda + 12 * Math.sqrt(lambda + 1)));
    for (let k = 0; k <= limit; k += 1) {
      cumulative += poissonPmf(k, lambda);
      if (cumulative >= q || k === limit) return k;
    }
    return limit;
  }

  function poissonSample(rate = 1, randomSource = Math.random) {
    const lambda = toFiniteNumber(rate, "rate");
    if (lambda < 0) throw new Error("rate must be >= 0");
    if (lambda === 0) return 0;
    // Splitting preserves the Poisson law and keeps Knuth's loop numerically stable.
    if (lambda > 30) return poissonSample(lambda / 2, randomSource) + poissonSample(lambda / 2, randomSource);
    let count = 0;
    let product = 1;
    const threshold = Math.exp(-lambda);
    do {
      count += 1;
      product *= randomValue(randomSource);
    } while (product > threshold);
    return count - 1;
  }

  function poissonWithRandom(randomSource, args) {
    const { params, valueArg, mode } = parseDistributionCallArgs(args, [1]);
    const [rate] = params;
    if (valueArg === undefined) return poissonSample(rate, randomSource);
    if (mode === 1) return mapDistributionValue(valueArg, (item) => poissonCdf(item, rate));
    if (mode === 2) return mapDistributionValue(valueArg, (item) => poissonIcdf(item, rate));
    return mapDistributionValue(valueArg, (item) => poissonPmf(item, rate));
  }

  function signalControlPoints(cxValue, cyValue, name) {
    if (!Array.isArray(cxValue) || !Array.isArray(cyValue) || cxValue.length < 2 || cxValue.length !== cyValue.length) {
      throw new Error(`${name} expects two numeric vectors of the same length, with at least two points`);
    }
    const cx = cxValue.map((value) => toFiniteNumber(value, "cx"));
    const cy = cyValue.map((value) => toFiniteNumber(value, "cy"));
    for (let index = 1; index < cx.length; index += 1) {
      if (cx[index] <= cx[index - 1]) {
        throw new Error(`${name} expects strictly increasing cx values`);
      }
    }
    return { cx, cy };
  }

  function signalSegmentIndex(cx, x) {
    let low = 0;
    let high = cx.length - 2;
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      if (x < cx[middle]) {
        high = middle - 1;
      } else if (x > cx[middle + 1]) {
        low = middle + 1;
      } else {
        return middle;
      }
    }
    return Math.max(0, Math.min(cx.length - 2, low));
  }

  function piecewise() {
    if (arguments.length !== 3) {
      throw new Error("piecewise expects cx, cy, and x");
    }
    const { cx, cy } = signalControlPoints(arguments[0], arguments[1], "piecewise");
    return mapDistributionValue(arguments[2], (value) => {
      const x = toFiniteNumber(value, "x");
      if (x <= cx[0]) return cy[0];
      if (x >= cx[cx.length - 1]) return cy[cy.length - 1];
      const index = signalSegmentIndex(cx, x);
      const fraction = (x - cx[index]) / (cx[index + 1] - cx[index]);
      return cy[index] + fraction * (cy[index + 1] - cy[index]);
    });
  }

  function naturalSplineSecondDerivatives(cx, cy) {
    const size = cx.length;
    const lower = Array(size).fill(0);
    const diagonal = Array(size).fill(0);
    const upper = Array(size).fill(0);
    const right = Array(size).fill(0);
    diagonal[0] = 1;
    diagonal[size - 1] = 1;
    for (let index = 1; index < size - 1; index += 1) {
      const leftWidth = cx[index] - cx[index - 1];
      const rightWidth = cx[index + 1] - cx[index];
      lower[index] = leftWidth;
      diagonal[index] = 2 * (leftWidth + rightWidth);
      upper[index] = rightWidth;
      right[index] = 6 * ((cy[index + 1] - cy[index]) / rightWidth - (cy[index] - cy[index - 1]) / leftWidth);
    }
    for (let index = 1; index < size; index += 1) {
      const factor = lower[index] / diagonal[index - 1];
      diagonal[index] -= factor * upper[index - 1];
      right[index] -= factor * right[index - 1];
    }
    const second = Array(size).fill(0);
    second[size - 1] = right[size - 1] / diagonal[size - 1];
    for (let index = size - 2; index >= 0; index -= 1) {
      second[index] = (right[index] - upper[index] * second[index + 1]) / diagonal[index];
    }
    return second;
  }

  function spline() {
    if (arguments.length !== 3) {
      throw new Error("spline expects cx, cy, and x");
    }
    const { cx, cy } = signalControlPoints(arguments[0], arguments[1], "spline");
    const second = naturalSplineSecondDerivatives(cx, cy);
    return mapDistributionValue(arguments[2], (value) => {
      const x = toFiniteNumber(value, "x");
      if (x <= cx[0]) return cy[0];
      if (x >= cx[cx.length - 1]) return cy[cy.length - 1];
      const index = signalSegmentIndex(cx, x);
      const width = cx[index + 1] - cx[index];
      const left = (cx[index + 1] - x) / width;
      const right = (x - cx[index]) / width;
      return left * cy[index]
        + right * cy[index + 1]
        + ((left ** 3 - left) * second[index] + (right ** 3 - right) * second[index + 1]) * width * width / 6;
    });
  }

  const probability = Object.freeze({
    gaussian: (...args) => gaussianWithRandom(Math.random, args),
    uniform: (...args) => uniformWithRandom(Math.random, args),
    exponential: (...args) => exponentialWithRandom(Math.random, args),
    bernoulli: (...args) => bernoulliWithRandom(Math.random, args),
    binomial: (...args) => binomialWithRandom(Math.random, args),
    poisson: (...args) => poissonWithRandom(Math.random, args),
  });

  function normalizeCollectionValueKey(value) {
    if (Array.isArray(value)) {
      return `a:${JSON.stringify(value)}`;
    }
    return `${typeof value}:${String(value)}`;
  }

  function setArrayValues(values) {
    if (!Array.isArray(values) || values.some((item) => Array.isArray(item))) {
      throw new Error("set expects a vector");
    }
    const seen = new Set();
    const out = [];
    values.forEach((item) => {
      const key = normalizeCollectionValueKey(item);
      if (!seen.has(key)) {
        seen.add(key);
        out.push(item);
      }
    });
    return out;
  }

  function unionArrayValues(left, right) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.some((item) => Array.isArray(item)) || right.some((item) => Array.isArray(item))) {
      throw new Error("union expects two vectors");
    }
    return setArrayValues([...left, ...right]);
  }

  function intersectArrayValues(left, right) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.some((item) => Array.isArray(item)) || right.some((item) => Array.isArray(item))) {
      throw new Error("intersection expects two vectors");
    }
    const rightKeys = new Set(right.map((item) => normalizeCollectionValueKey(item)));
    const seen = new Set();
    const out = [];
    left.forEach((item) => {
      const key = normalizeCollectionValueKey(item);
      if (rightKeys.has(key) && !seen.has(key)) {
        seen.add(key);
        out.push(item);
      }
    });
    return out;
  }

  function flattenMatrixValues(value) {
    if (!Array.isArray(value) || !value.every((row) => Array.isArray(row))) {
      throw new Error("flatten expects a matrix");
    }
    return value.flat();
  }

  function transposeArrayValues(value) {
    if (!Array.isArray(value)) {
      throw new Error("transpose expects a vector or matrix");
    }
    if (getAgentFieldNames(value)) {
      throw new Error("transpose does not support agent matrices");
    }
    if (!value.some((item) => Array.isArray(item))) {
      return value.map((item) => [item]);
    }
    if (!value.every((row) => Array.isArray(row))) {
      throw new Error("transpose expects a rectangular matrix");
    }
    const { rowCount, colCount } = ensureRectangularMatrix(value, "transpose");
    return Array.from(
      { length: colCount },
      (_, colIndex) => Array.from(
        { length: rowCount },
        (_, rowIndex) => value[rowIndex][colIndex],
      ),
    );
  }

  function normalizeResizeDimension(value) {
    const dimension = Number(value);
    if (!Number.isInteger(dimension) || dimension < 0) {
      throw new Error("resize dimensions must be non-negative integers");
    }
    return dimension;
  }

  function resizeArrayValues(value, ...dimensions) {
    if (dimensions.length !== 1 && dimensions.length !== 2) {
      throw new Error("resize expects 2 or 3 arguments");
    }
    if (!Array.isArray(value)) {
      throw new Error("resize expects a vector or matrix");
    }
    if (getAgentFieldNames(value)) {
      throw new Error("resize does not support agent matrices");
    }
    if (dimensions.length === 1) {
      if (value.some((item) => Array.isArray(item))) {
        throw new Error("resize expects a vector");
      }
      const length = normalizeResizeDimension(dimensions[0]);
      return Array.from({ length }, (_, index) => (index < value.length ? value[index] : 0));
    }
    if (!value.every((row) => Array.isArray(row))) {
      throw new Error("resize expects a matrix");
    }
    const { rowCount, colCount } = ensureRectangularMatrix(value, "resize");
    const rows = normalizeResizeDimension(dimensions[0]);
    const cols = normalizeResizeDimension(dimensions[1]);
    if (getNamedColumnNames(value) && cols !== colCount) {
      throw new Error("resize must preserve the column count of a matrix with named columns");
    }
    const out = Array.from(
      { length: rows },
      (_, rowIndex) => Array.from(
        { length: cols },
        (_, colIndex) => (rowIndex < rowCount && colIndex < colCount ? value[rowIndex][colIndex] : 0),
      ),
    );
    return preserveMatrixColumnSchema(value, out);
  }

  function ensureFlatVector(value, fnName) {
    if (!Array.isArray(value) || value.some((item) => Array.isArray(item))) {
      throw new Error(`${fnName} expects a vector`);
    }
    return value;
  }

  function ensureVectorLike(value, fnName) {
    if (!Array.isArray(value)) {
      throw new Error(`${fnName} expects a vector`);
    }
    if (!value.some((item) => Array.isArray(item))) {
      return value;
    }
    if (value.length === 1 && Array.isArray(value[0]) && value[0].every((item) => !Array.isArray(item))) {
      return value[0].slice();
    }
    if (value.every((row) => Array.isArray(row) && row.length === 1 && !Array.isArray(row[0]))) {
      return value.map((row) => row[0]);
    }
    throw new Error(`${fnName} expects a vector`);
  }

  function normalizeAgentFieldNames(fieldNamesValue) {
    const fieldNames = ensureFlatVector(fieldNamesValue, "agents").map((item) => String(item ?? "").trim());
    if (!fieldNames.length) {
      throw new Error("agents expects at least one field name");
    }
    const builtInNames = new Set(Object.keys(createMathScope()));
    const seen = new Set();
    fieldNames.forEach((name) => {
      if (!AGENT_FIELD_NAME_RE.test(name)) {
        throw new Error(`agents field name '${name}' is invalid`);
      }
      if (AGENT_FIELD_RESERVED_NAMES.has(name) || builtInNames.has(name)) {
        throw new Error(`agents field name '${name}' is reserved`);
      }
      if (seen.has(name)) {
        throw new Error(`agents field name '${name}' is duplicated`);
      }
      seen.add(name);
    });
    return fieldNames;
  }

  function normalizeNamedColumnNames(columnNamesValue) {
    const columnNames = ensureFlatVector(columnNamesValue, "array").map((item) => String(item ?? "").trim());
    if (!columnNames.length || columnNames.some((name) => !name)) {
      throw new Error("array column names must be non-empty strings");
    }
    if (new Set(columnNames).size !== columnNames.length) {
      throw new Error("array column names must be unique");
    }
    return columnNames;
  }

  function validateAgentRows(rowsValue, fieldNames) {
    if (rowsValue == null) {
      return [];
    }
    if (typeof rowsValue === "number" && Number.isFinite(rowsValue)) {
      const count = Number(rowsValue);
      if (!Number.isInteger(count) || count < 0) {
        throw new Error("agents row count must be a non-negative integer");
      }
      return Array.from({ length: count }, () => Array.from({ length: fieldNames.length }, () => 0));
    }
    if (!Array.isArray(rowsValue) || !rowsValue.every((row) => Array.isArray(row))) {
      throw new Error("agents expects rows as a matrix");
    }
    const width = fieldNames.length;
    if (!rowsValue.every((row) => row.length === width && row.every((item) => !Array.isArray(item)))) {
      throw new Error("agents rows must match the number of field names");
    }
    return rowsValue.map((row) => row.slice());
  }

  function createAgentsMatrix(fieldNamesValue, rowsValue = undefined) {
    const fieldNames = normalizeAgentFieldNames(fieldNamesValue);
    const rows = validateAgentRows(rowsValue, fieldNames);
    return attachAgentSchema(rows, fieldNames);
  }

  function ensureRectangularMatrix(value, fnName) {
    if (!Array.isArray(value) || !value.every((row) => Array.isArray(row))) {
      throw new Error(`${fnName} expects a matrix`);
    }
    const rowCount = value.length;
    const fieldNames = getMatrixColumnNames(value);
    const colCount = rowCount > 0 ? value[0].length : (fieldNames ? fieldNames.length : 0);
    if (!value.every((row) => row.length === colCount && row.every((item) => !Array.isArray(item)))) {
      throw new Error(`${fnName} expects a rectangular matrix`);
    }
    return { rowCount, colCount, fieldNames };
  }

  function resolveMatrixColumnIndex(indexValue, fieldNames, colCount, fnName) {
    if (typeof indexValue === "string" && fieldNames) {
      const normalized = indexValue.trim();
      const byName = fieldNames.indexOf(normalized);
      if (byName >= 0) {
        return byName;
      }
      throw new Error(`${fnName} field name '${normalized}' is unknown`);
    }
    return normalizeIndex(Number(indexValue), colCount, fnName);
  }

  function rowFromMatrix(matrixValue, rowIndexValue) {
    const { rowCount, fieldNames } = ensureRectangularMatrix(matrixValue, "row");
    const rowIndex = normalizeIndex(Number(rowIndexValue), rowCount, "row");
    const out = matrixValue[rowIndex].slice();
    if (getAgentFieldNames(matrixValue)) {
      attachAgentSchema(out, fieldNames);
    }
    return out;
  }

  function colFromMatrix(matrixValue, colIndexValue) {
    const { rowCount, colCount, fieldNames } = ensureRectangularMatrix(matrixValue, "col");
    const colIndex = resolveMatrixColumnIndex(colIndexValue, fieldNames, colCount, "col");
    return Array.from({ length: rowCount }, (_, rowIdx) => matrixValue[rowIdx][colIndex]);
  }

  function nrowsOfMatrix(matrixValue) {
    return ensureRectangularMatrix(matrixValue, "nrows").rowCount;
  }

  function ncolsOfMatrix(matrixValue) {
    return ensureRectangularMatrix(matrixValue, "ncols").colCount;
  }

  function setMatrixRow(matrixValue, rowIndexValue, nextRowValue) {
    const { rowCount, colCount, fieldNames } = ensureRectangularMatrix(matrixValue, "setRow");
    const rowIndex = normalizeIndex(Number(rowIndexValue), rowCount, "setRow");
    const nextRow = Array.isArray(nextRowValue)
      ? ensureFlatVector(nextRowValue, "setRow")
      : Array(colCount).fill(nextRowValue);
    if (nextRow.length !== colCount) {
      throw new Error("setRow expects a row vector with matching length");
    }
    const out = matrixValue.map((row) => row.slice());
    out[rowIndex] = nextRow.slice();
    return preserveMatrixColumnSchema(matrixValue, out);
  }

  function appendMatrixRow(matrixValue, nextRowValue) {
    const { colCount, fieldNames } = ensureRectangularMatrix(matrixValue, "appendRow");
    const nextRow = Array.isArray(nextRowValue)
      ? ensureFlatVector(nextRowValue, "appendRow")
      : Array(colCount).fill(nextRowValue);
    if (nextRow.length !== colCount) {
      throw new Error("appendRow expects a row vector with matching length");
    }
    const out = matrixValue.map((row) => row.slice());
    out.push(nextRow.slice());
    return preserveMatrixColumnSchema(matrixValue, out);
  }

  function removeMatrixRow(matrixValue, rowIndexValue) {
    const { rowCount, fieldNames } = ensureRectangularMatrix(matrixValue, "removeRow");
    const rowIndex = normalizeIndex(Number(rowIndexValue), rowCount, "removeRow");
    const out = matrixValue.filter((_, idx) => idx !== rowIndex).map((row) => row.slice());
    return preserveMatrixColumnSchema(matrixValue, out);
  }

  function setMatrixColumn(matrixValue, colIndexValue, nextColumnValue) {
    const { rowCount, colCount, fieldNames } = ensureRectangularMatrix(matrixValue, "setCol");
    const colIndex = resolveMatrixColumnIndex(colIndexValue, fieldNames, colCount, "setCol");
    const nextColumn = Array.isArray(nextColumnValue)
      ? ensureFlatVector(nextColumnValue, "setCol")
      : Array(rowCount).fill(nextColumnValue);
    if (nextColumn.length !== rowCount) {
      throw new Error("setCol expects a vector with one value per matrix row");
    }
    const out = matrixValue.map((row, rowIdx) => {
      const nextRow = row.slice();
      nextRow[colIndex] = nextColumn[rowIdx];
      return nextRow;
    });
    return preserveMatrixColumnSchema(matrixValue, out);
  }

  function normalizeAgentSpaceDimensions(sizeValue) {
    const dims = ensureVectorLike(sizeValue, "agentSpace");
    if (dims.length !== 2) {
      throw new Error("agentSpace explicit size expects [rows, cols]");
    }
    const rowCount = Number(dims[0]);
    const colCount = Number(dims[1]);
    if (!Number.isInteger(rowCount) || rowCount < 0 || !Number.isInteger(colCount) || colCount < 0) {
      throw new Error("agentSpace explicit size expects non-negative integer dimensions");
    }
    return { rowCount, colCount };
  }

  function normalizeAgentSpaceBase(agentsValue, fnName = "agentSpace") {
    const { rowCount, colCount, fieldNames } = ensureRectangularMatrix(agentsValue, fnName);
    return { rowCount, colCount, fieldNames };
  }

  function isNeighborhoodArg(value) {
    if (typeof value !== "string") {
      return false;
    }
    const normalized = value.trim().toLowerCase();
    return normalized === "moore"
      || normalized === "vonneumann"
      || normalized === "von_neumann"
      || normalized === "von-neumann";
  }

  function parseAgentSpaceArgs(argsLike) {
    const args = Array.from(argsLike);
    if (args.length < 3 || args.length > 8) {
      throw new Error("agentSpace expects 3 to 8 arguments");
    }
    const [agentsValue, xColValue, yColValue, ...restArgs] = args;
    let rest = restArgs.slice();
    let idColValue = null;
    if (rest.length > 0 && !Array.isArray(rest[0]) && !isNeighborhoodArg(rest[0])) {
      idColValue = rest.shift();
    }
    const explicitSize = Array.isArray(rest[0]) ? normalizeAgentSpaceDimensions(rest.shift()) : null;
    const neighborhood = normalizeNeighborhoodMode(rest[0]);
    const toroidal = parseBooleanOption(rest[1], false, "agentSpace", "toroidal");
    const radiusRaw = rest[2];
    const radius = radiusRaw == null ? 1 : Number(radiusRaw);
    if (!Number.isInteger(radius) || radius < 1) {
      throw new Error("agentSpace radius must be a positive integer");
    }
    return { agentsValue, xColValue, yColValue, idColValue, explicitSize, neighborhood, toroidal, radius };
  }

  function buildAgentSpace() {
    const { agentsValue, xColValue, yColValue, idColValue, explicitSize, neighborhood, toroidal, radius } = parseAgentSpaceArgs(arguments);
    const { rowCount: agentCount, colCount: fieldCount, fieldNames } = normalizeAgentSpaceBase(agentsValue, "agentSpace");
    const xCol = resolveMatrixColumnIndex(xColValue, fieldNames, fieldCount, "agentSpace");
    const yCol = resolveMatrixColumnIndex(yColValue, fieldNames, fieldCount, "agentSpace");
    const idCol = idColValue == null ? null : resolveMatrixColumnIndex(idColValue, fieldNames, fieldCount, "agentSpace");
    const coords = Array.from({ length: agentCount }, (_, index) => {
      const row = Number(agentsValue[index][xCol]);
      const col = Number(agentsValue[index][yCol]);
      if (!Number.isInteger(row) || row < 0 || !Number.isInteger(col) || col < 0) {
        throw new Error("agentSpace expects non-negative integer coordinates");
      }
      return [row, col];
    });
    const agentRefs = Array.from({ length: agentCount }, (_, index) => {
      if (idCol == null) {
        return index;
      }
      const raw = agentsValue[index][idCol];
      if (raw == null || Array.isArray(raw) || typeof raw === "object") {
        throw new Error("agentSpace identifier column expects scalar identifiers");
      }
      if (typeof raw === "number" && !Number.isFinite(raw)) {
        throw new Error("agentSpace identifier column expects scalar identifiers");
      }
      return raw;
    });
    if (idCol != null && new Set(agentRefs).size !== agentRefs.length) {
      throw new Error("agentSpace identifier values must be unique");
    }
    const inferredRowCount = coords.length ? coords.reduce((max, item) => Math.max(max, item[0]), 0) + 1 : 0;
    const inferredColCount = coords.length ? coords.reduce((max, item) => Math.max(max, item[1]), 0) + 1 : 0;
    const rowCount = explicitSize ? explicitSize.rowCount : inferredRowCount;
    const colCount = explicitSize ? explicitSize.colCount : inferredColCount;
    if (explicitSize && (inferredRowCount > rowCount || inferredColCount > colCount)) {
      throw new Error("agentSpace coordinates exceed explicit matrix size");
    }
    const cells = Array.from({ length: rowCount }, () => Array.from({ length: colCount }, () => []));
    coords.forEach(([row, col], agentIndex) => {
      if (rowCount > 0 && colCount > 0) {
        cells[row][col].push(agentRefs[agentIndex]);
      }
    });
    return {
      kind: "agentSpace",
      rowCount,
      colCount,
      agentCount,
      xCol,
      yCol,
      idCol,
      neighborhood,
      toroidal,
      radius,
      coords,
      agentRefs,
      cells,
    };
  }

  function ensureStandaloneAgentSpace(spaceValue, fnName = "spaceMatrix") {
    if (!spaceValue || typeof spaceValue !== "object" || spaceValue.kind !== "agentSpace" || !Array.isArray(spaceValue.cells)) {
      throw new Error(`${fnName} expects an agentSpace`);
    }
    return spaceValue;
  }

  function agentSpaceToMatrix(spaceValue, fnName = "spaceMatrix") {
    const space = ensureStandaloneAgentSpace(spaceValue, fnName);
    return space.cells.map((row) => (
      Array.isArray(row)
        ? row.map((cell) => (Array.isArray(cell) ? cell.length : 0))
        : []
    ));
  }

  function ensureAgentSpace(spaceValue, agentsValue, fnName) {
    if (!spaceValue || typeof spaceValue !== "object" || spaceValue.kind !== "agentSpace") {
      throw new Error(`${fnName} expects an agentSpace`);
    }
    const { rowCount } = normalizeAgentSpaceBase(agentsValue, fnName);
    if (rowCount !== Number(spaceValue.agentCount)) {
      throw new Error(`${fnName} expects agents and space built from the same population`);
    }
    return spaceValue;
  }

  function neighboringCellCoords(space, baseRow, baseCol) {
    const out = [];
    const seen = new Set();
    for (let dRow = -space.radius; dRow <= space.radius; dRow += 1) {
      for (let dCol = -space.radius; dCol <= space.radius; dCol += 1) {
        if (dRow === 0 && dCol === 0) {
          continue;
        }
        if (space.neighborhood === "vonNeumann" && (Math.abs(dRow) + Math.abs(dCol) > space.radius)) {
          continue;
        }
        let nextRow = baseRow + dRow;
        let nextCol = baseCol + dCol;
        if (space.toroidal) {
          if (space.rowCount <= 0 || space.colCount <= 0) {
            continue;
          }
          nextRow = ((nextRow % space.rowCount) + space.rowCount) % space.rowCount;
          nextCol = ((nextCol % space.colCount) + space.colCount) % space.colCount;
        } else if (nextRow < 0 || nextRow >= space.rowCount || nextCol < 0 || nextCol >= space.colCount) {
          continue;
        }
        const key = `${nextRow}:${nextCol}`;
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        out.push([nextRow, nextCol]);
      }
    }
    return out;
  }

  function neighborIndicesForAgent(space, agentIndex) {
    const normalizedAgentIndex = normalizeIndex(Number(agentIndex), space.agentCount, "neighborsOf");
    const [baseRow, baseCol] = space.coords[normalizedAgentIndex] || [];
    const out = [];
    const seen = new Set();
    neighboringCellCoords(space, baseRow, baseCol).forEach(([row, col]) => {
      (space.cells[row]?.[col] || []).forEach((otherIndex) => {
        if (otherIndex === normalizedAgentIndex || seen.has(otherIndex)) {
          return;
        }
        seen.add(otherIndex);
        out.push(otherIndex);
      });
    });
    return out;
  }

  function agentNeighborsOf(agentsValue, spaceValue, agentIndex) {
    const space = ensureAgentSpace(spaceValue, agentsValue, "neighborsOf");
    return neighborIndicesForAgent(space, agentIndex);
  }

  function agentNeighborCountOf(agentsValue, spaceValue, agentIndex) {
    const space = ensureAgentSpace(spaceValue, agentsValue, "neighborCountOf");
    return neighborIndicesForAgent(space, agentIndex).length;
  }

  function allAgentNeighborCounts(agentsValue, spaceValue) {
    const space = ensureAgentSpace(spaceValue, agentsValue, "allNeighborCounts");
    return Array.from({ length: space.agentCount }, (_, agentIndex) => neighborIndicesForAgent(space, agentIndex).length);
  }

  function normalizeGridCollisionMode(modeValue) {
    const normalized = String(modeValue ?? "error").trim().toLowerCase();
    if (normalized === "" || normalized === "error") {
      return "error";
    }
    if (normalized === "first") {
      return "first";
    }
    if (normalized === "sum") {
      return "sum";
    }
    throw new Error("grid collision mode must be 'error', 'first', or 'sum'");
  }

  function chooseRandomElement(values, randomSource = Math.random) {
    if (!Array.isArray(values)) {
      throw new Error("choice expects a vector or matrix");
    }
    const isMatrix = values.every((row) => Array.isArray(row) && row.every((item) => !Array.isArray(item)));
    if (isMatrix) {
      if (!values.length) {
        throw new Error("choice expects a non-empty vector or matrix");
      }
      return values[Math.floor(randomValue(randomSource) * values.length)].slice();
    }
    const vector = ensureFlatVector(values, "choice");
    if (!vector.length) {
      throw new Error("choice expects a non-empty vector or matrix");
    }
    return vector[Math.floor(randomValue(randomSource) * vector.length)];
  }

  function shuffleVectorValues(values, randomSource = Math.random) {
    let vector = null;
    const isMatrix = Array.isArray(values) && values.every((row) => Array.isArray(row) && row.every((item) => !Array.isArray(item)));
    if (isMatrix) {
      vector = values.map((row) => row.slice());
    } else {
      vector = ensureFlatVector(values, "shuffle").slice();
    }
    for (let idx = vector.length - 1; idx > 0; idx -= 1) {
      const swapIdx = Math.floor(randomValue(randomSource) * (idx + 1));
      [vector[idx], vector[swapIdx]] = [vector[swapIdx], vector[idx]];
    }
    return vector;
  }

  function sortVectorValues(values) {
    const vector = ensureFlatVector(values, "sort").slice();
    return vector.sort((left, right) => {
      if (left === right) {
        return 0;
      }
      return left < right ? -1 : 1;
    });
  }

  function sumArrayValues(value, axis = null) {
    if (!Array.isArray(value)) {
      throw new Error("sum expects a vector or matrix");
    }
    const isMatrix = value.every((row) => Array.isArray(row));
    if (!isMatrix) {
      const vector = ensureFlatVector(value, "sum");
      return vector.reduce((sum, item) => sum + Number(item || 0), 0);
    }
    const rowCount = value.length;
    const colCount = rowCount > 0 ? value[0].length : 0;
    if (!value.every((row) => row.length === colCount && row.every((item) => Number.isFinite(Number(item))))) {
      throw new Error("sum expects a rectangular numeric matrix");
    }
    if (axis == null) {
      return value.flat().reduce((sum, item) => sum + Number(item), 0);
    }
    if (!Number.isInteger(axis) || (axis !== 0 && axis !== 1)) {
      throw new Error("sum axis for matrices must be 0 or 1");
    }
    if (axis === 0) {
      return Array.from(
        { length: colCount },
        (_, colIdx) => value.reduce((sum, row) => sum + Number(row[colIdx]), 0),
      );
    }
    return value.map((row) => row.reduce((sum, item) => sum + Number(item), 0));
  }

  function countTruthyValues(value, axis = null) {
    if (!Array.isArray(value)) {
      throw new Error("count expects a vector or matrix");
    }
    const countScalar = (item) => (item ? 1 : 0);
    const isMatrix = value.every((row) => Array.isArray(row));
    if (!isMatrix) {
      const vector = ensureFlatVector(value, "count");
      return vector.reduce((sum, item) => sum + countScalar(item), 0);
    }
    const rowCount = value.length;
    const colCount = rowCount > 0 ? value[0].length : 0;
    if (!value.every((row) => row.length === colCount && row.every((item) => !Array.isArray(item)))) {
      throw new Error("count expects a rectangular matrix");
    }
    if (axis == null) {
      return value.flat().reduce((sum, item) => sum + countScalar(item), 0);
    }
    if (!Number.isInteger(axis) || (axis !== 0 && axis !== 1)) {
      throw new Error("count axis for matrices must be 0 or 1");
    }
    if (axis === 0) {
      return Array.from(
        { length: colCount },
        (_, colIdx) => value.reduce((sum, row) => sum + countScalar(row[colIdx]), 0),
      );
    }
    return value.map((row) => row.reduce((sum, item) => sum + countScalar(item), 0));
  }

  function indicesWhereValues(value) {
    if (!Array.isArray(value)) {
      throw new Error("indicesWhere expects a vector or matrix");
    }
    const isMatrix = value.every((row) => Array.isArray(row));
    if (!isMatrix) {
      const vector = ensureFlatVector(value, "indicesWhere");
      return vector.flatMap((item, idx) => (item ? [idx] : []));
    }
    const rowCount = value.length;
    const colCount = rowCount > 0 ? value[0].length : 0;
    if (!value.every((row) => row.length === colCount && row.every((item) => !Array.isArray(item)))) {
      throw new Error("indicesWhere expects a rectangular matrix");
    }
    const out = [];
    value.forEach((row, rowIdx) => {
      row.forEach((item, colIdx) => {
        if (item) {
          out.push([rowIdx, colIdx]);
        }
      });
    });
    return out;
  }

  function normalizeIndex(index, length, fnName) {
    if (!Number.isInteger(index)) {
      throw new Error(`${fnName} expects integer indices`);
    }
    const normalized = index < 0 ? length + index : index;
    if (normalized < 0 || normalized >= length) {
      throw new Error(`${fnName} index out of range`);
    }
    return normalized;
  }

  function setAtValue(target, indexOrIndices, nextValue) {
    if (!Array.isArray(target)) {
      throw new Error("setAt expects a vector or matrix");
    }
    const isMatrix = target.every((row) => Array.isArray(row));
    if (!isMatrix) {
      const vector = ensureFlatVector(target, "setAt").slice();
      const idx = normalizeIndex(Number(indexOrIndices), vector.length, "setAt");
      vector[idx] = nextValue;
      return vector;
    }
    const rowCount = target.length;
    const colCount = rowCount > 0 ? target[0].length : 0;
    if (!target.every((row) => row.length === colCount && row.every((item) => !Array.isArray(item)))) {
      throw new Error("setAt expects a rectangular matrix");
    }
    const matrix = target.map((row) => row.slice());
    const fieldNames = getMatrixColumnNames(target);
    if (Array.isArray(indexOrIndices)) {
      if (indexOrIndices.length !== 2) {
        throw new Error("setAt expects [row, col] for matrix cell replacement");
      }
      const rowIdx = normalizeIndex(Number(indexOrIndices[0]), rowCount, "setAt");
      const colIdx = normalizeIndex(Number(indexOrIndices[1]), colCount, "setAt");
      matrix[rowIdx][colIdx] = nextValue;
      return preserveMatrixColumnSchema(target, matrix);
    }
    const rowIdx = normalizeIndex(Number(indexOrIndices), rowCount, "setAt");
    if (!Array.isArray(nextValue) || nextValue.length !== colCount || nextValue.some((item) => Array.isArray(item))) {
      throw new Error("setAt expects a row vector with matching length");
    }
    matrix[rowIdx] = nextValue.slice();
    return preserveMatrixColumnSchema(target, matrix);
  }

  function removeAtValue(target, indexValue, axis = null) {
    if (!Array.isArray(target)) {
      throw new Error("removeAt expects a vector or matrix");
    }
    const isMatrix = target.every((row) => Array.isArray(row));
    if (!isMatrix) {
      if (axis != null) {
        throw new Error("removeAt does not accept axis for vectors");
      }
      const vector = ensureFlatVector(target, "removeAt").slice();
      const idx = normalizeIndex(Number(indexValue), vector.length, "removeAt");
      vector.splice(idx, 1);
      return vector;
    }
    const rowCount = target.length;
    const colCount = rowCount > 0 ? target[0].length : 0;
    if (!target.every((row) => row.length === colCount && row.every((item) => !Array.isArray(item)))) {
      throw new Error("removeAt expects a rectangular matrix");
    }
    const normalizedAxis = axis == null ? 0 : Number(axis);
    if (!Number.isInteger(normalizedAxis) || (normalizedAxis !== 0 && normalizedAxis !== 1)) {
      throw new Error("removeAt axis for matrices must be 0 or 1");
    }
    if (normalizedAxis === 0) {
      const rowIdx = normalizeIndex(Number(indexValue), rowCount, "removeAt");
      const out = target.filter((_, idx) => idx !== rowIdx).map((row) => row.slice());
      return preserveMatrixColumnSchema(target, out);
    }
    const colIdx = normalizeIndex(Number(indexValue), colCount, "removeAt");
    const out = target.map((row) => row.filter((_, idx) => idx !== colIdx));
    if (getNamedColumnNames(target)) {
      throw new Error("removeAt axis 1 is not supported for matrices with named columns");
    }
    const fieldNames = getAgentFieldNames(target);
    if (fieldNames) {
      const nextFieldNames = fieldNames.filter((_, idx) => idx !== colIdx);
      attachAgentSchema(out, nextFieldNames);
    }
    return out;
  }

  function sizeOfValue(value, axis = null) {
    if (!Array.isArray(value)) {
      throw new Error("size expects a vector or matrix");
    }
    // Array.prototype.every() is vacuously true for [], but an empty literal
    // is the empty vector, not an ambiguous 0-by-0 matrix.
    const isMatrix = value.length > 0 && value.every((row) => Array.isArray(row));
    if (!isMatrix) {
      if (axis == null) {
        return value.length;
      }
      if (!Number.isInteger(axis) || axis !== 0) {
        throw new Error("size axis for vectors must be 0");
      }
      return value.length;
    }
    const rowCount = value.length;
    const fieldNames = getMatrixColumnNames(value);
    const colCount = rowCount > 0 ? value[0].length : (fieldNames ? fieldNames.length : 0);
    if (!value.every((row) => row.length === colCount)) {
      throw new Error("size expects a rectangular matrix");
    }
    if (axis == null) {
      return [rowCount, colCount];
    }
    if (!Number.isInteger(axis) || (axis !== 0 && axis !== 1)) {
      throw new Error("size axis for matrices must be 0 or 1");
    }
    return axis === 0 ? rowCount : colCount;
  }

  function averageArrayValues(value, axis = null) {
    if (!Array.isArray(value)) {
      throw new Error("average expects a vector or matrix");
    }
    const isMatrix = value.every((row) => Array.isArray(row));
    if (!isMatrix) {
      const vector = ensureFlatVector(value, "average");
      if (!vector.length) {
        throw new Error("average expects a non-empty vector");
      }
      return vector.reduce((sum, item) => sum + Number(item), 0) / vector.length;
    }
    const rowCount = value.length;
    const colCount = rowCount > 0 ? value[0].length : 0;
    if (!value.every((row) => row.length === colCount && row.every((item) => Number.isFinite(Number(item))))) {
      throw new Error("average expects a rectangular numeric matrix");
    }
    if (axis == null) {
      const totalCount = rowCount * colCount;
      if (!totalCount) {
        throw new Error("average expects a non-empty matrix");
      }
      return value.flat().reduce((sum, item) => sum + Number(item), 0) / totalCount;
    }
    if (!Number.isInteger(axis) || (axis !== 0 && axis !== 1)) {
      throw new Error("average axis for matrices must be 0 or 1");
    }
    if (axis === 0) {
      return Array.from({ length: colCount }, (_, colIdx) => value.reduce((sum, row) => sum + Number(row[colIdx]), 0) / rowCount);
    }
    return value.map((row) => {
      if (!row.length) {
        throw new Error("average expects non-empty matrix rows");
      }
      return row.reduce((sum, item) => sum + Number(item), 0) / row.length;
    });
  }

  function stdevArrayValues(value, axis = null) {
    if (!Array.isArray(value)) {
      throw new Error("stdev expects a vector or matrix");
    }
    const isMatrix = value.every((row) => Array.isArray(row));
    const stdevOfVector = (vector) => {
      const flat = ensureFlatVector(vector, "stdev");
      if (!flat.length) {
        throw new Error("stdev expects a non-empty vector");
      }
      const mean = flat.reduce((sum, item) => sum + Number(item), 0) / flat.length;
      const variance = flat.reduce((sum, item) => sum + ((Number(item) - mean) ** 2), 0) / flat.length;
      return Math.sqrt(variance);
    };
    if (!isMatrix) {
      return stdevOfVector(value);
    }
    const rowCount = value.length;
    const colCount = rowCount > 0 ? value[0].length : 0;
    if (!value.every((row) => row.length === colCount && row.every((item) => Number.isFinite(Number(item))))) {
      throw new Error("stdev expects a rectangular numeric matrix");
    }
    if (axis == null) {
      return stdevOfVector(value.flat());
    }
    if (!Number.isInteger(axis) || (axis !== 0 && axis !== 1)) {
      throw new Error("stdev axis for matrices must be 0 or 1");
    }
    if (axis === 0) {
      return Array.from({ length: colCount }, (_, colIdx) => stdevOfVector(value.map((row) => row[colIdx])));
    }
    return value.map((row) => stdevOfVector(row));
  }

  function reduceStatisticalArray(value, axis, name, reduceVector) {
    const validNumber = (item) => typeof item === "number" && Number.isFinite(item);
    if (!Array.isArray(value) || !value.length) {
      throw new Error(`${name} expects a non-empty numeric vector or matrix`);
    }
    if (value.every(validNumber)) {
      if (axis != null && axis !== 0) {
        throw new Error(`${name} axis for vectors must be 0`);
      }
      return reduceVector(value);
    }
    if (!value.every((row) => Array.isArray(row) && row.length > 0
      && row.length === value[0].length && row.every(validNumber))) {
      throw new Error(`${name} expects a non-empty numeric vector or matrix`);
    }
    if (axis == null) return reduceVector(value.flat());
    if (axis !== 0 && axis !== 1) {
      throw new Error(`${name} axis for matrices must be 0 or 1`);
    }
    return axis === 0
      ? value[0].map((_, column) => reduceVector(value.map((row) => row[column])))
      : value.map(reduceVector);
  }

  function medianArrayValues(value, axis = null) {
    return reduceStatisticalArray(value, axis, "median", (vector) => {
      const sorted = vector.slice().sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      if (sorted.length % 2) return sorted[middle];
      const left = sorted[middle - 1];
      const right = sorted[middle];
      // Avoid overflow for large values and underflow for equal tiny values.
      return Math.sign(left) === Math.sign(right) ? left + (right - left) / 2 : (left + right) / 2;
    });
  }

  function modeArrayValues(value, axis = null) {
    return reduceStatisticalArray(value, axis, "mode", (vector) => {
      const counts = new Map();
      let best = vector[0];
      let bestCount = 0;
      for (const item of vector) {
        const count = (counts.get(item) || 0) + 1;
        counts.set(item, count);
        if (count > bestCount || (count === bestCount && item < best)) {
          best = item;
          bestCount = count;
        }
      }
      return best;
    });
  }

  function correlationOfVectors(x, y) {
    const isNumericVector = (value) => Array.isArray(value)
      && value.every((item) => typeof item === "number" && Number.isFinite(item));
    if (!isNumericVector(x) || !isNumericVector(y) || x.length < 2 || x.length !== y.length) {
      throw new Error("correlation expects two numeric vectors of equal length with at least two values");
    }
    const normalizedDeviations = (vector) => {
      const scale = vector.reduce((largest, item) => Math.max(largest, Math.abs(item)), 0);
      if (scale === 0) throw new Error("correlation requires non-constant vectors");
      const origin = vector[0] / scale;
      const offsets = vector.map((item) => item / scale - origin);
      const mean = offsets.reduce((sum, item) => sum + item / vector.length, 0);
      const deviations = offsets.map((item) => item - mean);
      const norm = deviations.reduce((length, item) => Math.hypot(length, item), 0);
      if (norm === 0) throw new Error("correlation requires non-constant vectors");
      return deviations.map((item) => item / norm);
    };
    const dx = normalizedDeviations(x);
    const dy = normalizedDeviations(y);
    const result = dx.reduce((sum, item, index) => sum + item * dy[index], 0);
    return Math.max(-1, Math.min(1, result));
  }

  function polynomialRegression(x, y, degree = 1) {
    const numericVector = (value) => Array.isArray(value)
      && value.every((item) => typeof item === "number" && Number.isFinite(item));
    if (!numericVector(x) || !numericVector(y) || !x.length || x.length !== y.length) {
      throw new Error("regression expects two non-empty numeric vectors of equal length");
    }
    if (!Number.isInteger(degree) || degree < 0 || degree >= x.length) {
      throw new Error("regression degree must be a non-negative integer smaller than the number of observations");
    }
    const count = x.length;
    const width = degree + 1;
    const minimum = x.reduce((a, b) => Math.min(a, b));
    const maximum = x.reduce((a, b) => Math.max(a, b));
    const center = minimum / 2 + maximum / 2;
    const scale = Math.max(Math.abs(minimum - center), Math.abs(maximum - center)) || 1;
    const z = x.map((item) => (item - center) / scale);
    const yScale = y.reduce((largest, item) => Math.max(largest, Math.abs(item)), 0) || 1;
    const normalizedY = y.map((item) => item / yScale);
    const rhs = normalizedY.slice();
    const matrix = z.map((item) => {
      const row = [1];
      for (let power = 1; power < width; power += 1) row.push(row[power - 1] * item);
      return row;
    });
    // Householder QR on the scaled Vandermonde matrix. Do not form A^T A:
    // normal equations square the condition number of the least-squares problem.
    const tolerance = 16 * Number.EPSILON * Math.max(count, width) * Math.sqrt(count);
    for (let column = 0; column < width; column += 1) {
      let norm = 0;
      for (let row = column; row < count; row += 1) norm = Math.hypot(norm, matrix[row][column]);
      if (norm <= tolerance) {
        throw new Error("regression requires enough distinct x values and a numerically independent polynomial basis");
      }
      const diagonal = matrix[column][column] >= 0 ? -norm : norm;
      const reflector = matrix.slice(column).map((row) => row[column]);
      reflector[0] -= diagonal;
      const squaredNorm = reflector.reduce((sum, item) => sum + item * item, 0);
      const applyReflector = (get, set) => {
        let dot = 0;
        for (let i = 0; i < reflector.length; i += 1) dot += reflector[i] * get(column + i);
        const factor = 2 * dot / squaredNorm;
        for (let i = 0; i < reflector.length; i += 1) set(column + i, get(column + i) - factor * reflector[i]);
      };
      for (let j = column + 1; j < width; j += 1) {
        applyReflector((row) => matrix[row][j], (row, value) => { matrix[row][j] = value; });
      }
      applyReflector((row) => rhs[row], (row, value) => { rhs[row] = value; });
      matrix[column][column] = diagonal;
    }
    const scaledCoefficients = Array(width).fill(0);
    for (let row = width - 1; row >= 0; row -= 1) {
      let value = rhs[row];
      for (let j = row + 1; j < width; j += 1) value -= matrix[row][j] * scaledCoefficients[j];
      scaledCoefficients[row] = value / matrix[row][row];
    }
    const predictNormalized = (value) => {
      let result = scaledCoefficients[degree];
      for (let j = degree - 1; j >= 0; j -= 1) result = result * value + scaledCoefficients[j];
      return result;
    };
    const fittedNormalized = z.map(predictNormalized);
    // Convert p((x-center)/scale) to coefficients in the original x coordinates.
    let coefficients = [scaledCoefficients[degree] * yScale];
    for (let power = degree - 1; power >= 0; power -= 1) {
      const next = Array(coefficients.length + 1).fill(0);
      for (let j = 0; j < coefficients.length; j += 1) {
        const slope = coefficients[j] / scale;
        next[j] -= slope * center;
        next[j + 1] += slope;
      }
      next[0] += scaledCoefficients[power] * yScale;
      coefficients = next;
    }
    if (!coefficients.every(Number.isFinite)) {
      throw new Error("regression result exceeds numeric precision or range");
    }
    const mean = normalizedY.reduce((sum, item) => sum + item / count, 0);
    const residual = normalizedY.reduce((sum, item, i) => sum + (item - fittedNormalized[i]) ** 2, 0);
    const total = normalizedY.reduce((sum, item) => sum + (item - mean) ** 2, 0);
    // With an intercept, a constant response is fitted perfectly (R² convention: 1).
    const constantY = y.every((item) => item === y[0]);
    const rSquared = constantY ? 1 : Math.max(0, Math.min(1, 1 - residual / total));
    if (!Number.isFinite(rSquared)) throw new Error("regression result exceeds numeric precision or range");
    // Restore response units after taking the root to avoid squaring yScale.
    const rmse = Math.sqrt(residual / count) * yScale;
    if (!Number.isFinite(rmse)) throw new Error("regression result exceeds numeric precision or range");
    return [...coefficients, rSquared, rmse];
  }

  function normalizeGridDimensions(sizeValue) {
    const dims = ensureVectorLike(sizeValue, "grid");
    if (dims.length !== 2) {
      throw new Error("grid explicit size expects [rows, cols]");
    }
    const rowCount = Number(dims[0]);
    const colCount = Number(dims[1]);
    if (!Number.isInteger(rowCount) || rowCount < 0 || !Number.isInteger(colCount) || colCount < 0) {
      throw new Error("grid explicit size expects non-negative integer dimensions");
    }
    return { rowCount, colCount };
  }

  function gridFromCoordinates(rowValues, colValues, arg3 = "error", arg4 = undefined, arg5 = undefined) {
    const rows = ensureVectorLike(rowValues, "grid");
    const cols = ensureVectorLike(colValues, "grid");
    if (rows.length !== cols.length) {
      throw new Error("grid expects row and column vectors with the same length");
    }
    const explicitSize = Array.isArray(arg3) ? normalizeGridDimensions(arg3) : null;
    const collisionMode = explicitSize
      ? (arg4 === undefined ? "error" : arg4)
      : arg3;
    const typeValues = explicitSize
      ? (arg5 === undefined ? 1 : arg5)
      : (arg4 === undefined ? 1 : arg4);
    const mode = normalizeGridCollisionMode(collisionMode);
    const hasTypeVector = Array.isArray(typeValues);
    const types = hasTypeVector ? ensureVectorLike(typeValues, "grid") : null;
    if (types && types.length !== rows.length) {
      throw new Error("grid expects type vector with the same length as row and column vectors");
    }
    if (!rows.length) {
      if (explicitSize) {
        return Array.from({ length: explicitSize.rowCount }, () => Array(explicitSize.colCount).fill(0));
      }
      return [];
    }

    const coords = rows.map((rowValue, idx) => {
      const row = Number(rowValue);
      const col = Number(cols[idx]);
      if (!Number.isInteger(row) || row < 0 || !Number.isInteger(col) || col < 0) {
        throw new Error("grid expects non-negative integer coordinates");
      }
      return { row, col };
    });

    const inferredRowCount = coords.reduce((max, coord) => Math.max(max, coord.row), 0) + 1;
    const inferredColCount = coords.reduce((max, coord) => Math.max(max, coord.col), 0) + 1;
    const rowCount = explicitSize ? explicitSize.rowCount : inferredRowCount;
    const colCount = explicitSize ? explicitSize.colCount : inferredColCount;
    if (explicitSize && (inferredRowCount > rowCount || inferredColCount > colCount)) {
      throw new Error("grid coordinates exceed explicit matrix size");
    }
    const matrix = Array.from({ length: rowCount }, () => Array(colCount).fill(0));
    const occupied = new Set();

    coords.forEach((coord, idx) => {
      const key = `${coord.row}:${coord.col}`;
      const nextValue = types ? types[idx] : typeValues;
      if (occupied.has(key)) {
        if (mode === "error") {
          throw new Error(`grid collision at [${coord.row}, ${coord.col}]`);
        }
        if (mode === "first") {
          return;
        }
        const current = Number(matrix[coord.row][coord.col]);
        const increment = Number(nextValue);
        if (!Number.isFinite(current) || !Number.isFinite(increment)) {
          throw new Error("grid sum mode expects numeric values on coincident coordinates");
        }
        matrix[coord.row][coord.col] = current + increment;
        return;
      }
      occupied.add(key);
      matrix[coord.row][coord.col] = nextValue;
    });

    return matrix;
  }

  function coordsFromGrid(matrixValue, targetValue) {
    if (!Array.isArray(matrixValue) || !matrixValue.every((row) => Array.isArray(row))) {
      throw new Error("coords expects a matrix");
    }
    const rowCount = matrixValue.length;
    const colCount = rowCount > 0 ? matrixValue[0].length : 0;
    if (!matrixValue.every((row) => row.length === colCount && row.every((item) => !Array.isArray(item)))) {
      throw new Error("coords expects a rectangular matrix");
    }
    const useTarget = arguments.length >= 2;
    const out = [];
    matrixValue.forEach((row, rowIdx) => {
      row.forEach((item, colIdx) => {
        if (useTarget ? item === targetValue : item !== 0) {
          out.push([rowIdx, colIdx]);
        }
      });
    });
    return out;
  }

  function parseBooleanOption(value, defaultValue, fnName, optionName) {
    if (value == null) {
      return defaultValue;
    }
    if (value === true || value === false) {
      return value;
    }
    if (value === 1 || value === 0) {
      return Boolean(value);
    }
    throw new Error(`${fnName} expects ${optionName} to be true, false, 1, or 0`);
  }

  function neighborsOfCell(matrixValue, rowValue, colValue, includeDiagonals = true, toroidal = false) {
    if (!Array.isArray(matrixValue)) {
      throw new Error("neighbors expects a matrix");
    }
    let dimensions = RECTANGULAR_SCALAR_MATRIX_CACHE.get(matrixValue);
    if (!dimensions) {
      if (!matrixValue.every((row) => Array.isArray(row))) {
        throw new Error("neighbors expects a matrix");
      }
      const rowCount = matrixValue.length;
      const colCount = rowCount > 0 ? matrixValue[0].length : 0;
      if (!matrixValue.every((row) => row.length === colCount && row.every((item) => !Array.isArray(item)))) {
        throw new Error("neighbors expects a rectangular matrix");
      }
      dimensions = { rowCount, colCount };
      RECTANGULAR_SCALAR_MATRIX_CACHE.set(matrixValue, dimensions);
    }
    const { rowCount, colCount } = dimensions;
    const row = normalizeIndex(Number(rowValue), rowCount, "neighbors");
    const col = normalizeIndex(Number(colValue), colCount, "neighbors");
    const diagonalMode = parseBooleanOption(includeDiagonals, true, "neighbors", "diagonals");
    const toroidalMode = parseBooleanOption(toroidal, false, "neighbors", "toroidal");
    const out = [];
    const seen = new Set();
    for (let dRow = -1; dRow <= 1; dRow += 1) {
      for (let dCol = -1; dCol <= 1; dCol += 1) {
        if (dRow === 0 && dCol === 0) {
          continue;
        }
        if (!diagonalMode && Math.abs(dRow) + Math.abs(dCol) !== 1) {
          continue;
        }
        let nextRow = row + dRow;
        let nextCol = col + dCol;
        if (toroidalMode) {
          nextRow = ((nextRow % rowCount) + rowCount) % rowCount;
          nextCol = ((nextCol % colCount) + colCount) % colCount;
        } else if (nextRow < 0 || nextRow >= rowCount || nextCol < 0 || nextCol >= colCount) {
          continue;
        }
        if (nextRow === row && nextCol === col) {
          continue;
        }
        const key = `${nextRow}:${nextCol}`;
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        out.push(matrixValue[nextRow][nextCol]);
      }
    }
    return out;
  }

  function normalizeRandomBounds(args, fnName) {
    if (args.length > 2) {
      throw new Error(`${fnName} expects 0, 1, or 2 arguments`);
    }
    if (args.length === 0) {
      return { min: 0, max: 1 };
    }
    if (args.length === 1) {
      const max = Number(args[0]);
      if (!Number.isFinite(max)) {
        throw new Error(`${fnName} expects finite numeric bounds`);
      }
      return { min: 0, max };
    }
    const min = Number(args[0]);
    const max = Number(args[1]);
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      throw new Error(`${fnName} expects finite numeric bounds`);
    }
    return { min, max };
  }

  function randomFloatInRange(randomSource, ...args) {
    const { min, max } = normalizeRandomBounds(args, "rand");
    return min + randomValue(randomSource) * (max - min);
  }

  function randomIntInRange(randomSource, ...args) {
    if (args.length < 1 || args.length > 2) {
      throw new Error("randInt expects 1 or 2 arguments");
    }
    const bounds = normalizeRandomBounds(args, "randInt");
    const min = Math.ceil(bounds.min);
    const max = Math.floor(bounds.max);
    if (max < min) {
      throw new Error("randInt expects min <= max");
    }
    return Math.floor(randomValue(randomSource) * (max - min + 1)) + min;
  }

  function sameArrayShape(left, right) {
    if (Array.isArray(left) !== Array.isArray(right)) {
      return false;
    }
    if (!Array.isArray(left)) {
      return true;
    }
    if (left.length !== right.length) {
      return false;
    }
    return left.every((item, idx) => sameArrayShape(item, right[idx]));
  }

  function mapFunctionArgs(args, scalarFn) {
    const ref = args.find((arg) => Array.isArray(arg));
    if (!ref) {
      return scalarFn(...args);
    }
    if (!args.every((arg) => !Array.isArray(arg) || sameArrayShape(ref, arg))) {
      throw new Error("function arguments must have matching shapes");
    }
    // Shape compatibility has been established for the complete inputs above.
    // Rechecking it at every recursive level turns matrix operations into an
    // unnecessarily super-linear operation.
    const apply = (values) => {
      const nestedRef = values.find((value) => Array.isArray(value));
      if (!nestedRef) {
        return scalarFn(...values);
      }
      return nestedRef.map((_, index) => apply(
        values.map((value) => (Array.isArray(value) ? value[index] : value)),
      ));
    };
    return apply(args);
  }

  function vectorizeFunction(fn) {
    return (...args) => mapFunctionArgs(args, (...scalarArgs) => fn(...scalarArgs));
  }

  function logarithm(...args) {
    if (args.length < 1 || args.length > 2) {
      throw new Error("log expects 1 or 2 arguments");
    }
    return mapFunctionArgs(args, (value, base) => (
      base === undefined ? Math.log(value) : Math.log(value) / Math.log(base)
    ));
  }

  function conditionalFunction(...args) {
    if (args.length < 3 || args.length % 2 === 0) {
      throw new Error("if expects an odd number of arguments: condition, value pairs, and a default value");
    }
    return mapFunctionArgs(args, (...scalarArgs) => {
      for (let index = 0; index < scalarArgs.length - 1; index += 2) {
        if (scalarArgs[index]) {
          return scalarArgs[index + 1];
        }
      }
      return scalarArgs[scalarArgs.length - 1];
    });
  }

  function buildNumericRange(startValue, endValue, stepValue = null) {
    const start = Number(startValue);
    const end = Number(endValue);
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      throw new Error("range bounds must be finite numbers");
    }
    let step = stepValue == null ? (end >= start ? 1 : -1) : Number(stepValue);
    if (!Number.isFinite(step) || step === 0) {
      throw new Error("range step must be a non-zero finite number");
    }
    if ((end > start && step < 0) || (end < start && step > 0)) {
      throw new Error("range step does not reach the end value");
    }
    const out = [];
    const epsilon = Math.abs(step) * 1e-9;
    const maxItems = 100000;
    if (step > 0) {
      for (let value = start; value < end - epsilon; value += step) {
        out.push(Number(value.toFixed(12)));
        if (out.length > maxItems) {
          throw new Error("range is too large");
        }
      }
    } else {
      for (let value = start; value > end + epsilon; value += step) {
        out.push(Number(value.toFixed(12)));
        if (out.length > maxItems) {
          throw new Error("range is too large");
        }
      }
    }
    return out;
  }

  function unavailable(name, message) {
    return () => {
      throw new Error(message || `${name} is unavailable`);
    };
  }

  function extremumIndex(value, preferGreater, name) {
    if (!Array.isArray(value) || value.length === 0) {
      throw new Error(`${name} expects a non-empty numeric vector or matrix`);
    }
    const isMatrix = value.every((row) => Array.isArray(row));
    if (!isMatrix) {
      if (!value.every((item) => Number.isFinite(item))) {
        throw new Error(`${name} expects a non-empty numeric vector or matrix`);
      }
      let bestIndex = 0;
      let bestValue = value[0];
      for (let index = 1; index < value.length; index += 1) {
        if (preferGreater ? value[index] > bestValue : value[index] < bestValue) {
          bestIndex = index;
          bestValue = value[index];
        }
      }
      return bestIndex;
    }
    const columnCount = value[0]?.length ?? 0;
    if (!columnCount || !value.every((row) => row.length === columnCount && row.every((item) => Number.isFinite(item)))) {
      throw new Error(`${name} expects a non-empty numeric vector or matrix`);
    }
    let bestRow = 0;
    let bestColumn = 0;
    let bestValue = value[0][0];
    for (let row = 0; row < value.length; row += 1) {
      for (let column = 0; column < columnCount; column += 1) {
        const item = value[row][column];
        if (preferGreater ? item > bestValue : item < bestValue) {
          bestRow = row;
          bestColumn = column;
          bestValue = item;
        }
      }
    }
    return [bestRow, bestColumn];
  }

  function frequencyTable(values, bins, mode) {
    if (!Array.isArray(values) || values.length === 0 || values.some((value) => Array.isArray(value) || !Number.isFinite(value))) {
      throw new Error("frequency expects a non-empty numeric vector");
    }

    if (arguments.length === 1) {
      const categories = [...new Set(values)].sort((left, right) => left - right);
      return categories.map((category) => [category, values.reduce((count, value) => count + (value === category ? 1 : 0), 0)]);
    }

    if (Number.isInteger(bins) && bins > 0 && mode == null) {
      let min = Math.min(...values);
      let max = Math.max(...values);
      // A constant vector still needs a non-zero interval to produce distinct bins.
      if (min === max) {
        min -= 0.5;
        max += 0.5;
      }
      const width = (max - min) / bins;
      const counts = Array(bins).fill(0);
      values.forEach((value) => {
        const index = Math.min(bins - 1, Math.floor((value - min) / width));
        counts[index] += 1;
      });
      return counts.map((count, index) => [min + (index + 0.5) * width, count]);
    }

    if (!Array.isArray(bins)) {
      throw new Error("frequency expects a positive integer bin count or a vector of categories or edges");
    }
    if (mode !== "categories" && mode !== "edges") {
      throw new Error("frequency requires mode 'categories' or 'edges' when bins is a vector");
    }
    if (bins.some((value) => Array.isArray(value) || !Number.isFinite(value))) {
      throw new Error("frequency categories or edges must be finite numbers");
    }

    if (mode === "categories") {
      if (new Set(bins).size !== bins.length) {
        throw new Error("frequency categories must be distinct");
      }
      return bins.map((category) => [category, values.reduce((count, value) => count + (value === category ? 1 : 0), 0)]);
    }

    if (bins.length < 2 || bins.some((edge, index) => index > 0 && edge <= bins[index - 1])) {
      throw new Error("frequency edges must contain at least two strictly increasing values");
    }
    const counts = Array(bins.length - 1).fill(0);
    values.forEach((value) => {
      if (value < bins[0] || value > bins[bins.length - 1]) {
        return;
      }
      let index = bins.length - 2;
      for (let candidate = 0; candidate < bins.length - 1; candidate += 1) {
        if (value < bins[candidate + 1] || candidate === bins.length - 2) {
          index = candidate;
          break;
        }
      }
      counts[index] += 1;
    });
    return counts.map((count, index) => [(bins[index] + bins[index + 1]) / 2, count]);
  }

  // Estimators are immutable runtime values. JSON is a portable description, not
  // a constructor: only the algorithm-specific fit functions can create one.
  const ESTIMATORS = new WeakSet();
  const isEstimator = (value) => Boolean(value && typeof value === "object" && ESTIMATORS.has(value));

  function freezeLearnedValue(value) {
    if (value && typeof value === "object" && !Object.isFrozen(value)) {
      Object.values(value).forEach(freezeLearnedValue);
      Object.freeze(value);
    }
    return value;
  }

  function cloneExpressionValue(value) {
    if (!value || typeof value !== "object" || isEstimator(value)) return value;
    if (Array.isArray(value)) return preserveMatrixColumnSchema(value, value.map(cloneExpressionValue));
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cloneExpressionValue(item)]));
  }

  function requireEstimator(value) {
    if (!isEstimator(value)) throw new Error("Expected an estimator produced by a learning function");
    return value;
  }

  function checkLearningMatrix(value, features = null, allowEmpty = false) {
    if (!Array.isArray(value) || (!allowEmpty && !value.length)) {
      throw new Error("Learning data must be a non-empty rectangular matrix of finite numbers");
    }
    const width = features ?? value[0]?.length;
    if (!Number.isInteger(width) || width < 1 || value.some((row) => (
      !Array.isArray(row) || row.length !== width || row.some((item) => typeof item !== "number" || !Number.isFinite(item))
    ))) throw new Error("Learning data must be a rectangular numeric matrix with the expected number of features");
    return width;
  }

  function learningDistanceSquared(left, right) {
    let total = 0;
    for (let j = 0; j < left.length; j += 1) {
      const difference = left[j] - right[j];
      const square = difference * difference;
      if (!Number.isFinite(square) || (difference !== 0 && square === 0)) {
        throw new Error("Learning calculation exceeds numeric precision or range");
      }
      total += square;
    }
    if (!Number.isFinite(total)) throw new Error("Learning calculation exceeds numeric precision or range");
    return total;
  }

  function nearestLearningCenter(point, centers) {
    let label = 0;
    let distance = learningDistanceSquared(point, centers[0]);
    for (let c = 1; c < centers.length; c += 1) {
      const candidate = learningDistanceSquared(point, centers[c]);
      // Ties consistently select the lowest cluster index.
      if (candidate < distance) { label = c; distance = candidate; }
    }
    return { label, distance };
  }

  function transformLearningData(data, input) {
    if (input.preprocessing === "none") return data.map((row) => row.slice());
    return data.map((row) => row.map((value, j) => {
      const transformed = (value - input.mean[j]) / input.scale[j];
      if (!Number.isFinite(transformed)) throw new Error("Learning calculation exceeds numeric precision or range");
      return transformed;
    }));
  }

  function learningInput(data, features, standardize) {
    const input = { features, preprocessing: standardize ? "standardize" : "none" };
    if (!standardize) return input;
    input.mean = Array.from({ length: features }, (_, j) => data.reduce((sum, row) => sum + row[j] / data.length, 0));
    input.scale = input.mean.map((mean, j) => {
      // Scale the variance calculation to avoid squaring large raw values.
      const deviations = data.map((row) => row[j] - mean);
      const magnitude = deviations.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
      if (!Number.isFinite(magnitude)) throw new Error("Learning calculation exceeds numeric precision or range");
      if (magnitude === 0) return 1;
      return magnitude * Math.sqrt(deviations.reduce((sum, value) => sum + (value / magnitude) ** 2 / data.length, 0));
    });
    return input;
  }

  function kMeansFit(randomSource, ...args) {
    if (args.length !== 2) throw new Error("kMeansFit expects data and an options record");
    const [data, options] = args;
    const features = checkLearningMatrix(data);
    if (!options || typeof options !== "object" || Array.isArray(options) || isEstimator(options)) {
      throw new Error("Learning options must be a record");
    }
    const allowed = new Set(["k", "init", "maxIterations", "tolerance", "seed", "standardize"]);
    for (const key of Object.keys(options)) {
      if (!allowed.has(key)) throw new Error(`Unknown kmeans option: ${key}`);
    }
    const settings = { init: "kmeans++", maxIterations: 100, tolerance: 0.0001, standardize: false, ...options };
    if (!Number.isInteger(settings.k) || settings.k < 1 || settings.k > data.length) {
      throw new Error("kmeans k must be an integer between 1 and the number of observations");
    }
    if (!["kmeans++", "random"].includes(settings.init)) throw new Error("kmeans init must be kmeans++ or random");
    if (!Number.isSafeInteger(settings.maxIterations) || settings.maxIterations < 1) throw new Error("kmeans maxIterations must be a positive integer");
    if (typeof settings.tolerance !== "number" || !Number.isFinite(settings.tolerance) || settings.tolerance < 0) {
      throw new Error("kmeans tolerance must be a finite non-negative number");
    }
    // Boolean node outputs are represented as 0/1 by the expression runtime.
    if (![true, false, 0, 1].includes(settings.standardize)) throw new Error("kmeans standardize must be true or false");
    settings.standardize = Boolean(settings.standardize);
    if (Object.hasOwn(options, "seed") && (!Number.isInteger(settings.seed) || settings.seed < 0 || settings.seed > 4294967295)) {
      throw new Error("kmeans seed must be an integer between 0 and 4294967295");
    }
    if (!Object.hasOwn(options, "seed")) settings.seed = Math.floor(randomSource() * 4294967296);
    // A private stream makes a recorded fit seed sufficient for replay, without
    // consuming the simulation random stream once per iteration or center.
    let randomState = settings.seed;
    const random = () => {
      randomState = (randomState + 0x6d2b79f5) >>> 0;
      let value = Math.imul(randomState ^ (randomState >>> 15), randomState | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
    const input = learningInput(data, features, settings.standardize);
    const points = transformLearningData(data, input);
    const selected = new Set();
    let centers = [];
    const distances = points.map(() => Infinity);
    for (let c = 0; c < settings.k; c += 1) {
      let index;
      if (c === 0 || settings.init === "random") {
        const candidates = points.map((_, i) => i).filter((i) => !selected.has(i));
        index = candidates[Math.floor(random() * candidates.length)];
      } else {
        for (let i = 0; i < points.length; i += 1) {
          distances[i] = Math.min(distances[i], learningDistanceSquared(points[i], centers[c - 1]));
        }
        const largest = distances.reduce((max, value) => Math.max(max, value), 0);
        if (largest === 0) index = points.findIndex((_, i) => !selected.has(i));
        else {
          const weights = distances.map((value) => value / largest);
          let remaining = random() * weights.reduce((sum, value) => sum + value, 0);
          index = weights.findLastIndex((value) => value > 0);
          for (let i = 0; i < weights.length; i += 1) {
            remaining -= weights[i];
            if (weights[i] > 0 && remaining < 0) { index = i; break; }
          }
        }
      }
      selected.add(index);
      centers.push(points[index].slice());
    }
    let iterations = 0;
    let converged = false;
    while (iterations < settings.maxIterations) {
      const assignments = points.map((point) => nearestLearningCenter(point, centers).label);
      const counts = centers.map(() => 0);
      assignments.forEach((label) => { counts[label] += 1; });
      const next = centers.map((center, c) => counts[c] ? center.map(() => 0) : center.slice());
      points.forEach((point, i) => point.forEach((value, j) => { next[assignments[i]][j] += value / counts[assignments[i]]; }));
      const shift = Math.sqrt(next.reduce((max, center, c) => Math.max(max, learningDistanceSquared(center, centers[c])), 0));
      centers = next;
      iterations += 1;
      if (shift <= settings.tolerance) { converged = true; break; }
    }
    const inertia = points.reduce((sum, point) => sum + nearestLearningCenter(point, centers).distance, 0);
    if (!Number.isFinite(inertia)) throw new Error("Learning calculation exceeds numeric precision or range");
    const estimator = freezeLearnedValue({
      type: "estimator", method: "kmeans", version: 1, input,
      learned: { centers },
      training: { options: settings, diagnostics: { iterations, converged, inertia } },
    });
    ESTIMATORS.add(estimator);
    return estimator;
  }

  function logisticProbability(score) {
    if (score >= 0) {
      const exponential = Math.exp(-score);
      return 1 / (1 + exponential);
    }
    const exponential = Math.exp(score);
    return exponential / (1 + exponential);
  }

  function logisticLoss(score, target) {
    // log(1 + exp(score)) - target * score, without overflow for large scores.
    const softplus = score > 0
      ? score + Math.log1p(Math.exp(-score))
      : Math.log1p(Math.exp(score));
    return softplus - target * score;
  }

  function solveLearningSystem(matrix, vector) {
    const size = vector.length;
    const augmented = matrix.map((row, rowIndex) => row.slice().concat(vector[rowIndex]));
    const magnitude = augmented.reduce((max, row) => Math.max(max, ...row.map((value) => Math.abs(value))), 0);
    if (!Number.isFinite(magnitude) || magnitude === 0) throw new Error("logistic regression design matrix is singular");
    const threshold = Number.EPSILON * magnitude * Math.max(1, size);
    for (let column = 0; column < size; column += 1) {
      let pivot = column;
      for (let row = column + 1; row < size; row += 1) {
        if (Math.abs(augmented[row][column]) > Math.abs(augmented[pivot][column])) pivot = row;
      }
      if (Math.abs(augmented[pivot][column]) <= threshold) {
        throw new Error("logistic regression design matrix is singular");
      }
      [augmented[column], augmented[pivot]] = [augmented[pivot], augmented[column]];
      const divisor = augmented[column][column];
      for (let item = column; item <= size; item += 1) augmented[column][item] /= divisor;
      for (let row = 0; row < size; row += 1) {
        if (row === column) continue;
        const factor = augmented[row][column];
        if (factor === 0) continue;
        for (let item = column; item <= size; item += 1) {
          augmented[row][item] -= factor * augmented[column][item];
        }
      }
    }
    const solution = augmented.map((row) => row[size]);
    if (solution.some((value) => !Number.isFinite(value))) {
      throw new Error("Learning calculation exceeds numeric precision or range");
    }
    return solution;
  }

  function logisticFit(...args) {
    if (args.length !== 2 && args.length !== 3) {
      throw new Error("logisticFit expects data, binary targets and an optional options record");
    }
    const [data, targets, suppliedOptions = {}] = args;
    const features = checkLearningMatrix(data);
    if (!Array.isArray(targets) || targets.length !== data.length
      || targets.some((value) => value !== 0 && value !== 1)) {
      throw new Error("logistic regression targets must be a 0/1 vector with one value per observation");
    }
    if (!targets.includes(0) || !targets.includes(1)) {
      throw new Error("logistic regression targets must contain both 0 and 1");
    }
    if (!suppliedOptions || typeof suppliedOptions !== "object" || Array.isArray(suppliedOptions) || isEstimator(suppliedOptions)) {
      throw new Error("Learning options must be a record");
    }
    const allowed = new Set(["maxIterations", "tolerance", "standardize", "l2", "threshold"]);
    for (const key of Object.keys(suppliedOptions)) {
      if (!allowed.has(key)) throw new Error(`Unknown logistic option: ${key}`);
    }
    const settings = {
      maxIterations: 100,
      tolerance: 1e-8,
      standardize: true,
      l2: 0,
      threshold: 0.5,
      ...suppliedOptions,
    };
    if (!Number.isSafeInteger(settings.maxIterations) || settings.maxIterations < 1) {
      throw new Error("logistic maxIterations must be a positive integer");
    }
    if (typeof settings.tolerance !== "number" || !Number.isFinite(settings.tolerance) || settings.tolerance < 0) {
      throw new Error("logistic tolerance must be a finite non-negative number");
    }
    if (![true, false, 0, 1].includes(settings.standardize)) {
      throw new Error("logistic standardize must be true or false");
    }
    settings.standardize = Boolean(settings.standardize);
    if (typeof settings.l2 !== "number" || !Number.isFinite(settings.l2) || settings.l2 < 0) {
      throw new Error("logistic l2 must be a finite non-negative number");
    }
    if (typeof settings.threshold !== "number" || !Number.isFinite(settings.threshold)
      || settings.threshold <= 0 || settings.threshold >= 1) {
      throw new Error("logistic threshold must be a finite number between 0 and 1");
    }

    const input = learningInput(data, features, settings.standardize);
    const points = transformLearningData(data, input);
    const dimensions = features + 1;
    let coefficients = Array(dimensions).fill(0);
    let iterations = 0;
    let converged = false;
    let loss = Infinity;
    while (iterations < settings.maxIterations) {
      const gradient = Array(dimensions).fill(0);
      const hessian = Array.from({ length: dimensions }, () => Array(dimensions).fill(0));
      loss = 0;
      points.forEach((point, index) => {
        const design = [1, ...point];
        const score = design.reduce((sum, value, column) => sum + value * coefficients[column], 0);
        if (!Number.isFinite(score)) throw new Error("Learning calculation exceeds numeric precision or range");
        const probability = logisticProbability(score);
        const weight = probability * (1 - probability);
        loss += logisticLoss(score, targets[index]);
        design.forEach((left, row) => {
          gradient[row] += left * (targets[index] - probability);
          design.forEach((right, column) => { hessian[row][column] += weight * left * right; });
        });
      });
      for (let column = 1; column < dimensions; column += 1) {
        gradient[column] -= settings.l2 * coefficients[column];
        hessian[column][column] += settings.l2;
        loss += 0.5 * settings.l2 * coefficients[column] ** 2;
      }
      if (!Number.isFinite(loss) || gradient.some((value) => !Number.isFinite(value))) {
        throw new Error("Learning calculation exceeds numeric precision or range");
      }
      const delta = solveLearningSystem(hessian, gradient);
      coefficients = coefficients.map((value, index) => value + delta[index]);
      if (coefficients.some((value) => !Number.isFinite(value))) {
        throw new Error("Learning calculation exceeds numeric precision or range");
      }
      iterations += 1;
      const deltaNorm = Math.hypot(...delta);
      const coefficientNorm = Math.hypot(...coefficients);
      if (deltaNorm <= settings.tolerance * (1 + coefficientNorm)) {
        converged = true;
        break;
      }
    }
    const scores = points.map((point) => coefficients[0]
      + point.reduce((sum, value, index) => sum + value * coefficients[index + 1], 0));
    if (scores.some((score) => !Number.isFinite(score))) {
      throw new Error("Learning calculation exceeds numeric precision or range");
    }
    const probabilities = scores.map(logisticProbability);
    const finalLoss = scores.reduce((total, score, index) => total + logisticLoss(score, targets[index]), 0)
      + 0.5 * settings.l2 * coefficients.slice(1).reduce((total, value) => total + value ** 2, 0);
    if (!Number.isFinite(finalLoss)) throw new Error("Learning calculation exceeds numeric precision or range");
    const correct = probabilities.filter((probability, index) => (
      (probability >= settings.threshold ? 1 : 0) === targets[index]
    )).length;
    const estimator = freezeLearnedValue({
      type: "estimator",
      method: "logistic",
      version: 1,
      input,
      learned: { coefficients },
      training: { options: settings, diagnostics: { iterations, converged, loss: finalLoss, accuracy: correct / targets.length } },
    });
    ESTIMATORS.add(estimator);
    return estimator;
  }

  function kMeansPredict(...args) {
    if (args.length !== 2) throw new Error("kMeansPredict expects an estimator and a matrix");
    const [estimator, data] = args;
    const { input, learned } = requireEstimator(estimator);
    if (estimator.method !== "kmeans") throw new Error("kMeansPredict expects a kmeans estimator");
    checkLearningMatrix(data, input.features, true);
    const points = transformLearningData(data, input);
    return points.map((point) => nearestLearningCenter(point, learned.centers).label);
  }

  function logisticPredict(...args) {
    if (args.length !== 2 && args.length !== 3) {
      throw new Error("logisticPredict expects an estimator, a matrix and an optional mode");
    }
    const [estimator, data, mode] = args;
    const { input, learned } = requireEstimator(estimator);
    if (estimator.method !== "logistic") throw new Error("logisticPredict expects a logistic estimator");
    checkLearningMatrix(data, input.features, true);
    const predictionMode = mode == null ? "class" : mode;
    if (!["class", "probability"].includes(predictionMode)) {
      throw new Error("logisticPredict mode must be class or probability");
    }
    const probabilities = transformLearningData(data, input).map((point) => logisticProbability(learned.coefficients[0]
      + point.reduce((sum, value, index) => sum + value * learned.coefficients[index + 1], 0)));
    return predictionMode === "probability"
      ? probabilities
      : probabilities.map((probability) => (probability >= estimator.training.options.threshold ? 1 : 0));
  }

  function estimatorParameters(method, name, args) {
    if (args.length !== 1) throw new Error(`${name} expects one estimator`);
    const estimator = requireEstimator(args[0]);
    if (estimator.method !== method) throw new Error(`${name} expects a ${method} estimator`);
    return cloneExpressionValue(estimator.learned);
  }

  function estimatorInfo(method, name, args) {
    if (args.length !== 1) throw new Error(`${name} expects one estimator`);
    const estimator = requireEstimator(args[0]);
    if (estimator.method !== method) throw new Error(`${name} expects a ${method} estimator`);
    const { type, version, input, training } = estimator;
    return cloneExpressionValue({ type, method, version, input, ...training });
  }

  function createMathScope(options = {}) {
    const randomSource = typeof options.random === "function" ? options.random : Math.random;
    const scope = {
      // Internal special forms.
      __if: conditionalFunction,

      // Mathematical and logical functions.
      abs: vectorizeFunction(Math.abs),
      acos: vectorizeFunction(Math.acos),
      asin: vectorizeFunction(Math.asin),
      atan: vectorizeFunction(Math.atan),
      atan2: vectorizeFunction(Math.atan2),
      ceil: vectorizeFunction(Math.ceil),
      cos: vectorizeFunction(Math.cos),
      cosh: vectorizeFunction(Math.cosh),
      exp: vectorizeFunction(Math.exp),
      floor: vectorizeFunction(Math.floor),
      int: vectorizeFunction(Math.trunc),
      log: logarithm,
      max: vectorizeFunction(Math.max),
      min: vectorizeFunction(Math.min),
      piecewise,
      pos: vectorizeFunction((value) => Math.max(0, Number(value))),
      pow: vectorizeFunction(Math.pow),
      round: vectorizeFunction(Math.round),
      sign: vectorizeFunction(Math.sign),
      sin: vectorizeFunction(Math.sin),
      sinh: vectorizeFunction(Math.sinh),
      spline,
      sqrt: vectorizeFunction(Math.sqrt),
      tan: vectorizeFunction(Math.tan),
      tanh: vectorizeFunction(Math.tanh),
      trunc: vectorizeFunction(Math.trunc),

      // Statistical, probabilistic, and random functions.
      average: averageArrayValues,
      median: medianArrayValues,
      mode: modeArrayValues,
      correlation: correlationOfVectors,
      kMeansFit: (...args) => kMeansFit(randomSource, ...args),
      kMeansPredict,
      logisticFit,
      logisticPredict,
      kMeansParams: (...args) => estimatorParameters("kmeans", "kMeansParams", args),
      kMeansInfo: (...args) => estimatorInfo("kmeans", "kMeansInfo", args),
      logisticParams: (...args) => estimatorParameters("logistic", "logisticParams", args),
      logisticInfo: (...args) => estimatorInfo("logistic", "logisticInfo", args),
      polynomialRegression,
      linearRegression: (x, y) => polynomialRegression(x, y, 1),
      bernoulli: (...args) => bernoulliWithRandom(randomSource, args),
      binomial: (...args) => binomialWithRandom(randomSource, args),
      choice: (values) => chooseRandomElement(values, randomSource),
      count: countTruthyValues,
      exponential: (...args) => exponentialWithRandom(randomSource, args),
      gaussian: (...args) => gaussianWithRandom(randomSource, args),
      poisson: (...args) => poissonWithRandom(randomSource, args),
      rand: (...args) => randomFloatInRange(randomSource, ...args),
      randInt: (...args) => randomIntInRange(randomSource, ...args),
      stdev: stdevArrayValues,
      uniform: (...args) => uniformWithRandom(randomSource, args),

      // General sequences and array transformations.
      range: (...args) => {
        if (args.length === 1) {
          return buildNumericRange(0, args[0], 1);
        }
        if (args.length === 2) {
          return buildNumericRange(args[0], args[1], null);
        }
        if (args.length === 3) {
          return buildNumericRange(args[0], args[1], args[2]);
        }
        throw new Error("range expects 1, 2, or 3 arguments");
      },

      // Expression special forms supplied by the evaluator.
      append: options.append || unavailable("append", "append is a special expression form"),
      array: options.array || unavailable("array", "array is a special expression form"),
      agentIndicesWhere: options.agentIndicesWhere || unavailable("agentIndicesWhere", "agentIndicesWhere is a special expression form"),
      filter: options.filter || unavailable("filter", "filter is a special expression form"),
      filterAgents: options.filterAgents || unavailable("filterAgents", "filterAgents is a special expression form"),
      map: options.map || unavailable("map", "map is a special expression form"),
      mapAgents: options.mapAgents || unavailable("mapAgents", "mapAgents is a special expression form"),
      reduce: options.reduce || unavailable("reduce", "reduce is a special expression form"),
      remove: options.remove || unavailable("remove", "remove is a special expression form"),

      // Array and matrix utilities.
      argmax: (value) => extremumIndex(value, true, "argmax"),
      argmin: (value) => extremumIndex(value, false, "argmin"),
      coords: coordsFromGrid,
      flatten: flattenMatrixValues,
      frequency: frequencyTable,
      grid: gridFromCoordinates,
      indicesWhere: indicesWhereValues,
      intersection: intersectArrayValues,
      neighbors: neighborsOfCell,
      removeAt: removeAtValue,
      resize: resizeArrayValues,
      set: setArrayValues,
      setAt: setAtValue,
      shuffle: (values) => shuffleVectorValues(values, randomSource),
      size: sizeOfValue,
      sort: sortVectorValues,
      sum: sumArrayValues,
      transpose: transposeArrayValues,
      union: unionArrayValues,

      // Agent-population utilities.
      agents: createAgentsMatrix,
      allNeighborCounts: allAgentNeighborCounts,
      appendRow: appendMatrixRow,
      agentSpace: buildAgentSpace,
      col: colFromMatrix,
      ncols: ncolsOfMatrix,
      neighborCountOf: agentNeighborCountOf,
      neighborsOf: agentNeighborsOf,
      nrows: nrowsOfMatrix,
      removeRow: removeMatrixRow,
      row: rowFromMatrix,
      setCol: setMatrixColumn,
      setRow: setMatrixRow,
      spaceMatrix: (spaceValue) => agentSpaceToMatrix(spaceValue, "spaceMatrix"),

      // Model and node context functions.
      getModelProperty: options.getModelProperty || unavailable("getModelProperty", "getModelProperty is unavailable"),
      getProperty: options.getProperty || unavailable("getProperty", "getProperty is only available in node expressions"),
      integral: options.integral || unavailable("integral", "integral is only available in state node expressions"),
      readData: options.readData || unavailable("readData", "readData is unavailable"),
      setModelProperty: options.setModelProperty || unavailable("setModelProperty", "setModelProperty is unavailable"),
      setProperty: options.setProperty || unavailable("setProperty", "setProperty is only available in node expressions"),

      // Constants and extension point.
      e: Math.E,
      pi: Math.PI,
      ...(options.extraScope || {}),
    };
    return Object.freeze(scope);
  }

  const unaryValueGuidedEditor = Object.freeze({
    kind: "singleArgument",
    argumentKey: "expr.guided.unary.value",
    argumentTooltipKey: "expr.guided.type.numericValue",
  });
  const numericArrayWithAxisGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.array.values", placeholder: "array", tooltipKey: "expr.guided.type.numericArray" }),
      Object.freeze({ argumentKey: "expr.guided.array.axis", placeholder: "axis", tooltipKey: "expr.guided.type.reductionAxis" }),
    ]),
  });
  const arrayWithAxisGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.array.values", placeholder: "array", tooltipKey: "expr.guided.type.array" }),
      Object.freeze({ argumentKey: "expr.guided.array.axis", placeholder: "axis", tooltipKey: "expr.guided.type.reductionAxis" }),
    ]),
  });
  const numericArrayGuidedEditor = Object.freeze({
    kind: "singleArgument",
    argumentKey: "expr.guided.array.values",
    argumentTooltipKey: "expr.guided.type.numericArray",
  });
  const arrayValueGuidedEditor = Object.freeze({
    kind: "singleArgument",
    argumentKey: "expr.guided.array.array",
    argumentTooltipKey: "expr.guided.type.array",
  });
  const matrixGuidedEditor = Object.freeze({
    kind: "singleArgument",
    argumentKey: "expr.guided.matrix.matrix",
    argumentTooltipKey: "expr.guided.type.matrix",
  });
  const vectorGuidedEditor = Object.freeze({
    kind: "singleArgument",
    argumentKey: "expr.guided.vector.vector",
    argumentTooltipKey: "expr.guided.type.vector",
  });
  const twoVectorsGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.vector.first", placeholder: "vectorA", tooltipKey: "expr.guided.type.vector" }),
      Object.freeze({ argumentKey: "expr.guided.vector.second", placeholder: "vectorB", tooltipKey: "expr.guided.type.vector" }),
    ]),
  });
  const regressionVectorsGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.stats.x", placeholder: "x", tooltipKey: "expr.guided.type.regressionX" }),
      Object.freeze({ argumentKey: "expr.guided.stats.y", placeholder: "y", tooltipKey: "expr.guided.type.regressionY" }),
    ]),
  });
  const polynomialRegressionGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.stats.x", placeholder: "x", tooltipKey: "expr.guided.type.regressionX" }),
      Object.freeze({ argumentKey: "expr.guided.stats.y", placeholder: "y", tooltipKey: "expr.guided.type.regressionY" }),
      Object.freeze({ argumentKey: "expr.guided.stats.degree", placeholder: "degree", tooltipKey: "expr.guided.type.regressionDegree" }),
    ]),
  });
  const rangeGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "stop",
        labelKey: "expr.guided.range.stopForm",
        argumentCounts: Object.freeze([1]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.range.stop", placeholder: "stop", tooltipKey: "expr.guided.type.finiteNumber" }),
        ]),
      }),
      Object.freeze({
        id: "startStop",
        labelKey: "expr.guided.range.startStopForm",
        argumentCounts: Object.freeze([2, 3]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.range.start", placeholder: "start", tooltipKey: "expr.guided.type.finiteNumber" }),
          Object.freeze({ argumentKey: "expr.guided.range.stop", placeholder: "stop", tooltipKey: "expr.guided.type.finiteNumber" }),
          Object.freeze({ argumentKey: "expr.guided.range.step", placeholder: "step", tooltipKey: "expr.guided.type.nonZeroFiniteNumber" }),
        ]),
      }),
    ]),
  });
  const randomGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "max",
        labelKey: "expr.guided.random.maxForm",
        argumentCounts: Object.freeze([0, 1]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.random.max", placeholder: "max", tooltipKey: "expr.guided.type.finiteNumber" }),
        ]),
      }),
      Object.freeze({
        id: "bounds",
        labelKey: "expr.guided.random.boundsForm",
        argumentCounts: Object.freeze([2]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.random.min", placeholder: "min", tooltipKey: "expr.guided.type.finiteNumber" }),
          Object.freeze({ argumentKey: "expr.guided.random.max", placeholder: "max", tooltipKey: "expr.guided.type.finiteNumber" }),
        ]),
      }),
    ]),
  });
  const randomIntegerGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "max",
        labelKey: "expr.guided.random.maxForm",
        argumentCounts: Object.freeze([1]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.random.max", placeholder: "max", tooltipKey: "expr.guided.type.integer" }),
        ]),
      }),
      Object.freeze({
        id: "bounds",
        labelKey: "expr.guided.random.boundsForm",
        argumentCounts: Object.freeze([2]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.random.min", placeholder: "min", tooltipKey: "expr.guided.type.integer" }),
          Object.freeze({ argumentKey: "expr.guided.random.max", placeholder: "max", tooltipKey: "expr.guided.type.integer" }),
        ]),
      }),
    ]),
  });
  function distributionGuidedEditor(parameterKey, parameterPlaceholder, parameterTooltipKey) {
    return Object.freeze({
      kind: "variants",
      variantKey: "expr.guided.form",
      variantTooltipKey: "expr.guided.type.form",
      variants: Object.freeze([
        Object.freeze({
          id: "defaultSample",
          labelKey: "expr.guided.distribution.defaultSampleForm",
          argumentCounts: Object.freeze([0]),
          arguments: Object.freeze([]),
        }),
        Object.freeze({
          id: "parameterizedSample",
          labelKey: "expr.guided.distribution.parameterizedSampleForm",
          argumentCounts: Object.freeze([1]),
          arguments: Object.freeze([
            Object.freeze({ argumentKey: parameterKey, placeholder: parameterPlaceholder, tooltipKey: parameterTooltipKey }),
          ]),
        }),
        Object.freeze({
          id: "defaultEvaluation",
          labelKey: "expr.guided.distribution.defaultEvaluationForm",
          argumentCounts: Object.freeze([1, 2]),
          arguments: Object.freeze([
            Object.freeze({ argumentKey: "expr.guided.distribution.value", placeholder: "x", tooltipKey: "expr.guided.type.numericValue" }),
            Object.freeze({ argumentKey: "expr.guided.distribution.mode", placeholder: "mode", tooltipKey: "expr.guided.type.distributionMode" }),
          ]),
        }),
        Object.freeze({
          id: "parameterizedEvaluation",
          labelKey: "expr.guided.distribution.parameterizedEvaluationForm",
          argumentCounts: Object.freeze([2, 3]),
          arguments: Object.freeze([
            Object.freeze({ argumentKey: parameterKey, placeholder: parameterPlaceholder, tooltipKey: parameterTooltipKey }),
            Object.freeze({ argumentKey: "expr.guided.distribution.value", placeholder: "x", tooltipKey: "expr.guided.type.numericValue" }),
            Object.freeze({ argumentKey: "expr.guided.distribution.mode", placeholder: "mode", tooltipKey: "expr.guided.type.distributionMode" }),
          ]),
        }),
      ]),
    });
  }
  const uniformGuidedEditor = distributionGuidedEditor("expr.guided.distribution.uniform.parameters", "[min, max]", "expr.guided.type.uniformParameters");
  const gaussianGuidedEditor = distributionGuidedEditor("expr.guided.distribution.gaussian.parameters", "[mu, sigma]", "expr.guided.type.gaussianParameters");
  const exponentialGuidedEditor = distributionGuidedEditor("expr.guided.distribution.exponential.parameters", "[rate]", "expr.guided.type.exponentialParameters");
  const poissonGuidedEditor = distributionGuidedEditor("expr.guided.distribution.poisson.parameters", "[rate]", "expr.guided.type.poissonParameters");
  const bernoulliGuidedEditor = distributionGuidedEditor("expr.guided.distribution.bernoulli.parameters", "[p]", "expr.guided.type.bernoulliParameters");
  const binomialGuidedEditor = distributionGuidedEditor("expr.guided.distribution.binomial.parameters", "[n, p]", "expr.guided.type.binomialParameters");
  const countGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "values",
        labelKey: "expr.guided.count.valuesForm",
        argumentCounts: Object.freeze([1, 2]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.array.values", placeholder: "array", tooltipKey: "expr.guided.type.array" }),
          Object.freeze({ argumentKey: "expr.guided.array.axis", placeholder: "axis", tooltipKey: "expr.guided.type.reductionAxis" }),
        ]),
      }),
      Object.freeze({
        id: "condition",
        labelKey: "expr.guided.count.conditionForm",
        argumentCounts: Object.freeze([2, 3]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.condition", placeholder: "$value > 0", tooltipKey: "expr.guided.type.elementCondition" }),
          Object.freeze({ argumentKey: "expr.guided.array.values", placeholder: "array", tooltipKey: "expr.guided.type.array" }),
          Object.freeze({ argumentKey: "expr.guided.array.axis", placeholder: "axis", tooltipKey: "expr.guided.type.reductionAxis" }),
        ]),
      }),
    ]),
  });
  const indicesWhereGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "truthy",
        labelKey: "expr.guided.indicesWhere.truthyForm",
        argumentCounts: Object.freeze([1]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.array.values", placeholder: "array", tooltipKey: "expr.guided.type.array" }),
        ]),
      }),
      Object.freeze({
        id: "condition",
        labelKey: "expr.guided.indicesWhere.conditionForm",
        argumentCounts: Object.freeze([2]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.condition", placeholder: "$value > 0", tooltipKey: "expr.guided.type.elementCondition" }),
          Object.freeze({ argumentKey: "expr.guided.array.values", placeholder: "array", tooltipKey: "expr.guided.type.array" }),
        ]),
      }),
    ]),
  });
  const frequencyGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "inferred",
        labelKey: "expr.guided.frequency.inferredForm",
        argumentCounts: Object.freeze([1]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.frequency.values", placeholder: "values", tooltipKey: "expr.guided.type.numericVector" }),
        ]),
      }),
      Object.freeze({
        id: "count",
        labelKey: "expr.guided.frequency.countForm",
        argumentCounts: Object.freeze([2]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.frequency.values", placeholder: "values", tooltipKey: "expr.guided.type.numericVector" }),
          Object.freeze({ argumentKey: "expr.guided.frequency.binCount", placeholder: "10", tooltipKey: "expr.guided.type.positiveInteger" }),
        ]),
      }),
      Object.freeze({
        id: "categories",
        labelKey: "expr.guided.frequency.categoriesForm",
        argumentCounts: Object.freeze([3]),
        fixedArguments: Object.freeze(["\"categories\""]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.frequency.values", placeholder: "values", tooltipKey: "expr.guided.type.numericVector" }),
          Object.freeze({ argumentKey: "expr.guided.frequency.categories", placeholder: "[0, 10, 20]", tooltipKey: "expr.guided.type.numericVector" }),
        ]),
      }),
      Object.freeze({
        id: "edges",
        labelKey: "expr.guided.frequency.edgesForm",
        argumentCounts: Object.freeze([3]),
        fixedArguments: Object.freeze(["\"edges\""]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.frequency.values", placeholder: "values", tooltipKey: "expr.guided.type.numericVector" }),
          Object.freeze({ argumentKey: "expr.guided.frequency.edges", placeholder: "[0, 1, 2]", tooltipKey: "expr.guided.type.strictlyIncreasingVector" }),
        ]),
      }),
    ]),
  });
  const readDataGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "cell",
        labelKey: "expr.guided.readData.cellForm",
        argumentCounts: Object.freeze([4]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.readData.path", placeholder: '"data.xlsx"', tooltipKey: "expr.guided.type.xlsxPath" }),
          Object.freeze({ argumentKey: "expr.guided.readData.sheet", placeholder: '"Sheet1"', tooltipKey: "expr.guided.type.sheetName" }),
          Object.freeze({ argumentKey: "expr.guided.readData.row", placeholder: "1", tooltipKey: "expr.guided.type.positiveInteger" }),
          Object.freeze({ argumentKey: "expr.guided.readData.column", placeholder: "1", tooltipKey: "expr.guided.type.positiveInteger" }),
        ]),
      }),
      Object.freeze({
        id: "range",
        labelKey: "expr.guided.readData.rangeForm",
        argumentCounts: Object.freeze([6]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.readData.path", placeholder: '"data.xlsx"', tooltipKey: "expr.guided.type.xlsxPath" }),
          Object.freeze({ argumentKey: "expr.guided.readData.sheet", placeholder: '"Sheet1"', tooltipKey: "expr.guided.type.sheetName" }),
          Object.freeze({ argumentKey: "expr.guided.readData.startRow", placeholder: "1", tooltipKey: "expr.guided.type.positiveInteger" }),
          Object.freeze({ argumentKey: "expr.guided.readData.startColumn", placeholder: "1", tooltipKey: "expr.guided.type.positiveInteger" }),
          Object.freeze({ argumentKey: "expr.guided.readData.endRow", placeholder: "10", tooltipKey: "expr.guided.type.positiveInteger" }),
          Object.freeze({ argumentKey: "expr.guided.readData.endColumn", placeholder: "2", tooltipKey: "expr.guided.type.positiveInteger" }),
        ]),
      }),
    ]),
  });
  const appendGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "values",
        labelKey: "expr.guided.append.valuesForm",
        argumentCounts: Object.freeze([2, 3, 4, 5]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.append.values", placeholder: "a, b", tooltipKey: "expr.guided.type.appendValues", variadic: true }),
        ]),
      }),
      Object.freeze({
        id: "axis",
        labelKey: "expr.guided.append.axisForm",
        argumentCounts: Object.freeze([3, 4, 5]),
        matchesCallArguments: (argumentsList) => /^(?:0|1)$/.test(String(argumentsList.at(-1) ?? "").trim()),
        requiresArrayFirstArgument: true,
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.append.first", placeholder: "array", tooltipKey: "expr.guided.type.array" }),
          Object.freeze({ argumentKey: "expr.guided.append.secondArray", placeholder: "array", tooltipKey: "expr.guided.type.appendAxisArray", variadic: true }),
          Object.freeze({ argumentKey: "expr.guided.array.axis", placeholder: "axis", tooltipKey: "expr.guided.type.matrixAxis" }),
        ]),
      }),
    ]),
  });
  const arrayConstructorGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "dimensions",
        labelKey: "expr.guided.array.dimensionsForm",
        argumentCounts: Object.freeze([2, 3, 4, 5]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.array.dimensions", placeholder: "n0, n1", tooltipKey: "expr.guided.type.arrayDimensions", variadic: true }),
          Object.freeze({ argumentKey: "expr.guided.array.expression", placeholder: "$0", tooltipKey: "expr.guided.type.expression" }),
        ]),
      }),
      Object.freeze({
        id: "namedColumns",
        labelKey: "expr.guided.array.namedColumnsForm",
        argumentCounts: Object.freeze([4]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.array.columnNames", placeholder: '["X", "Y"]', tooltipKey: "expr.guided.type.columnNames" }),
          Object.freeze({ argumentKey: "expr.guided.array.rows", placeholder: "rows", tooltipKey: "expr.guided.type.nonNegativeInteger" }),
          Object.freeze({ argumentKey: "expr.guided.array.columns", placeholder: "columns", tooltipKey: "expr.guided.type.nonNegativeInteger" }),
          Object.freeze({ argumentKey: "expr.guided.array.expression", placeholder: "0", tooltipKey: "expr.guided.type.expression" }),
        ]),
      }),
    ]),
  });
  const filterGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "elements",
        labelKey: "expr.guided.filter.elementsForm",
        argumentCounts: Object.freeze([2]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.condition", placeholder: "$value > 0", tooltipKey: "expr.guided.type.elementCondition" }),
          Object.freeze({ argumentKey: "expr.guided.array.array", placeholder: "array", tooltipKey: "expr.guided.type.array" }),
        ]),
      }),
      Object.freeze({
        id: "rows",
        labelKey: "expr.guided.filter.rowsForm",
        argumentCounts: Object.freeze([3]),
        fixedArguments: Object.freeze(["\"rows\""]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.condition", placeholder: "$value[0] > 0", tooltipKey: "expr.guided.type.rowCondition" }),
          Object.freeze({ argumentKey: "expr.guided.matrix.matrix", placeholder: "matrix", tooltipKey: "expr.guided.type.matrix" }),
        ]),
      }),
      Object.freeze({
        id: "columns",
        labelKey: "expr.guided.filter.columnsForm",
        argumentCounts: Object.freeze([3]),
        fixedArguments: Object.freeze(["\"cols\""]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.condition", placeholder: "$value[0] > 0", tooltipKey: "expr.guided.type.columnCondition" }),
          Object.freeze({ argumentKey: "expr.guided.matrix.matrix", placeholder: "matrix", tooltipKey: "expr.guided.type.matrix" }),
        ]),
      }),
    ]),
  });
  const ifGuidedEditor = Object.freeze({
    kind: "conditional",
    conditionKey: "expr.guided.if.condition",
    conditionTooltipKey: "expr.guided.type.booleanCondition",
    valueKey: "expr.guided.if.value",
    valueTooltipKey: "expr.guided.type.expression",
    defaultKey: "expr.guided.if.defaultValue",
    defaultTooltipKey: "expr.guided.type.expression",
  });
  const integralGuidedEditor = Object.freeze({
    kind: "singleArgument",
    argumentKey: "expr.guided.integral.integrand",
    argumentTooltipKey: "expr.guided.type.numericValue",
  });
  const mapGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.map.expression", placeholder: "$value * 2", tooltipKey: "expr.guided.type.mapExpression" }),
      Object.freeze({ argumentKey: "expr.guided.map.array", placeholder: "array", tooltipKey: "expr.guided.type.array" }),
    ]),
  });
  const propertyLookupGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.property.name", placeholder: '"name"', tooltipKey: "expr.guided.type.propertyName" }),
      Object.freeze({ argumentKey: "expr.guided.property.fallback", placeholder: "fallback", tooltipKey: "expr.guided.type.expression" }),
    ]),
  });
  const propertySetGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.property.name", placeholder: '"name"', tooltipKey: "expr.guided.type.propertyName" }),
      Object.freeze({ argumentKey: "expr.guided.property.value", placeholder: "value", tooltipKey: "expr.guided.type.expression" }),
    ]),
  });
  const reduceGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "vector",
        labelKey: "expr.guided.reduce.vectorForm",
        argumentCounts: Object.freeze([2, 3]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.reduce.operator", placeholder: "+", tooltipKey: "expr.guided.type.reduceOperator" }),
          Object.freeze({ argumentKey: "expr.guided.vector.vector", placeholder: "vector", tooltipKey: "expr.guided.type.vector" }),
          Object.freeze({ argumentKey: "expr.guided.reduce.initial", placeholder: "init", tooltipKey: "expr.guided.type.expression" }),
        ]),
      }),
      Object.freeze({
        id: "matrix",
        labelKey: "expr.guided.reduce.matrixForm",
        argumentCounts: Object.freeze([3, 4]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.reduce.operator", placeholder: "+", tooltipKey: "expr.guided.type.reduceOperator" }),
          Object.freeze({ argumentKey: "expr.guided.matrix.matrix", placeholder: "matrix", tooltipKey: "expr.guided.type.matrix" }),
          Object.freeze({ argumentKey: "expr.guided.array.axis", placeholder: "axis", tooltipKey: "expr.guided.type.matrixAxis" }),
          Object.freeze({ argumentKey: "expr.guided.reduce.initial", placeholder: "init", tooltipKey: "expr.guided.type.expression" }),
        ]),
      }),
    ]),
  });
  const gridGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "inferred",
        labelKey: "expr.guided.grid.inferredForm",
        argumentCounts: Object.freeze([2, 3, 4]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.grid.rows", placeholder: "rows", tooltipKey: "expr.guided.type.nonNegativeIntegerVector" }),
          Object.freeze({ argumentKey: "expr.guided.grid.columns", placeholder: "cols", tooltipKey: "expr.guided.type.nonNegativeIntegerVector" }),
          Object.freeze({ argumentKey: "expr.guided.grid.collisions", placeholder: '"error"', tooltipKey: "expr.guided.type.gridCollisionMode" }),
          Object.freeze({ argumentKey: "expr.guided.grid.value", placeholder: "1", tooltipKey: "expr.guided.type.expression" }),
        ]),
      }),
      Object.freeze({
        id: "explicit",
        labelKey: "expr.guided.grid.explicitForm",
        argumentCounts: Object.freeze([3, 4, 5]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.grid.rows", placeholder: "rows", tooltipKey: "expr.guided.type.nonNegativeIntegerVector" }),
          Object.freeze({ argumentKey: "expr.guided.grid.columns", placeholder: "cols", tooltipKey: "expr.guided.type.nonNegativeIntegerVector" }),
          Object.freeze({ argumentKey: "expr.guided.grid.size", placeholder: "[nRows, nCols]", tooltipKey: "expr.guided.type.gridSize" }),
          Object.freeze({ argumentKey: "expr.guided.grid.collisions", placeholder: '"error"', tooltipKey: "expr.guided.type.gridCollisionMode" }),
          Object.freeze({ argumentKey: "expr.guided.grid.value", placeholder: "1", tooltipKey: "expr.guided.type.expression" }),
        ]),
      }),
    ]),
  });
  const neighborsGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.matrix.matrix", placeholder: "matrix", tooltipKey: "expr.guided.type.matrix" }),
      Object.freeze({ argumentKey: "expr.guided.neighbors.row", placeholder: "row", tooltipKey: "expr.guided.type.rowIndex" }),
      Object.freeze({ argumentKey: "expr.guided.neighbors.column", placeholder: "col", tooltipKey: "expr.guided.type.columnIndex" }),
      Object.freeze({ argumentKey: "expr.guided.neighbors.diagonals", placeholder: "true", tooltipKey: "expr.guided.type.booleanExpression" }),
      Object.freeze({ argumentKey: "expr.guided.neighbors.toroidal", placeholder: "false", tooltipKey: "expr.guided.type.booleanExpression" }),
    ]),
  });
  const kMeansFitGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.fit.data", placeholder: "X", tooltipKey: "expr.guided.type.matrix" }),
      Object.freeze({ argumentKey: "expr.guided.fit.options", placeholder: "{k: 3}", tooltipKey: "expr.guided.type.fitOptions" }),
    ]),
  });
  const logisticFitGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.fit.data", placeholder: "X", tooltipKey: "expr.guided.type.matrix" }),
      Object.freeze({ argumentKey: "expr.guided.fit.targets", placeholder: "y", tooltipKey: "expr.guided.type.fitTargets" }),
      Object.freeze({ argumentKey: "expr.guided.fit.options", placeholder: "{l2: 0.1}", tooltipKey: "expr.guided.type.fitOptions" }),
    ]),
  });
  const kMeansPredictGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.estimator", placeholder: "estimator", tooltipKey: "expr.guided.type.kmeansEstimator" }),
      Object.freeze({ argumentKey: "expr.guided.fit.data", placeholder: "X", tooltipKey: "expr.guided.type.matrix" }),
    ]),
  });
  const logisticPredictGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.estimator", placeholder: "classifier", tooltipKey: "expr.guided.type.logisticEstimator" }),
      Object.freeze({ argumentKey: "expr.guided.fit.data", placeholder: "X", tooltipKey: "expr.guided.type.matrix" }),
      Object.freeze({ argumentKey: "expr.guided.predict.mode", placeholder: '"class"', tooltipKey: "expr.guided.type.logisticPredictMode" }),
    ]),
  });
  const estimatorGuidedEditor = Object.freeze({
    kind: "singleArgument",
    argumentKey: "expr.guided.estimator",
    argumentTooltipKey: "expr.guided.type.estimator",
  });
  const kMeansEstimatorGuidedEditor = Object.freeze({
    kind: "singleArgument", argumentKey: "expr.guided.estimator", argumentTooltipKey: "expr.guided.type.kMeansEstimator",
  });
  const logisticEstimatorGuidedEditor = Object.freeze({
    kind: "singleArgument", argumentKey: "expr.guided.estimator", argumentTooltipKey: "expr.guided.type.logisticEstimator",
  });
  const removeGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "fromEnd",
        labelKey: "expr.guided.remove.fromEndForm",
        argumentCounts: Object.freeze([2]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.array.array", placeholder: "array", tooltipKey: "expr.guided.type.array" }),
          Object.freeze({ argumentKey: "expr.guided.remove.count", placeholder: "n", tooltipKey: "expr.guided.type.nonNegativeInteger" }),
        ]),
      }),
      Object.freeze({
        id: "fromStart",
        labelKey: "expr.guided.remove.fromStartForm",
        argumentCounts: Object.freeze([2]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.remove.count", placeholder: "n", tooltipKey: "expr.guided.type.nonNegativeInteger" }),
          Object.freeze({ argumentKey: "expr.guided.array.array", placeholder: "array", tooltipKey: "expr.guided.type.array" }),
        ]),
      }),
    ]),
  });
  const removeAtGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "vector",
        labelKey: "expr.guided.removeAt.vectorForm",
        argumentCounts: Object.freeze([2]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.vector.vector", placeholder: "vector", tooltipKey: "expr.guided.type.vector" }),
          Object.freeze({ argumentKey: "expr.guided.index.index", placeholder: "index", tooltipKey: "expr.guided.type.arrayIndex" }),
        ]),
      }),
      Object.freeze({
        id: "matrix",
        labelKey: "expr.guided.removeAt.matrixForm",
        argumentCounts: Object.freeze([2, 3]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.matrix.matrix", placeholder: "matrix", tooltipKey: "expr.guided.type.matrix" }),
          Object.freeze({ argumentKey: "expr.guided.index.index", placeholder: "index", tooltipKey: "expr.guided.type.arrayIndex" }),
          Object.freeze({ argumentKey: "expr.guided.array.axis", placeholder: "axis", tooltipKey: "expr.guided.type.matrixAxis" }),
        ]),
      }),
    ]),
  });
  const setAtGuidedEditor = Object.freeze({
    kind: "variants",
    variantKey: "expr.guided.form",
    variantTooltipKey: "expr.guided.type.form",
    variants: Object.freeze([
      Object.freeze({
        id: "vector",
        labelKey: "expr.guided.setAt.vectorForm",
        argumentCounts: Object.freeze([3]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.vector.vector", placeholder: "vector", tooltipKey: "expr.guided.type.vector" }),
          Object.freeze({ argumentKey: "expr.guided.index.index", placeholder: "index", tooltipKey: "expr.guided.type.arrayIndex" }),
          Object.freeze({ argumentKey: "expr.guided.matrix.value", placeholder: "value", tooltipKey: "expr.guided.type.scalar" }),
        ]),
      }),
      Object.freeze({
        id: "matrixCell",
        labelKey: "expr.guided.setAt.matrixCellForm",
        argumentCounts: Object.freeze([3]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.matrix.matrix", placeholder: "matrix", tooltipKey: "expr.guided.type.matrix" }),
          Object.freeze({ argumentKey: "expr.guided.setAt.coordinates", placeholder: "[row, col]", tooltipKey: "expr.guided.type.matrixCoordinates" }),
          Object.freeze({ argumentKey: "expr.guided.matrix.value", placeholder: "value", tooltipKey: "expr.guided.type.scalar" }),
        ]),
      }),
      Object.freeze({
        id: "matrixRow",
        labelKey: "expr.guided.setAt.matrixRowForm",
        argumentCounts: Object.freeze([3]),
        arguments: Object.freeze([
          Object.freeze({ argumentKey: "expr.guided.matrix.matrix", placeholder: "matrix", tooltipKey: "expr.guided.type.matrix" }),
          Object.freeze({ argumentKey: "expr.guided.index.row", placeholder: "row", tooltipKey: "expr.guided.type.rowIndex" }),
          Object.freeze({ argumentKey: "expr.guided.matrix.row", placeholder: "rowValues", tooltipKey: "expr.guided.type.matrixRow" }),
        ]),
      }),
    ]),
  });
  const matrixRowGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.matrix.matrix", placeholder: "matrix", tooltipKey: "expr.guided.type.matrix" }),
      Object.freeze({ argumentKey: "expr.guided.index.row", placeholder: "i", tooltipKey: "expr.guided.type.rowIndex" }),
    ]),
  });
  const matrixColumnGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.matrix.matrix", placeholder: "matrix", tooltipKey: "expr.guided.type.matrix" }),
      Object.freeze({ argumentKey: "expr.guided.index.column", placeholder: "j", tooltipKey: "expr.guided.type.columnIndex" }),
    ]),
  });
  const appendRowGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.matrix.matrix", placeholder: "matrix", tooltipKey: "expr.guided.type.matrix" }),
      Object.freeze({ argumentKey: "expr.guided.matrix.rowValue", placeholder: "row", tooltipKey: "expr.guided.type.rowValue" }),
    ]),
  });
  const setRowGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.matrix.matrix", placeholder: "matrix", tooltipKey: "expr.guided.type.matrix" }),
      Object.freeze({ argumentKey: "expr.guided.index.row", placeholder: "i", tooltipKey: "expr.guided.type.rowIndex" }),
      Object.freeze({ argumentKey: "expr.guided.matrix.rowValue", placeholder: "row", tooltipKey: "expr.guided.type.rowValue" }),
    ]),
  });
  const setColumnGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.matrix.matrix", placeholder: "matrix", tooltipKey: "expr.guided.type.matrix" }),
      Object.freeze({ argumentKey: "expr.guided.index.column", placeholder: "j", tooltipKey: "expr.guided.type.columnIndex" }),
      Object.freeze({ argumentKey: "expr.guided.matrix.columnValue", placeholder: "column", tooltipKey: "expr.guided.type.columnValue" }),
    ]),
  });
  const coordsGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.matrix.matrix", placeholder: "matrix", tooltipKey: "expr.guided.type.matrix" }),
      Object.freeze({ argumentKey: "expr.guided.matrix.value", placeholder: "value", tooltipKey: "expr.guided.type.scalar" }),
    ]),
  });
  const resizeGuidedEditor = Object.freeze({
    kind: "arguments",
    arguments: Object.freeze([
      Object.freeze({ argumentKey: "expr.guided.array.array", placeholder: "array", tooltipKey: "expr.guided.type.array" }),
      Object.freeze({ argumentKey: "expr.guided.resize.rowsOrLength", placeholder: "size", tooltipKey: "expr.guided.type.nonNegativeInteger" }),
      Object.freeze({ argumentKey: "expr.guided.resize.columns", placeholder: "columns", tooltipKey: "expr.guided.type.nonNegativeInteger" }),
    ]),
  });

  const expressionDocs = Object.freeze({
    variables: {
      // Pipeline placeholder
      _: { kind: "variable", signature: "_", descriptionKey: "expr.help.pipelinePlaceholder" },

      // Array indices
      $0: { kind: "variable", signature: "$0, $1, ...", descriptionKey: "expr.help.arrayIndex" },

      // Time and state
      dt: { kind: "variable", signature: "dt", descriptionKey: "expr.help.dt" },
      e: { kind: "variable", signature: "e", descriptionKey: "expr.help.e" },
      pi: { kind: "variable", signature: "pi", descriptionKey: "expr.help.pi" },
      t0: { kind: "variable", signature: "t0", descriptionKey: "expr.help.t0" },
      t1: { kind: "variable", signature: "t1", descriptionKey: "expr.help.t1" },
      this: { kind: "variable", signature: "this", descriptionKey: "expr.help.this" },
      time: { kind: "variable", signature: "time", descriptionKey: "expr.help.time" },

      // Agent-based contexts
      $i: { kind: "variable", signature: "$i", descriptionKey: "expr.help.agentIndex", helpSection: "agent" },
      $j: { kind: "variable", signature: "$j", descriptionKey: "expr.help.agentColumnIndex", helpSection: "agent" },
      self: { kind: "variable", signature: "self", descriptionKey: "expr.help.self", helpSection: "agent" },
    },
    functions: {
      // General functions
      getModelProperty: { kind: "function", signature: "getModelProperty(name, fallback)", descriptionKey: "expr.help.getModelProperty", insertText: "getModelProperty()", cursorOffset: 17, guidedEditor: propertyLookupGuidedEditor },
      getProperty: { kind: "function", signature: "getProperty(name, fallback)", descriptionKey: "expr.help.getProperty", insertText: "getProperty()", cursorOffset: 12, guidedEditor: propertyLookupGuidedEditor },
      if: { kind: "function", signature: "if(condition, value[, condition, value, ...], defaultValue)", descriptionKey: "expr.help.if", insertText: "if()", cursorOffset: 3, guidedEditor: ifGuidedEditor },
      integral: { kind: "function", signature: "integral(x)", descriptionKey: "expr.help.integral", insertText: "integral()", cursorOffset: 9, guidedEditor: integralGuidedEditor },
      map: { kind: "function", signature: "map(expr, array)", descriptionKey: "expr.help.map", insertText: "map()", cursorOffset: 4, guidedEditor: mapGuidedEditor },
      range: { kind: "function", signature: "range(stop) | range(start, stop[, step])", descriptionKey: "expr.help.range", insertText: "range()", cursorOffset: 6, guidedEditor: rangeGuidedEditor },
      readData: { kind: "function", signature: "readData(path, sheet, row, column) | readData(path, sheet, row1, column1, row2, column2)", descriptionKey: "expr.help.readData", insertText: "readData(\"file.xlsx\", \"Sheet1\", 1, 1)", cursorOffset: 9, guidedEditor: readDataGuidedEditor },
      reduce: { kind: "function", signature: "reduce(op|fn, vector[, init]) | reduce(op|fn, matrix, axis[, init])", descriptionKey: "expr.help.reduce", insertText: "reduce()", cursorOffset: 7, guidedEditor: reduceGuidedEditor },
      setModelProperty: { kind: "function", signature: "setModelProperty(name, value)", descriptionKey: "expr.help.setModelProperty", insertText: "setModelProperty()", cursorOffset: 17, guidedEditor: propertySetGuidedEditor },
      setProperty: { kind: "function", signature: "setProperty(name, value)", descriptionKey: "expr.help.setProperty", insertText: "setProperty()", cursorOffset: 12, guidedEditor: propertySetGuidedEditor },

      // Agent functions
      agentIndicesWhere: { kind: "agent", signature: "agentIndicesWhere(cond, agents)", descriptionKey: "expr.help.agentIndicesWhere", insertText: "agentIndicesWhere()", cursorOffset: 18, helpSection: "agent" },
      agents: { kind: "agent", signature: "agents(fieldNames[, rowsOrCount])", descriptionKey: "expr.help.agents", insertText: "agents()", cursorOffset: 7, helpSection: "agent" },
      agentSpace: { kind: "agent", signature: "agentSpace(agents, xCol, yCol[, idCol][, [rows, cols][, neighborhood[, toroidal[, radius]]]])", descriptionKey: "expr.help.agentSpace", insertText: "agentSpace()", cursorOffset: 11, helpSection: "agent" },
      allNeighborCounts: { kind: "agent", signature: "allNeighborCounts(agents, space)", descriptionKey: "expr.help.allNeighborCounts", insertText: "allNeighborCounts()", cursorOffset: 18, helpSection: "agent" },
      filterAgents: { kind: "agent", signature: "filterAgents(cond, agents)", descriptionKey: "expr.help.filterAgents", insertText: "filterAgents()", cursorOffset: 13, helpSection: "agent" },
      mapAgents: { kind: "agent", signature: "mapAgents(expr, agents)", descriptionKey: "expr.help.mapAgents", insertText: "mapAgents()", cursorOffset: 10, helpSection: "agent" },
      neighborCountOf: { kind: "agent", signature: "neighborCountOf(agents, space, i)", descriptionKey: "expr.help.neighborCountOf", insertText: "neighborCountOf()", cursorOffset: 16, helpSection: "agent" },
      neighborsOf: { kind: "agent", signature: "neighborsOf(agents, space, i)", descriptionKey: "expr.help.neighborsOf", insertText: "neighborsOf()", cursorOffset: 12, helpSection: "agent" },
      spaceMatrix: { kind: "agent", signature: "spaceMatrix(space)", descriptionKey: "expr.help.spaceMatrix", insertText: "spaceMatrix()", cursorOffset: 12, helpSection: "agent" },

      // Array functions
      append: { kind: "array", signature: "append(value1, value2[, value3, ...]) | append(vector|matrix, ..., axis)", descriptionKey: "expr.help.append", insertText: "append()", cursorOffset: 7, guidedEditor: appendGuidedEditor },
      argmax: { kind: "array", signature: "argmax(vector|matrix)", descriptionKey: "expr.help.argmax", insertText: "argmax()", cursorOffset: 7, guidedEditor: numericArrayGuidedEditor },
      argmin: { kind: "array", signature: "argmin(vector|matrix)", descriptionKey: "expr.help.argmin", insertText: "argmin()", cursorOffset: 7, guidedEditor: numericArrayGuidedEditor },
      array: { kind: "array", signature: "array(n0[, n1, ...], expr) | array(columnNames, rows, cols, expr)", descriptionKey: "expr.help.array", insertText: "array()", cursorOffset: 6, guidedEditor: arrayConstructorGuidedEditor },
      appendRow: { kind: "array", signature: "appendRow(matrix, row|value)", descriptionKey: "expr.help.appendRow", insertText: "appendRow()", cursorOffset: 10, guidedEditor: appendRowGuidedEditor },
      col: { kind: "array", signature: "col(matrix, j)", descriptionKey: "expr.help.col", insertText: "col()", cursorOffset: 4, guidedEditor: matrixColumnGuidedEditor },
      coords: { kind: "array", signature: "coords(matrix[, value])", descriptionKey: "expr.help.coords", insertText: "coords()", cursorOffset: 7, guidedEditor: coordsGuidedEditor },
      filter: { kind: "array", signature: "filter(cond, array[, mode])", descriptionKey: "expr.help.filter", insertText: "filter()", cursorOffset: 7, guidedEditor: filterGuidedEditor },
      flatten: { kind: "array", signature: "flatten(matrix)", descriptionKey: "expr.help.flatten", insertText: "flatten()", cursorOffset: 8, guidedEditor: matrixGuidedEditor },
      frequency: { kind: "array", signature: "frequency(vector[, n|bins, mode])", descriptionKey: "expr.help.frequency", insertText: "frequency()", cursorOffset: 10, guidedEditor: frequencyGuidedEditor },
      grid: { kind: "array", signature: "grid(rows, cols[, [nRows, nCols][, collisions[, value]]])", descriptionKey: "expr.help.grid", insertText: "grid()", cursorOffset: 5, guidedEditor: gridGuidedEditor },
      indicesWhere: { kind: "array", signature: "indicesWhere(array) | indicesWhere(cond, array)", descriptionKey: "expr.help.indicesWhere", insertText: "indicesWhere()", cursorOffset: 13, guidedEditor: indicesWhereGuidedEditor },
      intersection: { kind: "array", signature: "intersection(vectorA, vectorB)", descriptionKey: "expr.help.intersection", insertText: "intersection()", cursorOffset: 13, guidedEditor: twoVectorsGuidedEditor },
      neighbors: { kind: "array", signature: "neighbors(matrix, row, col[, diagonals[, toroidal]])", descriptionKey: "expr.help.neighbors", insertText: "neighbors()", cursorOffset: 10, guidedEditor: neighborsGuidedEditor },
      ncols: { kind: "array", signature: "ncols(matrix)", descriptionKey: "expr.help.ncols", insertText: "ncols()", cursorOffset: 6, guidedEditor: matrixGuidedEditor },
      nrows: { kind: "array", signature: "nrows(matrix)", descriptionKey: "expr.help.nrows", insertText: "nrows()", cursorOffset: 6, guidedEditor: matrixGuidedEditor },
      remove: { kind: "array", signature: "remove(array, n) | remove(n, array)", descriptionKey: "expr.help.remove", insertText: "remove()", cursorOffset: 7, guidedEditor: removeGuidedEditor },
      removeAt: { kind: "array", signature: "removeAt(vector, index) | removeAt(matrix, index[, axis])", descriptionKey: "expr.help.removeAt", insertText: "removeAt()", cursorOffset: 9, guidedEditor: removeAtGuidedEditor },
      removeRow: { kind: "array", signature: "removeRow(matrix, i)", descriptionKey: "expr.help.removeRow", insertText: "removeRow()", cursorOffset: 10, guidedEditor: matrixRowGuidedEditor },
      resize: { kind: "array", signature: "resize(vector, length) | resize(matrix, rows, cols)", descriptionKey: "expr.help.resize", insertText: "resize()", cursorOffset: 7, guidedEditor: resizeGuidedEditor },
      row: { kind: "array", signature: "row(matrix, i)", descriptionKey: "expr.help.row", insertText: "row()", cursorOffset: 4, guidedEditor: matrixRowGuidedEditor },
      set: { kind: "array", signature: "set(vector)", descriptionKey: "expr.help.set", insertText: "set()", cursorOffset: 4, guidedEditor: vectorGuidedEditor },
      setAt: { kind: "array", signature: "setAt(vector, index, value) | setAt(matrix, [row,col], value) | setAt(matrix, row, rowVector)", descriptionKey: "expr.help.setAt", insertText: "setAt()", cursorOffset: 6, guidedEditor: setAtGuidedEditor },
      setCol: { kind: "array", signature: "setCol(matrix, j, vector|value)", descriptionKey: "expr.help.setCol", insertText: "setCol()", cursorOffset: 7, guidedEditor: setColumnGuidedEditor },
      setRow: { kind: "array", signature: "setRow(matrix, i, row|value)", descriptionKey: "expr.help.setRow", insertText: "setRow()", cursorOffset: 7, guidedEditor: setRowGuidedEditor },
      shuffle: { kind: "array", signature: "shuffle(vector|matrix)", descriptionKey: "expr.help.shuffle", insertText: "shuffle()", cursorOffset: 8, guidedEditor: arrayValueGuidedEditor },
      size: { kind: "array", signature: "size(array[, axis])", descriptionKey: "expr.help.size", insertText: "size()", cursorOffset: 5, guidedEditor: arrayWithAxisGuidedEditor },
      sort: { kind: "array", signature: "sort(vector)", descriptionKey: "expr.help.sort", insertText: "sort()", cursorOffset: 5, guidedEditor: vectorGuidedEditor },
      sum: { kind: "array", signature: "sum(array[, axis])", descriptionKey: "expr.help.sum", insertText: "sum()", cursorOffset: 4, guidedEditor: numericArrayWithAxisGuidedEditor },
      transpose: { kind: "array", signature: "transpose(vector|matrix)", descriptionKey: "expr.help.transpose", insertText: "transpose()", cursorOffset: 10, guidedEditor: arrayValueGuidedEditor },
      union: { kind: "array", signature: "union(vectorA, vectorB)", descriptionKey: "expr.help.union", insertText: "union()", cursorOffset: 6, guidedEditor: twoVectorsGuidedEditor },

      // Statistical and probabilistic functions
      kMeansFit: { kind: "machineLearning", signature: "kMeansFit(X, options)", descriptionKey: "expr.help.kMeansFit", insertText: "kMeansFit()", cursorOffset: 10, guidedEditor: kMeansFitGuidedEditor },
      logisticFit: { kind: "machineLearning", signature: "logisticFit(X, y[, options])", descriptionKey: "expr.help.logisticFit", insertText: "logisticFit()", cursorOffset: 12, guidedEditor: logisticFitGuidedEditor },
      kMeansPredict: { kind: "machineLearning", signature: "kMeansPredict(estimator, X)", descriptionKey: "expr.help.kMeansPredict", insertText: "kMeansPredict()", cursorOffset: 14, guidedEditor: kMeansPredictGuidedEditor },
      logisticPredict: { kind: "machineLearning", signature: "logisticPredict(estimator, X[, mode])", descriptionKey: "expr.help.logisticPredict", insertText: "logisticPredict()", cursorOffset: 16, guidedEditor: logisticPredictGuidedEditor },
      kMeansParams: { kind: "machineLearning", signature: "kMeansParams(estimator)", descriptionKey: "expr.help.kMeansParams", insertText: "kMeansParams()", cursorOffset: 13, guidedEditor: kMeansEstimatorGuidedEditor },
      kMeansInfo: { kind: "machineLearning", signature: "kMeansInfo(estimator)", descriptionKey: "expr.help.kMeansInfo", insertText: "kMeansInfo()", cursorOffset: 11, guidedEditor: kMeansEstimatorGuidedEditor },
      logisticParams: { kind: "machineLearning", signature: "logisticParams(estimator)", descriptionKey: "expr.help.logisticParams", insertText: "logisticParams()", cursorOffset: 14, guidedEditor: logisticEstimatorGuidedEditor },
      logisticInfo: { kind: "machineLearning", signature: "logisticInfo(estimator)", descriptionKey: "expr.help.logisticInfo", insertText: "logisticInfo()", cursorOffset: 12, guidedEditor: logisticEstimatorGuidedEditor },
      polynomialRegression: { kind: "probability", signature: "polynomialRegression(x, y[, degree])", descriptionKey: "expr.help.polynomialRegression", insertText: "polynomialRegression()", cursorOffset: 21, guidedEditor: polynomialRegressionGuidedEditor },
      linearRegression: { kind: "probability", signature: "linearRegression(x, y)", descriptionKey: "expr.help.linearRegression", insertText: "linearRegression()", cursorOffset: 17, guidedEditor: regressionVectorsGuidedEditor },
      median: { kind: "probability", signature: "median(array[, axis])", descriptionKey: "expr.help.median", insertText: "median()", cursorOffset: 7, guidedEditor: numericArrayWithAxisGuidedEditor },
      mode: { kind: "probability", signature: "mode(array[, axis])", descriptionKey: "expr.help.mode", insertText: "mode()", cursorOffset: 5, guidedEditor: numericArrayWithAxisGuidedEditor },
      correlation: { kind: "probability", signature: "correlation(x, y)", descriptionKey: "expr.help.correlation", insertText: "correlation()", cursorOffset: 12, guidedEditor: regressionVectorsGuidedEditor },
      average: { kind: "probability", signature: "average(array[, axis])", descriptionKey: "expr.help.average", insertText: "average()", cursorOffset: 8, guidedEditor: numericArrayWithAxisGuidedEditor },
      bernoulli: { kind: "probability", signature: "bernoulli([p], x, mode)", descriptionKey: "expr.help.bernoulli", insertText: "bernoulli()", cursorOffset: 10, guidedEditor: bernoulliGuidedEditor },
      binomial: { kind: "probability", signature: "binomial([n, p], x, mode)", descriptionKey: "expr.help.binomial", insertText: "binomial()", cursorOffset: 9, guidedEditor: binomialGuidedEditor },
      choice: { kind: "probability", signature: "choice(vector|matrix)", descriptionKey: "expr.help.choice", insertText: "choice()", cursorOffset: 7, guidedEditor: arrayValueGuidedEditor },
      count: { kind: "probability", signature: "count(array[, axis]) | count(cond, array[, axis])", descriptionKey: "expr.help.count", insertText: "count()", cursorOffset: 6, guidedEditor: countGuidedEditor },
      exponential: { kind: "probability", signature: "exponential([params], x, mode)", descriptionKey: "expr.help.exponential", insertText: "exponential()", cursorOffset: 12, guidedEditor: exponentialGuidedEditor },
      gaussian: { kind: "probability", signature: "gaussian([mu, sigma], x, mode)", descriptionKey: "expr.help.gaussian", insertText: "gaussian()", cursorOffset: 9, guidedEditor: gaussianGuidedEditor },
      poisson: { kind: "probability", signature: "poisson([rate], x, mode)", descriptionKey: "expr.help.poisson", insertText: "poisson()", cursorOffset: 8, guidedEditor: poissonGuidedEditor },
      rand: { kind: "probability", signature: "rand([max]) | rand(min, max)", descriptionKey: "expr.help.rand", insertText: "rand()", cursorOffset: 5, guidedEditor: randomGuidedEditor },
      randInt: { kind: "probability", signature: "randInt(max) | randInt(min, max)", descriptionKey: "expr.help.randInt", insertText: "randInt()", cursorOffset: 8, guidedEditor: randomIntegerGuidedEditor },
      stdev: { kind: "probability", signature: "stdev(array[, axis])", descriptionKey: "expr.help.stdev", insertText: "stdev()", cursorOffset: 6, guidedEditor: numericArrayWithAxisGuidedEditor },
      uniform: { kind: "probability", signature: "uniform([min, max], x, mode)", descriptionKey: "expr.help.uniform", insertText: "uniform()", cursorOffset: 8, guidedEditor: uniformGuidedEditor },

      // Math and logical functions
      abs: { kind: "math", signature: "abs(x)", descriptionKey: "expr.help.abs", insertText: "abs()", cursorOffset: 4, guidedEditor: unaryValueGuidedEditor },
      acos: { kind: "math", signature: "acos(x)", descriptionKey: "expr.help.acos", insertText: "acos()", cursorOffset: 5, guidedEditor: unaryValueGuidedEditor },
      and: { kind: "math", signature: "a and b", descriptionKey: "expr.help.and", insertText: " and ", cursorOffset: 5 },
      asin: { kind: "math", signature: "asin(x)", descriptionKey: "expr.help.asin", insertText: "asin()", cursorOffset: 5, guidedEditor: unaryValueGuidedEditor },
      atan: { kind: "math", signature: "atan(x)", descriptionKey: "expr.help.atan", insertText: "atan()", cursorOffset: 5, guidedEditor: unaryValueGuidedEditor },
      atan2: {
        kind: "math",
        signature: "atan2(y, x)",
        descriptionKey: "expr.help.atan2",
        insertText: "atan2()",
        cursorOffset: 6,
        guidedEditor: {
          kind: "arguments",
          arguments: [
            { argumentKey: "expr.guided.atan2.y", placeholder: "y", tooltipKey: "expr.guided.type.numericValue" },
            { argumentKey: "expr.guided.atan2.x", placeholder: "x", tooltipKey: "expr.guided.type.numericValue" },
          ],
        },
      },
      ceil: { kind: "math", signature: "ceil(x)", descriptionKey: "expr.help.ceil", insertText: "ceil()", cursorOffset: 5, guidedEditor: unaryValueGuidedEditor },
      cos: { kind: "math", signature: "cos(x)", descriptionKey: "expr.help.cos", insertText: "cos()", cursorOffset: 4, guidedEditor: unaryValueGuidedEditor },
      cosh: { kind: "math", signature: "cosh(x)", descriptionKey: "expr.help.cosh", insertText: "cosh()", cursorOffset: 5, guidedEditor: unaryValueGuidedEditor },
      exp: { kind: "math", signature: "exp(x)", descriptionKey: "expr.help.exp", insertText: "exp()", cursorOffset: 4, guidedEditor: unaryValueGuidedEditor },
      floor: { kind: "math", signature: "floor(x)", descriptionKey: "expr.help.floor", insertText: "floor()", cursorOffset: 6, guidedEditor: unaryValueGuidedEditor },
      int: { kind: "math", signature: "int(x)", descriptionKey: "expr.help.int", insertText: "int()", cursorOffset: 4, guidedEditor: unaryValueGuidedEditor },
      log: {
        kind: "math",
        signature: "log(x[, base])",
        descriptionKey: "expr.help.log",
        insertText: "log()",
        cursorOffset: 4,
        guidedEditor: {
          kind: "arguments",
          arguments: [
            { argumentKey: "expr.guided.log.value", placeholder: "x", tooltipKey: "expr.guided.type.numericValue" },
            { argumentKey: "expr.guided.log.base", placeholder: "base", tooltipKey: "expr.guided.type.numericValue" },
          ],
        },
      },
      max: {
        kind: "math",
        signature: "max(x1, x2, ...)",
        descriptionKey: "expr.help.max",
        insertText: "max()",
        cursorOffset: 4,
        guidedEditor: { kind: "variadic", argumentKey: "expr.guided.max.arguments", argumentTooltipKey: "expr.guided.type.compatibleNumericValues", placeholder: "a, b, c" },
      },
      min: {
        kind: "math",
        signature: "min(x1, x2, ...)",
        descriptionKey: "expr.help.min",
        insertText: "min()",
        cursorOffset: 4,
        guidedEditor: { kind: "variadic", argumentKey: "expr.guided.min.arguments", argumentTooltipKey: "expr.guided.type.compatibleNumericValues", placeholder: "a, b, c" },
      },
      "%": { kind: "math", signature: "a % b", descriptionKey: "expr.help.modulo", insertText: " % ", cursorOffset: 3 },
      "|>": { kind: "math", signature: "value |> expression", descriptionKey: "expr.help.pipeline", insertText: " |> _", cursorOffset: 4 },
      not: { kind: "math", signature: "not x", descriptionKey: "expr.help.not", insertText: "not ", cursorOffset: 4 },
      or: { kind: "math", signature: "a or b", descriptionKey: "expr.help.or", insertText: " or ", cursorOffset: 4 },
      piecewise: {
        kind: "math",
        signature: "piecewise(cx, cy, x)",
        descriptionKey: "expr.help.piecewise",
        insertText: "piecewise()",
        cursorOffset: 10,
        guidedEditor: {
          kind: "arguments",
          arguments: [
            { argumentKey: "expr.guided.signal.cx", placeholder: "cx", tooltipKey: "expr.guided.type.signalCx" },
            { argumentKey: "expr.guided.signal.cy", placeholder: "cy", tooltipKey: "expr.guided.type.signalCy" },
            { argumentKey: "expr.guided.signal.x", placeholder: "x", tooltipKey: "expr.guided.type.numericValue" },
          ],
        },
      },
      pos: { kind: "math", signature: "pos(x)", descriptionKey: "expr.help.pos", insertText: "pos()", cursorOffset: 4, guidedEditor: unaryValueGuidedEditor },
      pow: {
        kind: "math",
        signature: "pow(base, exp)",
        descriptionKey: "expr.help.pow",
        insertText: "pow()",
        cursorOffset: 4,
        guidedEditor: {
          kind: "arguments",
          arguments: [
            { argumentKey: "expr.guided.pow.base", placeholder: "base", tooltipKey: "expr.guided.type.numericValue" },
            { argumentKey: "expr.guided.pow.exponent", placeholder: "exp", tooltipKey: "expr.guided.type.numericValue" },
          ],
        },
      },
      round: { kind: "math", signature: "round(x)", descriptionKey: "expr.help.round", insertText: "round()", cursorOffset: 6, guidedEditor: unaryValueGuidedEditor },
      sign: { kind: "math", signature: "sign(x)", descriptionKey: "expr.help.sign", insertText: "sign()", cursorOffset: 5, guidedEditor: unaryValueGuidedEditor },
      sin: {
        kind: "math",
        signature: "sin(x)",
        descriptionKey: "expr.help.sin",
        insertText: "sin()",
        cursorOffset: 4,
        guidedEditor: { kind: "singleArgument", argumentKey: "expr.guided.sin.argument", argumentTooltipKey: "expr.guided.type.numericValue" },
      },
      sinh: { kind: "math", signature: "sinh(x)", descriptionKey: "expr.help.sinh", insertText: "sinh()", cursorOffset: 5, guidedEditor: unaryValueGuidedEditor },
      spline: {
        kind: "math",
        signature: "spline(cx, cy, x)",
        descriptionKey: "expr.help.spline",
        insertText: "spline()",
        cursorOffset: 7,
        guidedEditor: {
          kind: "arguments",
          arguments: [
            { argumentKey: "expr.guided.signal.cx", placeholder: "cx", tooltipKey: "expr.guided.type.signalCx" },
            { argumentKey: "expr.guided.signal.cy", placeholder: "cy", tooltipKey: "expr.guided.type.signalCy" },
            { argumentKey: "expr.guided.signal.x", placeholder: "x", tooltipKey: "expr.guided.type.numericValue" },
          ],
        },
      },
      sqrt: { kind: "math", signature: "sqrt(x)", descriptionKey: "expr.help.sqrt", insertText: "sqrt()", cursorOffset: 5, guidedEditor: unaryValueGuidedEditor },
      tan: { kind: "math", signature: "tan(x)", descriptionKey: "expr.help.tan", insertText: "tan()", cursorOffset: 4, guidedEditor: unaryValueGuidedEditor },
      tanh: { kind: "math", signature: "tanh(x)", descriptionKey: "expr.help.tanh", insertText: "tanh()", cursorOffset: 5, guidedEditor: unaryValueGuidedEditor },
      trunc: { kind: "math", signature: "trunc(x)", descriptionKey: "expr.help.trunc", insertText: "trunc()", cursorOffset: 6, guidedEditor: unaryValueGuidedEditor },
    },
  });

  global.GraphFunctions = Object.freeze({
    probability,
    helpers: Object.freeze({
      isEstimator,
      cloneExpressionValue,
      attachAgentSchema,
      getAgentFieldNames,
      attachNamedColumns,
      getNamedColumnNames,
      getMatrixColumnNames,
      isNamedColumnMatrix,
      preserveMatrixColumnSchema,
      normalizeNamedColumnNames,
      isAgentStructuredValue,
      cloneArrayPreservingAgentSchema,
      collectAgentFieldAliasesFromContext,
      agentSpaceToMatrix,
      sameArrayShape,
      countTruthyValues,
      indicesWhereValues,
    }),
    createMathScope,
    expressionDocs,
  });
  global.GraphProbability = probability;
}(window));
