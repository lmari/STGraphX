"use strict";
// Optional integration test: requires Firefox, a local socket and process access.
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const root = path.resolve(__dirname, "..");

async function exerciseEditor() {
  const wait = () => new Promise((resolve) => setTimeout(resolve, 200));
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  try {
    await wait(); await wait();
    check(!window.__stgraphxBootError, window.__stgraphxBootError);
    for (const language of ["it", "en"]) {
      currentLang = language;
      const message = "kmeans k must be an integer between 1 and the number of observations";
      check(localizeExpressionErrorMessage(message) === t("expr.error.kmeansK"), "Untranslated k-means error");
      [
        "append expects at least 2 arguments",
        "append requires at least 2 arguments",
        "append richiede at least 2 argomenti",
      ].forEach((appendMessage) => {
        check(localizeExpressionErrorMessage(appendMessage) === t("expr.error.appendMinArguments"), "Untranslated append arity error");
      });
      check(t("expr.help.kMeansFit").includes("kmeans"), "Missing k-means help");
    }
    const example = await (await fetch("/examples/kmeans.json")).json();
    importGraphData(example);
    render();
    await executeNodeExpressions();
    await wait();
    const value = (name) => graph.nodes.find((node) => node.name === name).computedValue;
    check(graph.nodes.every((node) => !node.computedError), "The example has runtime errors");
    check(Math.abs(value("inertia") - 16) < 1e-10, "Incorrect example inertia");
    check(new Set(value("labels")).size === 3, "Expected three clusters");
    check(GraphFunctions.helpers.isEstimator(value("estimator")), "Estimator identity lost in the editor");
    check(Object.isFrozen(value("estimator").learned.centers[0]), "Estimator is not immutable");
    check(document.querySelector("canvas.xy-chart-canvas")?.width > 0, "Missing scatter chart");
    const source = STGraphXMathSource.createCodec(semantics).serialize(exportGraphData());
    importGraphData(STGraphXMathSource.createCodec(semantics).parse(source));
    await executeNodeExpressions();
    check(Math.abs(value("inertia") - 16) < 1e-10, "Source round trip lost the estimator");
    await fetch("/__result", {method:"POST",body:JSON.stringify({ok:true})});
  } catch(error) {
    await fetch("/__result", {method:"POST",body:JSON.stringify({ok:false,error:error.message,stack:error.stack})});
  }
}

async function main() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "stgraphx-kmeans-browser-"));
  let browser, timer, resolveResult, rejectResult;
  const result = new Promise((resolve, reject) => { resolveResult = resolve; rejectResult = reject; });
  const server = http.createServer(async (req, res) => {
    try {
      if (req.url === "/__result") {
        let body = "";
        for await (const chunk of req) body += chunk;
        res.end("ok"); resolveResult(JSON.parse(body)); return;
      }
      const url = new URL(req.url, "http://localhost");
      const relative = url.pathname === "/__test" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\//, "");
      const filename = path.resolve(root, relative);
      if (!filename.startsWith(`${root}${path.sep}`)) { res.writeHead(403).end(); return; }
      let data = await fs.readFile(filename);
      const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm" };
      res.setHeader("Content-Type", types[path.extname(filename)] || "application/octet-stream");
      if (url.pathname === "/__test") data = data.toString().replace("</body>", `<script>(${exerciseEditor.toString()})();</script></body>`);
      res.end(data);
    } catch { res.writeHead(404).end(); }
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const url = `http://127.0.0.1:${server.address().port}/__test`;
    browser = spawn(process.env.STGRAPHX_FIREFOX || "firefox", ["--headless", "--no-remote", "--profile", profile, url], { stdio: "ignore" });
    browser.once("error", rejectResult);
    browser.once("exit", (code) => rejectResult(new Error(`Firefox exited before test completion (${code})`)));
    timer = setTimeout(() => rejectResult(new Error("Browser test timed out")), 30000);
    const response = await result;
    assert.equal(response.ok, true, `${response.error || ""}\n${response.stack || ""}`);
    console.log("kmeans-browser.test.js: ok");
  } finally {
    clearTimeout(timer);
    if (browser?.pid && browser.exitCode === null) {
      const exited = new Promise((resolve) => browser.once("exit", resolve));
      browser.kill("SIGTERM");
      await exited;
    }
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(profile, { recursive: true, force: true });
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
