export type ColumnType = "string" | "integer" | "decimal" | "boolean" | "date" | "enum";
export type CellValue = string | boolean | null;

export interface ColumnSchema {
  name: string;
  type: ColumnType;
  required?: boolean;
  aliases?: readonly string[];
  trim?: boolean;
  values?: readonly string[];
  min?: string;
  max?: string;
  minLength?: number;
  maxLength?: number;
}

export interface NumberFormat {
  decimalSeparator: "." | ",";
  groupSeparator?: "." | "," | " ";
}

export interface ImportLimits {
  maxBytes?: number;
  maxRows?: number;
  maxColumns?: number;
  maxRecordChars?: number;
  maxFieldChars?: number;
  maxIssues?: number;
}

export interface ImportConfig {
  schema: readonly ColumnSchema[];
  delimiter?: string;
  quote?: string;
  escape?: string;
  headerNormalization?: "exact" | "trim" | "trim-lowercase";
  allowExtraColumns?: boolean;
  numberFormat?: NumberFormat;
  dateFormat?: "iso" | "dmy" | "mdy";
  uniqueBy?: readonly (readonly string[])[];
  duplicateNormalization?: { trim?: boolean; lowercase?: boolean };
  limits?: ImportLimits;
}

export interface SourcePosition {
  /** Logical CSV record, including header record 1. */
  row: number;
  /** One-based physical first line. */
  line: number;
  /** One-based physical last line. */
  lineEnd: number;
}

export interface ImportIssue {
  code: string;
  severity: "error" | "warning";
  message: string;
  row?: number;
  line?: number;
  lineEnd?: number;
  /** One-based CSV field ordinal; not a character offset. */
  column?: number;
  field?: string;
  relatedRows?: number[];
}

export interface HeaderMapping {
  column: number;
  field: string | null;
}

export interface RowResult {
  source: SourcePosition;
  status: "accepted" | "rejected";
  values: Record<string, CellValue>;
  issues: ImportIssue[];
}

export interface DuplicateGroup {
  fields: string[];
  rows: number[];
}

export interface ImportReport {
  version: 1;
  status: "valid" | "invalid" | "aborted";
  complete: boolean;
  summary: { rows: number; accepted: number; rejected: number; warnings: number };
  headers: HeaderMapping[];
  rows: RowResult[];
  issues: ImportIssue[];
  duplicates: DuplicateGroup[];
}

export interface ValidateOptions {
  signal?: AbortSignal;
}

export interface JsonReportOptions {
  includeValues?: boolean;
}
