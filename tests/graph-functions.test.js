"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "graph-functions.js"), "utf8"), context, { filename: "graph-functions.js" });
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "semantic.js"), "utf8"), context, { filename: "semantic.js" });
const scope = context.window.GraphFunctions.createMathScope();
assert.equal(scope.pi, Math.PI);
assert.equal(scope.e, Math.E);
assert.ok(context.window.GraphFunctions.expressionDocs.variables.pi);
assert.ok(context.window.GraphFunctions.expressionDocs.variables.e);
const guidedFunctionNames = new Set([
  "sin", "log", "max", "min", "pow", "atan2",
  "abs", "ceil", "floor", "int", "pos", "round", "sign", "sqrt", "trunc",
  "acos", "asin", "atan", "cos", "cosh", "exp", "sinh", "tan", "tanh",
  "piecewise", "spline",
  "sum", "size", "average", "median", "mode", "stdev",
  "argmax", "argmin", "flatten", "ncols", "nrows", "transpose",
  "row", "col", "appendRow", "setRow", "setCol",
  "set", "sort", "shuffle", "union", "intersection",
  "correlation", "linearRegression", "polynomialRegression",
  "coords", "removeRow", "resize",
  "range", "choice", "rand", "randInt", "remove", "removeAt", "setAt",
  "uniform", "gaussian", "exponential", "poisson", "bernoulli", "binomial",
  "count", "indicesWhere", "frequency", "readData",
  "append", "array", "filter",
  "if",
  "integral", "map",
  "getModelProperty", "getProperty", "setModelProperty", "setProperty", "reduce",
  "grid", "neighbors", "kMeansFit", "kMeansPredict", "kMeansInfo", "kMeansParams", "logisticFit", "logisticPredict", "logisticInfo", "logisticParams",
]);
for (const name of guidedFunctionNames) {
  assert.ok(context.window.GraphFunctions.expressionDocs.functions[name].guidedEditor, `${name} requires guided editor metadata`);
}
assert.equal(
  context.window.GraphFunctions.expressionDocs.functions.append.guidedEditor.variants
    .find((variant) => variant.id === "axis").matchesCallArguments(["matrix", "row", "1"]),
  true,
);
assert.equal(
  context.window.GraphFunctions.expressionDocs.functions.append.guidedEditor.variants
    .find((variant) => variant.id === "axis").requiresArrayFirstArgument,
  true,
);
Object.entries(context.window.GraphFunctions.expressionDocs.functions).forEach(([name, entry]) => {
  assert.equal(Boolean(entry.guidedEditor), guidedFunctionNames.has(name), `${name} guided editor availability`);
  if (!entry.guidedEditor) return;
  if (entry.guidedEditor.kind === "arguments") {
    entry.guidedEditor.arguments.forEach((argument) => {
      assert.ok(argument.tooltipKey, `${name} guided argument requires a type tooltip`);
    });
  } else if (entry.guidedEditor.kind === "variants") {
    entry.guidedEditor.variants.forEach((variant) => {
      assert.ok(Array.isArray(variant.argumentCounts) && variant.argumentCounts.length, `${name} guided variant requires argument counts`);
      variant.arguments.forEach((argument) => {
        assert.ok(argument.tooltipKey, `${name} guided variant argument requires a type tooltip`);
      });
    });
  } else if (entry.guidedEditor.kind === "conditional") {
    assert.ok(entry.guidedEditor.conditionTooltipKey, `${name} guided condition requires a type tooltip`);
    assert.ok(entry.guidedEditor.valueTooltipKey, `${name} guided value requires a type tooltip`);
    assert.ok(entry.guidedEditor.defaultTooltipKey, `${name} guided default requires a type tooltip`);
  } else {
    assert.ok(entry.guidedEditor.argumentTooltipKey, `${name} guided argument requires a type tooltip`);
  }
});
const deterministicValues = [0.25, 0.75, 0.1, 0.9];
let deterministicIndex = 0;
const deterministicScope = context.window.GraphFunctions.createMathScope({
  random: () => deterministicValues[deterministicIndex++],
});

