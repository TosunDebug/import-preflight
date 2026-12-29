#!/usr/bin/env node
import { open } from "node:fs/promises";
import { ImportConfigError, issuesToCsv, reportToJson, validateCsv } from "./index.js";
import type { ImportConfig } from "./index.js";

declare const PACKAGE_VERSION: string;

const help = [
  `Import Preflight ${PACKAGE_VERSION}`,
  "Usage: import-preflight --input file.csv|- --config schema.json [--format json|csv] [--include-values|--summary]",
  "",
  "Validate local UTF-8 CSV without importing or modifying it.",
  "Use --input - to read CSV from standard input.",
  "Default JSON omits cell values. --include-values explicitly includes normalized values.",
  "--summary emits only totals and issue-code counts, without row metadata or values.",
  "CSV output contains escaped issue metadata only.",
  "Exit: 0 valid, 1 invalid data, 2 usage/config/IO, 130 cancellation.",
  "",
].join("\n");

class CliError extends Error {
  constructor(readonly code: string, readonly exitCode = 2) {
    super(code);
  }
}

interface Arguments {
  input: string;
  config: string;
  format: "json" | "csv";
  includeValues: boolean;
  summary: boolean;
}

function argumentsFrom(argv: string[]): Arguments {
  const values = new Map<string, string>();
  let includeValues = false;
  let summary = false;
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === "--summary") {
      if (summary) throw new CliError("USAGE");
      summary = true;
    } else if (key === "--include-values") {
      if (includeValues) throw new CliError("USAGE");
      includeValues = true;
    } else if (key === "--input" || key === "--config" || key === "--format") {
      const next = argv[++i];
      if (next === undefined || next === "" || values.has(key)) throw new CliError("USAGE");
      values.set(key, next);
    } else {
      throw new CliError("USAGE");
    }
  }
  const input = values.get("--input");
  const config = values.get("--config");
  const format = values.get("--format") ?? "json";
  if (!input || !config || (format !== "json" && format !== "csv") || (includeValues && format === "csv") ||
      (summary && (includeValues || format !== "json"))) {
    throw new CliError("USAGE");
  }
  return { input, config, format, includeValues, summary };
}

async function readBounded(file: string, maxBytes: number, kind: "INPUT" | "CONFIG"): Promise<Uint8Array> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(file, "r");
  } catch {
    throw new CliError(kind + "_READ_FAILED");
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new CliError(kind + "_READ_FAILED");
    if (stat.size > maxBytes) throw new CliError(kind + "_LIMIT", kind === "INPUT" ? 1 : 2);
    const chunks: Buffer[] = [];
    let total = 0;
    while (true) {
      const buffer = Buffer.alloc(Math.min(64 * 1024, maxBytes + 1 - total));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > maxBytes) throw new CliError(kind + "_LIMIT", kind === "INPUT" ? 1 : 2);
      chunks.push(buffer.subarray(0, bytesRead));
    }
    return Buffer.concat(chunks, total);
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError(kind + "_READ_FAILED");
  } finally {
    await handle.close();
  }
}

async function readStdinBounded(maxBytes: number, signal: AbortSignal): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let total = 0;
  const interrupt = (): void => { process.stdin.destroy(); };
  signal.addEventListener("abort", interrupt, { once: true });
  try {
    if (signal.aborted) throw new CliError("ABORTED", 130);
    for await (const chunk of process.stdin) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      total += bytes.length;
      if (total > maxBytes) throw new CliError("INPUT_LIMIT", 1);
      chunks.push(bytes);
      if (signal.aborted) throw new CliError("ABORTED", 130);
    }
    if (signal.aborted) throw new CliError("ABORTED", 130);
    return Buffer.concat(chunks, total);
  } catch (error) {
    if (signal.aborted) throw new CliError("ABORTED", 130);
    if (error instanceof CliError) throw error;
    throw new CliError("INPUT_READ_FAILED");
  } finally {
    signal.removeEventListener("abort", interrupt);
  }
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  if (argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h")) {
    process.stdout.write(help);
    return 0;
  }
  if (argv.length === 1 && argv[0] === "--version") {
    process.stdout.write(`${PACKAGE_VERSION}\n`);
    return 0;
  }
  const args = argumentsFrom(argv);
  const controller = new AbortController();
  const interrupt = (): void => controller.abort();
  process.on("SIGINT", interrupt);
  try {
    const configBytes = await readBounded(args.config, 256 * 1024, "CONFIG");
    let config: ImportConfig;
    try {
      config = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(configBytes)) as ImportConfig;
    } catch {
      throw new CliError("CONFIG_PARSE_FAILED");
    }
    const input = args.input === "-" ? await readStdinBounded(10 * 1024 * 1024, controller.signal)
      : await readBounded(args.input, 10 * 1024 * 1024, "INPUT");
    const report = await validateCsv(input, config, { signal: controller.signal });
    if (args.summary) {
      const issueCounts: Record<string, number> = Object.create(null) as Record<string, number>;
      for (const issue of report.issues) issueCounts[issue.code] = (issueCounts[issue.code] ?? 0) + 1;
      process.stdout.write(JSON.stringify({ version: report.version, status: report.status, complete: report.complete,
        summary: report.summary, issueCounts }, null, 2) + "\n");
    } else {
      process.stdout.write(args.format === "csv" ? issuesToCsv(report) : reportToJson(report, { includeValues: args.includeValues }));
    }
    return report.status === "valid" ? 0 : report.status === "aborted" ? 130 : 1;
  } finally {
    process.removeListener("SIGINT", interrupt);
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  const code = error instanceof ImportConfigError ? error.code : error instanceof CliError ? error.code : "INTERNAL_ERROR";
  process.stderr.write("import-preflight: " + code + "\n");
  process.exitCode = error instanceof CliError ? error.exitCode : 2;
}
