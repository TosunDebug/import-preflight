import { build } from "esbuild";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";

await mkdir("dist", { recursive: true });
const shared = { bundle: true, sourcemap: false, target: "es2022", logLevel: "warning", legalComments: "eof" };
const dependencies = ["csv-parse/sync", "csv-stringify/sync"];
await build({ ...shared, entryPoints: ["src/index.ts"], outfile: "dist/index.js", format: "esm", platform: "node", external: dependencies });
await build({ ...shared, entryPoints: ["src/index.ts"], outfile: "dist/index.cjs", format: "cjs", platform: "node", external: dependencies });
await build({
  ...shared, entryPoints: ["src/index.ts"], outfile: "dist/browser.js", format: "esm", platform: "browser",
  alias: { "csv-parse/sync": "csv-parse/browser/esm/sync", "csv-stringify/sync": "csv-stringify/browser/esm/sync" },
});
const declarations = spawnSync(process.execPath, ["node_modules/typescript/bin/tsc", "--emitDeclarationOnly"], { stdio: "inherit" });
if (declarations.status !== 0) process.exit(declarations.status ?? 1);
await mkdir("dist/types-cjs", { recursive: true });
for (const name of await readdir("dist/types")) {
  if (!name.endsWith(".d.ts")) continue;
  const text = await readFile(path.join("dist/types", name), "utf8");
  await writeFile(path.join("dist/types-cjs", name.replace(/\.d\.ts$/, ".d.cts")), text.replaceAll(/(from\s+["']\.\/[^"']+)\.js(["'])/g, "$1.cjs$2"));
}
const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
await build({
  ...shared, entryPoints: ["src/cli.ts"], outfile: "dist/cli.js", format: "esm", platform: "node",
  external: ["./index.js"], define: { PACKAGE_VERSION: JSON.stringify(version) },
});
console.log("Built Node ESM/CJS, browser ESM and declarations.");
