import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validateCsv, reportToJson } from "../dist/index.js";

const config = JSON.parse(await readFile(new URL("./config.json", import.meta.url), "utf8"));
const valid = await validateCsv(await readFile(new URL("./valid.csv", import.meta.url)), config);
assert.equal(valid.status, "valid");
assert.equal(valid.complete, true);
assert.deepEqual(valid.rows[0].values, { id: "0007", amount: "1234.56", day: "2026-02-01" });
const invalid = await validateCsv(await readFile(new URL("./invalid.csv", import.meta.url)), config);
assert.equal(invalid.status, "invalid");
assert.deepEqual(invalid.duplicates[0].rows, [2, 3]);
assert.equal(invalid.summary.accepted, 1);
assert.equal(invalid.summary.rejected, 2);
console.log(reportToJson(invalid));
console.log("Synthetic demo: exact numeric/date values and complete duplicate rejection passed.");
