import assert from "node:assert/strict";
import test from "node:test";
import { ImportConfigError, issuesToCsv, reportToJson, validateCsv } from "../dist/index.js";

test("A01 physical source positions count LF, CRLF and CR once", async () => {
  for (const newline of ["\n", "\r\n", "\r"]) {
    const data = "id,note" + newline + 'x,"first' + newline + 'second"' + newline + "y,end";
    const report = await validateCsv(data, { schema: [{ name: "id", type: "string" }, { name: "note", type: "string" }] });
    assert.equal(report.status, "valid");
    assert.deepEqual(report.rows.map((row) => row.source), [{ row: 2, line: 2, lineEnd: 3 }, { row: 3, line: 4, lineEnd: 4 }]);
  }
});

test("A08 record budget uses decoded UTF16 units including quotes, excluding record separator", async () => {
  const config = { schema: [{ name: "id", type: "string" }], limits: { maxRecordChars: 5 } };
  const allowed = await validateCsv('id\n"şşş"\n', config);
  assert.equal(allowed.status, "valid");
  const tooLong = await validateCsv('id\n"şşşş"\n', config);
  assert.equal(tooLong.issues[0].code, "RECORD_LIMIT");
  assert.equal(tooLong.summary.accepted, 0);
});

test("A08 bytes count UTF8 bytes and field length has an exact boundary", async () => {
  const config = { schema: [{ name: "id", type: "string" }] };
  const data = "id\nşş";
  assert.equal((await validateCsv(data, { ...config, limits: { maxBytes: 7 } })).status, "valid");
  assert.equal((await validateCsv(data, { ...config, limits: { maxBytes: 6 } })).issues[0].code, "BYTE_LIMIT");
  assert.equal((await validateCsv("id\nabc", { ...config, limits: { maxFieldChars: 3 } })).status, "valid");
  assert.equal((await validateCsv("id\nabcd", { ...config, limits: { maxFieldChars: 3 } })).issues[0].code, "FIELD_LIMIT");
});

test("A05 non-default supported metadata bounds and invalid key config", async () => {
  const base = { schema: [{ name: "id", type: "string" }] };
  for (const config of [
    { ...base, uniqueBy: [["missing"]] }, { ...base, uniqueBy: [["id"], ["id"]] },
    { ...base, uniqueBy: [["id", "id"]] }, { ...base, duplicateNormalization: { locale: "tr" } },
  ]) await assert.rejects(validateCsv("id\nx", config), ImportConfigError);
  assert.equal((await validateCsv("id\nx", { ...base, uniqueBy: [] })).status, "valid");
});

test("A06 negative exact decimal bounds and fractional comparisons", async () => {
  const report = await validateCsv("amount\n-10.0001\n-10\n-0.001\n0\n0.0001\n", {
    schema: [{ name: "amount", type: "decimal", min: "-10", max: "0" }], numberFormat: { decimalSeparator: "." },
  });
  assert.deepEqual(report.rows.map((row) => row.status), ["rejected", "accepted", "accepted", "accepted", "rejected"]);
});

test("A10 schema changes after validation starts cannot change the in-flight report", async () => {
  const config = { schema: [{ name: "id", type: "enum", values: ["A"] }], uniqueBy: [] };
  const input = "id\n" + Array.from({ length: 600 }, () => "A").join("\n");
  const pending = validateCsv(input, config);
  config.schema[0].values[0] = "B";
  const report = await pending;
  assert.equal(report.summary.accepted, 600);
  assert.equal(report.status, "valid");
});


test("A02 explicitly empty aliases equal the default empty alias list", async () => {
  const config = { schema: [{ name: "id", type: "string", aliases: [] }] };
  const report = await validateCsv("id\n001", config);
  assert.equal(report.status, "valid");
  assert.equal(report.rows[0].values.id, "001");
});

test("A08 early header failure preserves warning count without partial acceptance", async () => {
  const report = await validateCsv("extra\nsynthetic", {
    schema: [{ name: "id", type: "string" }], allowExtraColumns: true,
  });
  assert.equal(report.status, "invalid");
  assert.equal(report.complete, false);
  assert.deepEqual(report.issues.map(({ code }) => code), ["IGNORED_COLUMN", "MISSING_COLUMN"]);
  assert.equal(report.summary.warnings, 1);
  assert.equal(report.summary.accepted, 0);
});

test("A08 complete duplicate reporting grows linearly instead of repeating the whole group per issue", async () => {
  const count = 400;
  const report = await validateCsv("id\n" + Array.from({ length: count }, () => "same").join("\n"), {
    schema: [{ name: "id", type: "string" }], uniqueBy: [["id"]],
  });
  assert.equal(report.complete, true);
  assert.equal(report.summary.rejected, count);
  assert.deepEqual(report.duplicates[0].rows, Array.from({ length: count }, (_, index) => index + 2));
  assert.equal(report.issues.length, count);
  assert.ok(reportToJson(report).length < count * 1500, "JSON must not repeat a full group on every member");
  assert.ok(issuesToCsv(report).length < count * 300, "CSV must not repeat a full group on every member");
  assert.deepEqual(report.issues[0].relatedRows, report.duplicates[0].rows);
  assert.ok(report.issues.slice(1).every((issue) => issue.relatedRows === undefined));
});
