"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(path.join(__dirname, "..", "widgets.js"), "utf8");
const context = vm.createContext({});

function runFunctionBlock(firstName, nextName) {
  const start = source.indexOf(`function ${firstName}(`);
  const end = source.indexOf(`function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${firstName} must exist`);
  assert.notEqual(end, -1, `${nextName} must exist`);
  vm.runInContext(source.slice(start, end), context);
}

context.sanitizeWidgetPresentationOptions = (widget) => {
  widget.fontSize = widget.fontSize || 13;
};
runFunctionBlock("sanitizeTableWidgetOptions", "sanitizeMatrixWidgetOptions");

const expansionStart = source.indexOf("function cloneTableHistoryValue(");
const expansionEnd = source.indexOf("function renderExpandedTableWidgetBody(", expansionStart);
assert.notEqual(expansionStart, -1, "table expansion helpers must exist");
assert.notEqual(expansionEnd, -1, "expanded renderer must exist");
context.widgetDisplayedTableColumns = (widget) => widget.columns;
vm.runInContext(`${source.slice(expansionStart, expansionEnd)}\nglobalThis.tableExpansionTestApi = { expandedTableHistory, expandedTableDictionary };`, context);

const simultaneous = {
  showHistory: true,
  expandNonScalarValues: true,
  columns: ["values"],
  tableColumnFormats: {},
};
context.sanitizeTableWidgetOptions(simultaneous);
assert.equal(simultaneous.showHistory, true);
assert.equal(simultaneous.expandNonScalarValues, true);

const widget = {
  columns: ["vector", "submodel"],
  rows: [
    {
      timeValue: 0,
      values: {
        vector: { value: [1, 2] },
        submodel: { value: { infected: 3, recovered: 4 } },
      },
    },
    {
      timeValue: 1,
      values: {
        vector: { value: [5, 6, 7] },
        submodel: { value: { infected: 8, recovered: 9 } },
      },
    },
  ],
};
const history = context.tableExpansionTestApi.expandedTableHistory(widget, new Map());
assert.deepEqual(
  history.columns.map((column) => column.label),
  ["vector[0]", "vector[1]", "submodel.infected", "submodel.recovered", "vector[2]"],
);
assert.equal(history.rows[0].cells.get("vector\u0000[0]").value, 1);
assert.equal(history.rows[1].cells.get("submodel\u0000infected").value, 8);

const dictionary = context.tableExpansionTestApi.expandedTableDictionary(
  { columns: ["submodel"] },
  new Map([["submodel", { computedValue: { susceptible: 10, infected: 2 } }]]),
);
assert.deepEqual(
  dictionary.entries.map((entry) => entry.path[0].value),
  ["susceptible", "infected"],
);

console.log("table-widget-expansion.test.js: ok");
