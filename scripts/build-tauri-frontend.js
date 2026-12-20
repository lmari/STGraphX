/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 * Copyright (c) 2026 Luca Mari
 */

const fs = require("fs/promises");
const path = require("path");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "dist", "tauri");
const files = [
  "index.html",
  "styles.css",
  "app.js",
  "guided-function-editor-core.js",
  "math-source-core.js",
  "math-source-ui.js",
  "widgets.js",
  "matrix-surface-interaction.js",
  "xy-chart-tooltip.js",
  "semantic.js",
  "graph-functions.js",
  "i18n-inline.js",
  "markdown-rendering.js",
  "local-functions-core.js",
  "help-content.js",
  "unit-analysis-core.js",
  "model-analysis-core.js",
  "model-analysis-ui.js",
  "feedback-loop-core.js",
  "watch-debugger-core.js",
  "watch-debugger-ui.js",
  "scene2d-core.js",
  "read-data-core.js",
  "runtime-shared.js",
  "runtime-core.js",
  "sensitivity-analysis-core.js",
  "runtime-loader.js",
  "runtime-session.js",
  "runtime-controller.js",
  "rust-engine-adapter.js",
  "menu-ui.js",
  "selection-state.js",
  "workspace-tabs-ui.js",
  "workspace-tabs-core.js",
  "workspace-runtime-state.js",
  "value-formatting.js",
  "icon.svg",
  "icon.png",
  "icon.ico",
  "README.md",
  "README-ARCHITECTURE.md",
  "README-MATH-SOURCE.md",
  "README-CONVERSION.md",
  "README-PLAYER.md",
  "README-USAGE.md",
  "QUICK-START.md",
  "QUICK-START-USERS.md",
  "QUICK-START-DEVELOPERS.md",
];
const directories = ["examples", "help", "platform", "vendor", "docs", "rust-engine-wasm"];

async function copyFile(relativePath) {
  const source = path.join(root, relativePath);
  const target = path.join(output, relativePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.copyFile(source, target);
}

async function main() {
  await fs.rm(output, { recursive: true, force: true });
  await fs.mkdir(output, { recursive: true });
  await Promise.all(files.map(copyFile));
  await Promise.all(directories.map((directory) => fs.cp(path.join(root, directory), path.join(output, directory), { recursive: true })));
  process.stdout.write(`Prepared Tauri frontend: ${path.relative(root, output)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
