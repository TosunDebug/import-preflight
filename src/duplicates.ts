import type { ResolvedConfig } from "./config.js";
import type { DuplicateGroup, RowResult, ValidateOptions } from "./types.js";

export async function collectDuplicates(
  rows: RowResult[],
  settings: ResolvedConfig,
  options: ValidateOptions,
): Promise<DuplicateGroup[] | null> {
  const groups: DuplicateGroup[] = [];
  for (const fields of settings.uniqueBy) {
    const keyed = new Map<string, number[]>();
    for (let index = 0; index < rows.length; index++) {
      if (index % 256 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (options.signal?.aborted) return null;
      const row = rows[index];
      if (!row) continue;
      const values = fields.map((field) => row.values[field]);
      if (values.some((value) => value === null || value === undefined)) continue;
      const tuple = values.map((value) => {
        if (typeof value !== "string") return value;
        const trimmed = settings.duplicateNormalization.trim ? value.trim() : value;
        return settings.duplicateNormalization.lowercase ? trimmed.toLowerCase() : trimmed;
      });
      // Structured tuples distinguish values containing separators and boolean/string values.
      const key = JSON.stringify(tuple);
      const members = keyed.get(key);
      if (members) members.push(row.source.row);
      else keyed.set(key, [row.source.row]);
    }
    for (const members of keyed.values()) {
      if (members.length > 1) groups.push({ fields: [...fields], rows: members });
    }
  }
  return groups;
}
