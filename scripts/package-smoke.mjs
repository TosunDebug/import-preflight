import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";

const root = process.cwd();
const npmCli = process.env.npm_execpath;
assert.ok(npmCli, "Use npm run test:package so the current npm CLI path is explicit.");
await mkdir(".tmp", { recursive: true });
const scratch = await mkdtemp(path.join(root, ".tmp", "package-consumer-"));
const consumer = await mkdtemp(path.join(os.tmpdir(), "import-preflight-consumer spaces Ω-"));
await writeFile(path.join(scratch, "consumer-location.json"), JSON.stringify({ consumer, created_at_utc: new Date().toISOString(), owner: "this package-smoke invocation" }, null, 2));
const userConfig = path.join(scratch, "npm-public-user.rc");
const globalConfig = path.join(scratch, "npm-public-global.rc");
await writeFile(userConfig, "");
await writeFile(globalConfig, "");
const env = {};
for (const key of ["PATH", "Path", "SYSTEMROOT", "SystemRoot", "WINDIR", "windir", "COMSPEC", "ComSpec", "PATHEXT", "TEMP", "TMP", "OS", "SYSTEMDRIVE", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS"]) {
  if (process.env[key] !== undefined) env[key] = process.env[key];
}
Object.assign(env, {
  npm_config_userconfig: userConfig,
  npm_config_globalconfig: globalConfig,
  npm_config_registry: "https://registry.npmjs.org/",
  npm_config_fund: "false",
  npm_config_update_notifier: "false",
  CI: "1",
});
if (process.env.npm_config_cache) env.npm_config_cache = process.env.npm_config_cache;
const commands = [];
function run(args, cwd = root, expected = 0) {
  const result = spawnSync(process.execPath, args, { cwd, env, encoding: "utf8", timeout: 120_000, maxBuffer: 4 * 1024 * 1024 });
  commands.push({ argv: args.map((arg) => arg.startsWith(root) ? path.relative(root, arg) : arg), cwd: path.relative(root, cwd) || ".", exit: result.status });
  assert.equal(result.status, expected, (result.stderr || result.stdout || result.error?.message || "Command failed").slice(-4000));
  return result.stdout;
}
run(["scripts/build.mjs"]);
const packed = JSON.parse(run([npmCli, "pack", "--json", "--ignore-scripts", "--pack-destination", scratch]));
assert.equal(packed.length, 1);
const pack = packed[0];
const packageJson = JSON.parse(await readFile("package.json", "utf8"));
assert.equal(pack.name, packageJson.name);
assert.equal(pack.version, packageJson.version);
for (const file of pack.files) {
  assert.ok(["package.json", "README.md", "LICENSE", "NOTICE", "CHANGELOG.md", "CONTRIBUTING.md", "SECURITY.md"].includes(file.path) ||
    ["dist/", "docs/", "examples/"].some((prefix) => file.path.startsWith(prefix)), "Unexpected archive path: " + file.path);
}
for (const required of ["LICENSE", "NOTICE", "README.md", "CONTRIBUTING.md", "SECURITY.md", "docs/README.tr.md", "dist/index.js", "dist/index.cjs", "dist/browser.js", "dist/cli.js", "dist/types/index.d.ts", "dist/types-cjs/index.d.cts"]) {
  assert.ok(pack.files.some((file) => file.path === required), "Missing archive path: " + required);
}
const tarball = path.join(scratch, pack.filename);
await writeFile(path.join(consumer, "package.json"), JSON.stringify({ name: "synthetic-import-preflight-consumer", version: "1.0.0", private: true }));
run([npmCli, "install", "--ignore-scripts", "--no-audit", "--no-fund", "--save-exact", tarball], consumer);
for (const dependency of ["csv-parse", "csv-stringify"]) {
  const installed = JSON.parse(await readFile(path.join(consumer, "node_modules", dependency, "package.json"), "utf8"));
  assert.equal(installed.version, packageJson.dependencies[dependency]);
}
await writeFile(path.join(consumer, "esm.mjs"), [
  'import assert from "node:assert/strict";',
  'import {validateCsv} from "@tosundebug/import-preflight";',
  'const report = await validateCsv("amount\\n9007199254740993.01\\n", {schema:[{name:"amount",type:"decimal"}],numberFormat:{decimalSeparator:"."}});',
  'assert.equal(report.status,"valid"); assert.equal(report.rows[0].values.amount,"9007199254740993.01");',
].join("\n"));
const common = [
  'const assert = require("node:assert/strict");',
  'const {validateCsv} = require("@tosundebug/import-preflight");',
  'validateCsv("id\\nx\\nx\\n",{schema:[{name:"id",type:"string"}],uniqueBy:[["id"]]}).then(report => {assert.equal(report.summary.rejected,2); assert.equal(report.status,"invalid");}).catch(error => {console.error(error);process.exitCode=1;});',
].join("\n");
await writeFile(path.join(consumer, "cjs.cjs"), common);
await writeFile(path.join(consumer, "default.js"), common);
run(["esm.mjs"], consumer);
run(["cjs.cjs"], consumer);
run(["default.js"], consumer);
await writeFile(path.join(consumer, "types.mts"), [
  'import {validateCsv, type ImportConfig, type ImportReport} from "@tosundebug/import-preflight";',
  'const config: ImportConfig = {schema:[{name:"id",type:"string"}]};',
  'const result: Promise<ImportReport> = validateCsv("id\\nx",config); void result;',
  '// @ts-expect-error unknown schema types must remain a type error',
  'const bad: ImportConfig = {schema:[{name:"id",type:"currency"}]}; void bad;',
].join("\n"));
await writeFile(path.join(consumer, "types.cts"), [
  'import api = require("@tosundebug/import-preflight");',
  'const config: api.ImportConfig = {schema:[{name:"id",type:"string"}]};',
  'const result: Promise<api.ImportReport> = api.validateCsv("id\\nx",config); void result;',
  '// @ts-expect-error options must not degrade to any for require consumers',
  'const bad: api.ImportConfig = {schema:[{name:"id",type:"currency"}]}; void bad;',
].join("\n"));
await writeFile(path.join(consumer, "tsconfig.json"), JSON.stringify({ compilerOptions: { noEmit: true, strict: true, module: "NodeNext", moduleResolution: "NodeNext", target: "ES2022", lib: ["ES2022", "DOM"], types: [] }, files: ["types.mts", "types.cts"] }, null, 2));
run([path.join(root, "node_modules/typescript/bin/tsc"), "--project", "tsconfig.json"], consumer);
const version = run([npmCli, "exec", "--offline", "--yes=false", "--", "import-preflight", "--version"], consumer).trim();
assert.equal(version, packageJson.version);
run(["node_modules/@tosundebug/import-preflight/examples/demo.mjs"], consumer);
const installedExamples = "node_modules/@tosundebug/import-preflight/examples/";
const validCli = JSON.parse(run([npmCli, "exec", "--offline", "--yes=false", "--", "import-preflight", "--input", installedExamples + "valid.csv", "--config", installedExamples + "config.json"], consumer));
assert.equal(validCli.status, "valid");
assert.equal("values" in validCli.rows[0], false);
const invalidCli = run([npmCli, "exec", "--offline", "--yes=false", "--", "import-preflight", "--input", installedExamples + "invalid.csv", "--config", installedExamples + "config.json", "--format", "csv"], consumer, 1);
assert.ok(invalidCli.includes("DUPLICATE_KEY"));
assert.ok(!invalidCli.includes("0007"));
const fence = String.fromCharCode(96).repeat(3);
function quickstart(markdown) {
  const normalized = markdown.replaceAll("\r\n", "\n");
  const begin = normalized.indexOf(fence + "js\n");
  assert.ok(begin >= 0);
  const end = normalized.indexOf(fence, begin + fence.length + 3);
  assert.ok(end > begin);
  return normalized.slice(begin + fence.length + 3, end);
}
const english = quickstart(await readFile("README.md", "utf8"));
const turkish = quickstart(await readFile("docs/README.tr.md", "utf8"));
assert.equal(english, turkish, "EN/TR API examples must stay identical");
await writeFile(path.join(consumer, "quickstart.mjs"), english);
const quickstartOutput = run(["quickstart.mjs"], consumer);
assert.ok(quickstartOutput.includes("valid"));
assert.ok(quickstartOutput.includes("1234.56"));
const receipt = {
  result: "PASS", package: pack.name, version: pack.version,
  archive: path.relative(root, tarball), sha256: createHash("sha256").update(await readFile(tarball)).digest("hex"),
  npm_integrity: pack.integrity, files: pack.files.map(({ path: filePath, size }) => ({ path: filePath, size })),
  install: "fresh tarball install; public registry dependencies; install scripts disabled; empty npm configs",
  consumer: path.relative(root, consumer), runtime_checks: ["ESM", "CommonJS", "no-type .js", "ESM TypeScript", "CommonJS TypeScript", "installed npm bin", "installed example", "installed CLI valid/invalid examples", "identical EN/TR API quickstart"],
  commands, node: process.version, completed_at_utc: new Date().toISOString(),
  registry_release: "NOT_PUBLISHED; this verifies a local archive only",
};
await writeFile(path.join(scratch, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n");
console.log(JSON.stringify({ result: "PASS", version: receipt.version, checks: receipt.runtime_checks.length, archive: receipt.archive, sha256: receipt.sha256, receipt: path.relative(root, path.join(scratch, "receipt.json")) }));
