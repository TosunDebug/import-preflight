import assert from "node:assert/strict";
import test from "node:test";
import { ImportConfigError, issuesToCsv, reportToJson, validateCsv } from "../dist/index.js";

const strings = { schema: [{ name: "id", type: "string" }, { name: "note", type: "string", required: false }] };
const decimal = { schema: [{ name: "amount", type: "decimal" }], numberFormat: { decimalSeparator: ",", groupSeparator: "." }, delimiter: ";" };
const codes = (report) => report.issues.map((issue) => issue.code);

test("A01 BOM, Turkish text, quotes and multiline physical positions", async () => {
  const report = await validateCsv('\uFEFFid,note\r\n001,"İzmir,\r\niki ""satır"""\r\n002,son\r\n', strings);
  assert.equal(report.status, "valid");
  assert.deepEqual(report.summary, { rows: 2, accepted: 2, rejected: 0, warnings: 0 });
  assert.equal(report.rows[0].values.id, "001");
  assert.equal(report.rows[0].values.note, 'İzmir,\r\niki "satır"');
  assert.deepEqual(report.rows.map((row) => row.source), [
    { row: 2, line: 2, lineEnd: 3 },
    { row: 3, line: 4, lineEnd: 4 },
  ]);
});

test("A01 custom single quote and backslash escape", async () => {
  const report = await validateCsv("id;note\nx;'one\\'two'\n", { ...strings, delimiter: ";", quote: "'", escape: "\\" });
  assert.equal(report.status, "valid");
  assert.equal(report.rows[0].values.note, "one'two");
});

test("A02 empty optional, literal null, false and zero stay distinct", async () => {
  const report = await validateCsv("id,note,flag,count\n0007,,false,0\n0008,null,true,00\n", {
    schema: [...strings.schema, { name: "flag", type: "boolean" }, { name: "count", type: "integer" }],
  });
  assert.equal(report.status, "valid");
  assert.deepEqual(report.rows[0].values, { id: "0007", note: null, flag: false, count: "0" });
  assert.deepEqual(report.rows[1].values, { id: "0008", note: "null", flag: true, count: "0" });
});

test("A03 exact decimals retain arbitrarily large precision without floating point", async () => {
  const report = await validateCsv("amount\n9.007.199.254.740.993,12345678901234567890\n-0,00\n+001,2300\n", decimal);
  assert.equal(report.status, "valid");
  assert.deepEqual(report.rows.map((row) => row.values.amount), ["9007199254740993.1234567890123456789", "0", "1.23"]);
});

test("A03 declared dot format and malformed grouping controls", async () => {
  const config = { schema: [{ name: "amount", type: "decimal" }], delimiter: ";", numberFormat: { decimalSeparator: ".", groupSeparator: "," } };
  const report = await validateCsv("amount\n1,234.56\n12,34.56\n1.234,56\n1e3\nInfinity\n.5\n1.\n", config);
  assert.equal(report.summary.accepted, 1);
  assert.equal(report.rows[0].values.amount, "1234.56");
  assert.equal(report.summary.rejected, 6);
  assert.equal(codes(report).filter((code) => code === "INVALID_DECIMAL").length, 6);
});

test("A03 number format is mandatory, incompatible profiles fail closed", async () => {
  for (const config of [
    { schema: [{ name: "amount", type: "decimal" }] },
    { ...decimal, numberFormat: { decimalSeparator: ",", groupSeparator: "," } },
    { ...decimal, numberFormat: { decimalSeparator: ".", round: true } },
  ]) await assert.rejects(validateCsv("amount\n12.3\n", config), ImportConfigError);
});

test("A04 declared dates do not guess ordering or use timezone", async () => {
  const schema = [{ name: "day", type: "date" }];
  const dmy = await validateCsv("day\n01/02/2026\n29/02/2024\n", { schema, dateFormat: "dmy" });
  const mdy = await validateCsv("day\n01/02/2026\n", { schema, dateFormat: "mdy" });
  assert.deepEqual(dmy.rows.map((row) => row.values.day), ["2026-02-01", "2024-02-29"]);
  assert.equal(mdy.rows[0].values.day, "2026-01-02");
  const bad = await validateCsv("day\n29/02/2026\n31/04/2026\n0\n2026-01-01T00:00:00Z\n", { schema, dateFormat: "dmy" });
  assert.equal(bad.summary.rejected, 4);
  await assert.rejects(validateCsv("day\n01/02/2026\n", { schema }), ImportConfigError);
});

