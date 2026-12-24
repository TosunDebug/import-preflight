import { parse } from "csv-parse/sync";
import { normalizeHeader, resolveConfig } from "./config.js";
import { collectDuplicates } from "./duplicates.js";
import { messageFor } from "./messages.js";
import { normalizeCell } from "./normalizers.js";
import type {
  HeaderMapping, ImportConfig, ImportIssue, ImportReport, RowResult,
  SourcePosition, ValidateOptions,
} from "./types.js";

interface ParsedRecord {
  record: string[];
  raw: string;
  info: { records: number };
  source: SourcePosition;
}

class StopValidation extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

function issue(code: string, details: Partial<ImportIssue> = {}): ImportIssue {
  return { code, severity: "error", message: messageFor(code), ...details };
}

function failed(code: string, issues?: ImportIssue[]): ImportReport {
  const failures = issues ?? [issue(code)];
  return {
    version: 1, status: code === "ABORTED" ? "aborted" : "invalid", complete: false,
    summary: { rows: 0, accepted: 0, rejected: 0, warnings: failures.filter((item) => item.severity === "warning").length },
    headers: [], rows: [], issues: failures, duplicates: [],
  };
}

function decodeInput(input: string | Uint8Array, maxBytes: number): string {
  if (typeof input === "string") {
    if (input.length > maxBytes || new TextEncoder().encode(input).byteLength > maxBytes) {
      throw new StopValidation("BYTE_LIMIT");
    }
    if (/[\uD800-\uDFFF]/u.test(input) || input.includes("\0")) throw new StopValidation("INVALID_UTF8");
    return input;
  }
  if (!(input instanceof Uint8Array)) throw new StopValidation("INVALID_INPUT");
  if (input.byteLength > maxBytes) throw new StopValidation("BYTE_LIMIT");
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(input);
    if (text.includes("\0")) throw new StopValidation("INVALID_UTF8");
    return text;
  } catch (error) {
    if (error instanceof StopValidation) throw error;
    throw new StopValidation("INVALID_UTF8");
  }
}

