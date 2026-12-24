import { canonicalDecimal, compareDecimal } from "./normalizers.js";
import type { ColumnSchema, ImportConfig, ImportLimits, NumberFormat } from "./types.js";

export class ImportConfigError extends Error {
  readonly code = "INVALID_CONFIG";

  constructor() {
    super("The import configuration is invalid or uses unsupported options.");
    this.name = "ImportConfigError";
  }
}

const defaultLimits: Required<ImportLimits> = {
  maxBytes: 5 * 1024 * 1024,
  maxRows: 10_000,
  maxColumns: 64,
  maxRecordChars: 64 * 1024,
  maxFieldChars: 16 * 1024,
  maxIssues: 1000,
};

const hardLimits: Required<ImportLimits> = {
  maxBytes: 10 * 1024 * 1024,
  maxRows: 100_000,
  maxColumns: 256,
  maxRecordChars: 1024 * 1024,
  maxFieldChars: 64 * 1024,
  maxIssues: 10_000,
};

type Dict = Record<string, unknown>;

function record(value: unknown): Dict {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new ImportConfigError();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new ImportConfigError();
  return value as Dict;
}

function keys(value: Dict, allowed: readonly string[]): void {
  if (Object.keys(value).some((key) => !allowed.includes(key))) throw new ImportConfigError();
}

function flag(value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new ImportConfigError();
  return value;
}

function boundedString(value: unknown, min = 1, max = 256): string {
  if (typeof value !== "string" || value.length < min || value.length > max || /[\0\r\n]/.test(value)) {
    throw new ImportConfigError();
  }
  return value;
}

function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new ImportConfigError();
  }
  return value;
}

function stringArray(value: unknown, max = 256, min = 1): string[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) throw new ImportConfigError();
  return value.map((item) => boundedString(item));
}

export interface ResolvedConfig {
  schema: ColumnSchema[];
  delimiter: string;
  quote: string;
  escape: string;
  headerNormalization: NonNullable<ImportConfig["headerNormalization"]>;
  allowExtraColumns: boolean;
  numberFormat: NumberFormat | undefined;
  dateFormat: ImportConfig["dateFormat"];
  uniqueBy: string[][];
  duplicateNormalization: { trim: boolean; lowercase: boolean };
  limits: Required<ImportLimits>;
  headerLookup: Map<string, number>;
}

export function normalizeHeader(value: string, mode: ResolvedConfig["headerNormalization"]): string {
  if (mode === "exact") return value;
  const trimmed = value.trim();
  return mode === "trim-lowercase" ? trimmed.toLowerCase() : trimmed;
}