test("A04 ISO leap-century boundaries and supported year bounds", async () => {
  const report = await validateCsv("day\n2000-02-29\n1900-02-29\n0001-01-01\n0000-01-01\n9999-12-31\n2026-13-01\n", { schema: [{ name: "day", type: "date" }], dateFormat: "iso" });
  assert.deepEqual(report.rows.map((row) => row.status), ["accepted", "rejected", "accepted", "rejected", "accepted", "rejected"]);
});

test("A05 aliases and explicit normalization preserve source column order", async () => {
  const config = { schema: [{ name: "id", type: "string", aliases: ["identifier"] }, { name: "note", type: "string", required: false }], headerNormalization: "trim-lowercase" };
  const report = await validateCsv(" IDENTIFIER \n001\n", config);
  assert.equal(report.status, "valid");
  assert.deepEqual(report.rows[0].values, { id: "001", note: null });
  assert.deepEqual(report.headers, [{ column: 1, field: "id" }]);
});

test("A05 duplicate headers and duplicate alias mapping reject whole file", async () => {
  const duplicate = await validateCsv("id,id\n1,2\n", { schema: [{ name: "id", type: "string" }] });
  assert.equal(duplicate.complete, false);
  assert.equal(duplicate.summary.accepted, 0);
  assert.ok(codes(duplicate).includes("DUPLICATE_HEADER"));
  const aliases = await validateCsv("id,identifier\n1,2\n", { schema: [{ name: "id", type: "string", aliases: ["identifier"] }] });
  assert.ok(codes(aliases).includes("DUPLICATE_MAPPING"));
  await assert.rejects(validateCsv("id\n1", { schema: [{ name: "id", type: "string", aliases: [" ID "] }], headerNormalization: "trim-lowercase" }), ImportConfigError);
});

test("A05 missing, extra and explicitly ignored columns", async () => {
  assert.ok(codes(await validateCsv("note\nx", strings)).includes("MISSING_COLUMN"));
  assert.ok(codes(await validateCsv("id,note,extra\nx,y,z", strings)).includes("EXTRA_COLUMN"));
  const allowed = await validateCsv("id,note,extra\nx,y,z", { ...strings, allowExtraColumns: true });
  assert.equal(allowed.status, "valid");
  assert.equal(allowed.summary.warnings, 1);
  assert.equal(allowed.rows[0].values.extra, undefined);
});

test("A05 unknown and invalid configs are not silently ignored", async () => {
  const invalid = [
    { ...strings, encoding: "latin1" },
    { schema: [{ name: "id", type: "string", regex: ".*" }] },
    { schema: [{ name: "__proto__", type: "string" }] },
    { schema: [{ name: "id", type: "integer", min: "5", max: "4" }] },
    { ...strings, limits: { maxRows: 0 } },
    { ...strings, limits: { maxBytes: 100 * 1024 * 1024 } },
    { ...strings, allowExtraColumns: "true" },
  ];
  for (const config of invalid) await assert.rejects(validateCsv("id,note\nx,y\n", config), ImportConfigError);
});

test("A06 exact numeric bounds, enum and Unicode string lengths", async () => {
  const config = { schema: [
    { name: "amount", type: "decimal", min: "9007199254740993.1", max: "9007199254740993.3" },
    { name: "kind", type: "enum", values: ["A", "B"] },
    { name: "label", type: "string", minLength: 1, maxLength: 1 },
  ], numberFormat: { decimalSeparator: "." } };
  const report = await validateCsv("amount,kind,label\n9007199254740993.2,A,😀\n9007199254740993.09,C,ab\n9007199254740993.31,B,x\n", config);
  assert.deepEqual(report.rows.map((row) => row.status), ["accepted", "rejected", "rejected"]);
  assert.ok(codes(report).includes("BELOW_MIN"));
  assert.ok(codes(report).includes("ABOVE_MAX"));
  assert.ok(codes(report).includes("INVALID_ENUM"));
  assert.ok(codes(report).includes("TOO_LONG"));
});

test("A06 explicit trim warns without changing caller config", async () => {
  const config = { schema: [{ name: "id", type: "string", trim: true }] };
  const before = structuredClone(config);
  const report = await validateCsv("id\n x \n", config);
  assert.equal(report.rows[0].values.id, "x");
  assert.equal(report.summary.warnings, 1);
  assert.deepEqual(config, before);
});