assert.equal(deterministicScope.rand(8), 2);
assert.equal(deterministicScope.randInt(0, 9), 7);
assert.equal(deterministicScope.bernoulli([0.2]), 1);
assert.equal(deterministicScope.bernoulli([0.2]), 0);
assert.equal(
  context.window.GraphSemantics.evaluateValueExpression("rand(8)", {}, { random: () => 0.25 }).value,
  2,
);

// Statistical reducers preserve their inputs and share the matrix-axis convention.
const sample = [9, -1, 3, 3];
assert.equal(scope.median(sample), 3);
assert.deepEqual(sample, [9, -1, 3, 3]);
assert.equal(scope.median([10, 2, 4]), 4);
assert.equal(scope.median([1, 4]), 2.5);
assert.equal(scope.median([Number.MAX_VALUE, Number.MAX_VALUE]), Number.MAX_VALUE);
assert.equal(scope.median([-Number.MAX_VALUE, Number.MAX_VALUE]), 0);
assert.equal(scope.median([Number.MIN_VALUE, Number.MIN_VALUE]), Number.MIN_VALUE);
assert.equal(scope.mode(sample), 3);
assert.equal(scope.mode([4, 2, 4, 2]), 2);
assert.equal(scope.mode([9, -1, 3]), -1);
assert.equal(scope.mode([-2]), -2);
const matrix = [[1, 8, 3], [7, 8, 1]];
assert.equal(scope.median(matrix), 5);
assert.deepEqual(scope.median(matrix, 0), [4, 8, 2]);
assert.deepEqual(scope.median(matrix, 1), [3, 7]);
assert.equal(scope.mode(matrix), 1);
assert.deepEqual(scope.mode(matrix, 0), [1, 8, 1]);
assert.deepEqual(scope.mode(matrix, 1), [1, 1]);
assert.deepEqual(matrix, [[1, 8, 3], [7, 8, 1]]);
for (const name of ["median", "mode"]) {
  assert.equal(scope[name]([2, 1], 0), name === "median" ? 1.5 : 1);
  for (const bad of [[], [[]], [[1], [2, 3]], [1, [2]], [[[1]]], [NaN], [Infinity], ["1"], 1]) {
    assert.throws(() => scope[name](bad), /non-empty numeric vector or matrix/);
  }
  for (const axis of [-1, 2, 0.5, "0"]) {
    assert.throws(() => scope[name](matrix, axis), /axis/);
    assert.throws(() => scope[name]([1, 2], axis), /axis/);
  }
  assert.throws(() => scope[name]([1, 2], 1), /axis/);
}
const near = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-12, `${value} != ${expected}`);
near(scope.correlation([1, 2, 3], [2, 4, 6]), 1);
near(scope.correlation([1, 2, 3], [6, 4, 2]), -1);
near(scope.correlation([-1, 0, 1], [1, 0, 1]), 0);
near(scope.correlation([1, 2, 3], [1, 3, 2]), 0.5);
near(scope.correlation([1, 2], [9, 7]), -1);
near(scope.correlation([1e300, 2e300, 3e300], [1e-300, 2e-300, 3e-300]), 1);
for (const [x, y] of [[[], []], [[1], [1]], [[1, 2], [1, 2, 3]], [[[1, 2]], [[1, 2]]], [[NaN, 2], [1, 2]], [[1, 2], [Infinity, 2]], [["1", 2], [1, 2]], [1, [1, 2]]]) {
  assert.throws(() => scope.correlation(x, y), /two numeric vectors/);
}
for (const [x, y] of [[[1, 1], [1, 2]], [[1, 2], [0, 0]], [[0, 0], [1, 2]]]) {
  assert.throws(() => scope.correlation(x, y), /non-constant/);
}
const evaluate = context.window.GraphSemantics.evaluateValueExpression;
const validate = context.window.GraphSemantics.validateExpressionSyntax;
assert.equal(evaluate("3 |> _ + 1").value, 4);
assert.equal(evaluate("3 |> _ + 1 |> _ * 2").value, 8);
assert.equal(evaluate("1 || 0 |> _ + 1").value, 2);
assert.equal(evaluate("[1,2,3] |> _[0]").value, 1);
assert.equal(evaluate("[1,2,3] |> _[0] + _[2]").value, 4);
assert.equal(evaluate("[1,2,3] |> sum(_)").value, 6);
assert.deepEqual(evaluate("[1,2,3] |> _ * 2").value, [2, 4, 6]);
assert.deepEqual(evaluate("[-2,1,3] |> if(_ > 0, _, 0)").value, [0, 1, 3]);
assert.equal(evaluate("3 |> _ + (5 |> _ * 2)").value, 13);
assert.equal(evaluate("rand() |> _ - _", {}, { random: () => 0.25 }).value, 0);
assert.deepEqual(evaluate("[1,2,3] |> map($value * 2, _)").value, [2, 4, 6]);
assert.equal(evaluate("if(1, 4 |> _ + 1, missingValue)").value, 5);
assert.equal(evaluate("_ + 1").ok, false);
assert.equal(validate("3 |> _ + 1").ok, true);
assert.equal(validate("_ + 1").ok, false);
assert.equal(evaluate("3 |>").ok, false);
assert.equal(evaluate("3 |> 4").ok, false);
assert.equal(evaluate("3 |> (5 |> _)").ok, false);
near(evaluate("median([1,4])").value, 2.5);
assert.equal(evaluate("mode([4,2,4,2])").value, 2);
near(evaluate("correlation([1,2,3],[1,3,2])").value, 0.5);
assert.deepEqual(evaluate("median([[1,8,3],[7,8,1]],0)").value, [4, 8, 2]);
assert.deepEqual(evaluate("mode([[1,8,3],[7,8,1]],1)").value, [1, 1]);
for (const expr of ["median([])", "mode([[1],[2,3]])", "correlation([1,1],[1,2])", "correlation([1],[1,2])"]) {
  assert.equal(evaluate(expr).ok, false);
}
for (const name of ["median", "mode", "correlation"]) {
  assert.equal(context.window.GraphFunctions.expressionDocs.functions[name].descriptionKey, `expr.help.${name}`);
}

