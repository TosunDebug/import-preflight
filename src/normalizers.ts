import type { ColumnSchema, DateFormat, NumberFormat } from "./types-internal.js";
import type { CellValue } from "./types.js";

export function canonicalDecimal(input: string): string | null {
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(input)) return null;
  const negative = input.startsWith("-");
  const unsigned = /^[+-]/.test(input) ? input.slice(1) : input;
  const [whole = "", fraction = ""] = unsigned.split(".");
  const integer = whole.replace(/^0+(?=\d)/, "");
  const decimal = fraction.replace(/0+$/, "");
  const magnitude = integer + (decimal ? "." + decimal : "");
  return negative && magnitude !== "0" ? "-" + magnitude : magnitude;
}

export function compareDecimal(left: string, right: string): number {
  const aNegative = left.startsWith("-");
  const bNegative = right.startsWith("-");
  if (aNegative !== bNegative) return aNegative ? -1 : 1;
  const [aWhole = "", aFraction = ""] = (aNegative ? left.slice(1) : left).split(".");
  const [bWhole = "", bFraction = ""] = (bNegative ? right.slice(1) : right).split(".");
  let order = 0;
  if (aWhole.length !== bWhole.length) order = aWhole.length < bWhole.length ? -1 : 1;
  else if (aWhole !== bWhole) order = aWhole < bWhole ? -1 : 1;
  else {
    const width = Math.max(aFraction.length, bFraction.length);
    const a = aFraction.padEnd(width, "0");
    const b = bFraction.padEnd(width, "0");
    order = a === b ? 0 : a < b ? -1 : 1;
  }
  return aNegative ? -order : order;
}

function parseDecimal(value: string, format: NumberFormat): string | null {
  const sign = /^[+-]/.test(value) ? value[0] ?? "" : "";
  const unsigned = sign ? value.slice(1) : value;
  const parts = unsigned.split(format.decimalSeparator);
  if (parts.length > 2) return null;
  let whole = parts[0] ?? "";
  const fraction = parts[1];
  if (fraction !== undefined && !/^\d+$/.test(fraction)) return null;
  if (format.groupSeparator && whole.includes(format.groupSeparator)) {
    const groups = whole.split(format.groupSeparator);
    if (!/^\d{1,3}$/.test(groups[0] ?? "") || groups.slice(1).some((g) => !/^\d{3}$/.test(g))) {
      return null;
    }
    whole = groups.join("");
  }
  if (!/^\d+$/.test(whole)) return null;
  return canonicalDecimal(sign + whole + (fraction === undefined ? "" : "." + fraction));
}

function parseDate(value: string, format: DateFormat): string | null {
  const pattern = format === "iso" ? /^(\d{4})-(\d{2})-(\d{2})$/ : /^(\d{2})\/(\d{2})\/(\d{4})$/;
  const parts = pattern.exec(value);
  if (!parts) return null;
  const year = Number(format === "iso" ? parts[1] : parts[3]);
  const month = Number(format === "iso" ? parts[2] : format === "dmy" ? parts[2] : parts[1]);
  const day = Number(format === "iso" ? parts[3] : format === "dmy" ? parts[1] : parts[2]);
  if (year < 1 || year > 9999 || month < 1 || month > 12) return null;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day < 1 || day > (days[month - 1] ?? 0)) return null;
  return String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
}

export interface CellResult {
  value: CellValue;
  error?: string;
  trimmed: boolean;
}

export function normalizeCell(
  raw: string,
  column: ColumnSchema,
  numberFormat: NumberFormat | undefined,
  dateFormat: DateFormat | undefined,
): CellResult {
  const text = column.trim ? raw.trim() : raw;
  const trimmed = text !== raw;
  if (text === "") return column.required === false
    ? { value: null, trimmed }
    : { value: null, error: "REQUIRED", trimmed };
  let value: CellValue = text;
  let error: string | undefined;
  switch (column.type) {
    case "string":
      break;
    case "integer":
      value = /^[+-]?\d+$/.test(text) ? canonicalDecimal(text) : null;
      if (value === null) error = "INVALID_INTEGER";
      break;
    case "decimal":
      value = numberFormat ? parseDecimal(text, numberFormat) : null;
      if (value === null) error = "INVALID_DECIMAL";
      break;
    case "boolean":
      value = text === "true" ? true : text === "false" ? false : null;
      if (value === null) error = "INVALID_BOOLEAN";
      break;
    case "date":
      value = dateFormat ? parseDate(text, dateFormat) : null;
      if (value === null) error = "INVALID_DATE";
      break;
    case "enum":
      if (!column.values?.includes(text)) {
        value = null;
        error = "INVALID_ENUM";
      }
      break;
  }
  if (!error && typeof value === "string") {
    if (column.minLength !== undefined && Array.from(value).length < column.minLength) error = "TOO_SHORT";
    if (column.maxLength !== undefined && Array.from(value).length > column.maxLength) error = "TOO_LONG";
    if (column.min !== undefined && compareDecimal(value, column.min) < 0) error = "BELOW_MIN";
    if (column.max !== undefined && compareDecimal(value, column.max) > 0) error = "ABOVE_MAX";
  }
  return error ? { value: null, error, trimmed } : { value, trimmed };
}