test("A06 malformed widths reject affected rows and preserve valid controls", async () => {
  const report = await validateCsv("id,note\nx,y\nbad\nz,q,extra\nend,ok", strings);
  assert.equal(report.complete, true);
  assert.equal(report.status, "invalid");
  assert.deepEqual(report.rows.map((row) => row.status), ["accepted", "rejected", "rejected", "accepted"]);
  assert.deepEqual(report.rows[1].issues[0].line, 3);
});

test("A08 empty, header-only and malformed quotes never pass", async () => {
  for (const data of ["", "\uFEFF", "id,note\n", 'id,note\nx,"unterminated']) {
    const report = await validateCsv(data, strings);
    assert.equal(report.status, "invalid");
    assert.equal(report.summary.accepted, 0);
  }
});

test("A08 fatal UTF8 and UTF16 rejection, with valid byte control", async () => {
  assert.equal((await validateCsv(new TextEncoder().encode("id,note\nş,ğ"), strings)).status, "valid");
  for (const input of [new Uint8Array([0xC0, 0xAF]), new Uint8Array([0xFF, 0xFE, 0x69, 0]), "id,note\nx,\uD800"]) {
    const report = await validateCsv(input, strings);
    assert.deepEqual(codes(report), ["INVALID_UTF8"]);
    assert.equal(report.summary.accepted, 0);
  }
});

test("A08 every input budget refuses partial acceptance", async () => {
  const cases = [
    ["id,note\nx,y", { maxBytes: 5 }, "BYTE_LIMIT", strings],
    ["id,note\nx,y\nz,q", { maxRows: 1 }, "ROW_LIMIT", strings],
    ["id,extra\nx,y", { maxColumns: 1 }, "COLUMN_LIMIT", { schema: [{ name: "id", type: "string" }] }],
    ["id\n123456", { maxRecordChars: 4 }, "RECORD_LIMIT", { schema: [{ name: "id", type: "string" }] }],
    ["id\n123456", { maxFieldChars: 4 }, "FIELD_LIMIT", { schema: [{ name: "id", type: "string" }] }],
    ["id,note\n,\n,\n", { maxIssues: 1 }, "ISSUE_LIMIT", strings],
  ];
  for (const [input, limits, expected, config] of cases) {
    const report = await validateCsv(input, { ...config, limits });
    assert.equal(report.complete, false, expected);
    assert.equal(report.summary.accepted, 0, expected);
    assert.deepEqual(codes(report), [expected]);
  }
});

test("A09 pre-abort and cooperative mid-processing abort", async () => {
  const early = new AbortController();
  early.abort();
  assert.equal((await validateCsv("id,note\nx,y", strings, { signal: early.signal })).status, "aborted");
  const late = new AbortController();
  const data = "id,note\n" + Array.from({ length: 800 }, (_, i) => String(i) + ",ok").join("\n");
  const pending = validateCsv(data, strings, { signal: late.signal });
  setTimeout(() => late.abort(), 0);
  const result = await pending;
  assert.equal(result.status, "aborted");
  assert.equal(result.complete, false);
  assert.equal(result.summary.accepted, 0);
});

test("A10 deterministic results and metadata-only default JSON", async () => {
  const input = "id,note\nPRIVATE_SYNTHETIC_VALUE,x";
  const first = await validateCsv(input, strings);
  const second = await validateCsv(input, strings);
  assert.deepEqual(first, second);
  assert.ok(!reportToJson(first).includes("PRIVATE_SYNTHETIC_VALUE"));
  assert.ok(reportToJson(first, { includeValues: true }).includes("PRIVATE_SYNTHETIC_VALUE"));
  assert.ok(!JSON.stringify(first.issues).includes("PRIVATE_SYNTHETIC_VALUE"));
});

test("A10 CSV issue exporter quotes and escapes formula-like metadata", async () => {
  const report = await validateCsv("id,note\n,\n", strings);
  const changed = structuredClone(report);
  changed.issues[0].field = "=1+1";
  const csv = issuesToCsv(changed);
  assert.ok(csv.includes("'=1+1"));
  assert.ok(csv.startsWith("severity,code,row,line,lineEnd,column,field,relatedRows,message\r\n"));
  assert.equal(changed.issues[0].field, "=1+1");
});
