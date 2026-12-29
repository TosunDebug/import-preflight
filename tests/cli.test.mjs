import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const schema = { schema: [{ name: "id", type: "string" }, { name: "qty", type: "integer" }], uniqueBy: [["id"]] };

async function fixture(fn) {
  const root = await mkdtemp(path.join(os.tmpdir(), "import-preflight-cli-"));
  try {
    const directory = path.join(root, "boşluk ve Türkçe Ω");
    await mkdir(directory);
    const input = path.join(directory, "input.csv");
    const config = path.join(directory, "schema.json");
    await writeFile(input, "id,qty\nSYNTHETIC_PRIVATE_CELL,7\n");
    await writeFile(config, JSON.stringify(schema));
    const invoke = (extra = [], options = {}) => spawnSync(process.execPath, [cli, "--input", input, "--config", config, ...extra], { encoding: "utf8", timeout: 15_000, ...options });
    await fn({ root, directory, input, config, invoke });
  } finally {
    await rm(root, { recursive: true });
  }
}

test("summary mode reports counts without rows, headers, duplicates or private values", async () => {
  await fixture(async ({ input, invoke }) => {
    await writeFile(input, "id,qty\nPRIVATE_DUP,1\nPRIVATE_DUP,bad\n");
    const result = invoke(["--summary"]);
    assert.equal(result.status, 1, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.status, "invalid");
    assert.equal(report.complete, true);
    assert.equal(report.summary.rows, 2);
    assert.equal(report.issueCounts.INVALID_INTEGER, 1);
    assert.equal(report.issueCounts.DUPLICATE_KEY, 2);
    assert.equal("rows" in report, false);
    assert.equal("headers" in report, false);
    assert.equal("issues" in report, false);
    assert.equal("duplicates" in report, false);
    assert.ok(!result.stdout.includes("PRIVATE_DUP"));
    for (const args of [["--summary","--format","csv"],["--summary","--include-values"],["--summary","--summary"]]) {
      assert.equal(invoke(args).stderr, "import-preflight: USAGE\n");
    }
  });
});

test("A11 valid CLI uses Unicode/space paths, omits values and never changes source", async () => {
  await fixture(async ({ input, invoke }) => {
    const before = createHash("sha256").update(await readFile(input)).digest("hex");
    const result = invoke();
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.status, "valid");
    assert.equal(report.summary.accepted, 1);
    assert.equal("values" in report.rows[0], false);
    assert.ok(!result.stdout.includes("SYNTHETIC_PRIVATE_CELL"));
    assert.equal(result.stderr, "");
    assert.equal(createHash("sha256").update(await readFile(input)).digest("hex"), before);
    const optedIn = invoke(["--include-values"]);
    assert.equal(optedIn.status, 0);
    assert.equal(JSON.parse(optedIn.stdout).rows[0].values.id, "SYNTHETIC_PRIVATE_CELL");
  });
});

test("piped input is bounded and preserves private default output", async () => {
  await fixture(async ({ config }) => {
    const run = (input, extra = []) => spawnSync(process.execPath, [cli, "--input", "-", "--config", config, ...extra], { input, encoding: "utf8", timeout: 15_000, maxBuffer: 12 * 1024 * 1024 });
    const valid = run("id,qty\nPRIVATE_PIPE_VALUE,7\n");
    assert.equal(valid.status, 0, valid.stderr);
    assert.equal(JSON.parse(valid.stdout).status, "valid");
    assert.ok(!valid.stdout.includes("PRIVATE_PIPE_VALUE"));
    assert.equal(JSON.parse(run("id,qty\nPRIVATE_PIPE_VALUE,7\n", ["--include-values"]).stdout).rows[0].values.id, "PRIVATE_PIPE_VALUE");
    assert.equal(JSON.parse(run("id,qty\nx,broken\n").stdout).issues[0].code, "INVALID_INTEGER");
    const oversized = run("x".repeat(10 * 1024 * 1024 + 1));
    assert.equal(oversized.status, 1);
    assert.equal(oversized.stderr, "import-preflight: INPUT_LIMIT\n");
  });
});

