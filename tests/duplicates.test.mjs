import assert from "node:assert/strict";
import test from "node:test";
import { validateCsv } from "../dist/index.js";

const config = {
  schema: [{ name: "id", type: "string" }, { name: "qty", type: "integer" }],
  uniqueBy: [["id"]],
};

test("A07 all duplicate members rejected, including one with another invalid cell", async () => {
  const report = await validateCsv("id,qty\nx,1\nx,invalid\ny,3\n", config);
  assert.equal(report.status, "invalid");
  assert.equal(report.summary.accepted, 1);
  assert.deepEqual(report.duplicates, [{ fields: ["id"], rows: [2, 3] }]);
  assert.deepEqual(report.rows.map((row) => row.status), ["rejected", "rejected", "accepted"]);
  assert.equal(report.rows.filter((row) => row.issues.some((issue) => issue.code === "DUPLICATE_KEY")).length, 2);
});

test("A07 composite tuple keys avoid concatenation collisions", async () => {
  const report = await validateCsv('a,b\n"x|y",z\nx,"y|z"\n"x|y",z\n', {
    schema: [{ name: "a", type: "string" }, { name: "b", type: "string" }],
    uniqueBy: [["a", "b"]],
  });
  assert.equal(report.summary.accepted, 1);
  assert.deepEqual(report.duplicates[0].rows, [2, 4]);
});

test("A07 key normalization is explicit and does not mutate returned values", async () => {
  const data = "id,qty\n X ,1\nx,2\n";
  const exact = await validateCsv(data, config);
  assert.equal(exact.status, "valid");
  const normalized = await validateCsv(data, { ...config, duplicateNormalization: { trim: true, lowercase: true } });
  assert.equal(normalized.summary.rejected, 2);
  assert.equal(normalized.rows[0].values.id, " X ");
  assert.equal(normalized.rows[1].values.id, "x");
});

test("A07 null optional or invalid key components do not create a duplicate group", async () => {
  const report = await validateCsv("id,qty\n,1\n,2\n", { ...config, schema: [{ name: "id", type: "string", required: false }, config.schema[1]] });
  assert.equal(report.status, "valid");
  assert.deepEqual(report.duplicates, []);
  const invalid = await validateCsv("id\nbad\nbad\n", { schema: [{ name: "id", type: "integer" }], uniqueBy: [["id"]] });
  assert.deepEqual(invalid.duplicates, []);
  assert.equal(invalid.summary.rejected, 2);
});

test("A07 exact decimal canonical values share a key without IEEE rounding", async () => {
  const report = await validateCsv("amount\n9007199254740993.00\n9007199254740993\n9007199254740994\n", {
    schema: [{ name: "amount", type: "decimal" }], numberFormat: { decimalSeparator: "." }, uniqueBy: [["amount"]],
  });
  assert.deepEqual(report.duplicates[0].rows, [2, 3]);
  assert.equal(report.rows[2].status, "accepted");
});

test("A07 multiple key constraints keep distinct complete groups", async () => {
  const report = await validateCsv("id,qty\nx,1\nx,2\ny,2\n", { ...config, uniqueBy: [["id"], ["qty"]] });
  assert.equal(report.summary.rejected, 3);
  assert.deepEqual(report.duplicates, [{ fields: ["id"], rows: [2, 3] }, { fields: ["qty"], rows: [3, 4] }]);
});

test("A07 duplicate issues respect issue budget without partial success", async () => {
  const report = await validateCsv("id,qty\nx,1\nx,2\n", { ...config, limits: { maxIssues: 1 } });
  assert.equal(report.complete, false);
  assert.equal(report.summary.accepted, 0);
  assert.equal(report.issues[0].code, "ISSUE_LIMIT");
});