assert.equal(scope.pos(-3), 0);
assert.equal(scope.pos(0), 0);
assert.equal(scope.pos(2.5), 2.5);
assert.deepEqual(scope.pos([-2, 0, 4]), [0, 0, 4]);
assert.deepEqual(scope.pos([[-1, 2], [0, -3]]), [[0, 2], [0, 0]]);
assert.equal(scope.argmin([3, -2, -2, 5]), 1);
assert.equal(scope.argmax([3, 8, 8, 5]), 1);
assert.deepEqual(scope.argmin([[3, -2, 4], [-2, 5, 0]]), [0, 1]);
assert.deepEqual(scope.argmax([[3, 9, 4], [9, 5, 0]]), [0, 1]);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("argmax([1,7,4])").value, 1);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("argmin([[3,2],[1,1]])").value, [1, 0]);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("argmin([])").ok, false);
assert.deepEqual(evaluate("transpose([1,2,3])").value, [[1], [2], [3]]);
assert.deepEqual(evaluate("transpose([[1,2,3],[4,5,6]])").value, [[1, 4], [2, 5], [3, 6]]);
assert.equal(evaluate("transpose([[1],[2,3]])").ok, false);
assert.deepEqual(scope.frequency([3, 1, 3, 2]), [[1, 1], [2, 1], [3, 2]]);
assert.deepEqual(scope.frequency([1, 2, 2, 3], 2), [[1.5, 1], [2.5, 3]]);
assert.deepEqual(scope.frequency([0, 10, 10, 20], [0, 10, 20], "categories"), [[0, 1], [10, 2], [20, 1]]);
assert.deepEqual(scope.frequency([0.2, 0.8, 1, 1.1, 2], [0, 1, 2], "edges"), [[0.5, 2], [1.5, 3]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("frequency([1,2,2,3], 2)").value, [[1.5, 1], [2.5, 3]]);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("frequency([[1,2]], 2)").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("frequency([1,2], [0,1])").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("frequency([1,2], [0,2,1], 'edges')").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("if(1, 4, missingValue)").value, 4);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("if(0, missingValue, 1, 5, missingValue)").value, 5);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("if(0, 1, 0, 2, 3)").value, 3);
assert.deepEqual(scope.__if([0, 1, 0], 1, [1, 0, 0], 2, 3), [2, 1, 3]);
assert.deepEqual(
  context.window.GraphSemantics.evaluateValueExpression("if(x < 0, -1, x == 0, 0, 1)", { x: [-2, 0, 3] }).value,
  [-1, 0, 1],
);
assert.deepEqual(
  context.window.GraphSemantics.evaluateValueExpression("if([1,0,0], [10,missingValue,missingValue], [0,1,0], [missingValue,20,missingValue], [missingValue,missingValue,30])").value,
  [10, 20, 30],
);
assert.deepEqual(
  context.window.GraphSemantics.evaluateValueExpression("if([[1,0],[0,1]], [[1,missingValue],[missingValue,4]], [[missingValue,2],[3,missingValue]])").value,
  [[1, 2], [3, 4]],
);
assert.deepEqual(
  context.window.GraphSemantics.evaluateValueExpression("if(mask, left, right)", {
    mask: [[1, 0], [0, 1]],
    left: [[10, 11], [12, 13]],
    right: [[20, 21], [22, 23]],
  }).value,
  [[10, 21], [22, 13]],
);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("if(1, 2)").ok, false);
assert.ok(Math.abs(scope.bernoulli([0.3], 1, 0) - 0.3) < 1e-12);
assert.ok(Math.abs(scope.bernoulli([0.3], 0, 1) - 0.7) < 1e-12);
assert.ok(Math.abs(scope.binomial([4, 0.5], 2, 0) - 0.375) < 1e-12);
assert.ok(Math.abs(scope.binomial([4, 0.5], 2, 1) - 0.6875) < 1e-12);
assert.equal(scope.binomial([4, 0.5], 0.7, 2), 3);
assert.ok(Math.abs(scope.poisson([2], 3, 0) - 0.18044704431548356) < 1e-12);
assert.ok(Math.abs(scope.poisson([2], 3, 1) - 0.8571234604985472) < 1e-12);
assert.equal(scope.poisson([2], 0.5, 2), 2);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("poisson([2], 3, 0)").ok, true);
assert.equal(scope.piecewise([0, 2, 5], [0, 10, 4], 1), 5);
assert.deepEqual(scope.piecewise([0, 2, 5], [0, 10, 4], [-1, 2, 3.5, 8]), [0, 10, 7, 4]);
assert.ok(Math.abs(scope.spline([0, 1, 2], [0, 1, 0], 0.5) - 0.6875) < 1e-12);
assert.deepEqual(scope.spline([0, 1, 2], [0, 1, 0], [-1, 2.5]), [0, 0]);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("piecewise([0,2], [1,5], 1)").value, 3);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("pos([-2, 0, 4])").value, [0, 0, 4]);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("log(exp(1))").value, 1);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("log(8, 2)").value, 3);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("log([1,10,100], 10)").value, [0, 1, 2]);
const logarithmsWithVectorBases = context.window.GraphSemantics.evaluateValueExpression("log([4,27], [2,3])").value;
near(logarithmsWithVectorBases[0], 2);
near(logarithmsWithVectorBases[1], 3);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("log2(8)").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("log10(100)").ok, false);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("range(1, 6)").value, [1, 2, 3, 4, 5]);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("size(range(1, 6))").value, 5);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("size([])").value, 0);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("if(size([])==0, 0, 99)").value, 0);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("array(2, 2, $0+$1)").value, [[0, 1], [1, 2]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("array(5, $0-2)").value, [-2, -1, 0, 1, 2]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("array(2, 3, [$0, $1])").value, [
  [[0, 0], [0, 1], [0, 2]],
  [[1, 0], [1, 1], [1, 2]],
]);
const namedMatrix = context.window.GraphSemantics.evaluateValueExpression('array(["quantità","prezzo"], 2, 2, $0+$1)');
assert.equal(namedMatrix.ok, true);
assert.deepEqual(namedMatrix.value, [[0, 1], [1, 2]]);
assert.deepEqual(context.window.GraphFunctions.helpers.getNamedColumnNames(namedMatrix.value), ["quantità", "prezzo"]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression('array(["quantità","prezzo"], 2, 2, $0+$1)["quantità"]').value, [0, 1]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression('col(array(["quantità","prezzo"], 2, 2, $0+$1), "prezzo")').value, [1, 2]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("row([[1,2],[3,4]], 1)").value, [3, 4]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("setRow([[1,2],[3,4]], 1, [8,9])").value, [[1, 2], [8, 9]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("setRow([[1,2],[3,4]], 0, 7)").value, [[7, 7], [3, 4]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("setCol([[1,2],[3,4]], 1, [8,9])").value, [[1, 8], [3, 9]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("setCol([[1,2],[3,4]], 0, 7)").value, [[7, 2], [7, 4]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("appendRow([[1,2],[3,4]], [5,6])").value, [[1, 2], [3, 4], [5, 6]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("appendRow([[1,2],[3,4]], 7)").value, [[1, 2], [3, 4], [7, 7]]);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("nrows([[1,2],[3,4]])").value, 2);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("ncols([[1,2],[3,4]])").value, 2);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("removeRow([[1,2],[3,4]], 0)").value, [[3, 4]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression('setCol(array(["quantità","prezzo"], 2, 2, 0), "prezzo", 9)["prezzo"]').value, [9, 9]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression('((array(["quantità","prezzo"], 2, 2, $0+$1) + 1)["prezzo"])').value, [2, 3]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression('filter($0 == 0, array(["quantità","prezzo"], 2, 2, $0+$1), "rows")["quantità"]').value, [0]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression('array(["quantità"], 0, 1, 0)["quantità"]').value, []);
const namedRows = context.window.GraphSemantics.evaluateValueExpression('append(array(["quantità","prezzo"], 1, 2, $1), [3,4])["prezzo"]');
assert.deepEqual(namedRows.value, [1, 4]);
assert.equal(context.window.GraphSemantics.evaluateValueExpression('append(array(["quantità","prezzo"], 2, 2, 0), [1,2], 1)').ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression('resize(array(["quantità","prezzo"], 2, 2, 0), 2, 3)').ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression('removeAt(array(["quantità","prezzo"], 2, 2, 0), 0, 1)').ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression('filter($0 == 0, array(["quantità","prezzo"], 2, 2, 0), "cols")').ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("array(range(-2, 3), $0)").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("array([2], $0)").ok, false);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("[1,2,3,4][[0,2]]").value, [1, 3]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("[1,2,3,4][[-1,0,-1]]").value, [4, 1, 4]);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("[[1,2,3],[4,5,6],[7,8,9]][[0,2]]").value, 3);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("[[1,2,3],[4,5,6],[7,8,9]][[0,2], :]").value, [[1, 2, 3], [7, 8, 9]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("[[1,2,3],[4,5,6],[7,8,9]][:, [0,2]]").value, [[1, 3], [4, 6], [7, 9]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("[[1,2,3],[4,5,6],[7,8,9]][[[0,1],[2,0]]]").value, [2, 7]);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("[1,2][[0,3]]").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("array([[1,2]], $0)").ok, false);
assert.equal(context.window.GraphSemantics.validateExpressionSyntax("array(3, $0)").ok, true);
assert.equal(context.window.GraphSemantics.validateExpressionSyntax("$i0").ok, false);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("append(1, [2,3])").value, [1, 2, 3]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("append(1, [])").value, [1]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("append([1], 2, [3,4])").value, [1, 2, 3, 4]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("append([[1,2]], [3,4], [5,6])").value, [[1, 2], [3, 4], [5, 6]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("append([[1,2],[3,4]], [[5,6],[7,8]])").value, [[1, 2], [3, 4], [5, 6], [7, 8]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("append([[1,2],[3,4]], [[5,6],[7,8]], 1)").value, [[1, 2, 5, 6], [3, 4, 7, 8]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("append([[1,2],[3,4]], [5,6], 0)").value, [[1, 2], [3, 4], [5, 6]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("append([[1,2],[3,4]], [5,6], 1)").value, [[1, 2, 5], [3, 4, 6]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("append([[1,2],[3,4]], [5,6], [7,8], 1)").value, [[1, 2, 5, 7], [3, 4, 6, 8]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("append([5,6], [[1,2],[3,4]], 0)").value, [[5, 6], [1, 2], [3, 4]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("append([5,6], [[1,2],[3,4]], 1)").value, [[5, 1, 2], [6, 3, 4]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("append([5,6], [[1,2],[3,4]])").value, [[5, 6], [1, 2], [3, 4]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("append([5,6], [[1,2],[3,4]], [7,8], 1)").value, [[5, 1, 2, 7], [6, 3, 4, 8]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("append([1,2], [3,4], 1)").value, [1, 2, 3, 4, 1]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("remove([1,2,3,4], 2)").value, [1, 2]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("remove(2, [1,2,3,4])").value, [3, 4]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("remove([1,2], 0)").value, [1, 2]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("remove([1,2], 3)").value, []);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("remove([[1,2],[3,4],[5,6]], 1)").value, [[1, 2], [3, 4]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("remove(2, [[1,2],[3,4],[5,6]])").value, [[5, 6]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("resize([1,2], 4)").value, [1, 2, 0, 0]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("resize([1,2,3], 2)").value, [1, 2]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("resize([[1,2],[3,4]], 3, 4)").value, [[1, 2, 0, 0], [3, 4, 0, 0], [0, 0, 0, 0]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("resize([[1,2],[3,4]], 1, 3)").value, [[1, 2, 0]]);
assert.deepEqual(context.window.GraphSemantics.evaluateValueExpression("resize([], 2, 3)").value, [[0, 0, 0], [0, 0, 0]]);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("resize([1,2], -1)").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("resize(agents([\"X\"], 1), 2, 1)").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("append([[1,2],[3,4]], [5], 1)").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("append([[1,2]], [[3,4,5]])").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("append([[1,2]], [[3,4],[5,6]], 1)").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("append([[1,2],[3,4]], [5,6], 2)").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("append([1])").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("append(1, [[2,3]])").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("remove([1], -1)").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("remove([1], 1.2)").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("remove([1])").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("remove(1, 2)").ok, false);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("-2^2").value, -4);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("(-2)^2").value, 4);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("2^-2").value, 0.25);
assert.equal(context.window.GraphSemantics.evaluateValueExpression("2^3^2").value, 512);
assert.equal(
  context.window.GraphSemantics.evaluateValueExpression("exp(-(2-5)^2/(2*3^2))").value,
  Math.exp(-0.5),
);
assert.equal(context.window.GraphSemantics.isFunctionName("pos"), true);
assert.equal(context.window.GraphSemantics.isFunctionName("remove"), true);
console.log("graph-functions.test.js: ok");
