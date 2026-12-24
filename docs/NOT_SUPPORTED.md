# Scope and boundaries — 0.1.0

This release validates UTF-8 CSV under an explicit configuration. It does not write data to an application.

## Excluded

- XLSX, XLS, ZIP workbooks, sheets, Excel 1900/1904 serials, formulas/macros/external workbook links. Convert to CSV yourself only when your own workflow preserves the required semantics; conversion is not a verified feature here.
- Encoding, delimiter, number profile, date order, header or type guessing; byte input must be valid UTF-8, optional BOM. NUL and unpaired string surrogates are refused.
- Mixed per-column locales, non-ASCII grouping spaces, locale-sensitive case folding, currency symbols, exponent notation, fractional integers, accounting or rounding rules.
- Time-of-day, timezones, DST, partial dates or alternate calendars.
- Nested schema, arbitrary regex/function validators, cross-field rules, database checks, automatic import, retry or transactions.
- Unbounded/streaming imports, asynchronous parser interruption, a UI mapping wizard, hosted storage or analytics.

## Limits

| Key | Default | Maximum | Unit |
| --- | ---: | ---: | --- |
| maxBytes | 5242880 | 10485760 | UTF-8 bytes |
| maxRows | 10000 | 100000 | Data records, excluding header |
| maxColumns | 64 | 256 | CSV fields per record; also schema field count |
| maxRecordChars | 65536 | 1048576 | UTF-16 units in original CSV record, excluding final record separator |
| maxFieldChars | 16384 | 65536 | UTF-16 units in a parsed field |
| maxIssues | 1000 | 10000 | Errors plus warnings |

All limits are positive integers. Configuration is not an invitation to bypass ceilings. API string input is already decoded by its caller; original file encoding cannot be inferred from a string. Prefer Uint8Array when validating bytes.

The parser is synchronous within a bounded input. It has an internal byte-buffer limit in addition to the exact record check. Normalization and duplicate indexing yield every 256 records. An abort returns no accepted partial results.

## Meaning of the result

`complete: false` means the report is not a full value scan. Its empty rows/counts must not be interpreted as an empty input file. With `complete: true`, each returned row has a status; overall invalid still requires a caller decision. No database operation follows automatically.

Decimal canonicalization removes presentation zeros and signs on zero, but never rounds numeric precision. Unicode length validators count code points, not grapheme clusters. Source columns are CSV fields, not byte/character offsets.

Diagnostics omit cell values. Schema field names and source positions remain metadata; avoid sensitive names if your logging policy treats those as confidential. `reportToJson(..., {includeValues:true})` and the direct API result contain normalized data by design.

## Validation coverage

Author and CI evidence must identify the exact revision and environment. The repository contains a Windows/Linux Node matrix and a Chromium API smoke. These do not establish Safari/Firefox/mobile/physical-device behavior, visual UI quality, or a registry publication. A local archive clean install is distinct from installing a published registry release.