export function resolveConfig(value: unknown): ResolvedConfig {
  const input = record(value);
  keys(input, [
    "schema", "delimiter", "quote", "escape", "headerNormalization", "allowExtraColumns",
    "numberFormat", "dateFormat", "uniqueBy", "duplicateNormalization", "limits",
  ]);
  const limits = { ...defaultLimits };
  if (input.limits !== undefined) {
    const supplied = record(input.limits);
    keys(supplied, Object.keys(defaultLimits));
    for (const key of Object.keys(defaultLimits) as (keyof ImportLimits)[]) {
      if (supplied[key] !== undefined) limits[key] = integer(supplied[key], 1, hardLimits[key]);
    }
  }
  const delimiter = input.delimiter === undefined ? "," : boundedString(input.delimiter, 1, 1);
  const quote = input.quote === undefined ? '"' : boundedString(input.quote, 1, 1);
  const escapeChar = input.escape === undefined ? quote : boundedString(input.escape, 1, 1);
  if (delimiter === quote || !['"', "'"].includes(quote) || !['"', "'", "\\"].includes(escapeChar)) {
    throw new ImportConfigError();
  }
  const mode = input.headerNormalization ?? "exact";
  if (mode !== "exact" && mode !== "trim" && mode !== "trim-lowercase") throw new ImportConfigError();

  let numberFormat: NumberFormat | undefined;
  if (input.numberFormat !== undefined) {
    const supplied = record(input.numberFormat);
    keys(supplied, ["decimalSeparator", "groupSeparator"]);
    const decimal = supplied.decimalSeparator;
    const group = supplied.groupSeparator;
    if (decimal !== "." && decimal !== ",") throw new ImportConfigError();
    if (group !== undefined && group !== "." && group !== "," && group !== " ") throw new ImportConfigError();
    if (group === decimal) throw new ImportConfigError();
    numberFormat = group === undefined ? { decimalSeparator: decimal } : { decimalSeparator: decimal, groupSeparator: group };
  }
  const dateFormat = input.dateFormat;
  if (dateFormat !== undefined && dateFormat !== "iso" && dateFormat !== "dmy" && dateFormat !== "mdy") {
    throw new ImportConfigError();
  }
  if (!Array.isArray(input.schema) || input.schema.length === 0 || input.schema.length > limits.maxColumns) {
    throw new ImportConfigError();
  }
  const names = new Set<string>();
  const lookup = new Map<string, number>();
  const schema: ColumnSchema[] = input.schema.map((raw, index) => {
    const column = record(raw);
    keys(column, ["name", "type", "required", "aliases", "trim", "values", "min", "max", "minLength", "maxLength"]);
    const name = boundedString(column.name, 1, 64);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || ["__proto__", "constructor", "prototype"].includes(name) || names.has(name)) {
      throw new ImportConfigError();
    }
    names.add(name);
    const type = column.type;
    if (type !== "string" && type !== "integer" && type !== "decimal" && type !== "boolean" && type !== "date" && type !== "enum") {
      throw new ImportConfigError();
    }
    const out: ColumnSchema = { name, type, required: flag(column.required, true), trim: flag(column.trim, false) };
    const aliases = column.aliases === undefined ? [] : stringArray(column.aliases, 64, 0);
    out.aliases = aliases;
    for (const alias of [name, ...aliases]) {
      const normalized = normalizeHeader(alias, mode);
      if (!normalized || lookup.has(normalized)) throw new ImportConfigError();
      lookup.set(normalized, index);
    }
    if (type === "decimal" && numberFormat === undefined) throw new ImportConfigError();
    if (type === "date" && dateFormat === undefined) throw new ImportConfigError();
    if (type === "enum") {
      out.values = stringArray(column.values);
      if (new Set(out.values).size !== out.values.length) throw new ImportConfigError();
    } else if (column.values !== undefined) throw new ImportConfigError();
    for (const key of ["min", "max"] as const) {
      if (column[key] === undefined) continue;
      if (type !== "integer" && type !== "decimal") throw new ImportConfigError();
      const bound = canonicalDecimal(boundedString(column[key], 1, 1024));
      if (bound === null || (type === "integer" && bound.includes("."))) throw new ImportConfigError();
      out[key] = bound;
    }
    if (out.min !== undefined && out.max !== undefined && compareDecimal(out.min, out.max) > 0) throw new ImportConfigError();
    for (const key of ["minLength", "maxLength"] as const) {
      if (column[key] === undefined) continue;
      if (type !== "string" && type !== "enum") throw new ImportConfigError();
      out[key] = integer(column[key], 0, hardLimits.maxFieldChars);
    }
    if (out.minLength !== undefined && out.maxLength !== undefined && out.minLength > out.maxLength) throw new ImportConfigError();
    return out;
  });
  const uniqueBy: string[][] = [];
  if (input.uniqueBy !== undefined) {
    if (!Array.isArray(input.uniqueBy) || input.uniqueBy.length > 32) throw new ImportConfigError();
    const seen = new Set<string>();
    for (const raw of input.uniqueBy) {
      const fields = stringArray(raw, limits.maxColumns);
      if (new Set(fields).size !== fields.length || fields.some((name) => !names.has(name))) throw new ImportConfigError();
      const key = JSON.stringify([...fields].sort());
      if (seen.has(key)) throw new ImportConfigError();
      seen.add(key);
      uniqueBy.push(fields);
    }
  }
  let duplicateNormalization = { trim: false, lowercase: false };
  if (input.duplicateNormalization !== undefined) {
    const supplied = record(input.duplicateNormalization);
    keys(supplied, ["trim", "lowercase"]);
    duplicateNormalization = { trim: flag(supplied.trim, false), lowercase: flag(supplied.lowercase, false) };
  }
  return {
    schema, delimiter, quote, escape: escapeChar, headerNormalization: mode,
    allowExtraColumns: flag(input.allowExtraColumns, false), numberFormat, dateFormat,
    uniqueBy, duplicateNormalization, limits, headerLookup: lookup,
  };
}
