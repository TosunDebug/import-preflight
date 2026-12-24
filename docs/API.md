# API contract â€” 0.1.0

The TypeScript declarations shipped in `dist/types` and `dist/types-cjs` describe the public API. Both Node entry points expose the same functions; the `/browser` export bundles their two CSV dependencies. This is an in-memory, bounded API.

## validateCsv(input, config, options?)

Returns `Promise<ImportReport>`. Input is a JavaScript string or UTF-8 `Uint8Array`. A leading UTF-8 BOM is accepted. Invalid byte sequences, unpaired UTF-16 surrogates and NUL are rejected. A typed configuration error rejects the promise as `ImportConfigError` with `code === "INVALID_CONFIG"`. Data errors produce a report.

Unknown configuration keys fail validation. Configuration is resolved and copied before the first asynchronous yield; subsequent caller mutations cannot change an in-flight result. Functions, custom prototypes, arbitrary transformations and regex validators are not supported.

### Configuration

| Field | Behavior |
| --- | --- |
| `schema` | Nonempty ordered list of field definitions; at most `maxColumns`. |
| `delimiter` | One UTF-16 code unit; default comma; must differ from quote; no NUL/newline. |
| `quote` | Double quote (default) or single quote. |
| `escape` | Double quote, single quote or backslash; defaults to the quote character. |
| `headerNormalization` | `exact` (default), `trim` or `trim-lowercase`. The lowercase operation is JavaScript's locale-independent mapping. |
| `allowExtraColumns` | Default false. True emits an `IGNORED_COLUMN` warning for every unmapped header. |
| `numberFormat` | Required when any field has type `decimal`. `decimalSeparator` is dot or comma; optional `groupSeparator` is dot, comma or ASCII space and must differ. Grouping must use a first group of 1â€“3 digits and subsequent groups of exactly 3. |
| `dateFormat` | Required when any field has type `date`. `iso` = YYYY-MM-DD, `dmy` = DD/MM/YYYY, `mdy` = MM/DD/YYYY. |
| `uniqueBy` | Up to 32 nonempty field-name arrays. Each array is one single or composite unique key. Default empty. Duplicate key definitions, unknown names and repeated fields fail configuration validation. |
| `duplicateNormalization` | Optional `trim` and `lowercase` flags, both false by default. They affect duplicate comparison, not returned values. |
| `limits` | Optional positive integer budgets. Defaults, ceilings and units are in [NOT_SUPPORTED.md](NOT_SUPPORTED.md). |

Schema field names are unique ASCII identifiers matching `[A-Za-z_][A-Za-z0-9_]*`, at most 64 characters. `__proto__`, `constructor` and `prototype` are prohibited. Names become report metadata; keep them generic. Aliases may use Unicode, at most 64 per field, each 1â€“256 UTF-16 code units without NUL or newlines. An explicit empty alias list is valid. Every name/alias must remain unique after the selected header normalization.

### Field definitions and normalization

All fields accept `name`, `type`, `required` (default true), `aliases` and `trim` (default false). A missing optional column or empty optional value becomes `null`. An empty required value produces `REQUIRED`. Whitespace is significant unless trimming is enabled; an actual trim emits `VALUE_TRIMMED`.

| Type | Accepted input and output |
| --- | --- |
| `string` | Returned as text; preserves leading zeros. Optional `minLength`/`maxLength` count Unicode code points, not grapheme clusters. |
| `integer` | Ungrouped digits with optional leading plus/minus. Canonical exact decimal string; no floating-point conversion. |
| `decimal` | Explicit number format, optional leading sign. Canonical exact string, removing unnecessary leading/trailing zeros. Exponents, currency symbols, parentheses and guessed separators are rejected. |
| `boolean` | Exactly lowercase `true` or `false`; returns a boolean. |
| `date` | Strict, valid Gregorian date in the declared format, years 0001â€“9999; returns YYYY-MM-DD. |
| `enum` | Exact match in a nonempty unique `values` array; returns text. Optional text length bounds apply. |

Integer/decimal fields may specify canonical decimal string `min`/`max`, compared exactly without converting values to JavaScript numbers. Integer bounds must be integers. Numeric bounds on other types, text bounds on numeric types, enum values on other types, and inverted bounds are invalid configuration. Boolean/date coercion and locale guessing never occur.

### Result and source positions

`version` is the report schema version, currently 1. `status` is `valid`, `invalid` or `aborted`. `complete` distinguishes a finished row decision from an interrupted or structurally invalid file.

