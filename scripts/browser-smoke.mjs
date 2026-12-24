import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const bundle = await readFile("dist/browser.js");
const server = createServer((request, response) => {
  if (request.url === "/browser.js") {
    response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
    response.end(bundle);
  } else if (request.url === "/") {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end('<!doctype html><meta charset="utf-8"><title>Import Preflight API smoke</title><script type="module">import * as api from "/browser.js"; window.importPreflight = api;</script>');
  } else {
    response.writeHead(404);
    response.end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
let browser;
try {
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const origin = "http://127.0.0.1:" + address.port;
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  await context.route("**/*", (route) => route.request().url().startsWith(origin + "/") ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(origin);
  await page.waitForFunction(() => typeof window.importPreflight?.validateCsv === "function");
  const actual = await page.evaluate(async () => {
    const api = window.importPreflight;
    const config = {
      schema: [{ name: "id", type: "string" }, { name: "amount", type: "decimal" }, { name: "day", type: "date" }],
      delimiter: ";", numberFormat: { decimalSeparator: ",", groupSeparator: "." }, dateFormat: "dmy", uniqueBy: [["id"]],
    };
    const report = await api.validateCsv("id;amount;day\r\n001;1.234,5600;01/02/2026\r\n002;0,01;29/02/2024\r\n", config);
    const duplicates = await api.validateCsv("id;amount;day\n001;1,00;01/02/2026\n001;bad;01/02/2026\n", config);
    const controller = new AbortController();
    controller.abort();
    const aborted = await api.validateCsv("id\nx", { schema: [{ name: "id", type: "string" }] }, { signal: controller.signal });
    const bytes = await api.validateCsv(new Uint8Array([0xC0, 0xAF]), { schema: [{ name: "id", type: "string" }] });
    const mid = new AbortController();
    const pending = api.validateCsv("id\n" + Array.from({ length: 800 }, () => "x").join("\n"), { schema: [{ name: "id", type: "string" }] }, { signal: mid.signal });
    setTimeout(() => mid.abort(), 0);
    const midAborted = await pending;
    return {
      report, duplicates, aborted, bytes, midAborted,
      defaultJson: api.reportToJson(report),
      nodeGlobalAbsent: typeof window.Buffer === "undefined" && typeof window.process === "undefined",
    };
  });
  assert.equal(actual.report.status, "valid");
  assert.deepEqual(actual.report.rows[0].values, { id: "001", amount: "1234.56", day: "2026-02-01" });
  assert.equal(actual.duplicates.summary.rejected, 2);
  assert.deepEqual(actual.duplicates.duplicates[0].rows, [2, 3]);
  assert.equal(actual.aborted.status, "aborted");
  assert.equal(actual.bytes.issues[0].code, "INVALID_UTF8");
  assert.equal(actual.midAborted.status, "aborted");
  assert.equal(actual.midAborted.summary.accepted, 0);
  assert.equal(actual.nodeGlobalAbsent, true);
  assert.ok(!actual.defaultJson.includes("1234.56"));
  const receipt = {
    result: "PASS", assertions: 10, scenarios: 6, skipped: 0,
    browser: await browser.version(), node: process.version,
    bundle_sha256: createHash("sha256").update(bundle).digest("hex"),
    completed_at_utc: new Date().toISOString(),
    scope: "Bundled API only; not mobile/device or visual UI certification.",
  };
  await mkdir(".tmp/browser-smoke", { recursive: true });
  await writeFile(".tmp/browser-smoke/receipt.json", JSON.stringify(receipt, null, 2) + "\n");
  console.log(JSON.stringify(receipt));
  await context.close();
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
