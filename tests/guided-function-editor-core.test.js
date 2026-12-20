"use strict";

const assert = require("assert");
const core = require("../guided-function-editor-core.js");

const nested = "1 + sin(cos(time))";
const nestedCall = core.findCallAtCursor(nested, "sin", nested.indexOf("time"));
assert.deepEqual(nestedCall, { start: 4, end: nested.length, argument: "cos(time)" });
assert.equal(core.findCallAtCursor("asin(time)", "sin", 3), null);
assert.deepEqual(core.findBareFunctionNameAtCursor("sin + x", "sin", 3), { start: 0, end: 3 });
assert.deepEqual(core.findEmptyOpenCallAtCursor("pow(   ", "pow", 7), { start: 0, end: 7 });
const nestedSin = "sin(sin(time))";
assert.deepEqual(
  core.findCallAtCursor(nestedSin, "sin", nestedSin.indexOf("time")),
  { start: 4, end: 13, argument: "time" },
);
const nestedCalls = "pow(2, log(3, 4))";
assert.deepEqual(
  core.findCallAtCursor(nestedCalls, "pow", nestedCalls.indexOf("2")),
  { start: 0, end: nestedCalls.length, argument: "2, log(3, 4)" },
);
assert.deepEqual(
  core.findCallAtCursor(nestedCalls, "log", nestedCalls.indexOf("3")),
  { start: 7, end: 16, argument: "3, 4" },
);

const replaced = core.applySingleArgumentCall("sin(time)", "sin", "dt", 5, 5);
assert.equal(replaced.expression, "sin(dt)");
assert.equal(replaced.replaced, true);
assert.equal(replaced.selectionStart, 6);

const inserted = core.applySingleArgumentCall("a + b", "sin", "time", 1, 4);
assert.equal(inserted.expression, "asin(time)b");
assert.equal(inserted.replaced, false);
assert.equal(inserted.selectionStart, 9);

const completedBareName = core.applySingleArgumentCall("sin", "sin", "123", 3, 3);
assert.equal(completedBareName.expression, "sin(123)");
assert.equal(completedBareName.replaced, true);

const completedOpenCall = core.applyFunctionCall("pow(", "pow", ["2", "3"], 4, 4);
assert.equal(completedOpenCall.expression, "pow(2, 3)");
assert.equal(completedOpenCall.replaced, true);

assert.deepEqual(
  core.splitTopLevelArguments('x, max(2, 3), [4, 5], "a,b"'),
  ["x", "max(2, 3)", "[4, 5]", '"a,b"'],
);
assert.equal(
  core.applyFunctionCall("log", "log", ["x", ""], 3, 3).expression,
  "log(x)",
);
assert.equal(
  core.applyFunctionCall("max", "max", ["a", "b", "c"], 3, 3).expression,
  "max(a, b, c)",
);
assert.equal(
  core.applyFunctionCall("if", "if", ["x > 0", "x", "-x"], 2, 2).expression,
  "if(x > 0, x, -x)",
);

console.log("guided-function-editor-core.test.js: ok");