| Field | Meaning |
| --- | --- |
| `summary.rows` | Number of data records with a complete decision. |
| `summary.accepted` / `rejected` | Completed row statuses, not a database write count. |
| `summary.warnings` | Number of warning issues, including any retained header warnings. |
| `headers` | One-based CSV column ordinal to schema field mapping; extra columns map to null. Raw header strings are not emitted. |
| `rows` | Source position, status, normalized values and issues for each completed data record. Invalid field values are null. |
| `issues` | Stable code, severity, fixed English message and available source metadata. No cell values are interpolated into messages. |
| `duplicates` | Field-name arrays and complete logical record-number groups. Values are omitted. |

Source `row` is the logical CSV record number: header 1, first data record 2. `line` and `lineEnd` are one-based physical lines and include newlines inside quoted fields. `column` is a one-based CSV field ordinal, **not a character offset**. Diagnostics without a reliable position omit it.

Duplicate comparisons use normalized typed values plus the explicit duplicate comparison policy. All members of a repeated key group are rejected, including the first record and a member already rejected for another field. Records with null or invalid key fields do not enter that key's comparison. Missing optional keys are not treated as repeated empty strings. Complete groups appear in `duplicates`. To keep serialized report size linear in group membership, only the first issue in each group carries `relatedRows`; every member still receives its own duplicate error. CSV therefore lists the complete relationship once, on the first member. Complete groups appear in `duplicates`. To keep serialized report size linear in group membership, only the first issue in each group carries `relatedRows`; every member still receives its own duplicate error. CSV therefore lists the complete relationship once, on the first member.

Rows may contain both accepted and rejected decisions in a complete invalid report. A caller intending an all-or-nothing file import must require `report.complete && report.status === "valid"`. This package performs no import. Structural failure, exceeded budgets or cancellation returns no partial rows/acceptance; zero counts in such a report are not a claim that the source file contained no data.

### Cancellation

Pass `{ signal: controller.signal }`. An already-aborted signal returns `aborted`. During validation, cooperative yields occur every 256 data rows and duplicate checks. CSV tokenization itself is synchronous and bounded; it cannot be interrupted until that phase returns. Use a worker when the application needs main-thread isolation. No timeout/streaming guarantee is implied.

## reportToJson(report, { includeValues? })

Returns pretty JSON with a trailing newline. Default false removes each row's `values` property. True includes normalized cell values. The direct API report always contains normalized values; callers control how they retain, log or transmit it.

## issuesToCsv(report)

Returns a CSV issue table with fixed columns `severity,code,row,line,lineEnd,column,field,relatedRows,message`. It never includes raw/normalized cells. CSV syntax is handled by `csv-stringify` and its `escape_formulas` option. Caller-supplied metadata beginning with a spreadsheet formula prefix is escaped; this is not a claim that arbitrary downstream spreadsheets are safe.

## Diagnostic codes

| Category | Codes |
| --- | --- |
| Input/structure | `EMPTY_INPUT`, `NO_DATA_ROWS`, `INVALID_INPUT`, `INVALID_UTF8`, `MALFORMED_CSV`, `COLUMN_COUNT` |
| Budgets/cancellation | `BYTE_LIMIT`, `ROW_LIMIT`, `COLUMN_LIMIT`, `RECORD_LIMIT`, `FIELD_LIMIT`, `ISSUE_LIMIT`, `ABORTED` |
| Headers | `EMPTY_HEADER`, `DUPLICATE_HEADER`, `DUPLICATE_MAPPING`, `MISSING_COLUMN`, `EXTRA_COLUMN`, `IGNORED_COLUMN` |
| Values | `REQUIRED`, `VALUE_TRIMMED`, `INVALID_INTEGER`, `INVALID_DECIMAL`, `INVALID_BOOLEAN`, `INVALID_DATE`, `INVALID_ENUM`, `BELOW_MIN`, `ABOVE_MAX`, `TOO_SHORT`, `TOO_LONG` |
| Whole-file decisions | `DUPLICATE_KEY` |
| Configuration exception | `INVALID_CONFIG` |

`IGNORED_COLUMN` and `VALUE_TRIMMED` are warnings; the listed remaining report codes are errors.

## CLI contract

See the [README](../README.md) for commands. It requires explicit input/config paths and regular files. Config JSON is capped at 256 KiB; input reading is capped at 10 MiB before applying the configured library budget. Both files are opened for reading only.

Exit codes: 0 valid; 1 invalid data; 2 usage, configuration or I/O; 130 cancellation. JSON/CSV go to stdout; fixed CLI diagnostics go to stderr. CLI diagnostics include `USAGE`, `INPUT_READ_FAILED`, `CONFIG_READ_FAILED`, `INPUT_LIMIT`, `CONFIG_LIMIT`, `CONFIG_PARSE_FAILED`, `INVALID_CONFIG` and `INTERNAL_ERROR`. Raw exceptions and filesystem paths are not printed.
