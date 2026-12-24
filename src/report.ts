import { stringify } from "csv-stringify/sync";
import type { ImportReport, JsonReportOptions } from "./types.js";

/** Cell values are omitted unless the caller explicitly requests them. */
export function reportToJson(report: ImportReport, options: JsonReportOptions = {}): string {
  const rows = report.rows.map((row) => options.includeValues === true
    ? row
    : { source: row.source, status: row.status, issues: row.issues });
  return JSON.stringify({ ...report, rows }, null, 2) + "\n";
}

/** Metadata only; never exports source or normalized cell values. */
export function issuesToCsv(report: ImportReport): string {
  return stringify(report.issues.map((item) => ({
    severity: item.severity, code: item.code, row: item.row ?? "",
    line: item.line ?? "", lineEnd: item.lineEnd ?? "",
    column: item.column ?? "", field: item.field ?? "",
    relatedRows: item.relatedRows?.join(";") ?? "", message: item.message,
  })), {
    header: true,
    columns: ["severity", "code", "row", "line", "lineEnd", "column", "field", "relatedRows", "message"],
    escape_formulas: true,
    record_delimiter: "\r\n",
  });
}
