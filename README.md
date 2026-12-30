# Import Preflight

[![CI](https://github.com/TosunDebug/import-preflight/actions/workflows/ci.yml/badge.svg)](https://github.com/TosunDebug/import-preflight/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![npm](https://img.shields.io/npm/v/%40tosundebug%2Fimport-preflight)](https://www.npmjs.com/package/@tosundebug/import-preflight)

Find invalid CSV values and duplicate keys before writing imported data. After [installing](#install), run the included example.

```text
# invalid.csv (amount "invalid", id 0007 twice)
id;amount;day
0007;1.234,5600;01/02/2026
0007;invalid;01/02/2026
0008;0,01;29/02/2024

$ npx --no-install import-preflight --input node_modules/@tosundebug/import-preflight/examples/invalid.csv --config node_modules/@tosundebug/import-preflight/examples/config.json --format csv
severity,code,row,line,lineEnd,column,field,relatedRows,message
error,INVALID_DECIMAL,3,3,3,2,amount,,Use the declared decimal and grouping separators.
error,DUPLICATE_KEY,2,2,2,1,id,2;3,The configured unique key is repeated in these records.
error,DUPLICATE_KEY,3,3,3,1,id,,The configured unique key is repeated in these records.
```

Check CSV data before your import handler runs: explicit decimal/date formats, exact numeric strings, complete duplicate groups and useful source locations.

[API and configuration](docs/API.md) · [Türkçe](docs/README.tr.md) · [Limits](docs/NOT_SUPPORTED.md)

## Why use it?

CSV parsers tokenize files. General validators check values. Import Preflight connects those pieces to a small import contract: which header means which field, how a number/date is interpreted, which complete key groups collide, and which records need correction.

It uses [CSV Parse](https://csv.js.org/parse/) and [CSV Stringify](https://csv.js.org/stringify/). It does not replace those tools or claim an invention they cannot support. Choose an existing parser alone when you already have these policies and reporting in your application.

## Install

In your project, run the following with Node.js 22 or later.

```sh
npm install @tosundebug/import-preflight
```

Use `--save-dev` if you only need the CLI for local development or CI. See [npm](https://www.npmjs.com/package/@tosundebug/import-preflight) for published versions and [GitHub releases](https://github.com/TosunDebug/import-preflight/releases) for release archives.

### Alternative build from source

```sh
git clone --depth 1 --branch v0.3.0 https://github.com/TosunDebug/import-preflight.git
cd import-preflight
npm ci --ignore-scripts
npm pack
cd ../your-project
npm install ../import-preflight/tosundebug-import-preflight-0.3.0.tgz
```

Do not use `npm install github:TosunDebug/import-preflight`: it exits successfully but installs no built `dist/`.

Node ESM and CommonJS are supported. A bundled ESM browser entry is available as `@tosundebug/import-preflight/browser`. The two direct runtime dependencies use MIT; the bundled Buffer polyfill includes MIT and BSD notices, all retained in NOTICE.

## Quickstart

Save this example as `preflight.mjs` and run `node preflight.mjs`.

```js
import { validateCsv } from "@tosundebug/import-preflight";

const report = await validateCsv(
  "id;amount;day\n0007;1.234,5600;01/02/2026\n",
  {
    delimiter: ";",
    schema: [
      { name: "id", type: "string" },
      { name: "amount", type: "decimal" },
      { name: "day", type: "date" }
    ],
    numberFormat: { decimalSeparator: ",", groupSeparator: "." },
    dateFormat: "dmy",
    uniqueBy: [["id"]]
  }
);

console.log(report.status); // valid
console.log(report.rows[0].values);
// { id: "0007", amount: "1234.56", day: "2026-02-01" }
```

Integers and decimals are **strings**, including very large values. Formatting zeros are canonicalized; numerical precision is preserved. Identifiers declared as strings keep leading zeros. A decimal format and a date format are required when those types appear in the schema. Neither is guessed.

For a whole-file import, require `report.complete === true && report.status === "valid"` before passing data to your own handler. A complete invalid report can contain individually accepted rows; this library never decides to import them.

## CLI

Use `--input -` to read UTF-8 CSV from standard input. The same 10 MiB input limit applies and values remain omitted unless `--include-values` is set.

```sh
cat input.csv | npx --no-install import-preflight --input - --config schema.json
```

With the package installed:

```sh
npx --no-install import-preflight --input node_modules/@tosundebug/import-preflight/examples/valid.csv --config node_modules/@tosundebug/import-preflight/examples/config.json
npx --no-install import-preflight --input node_modules/@tosundebug/import-preflight/examples/invalid.csv --config node_modules/@tosundebug/import-preflight/examples/config.json --format csv
```

In this repository after building:

```sh
node dist/cli.js --input examples/valid.csv --config examples/config.json
node examples/demo.mjs
```

The first command exits 0. The invalid example exits 1 and identifies all members of a repeated key. Default JSON and CSV diagnostics omit cell values; `--include-values` explicitly includes normalized values in JSON. CSV output contains issue metadata only and escapes formula-like values. Redirect stdout yourself if you want a file. The CLI does not modify input, create reports implicitly, use a database or make network calls.

| Exit | Meaning |
| --- | --- |
| 0 | Complete valid data |
| 1 | Invalid data or input byte limit |
| 2 | Usage, configuration or file IO error |
| 130 | Cooperative cancellation |

## Behavior that matters

- Headers are matched exactly unless you select `trim` or `trim-lowercase`. Aliases are explicit. Colliding headers or mappings reject the file; they are never renamed silently.
- Fields are required by default. An optional absent/empty cell becomes `null`; literal text `null` stays text. Trimming is opt-in and emits a warning when it changes a cell.
- Numeric grouping must match the declared profile. Date formats are exactly `iso` (YYYY-MM-DD), `dmy` (DD/MM/YYYY) or `mdy` (MM/DD/YYYY). Calendar validity is checked without timezone conversion.
- All rows in a duplicate group are rejected. A row with a valid key still participates when a different field is invalid. Null/invalid key components do not form groups. Comparison trimming/lowercasing is explicit and does not change returned values.
- Source `row` is the logical CSV record, including header 1. `line`/`lineEnd` are physical lines. `column` is the field ordinal, not a character offset.
- Syntax, header, encoding, budget and cancellation failures return `complete: false` and zero accepted rows. This is **no partial acceptance**, not a claim that the source contained zero rows.
- Reports are deterministic. There is no automatic logging or telemetry. API results contain normalized data; the caller controls their storage and disclosure.

Complete duplicate groups appear in `duplicates`; the first issue per group also carries `relatedRows`. Other members retain their own error without repeating the full group, keeping report size linear in group membership.

## Resource limits and cancellation

Defaults: 5 MiB UTF-8, 10,000 data rows, 64 columns, 65,536 record UTF-16 units, 16,384 field UTF-16 units and 1,000 issues. Limits may be configured only within documented ceilings. Record length includes CSV syntax and embedded newlines, excluding the terminating record separator.

Pass `{ signal: controller.signal }` as the third API argument. Normalization and duplicate indexing yield every 256 records. The bounded parser itself is synchronous and cannot be interrupted mid-call. For responsive applications, use the browser entry in your own worker when appropriate.

## Supported scope

Version 0.1 is **CSV-only**, UTF-8 with optional BOM. No XLSX/XLS, automatic locale/encoding/delimiter detection, arbitrary validation code/regex, timezones, Excel serial dates, database duplicate checks, streaming, UI wizard or automatic import. See [the full boundaries](docs/NOT_SUPPORTED.md).

## Development and evidence

```sh
npm ci --ignore-scripts
npm run check
npm run test:package
npx --no-install playwright install chromium
npm run test:browser
```

The package test installs a new local archive in an isolated consumer and checks ESM, CommonJS, ordinary .js, both TypeScript module modes, the installed binary and example. It uses empty npm configs and does not publish. The browser smoke opens a fresh headless Chromium context and checks the bundled API over loopback. It is not a mobile/device or visual UI certification.

CI is configured for Node 22/24/26 on Windows and Linux plus Chromium. A configured workflow is not evidence of a successful hosted run. Test results belong to their exact source revision. AI assistance is disclosed in [CONTRIBUTING](CONTRIBUTING.md); independent review must not be represented as human review.

Measured synthetic examples and reproduction: [PERFORMANCE.md](docs/PERFORMANCE.md).

MIT. No private application source or real customer fixtures are included.

### Compact CI summary

Use `--summary` with JSON output for status, completeness, row totals and counts by issue code. Rows, field names, values and duplicate groups are omitted. It cannot be combined with `--include-values` or CSV output. The full input is still parsed and validated.

```sh
npx --no-install import-preflight --input input.csv --config schema.json --summary
```

## Paid companion

[CSV Studio](https://tools.webboss.com.tr/tools/csv-studio) is a separate paid product. Turn a supplier price list into an import file that holds only what changed. Sales are not open yet. This repository stays free under the MIT license.
