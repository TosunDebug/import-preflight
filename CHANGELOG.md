# Changelog

## 0.3.0

### English

- Add optional JSON `--summary` with row totals and issue-code counts, omitting row metadata and values.

### Türkçe

- Satır metadata ve değerlerini yazmadan satır toplamları ile hata kodu sayılarını veren isteğe bağlı JSON `--summary` eklendi.

## 0.2.0

- Accept `--input -` to validate bounded UTF-8 CSV from standard input, retaining privacy defaults.
- `--input -` ile standart girdiden sınırlı UTF-8 CSV doğrulanır. Varsayılan gizlilik davranışı korunur.

## 0.1.1

- Document npm installation and a runnable quickstart in English and Turkish.
- Keep source-build instructions and clarify the CLI example.
- Show the package version in the CLI help heading and `--version` output. CSV validation behavior is unchanged.

## 0.1.0

- Add explicit UTF-8 CSV preflight with schema/header policy and physical source positions.
- Preserve numeric precision as canonical strings with declared decimal/date formats.
- Reject complete duplicate groups with explicit comparison normalization.
- Bound input, record, field, row, column and issue growth; support cooperative cancellation.
- Add a CLI with metadata-only default output and escaped issue CSV.
- Provide Node ESM/CommonJS, browser ESM, TypeScript declarations and runnable examples.

CSV only. XLSX, guessing, custom validators, databases and streaming are outside this release. This entry describes versioned source; publication status is established by the actual registry/release.
