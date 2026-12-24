import assert from "node:assert/strict";
import os from "node:os";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { validateCsv, reportToJson, issuesToCsv } from "../dist/index.js";

const config = {
  schema: [{ name: "id", type: "string" }, { name: "amount", type: "decimal" }, { name: "day", type: "date" }],
  delimiter: ";", numberFormat: { decimalSeparator: ",", groupSeparator: "." }, dateFormat: "dmy", uniqueBy: [["id"]],
};
const measurements = [];
for (const [name, count, repeated] of [["unique-10000", 10_000, false], ["duplicate-400", 400, true]]) {
  const csv = ["id;amount;day", ...Array.from({ length: count }, (_, index) => [repeated ? "same" : String(index).padStart(7, "0"), "1.234,5600", "01/02/2026"].join(";"))].join("\n");
  const before = process.memoryUsage();
  const start = performance.now();
  const report = await validateCsv(csv, config);
  const validationMs = performance.now() - start;
  assert.equal(report.complete, true);
  assert.equal(report.summary.rows, count);
  assert.equal(report.summary.accepted, repeated ? 0 : count);
  assert.equal(report.summary.rejected, repeated ? count : 0);
  const exportStart = performance.now();
  const json = reportToJson(report);
  const issueCsv = issuesToCsv(report);
  const after = process.memoryUsage();
  measurements.push({
    name, rows: count, input_bytes: Buffer.byteLength(csv),
    validation_ms: validationMs, export_ms: performance.now() - exportStart,
    json_bytes: Buffer.byteLength(json), issue_csv_bytes: Buffer.byteLength(issueCsv),
    rss_before_bytes: before.rss, rss_after_bytes: after.rss,
    heap_used_before_bytes: before.heapUsed, heap_used_after_bytes: after.heapUsed,
  });
}
const receipt = {
  result: "PASS", node: process.version, platform: process.platform, architecture: process.arch,
  cpu: os.cpus()[0]?.model ?? "unknown", logical_cpus: os.cpus().length,
  source_bundle_sha256: createHash("sha256").update(await readFile("dist/index.js")).digest("hex"),
  completed_at_utc: new Date().toISOString(), measurements,
  scope: "One synthetic run per case on this machine; elapsed measurements and RSS snapshots are not a throughput guarantee or peak-memory measurement.",
};
await mkdir(".tmp/benchmark", { recursive: true });
await writeFile(".tmp/benchmark/receipt.json", JSON.stringify(receipt, null, 2) + "\n");
console.log(JSON.stringify(receipt));