export async function validateCsv(
  input: string | Uint8Array,
  config: ImportConfig,
  options: ValidateOptions = {},
): Promise<ImportReport> {
  const settings = resolveConfig(config);
  if (options.signal?.aborted) return failed("ABORTED");
  let records: ParsedRecord[];
  try {
    const text = decodeInput(input, settings.limits.maxBytes);
    if (text === "" || text === "\uFEFF") return failed("EMPTY_INPUT");
    let nextLine = 1;
    records = parse(text, {
      bom: true,
      columns: false,
      delimiter: settings.delimiter,
      quote: settings.quote,
      escape: settings.escape,
      relax_column_count: true,
      relax_quotes: false,
      skip_empty_lines: false,
      info: true,
      raw: true,
      // The parser buffer budget is in bytes; the public record budget is UTF-16 units.
      max_record_size: settings.limits.maxRecordChars * 4,
      on_record: (raw: string[]) => {
        // Upstream's non-column overload omits the info:true metadata wrapper.
        const parsed = raw as unknown as ParsedRecord;
        const body = parsed.raw.replace(/(?:\r\n|\r|\n)$/, "");
        if (body.length > settings.limits.maxRecordChars) throw new StopValidation("RECORD_LIMIT");
        const lineEnd = nextLine + (body.match(/\r\n|\r|\n/g)?.length ?? 0);
        parsed.source = { row: parsed.info.records, line: nextLine, lineEnd };
        nextLine = lineEnd + 1;
        if (parsed.info.records > settings.limits.maxRows + 1) throw new StopValidation("ROW_LIMIT");
        if (parsed.record.length > settings.limits.maxColumns) throw new StopValidation("COLUMN_LIMIT");
        if (parsed.record.some((field) => field.length > settings.limits.maxFieldChars)) {
          throw new StopValidation("FIELD_LIMIT");
        }
        return raw;
      },
    }) as unknown as ParsedRecord[];
  } catch (error) {
    if (error instanceof StopValidation) return failed(error.code);
    const code = error !== null && typeof error === "object" && "code" in error ? error.code : undefined;
    return failed(code === "CSV_MAX_RECORD_SIZE" ? "RECORD_LIMIT" : "MALFORMED_CSV");
  }
  if (options.signal?.aborted) return failed("ABORTED");
  const first = records[0];
  if (!first) return failed("EMPTY_INPUT");
  const issues: ImportIssue[] = [];
  const pushIssue = (next: ImportIssue, row?: RowResult): void => {
    if (issues.length >= settings.limits.maxIssues) throw new StopValidation("ISSUE_LIMIT");
    issues.push(next);
    row?.issues.push(next);
  };
  const headers: HeaderMapping[] = [];
  const columnByField = new Map<string, number>();
  const seen = new Set<string>();
  try {
    for (const [index, raw] of first.record.entries()) {
      const header = normalizeHeader(raw, settings.headerNormalization);
      const location = { row: 1, line: 1, lineEnd: first.source.lineEnd, column: index + 1 };
      if (header === "") pushIssue(issue("EMPTY_HEADER", location));
      if (seen.has(header)) pushIssue(issue("DUPLICATE_HEADER", location));
      seen.add(header);
      const fieldIndex = settings.headerLookup.get(header);
      const column = fieldIndex === undefined ? undefined : settings.schema[fieldIndex];
      if (!column) {
        headers.push({ column: index + 1, field: null });
        pushIssue(issue(settings.allowExtraColumns ? "IGNORED_COLUMN" : "EXTRA_COLUMN", {
          ...location, severity: settings.allowExtraColumns ? "warning" : "error",
        }));
        continue;
      }
      if (columnByField.has(column.name)) pushIssue(issue("DUPLICATE_MAPPING", { ...location, field: column.name }));
      columnByField.set(column.name, index);
      headers.push({ column: index + 1, field: column.name });
    }
    for (const column of settings.schema) {
      if (column.required !== false && !columnByField.has(column.name)) {
        pushIssue(issue("MISSING_COLUMN", { row: 1, line: 1, lineEnd: first.source.lineEnd, field: column.name }));
      }
    }
    if (issues.some((item) => item.severity === "error")) return failed("INVALID_HEADER", issues);
    if (records.length === 1) return failed("NO_DATA_ROWS");
    const rows: RowResult[] = [];
    for (let index = 1; index < records.length; index++) {
      if (index % 256 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (options.signal?.aborted) return failed("ABORTED");
      const parsed = records[index];
      if (!parsed) continue;
      const source = parsed.source;
      const row: RowResult = { source, status: "accepted", values: {}, issues: [] };
      rows.push(row);
      if (parsed.record.length !== first.record.length) {
        pushIssue(issue("COLUMN_COUNT", source), row);
        row.status = "rejected";
        continue;
      }
      for (const column of settings.schema) {
        const sourceIndex = columnByField.get(column.name);
        const raw = sourceIndex === undefined ? "" : parsed.record[sourceIndex] ?? "";
        const normalized = normalizeCell(raw, column, settings.numberFormat, settings.dateFormat);
        row.values[column.name] = normalized.value;
        const location: Partial<ImportIssue> = {
          ...source, field: column.name, ...(sourceIndex === undefined ? {} : { column: sourceIndex + 1 }),
        };
        if (normalized.trimmed) pushIssue(issue("VALUE_TRIMMED", { ...location, severity: "warning" }), row);
        if (normalized.error) pushIssue(issue(normalized.error, location), row);
      }
      if (row.issues.some((item) => item.severity === "error")) row.status = "rejected";
    }
    const duplicates = await collectDuplicates(rows, settings, options);
    if (duplicates === null || options.signal?.aborted) return failed("ABORTED");
    const byRecord = new Map(rows.map((row) => [row.source.row, row]));
    for (const group of duplicates) {
      for (const record of group.rows) {
        const row = byRecord.get(record);
        if (!row) continue;
        const field = group.fields[0];
        const sourceIndex = field === undefined ? undefined : columnByField.get(field);
        pushIssue(issue("DUPLICATE_KEY", {
          ...row.source,
          // The full group belongs on its first issue only; repeating it is quadratic in reports.
          ...(record === group.rows[0] ? { relatedRows: group.rows } : {}),
          ...(field === undefined ? {} : { field }),
          ...(sourceIndex === undefined ? {} : { column: sourceIndex + 1 }),
        }), row);
        row.status = "rejected";
      }
    }
    const accepted = rows.filter((row) => row.status === "accepted").length;
    return {
      version: 1, status: accepted === rows.length ? "valid" : "invalid", complete: true,
      summary: { rows: rows.length, accepted, rejected: rows.length - accepted, warnings: issues.filter((item) => item.severity === "warning").length },
      headers, rows, issues, duplicates,
    };
  } catch (error) {
    if (error instanceof StopValidation) return failed(error.code);
    throw error;
  }
}