test("cancellation while stdin remains open exits promptly", async () => {
  await fixture(async ({ root, config }) => {
    const preload = path.join(root, "stdin-signal.mjs");
    await writeFile(preload, "const added = (event) => { if (event === 'SIGINT') { process.removeListener('newListener', added); setTimeout(() => process.emit('SIGINT'), 100); } }; process.on('newListener', added);\n");
    const child = spawn(process.execPath, ["--import", pathToFileURL(preload).href, cli, "--input", "-", "--config", config], { stdio: ["pipe", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    const timer = setTimeout(() => child.kill(), 5000);
    const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
    clearTimeout(timer);
    assert.equal(code, 130, stderr);
    assert.equal(stderr, "import-preflight: ABORTED\n");
  });
});

test("A11 duplicate and malformed input return exit 1 with no values", async () => {
  await fixture(async ({ input, invoke }) => {
    await writeFile(input, "id,qty\nsensitive_fixture,1\nsensitive_fixture,2\n");
    const result = invoke();
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).summary.rejected, 2);
    assert.ok(!result.stdout.includes("sensitive_fixture"));
    const csv = invoke(["--format", "csv"]);
    assert.equal(csv.status, 1);
    assert.ok(csv.stdout.includes("DUPLICATE_KEY"));
    assert.ok(!csv.stdout.includes("sensitive_fixture"));
    await writeFile(input, 'id,qty\nx,"bad');
    const malformed = invoke();
    assert.equal(malformed.status, 1);
    assert.equal(JSON.parse(malformed.stdout).issues[0].code, "MALFORMED_CSV");
  });
});

test("A11 usage, JSON, config and IO errors stay fixed and non-sensitive", async () => {
  await fixture(async ({ input, config, invoke }) => {
    for (const args of [["--unknown"], ["--format", "xml"], ["--format", "csv", "--include-values"]]) {
      const result = invoke(args);
      assert.equal(result.status, 2);
      assert.equal(result.stderr, "import-preflight: USAGE\n");
    }
    await writeFile(config, '{"private marker":');
    assert.equal(invoke().stderr, "import-preflight: CONFIG_PARSE_FAILED\n");
    await writeFile(config, JSON.stringify({ ...schema, privateMarker: "secret_fixture" }));
    const invalid = invoke();
    assert.equal(invalid.status, 2);
    assert.equal(invalid.stderr, "import-preflight: INVALID_CONFIG\n");
    assert.ok(!invalid.stderr.includes("secret_fixture"));
    await writeFile(config, JSON.stringify(schema));
    await rm(input);
    const missing = invoke();
    assert.equal(missing.status, 2);
    assert.equal(missing.stderr, "import-preflight: INPUT_READ_FAILED\n");
    assert.ok(!missing.stderr.includes(input));
  });
});

test("A11 declared byte limits and binary encodings remain invalid", async () => {
  await fixture(async ({ input, config, invoke }) => {
    await writeFile(config, JSON.stringify({ ...schema, limits: { maxBytes: 5 } }));
    assert.equal(invoke().status, 1);
    assert.equal(JSON.parse(invoke().stdout).issues[0].code, "BYTE_LIMIT");
    await writeFile(config, JSON.stringify(schema));
    await writeFile(input, new Uint8Array([0xFF, 0xFE, 0x69, 0]));
    const binary = invoke();
    assert.equal(binary.status, 1);
    assert.equal(JSON.parse(binary.stdout).issues[0].code, "INVALID_UTF8");
  });
});

test("A11 CLI cooperatively returns 130 on its real SIGINT handler", async () => {
  await fixture(async ({ root, input, config }) => {
    const preload = path.join(root, "signal.mjs");
    await writeFile(preload, "const added = (event) => { if (event === 'SIGINT') { process.removeListener('newListener', added); queueMicrotask(() => process.emit('SIGINT')); } }; process.on('newListener', added);\n");
    const result = spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, cli, "--input", input, "--config", config], { encoding: "utf8", timeout: 15_000 });
    assert.equal(result.status, 130, result.stderr);
    assert.equal(JSON.parse(result.stdout).status, "aborted");
    assert.equal(JSON.parse(result.stdout).summary.accepted, 0);
  });
});

test("A11 help and version are usable without file IO", async () => {
  const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const help = spawnSync(process.execPath, [cli, "--help"], { encoding: "utf8" });
  assert.equal(help.status, 0);
  assert.ok(help.stdout.includes("--include-values"));
  assert.equal(help.stdout.split("\n", 1)[0], `Import Preflight ${manifest.version}`);
  const version = spawnSync(process.execPath, [cli, "--version"], { encoding: "utf8" });
  assert.equal(version.status, 0);
  assert.equal(version.stdout.trim(), manifest.version);
});
