// Writes the TypeScript types of everything that crosses into the UI.
//
// The types are generated from the Rust structs by ts-rs, into
// `src/backend/types/`. `npm run types` regenerates them. `npm run types:check`
// generates them again into a scratch folder and fails when the committed files
// differ, so a Rust struct changed without regenerating cannot pass `npm run check`.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoDir = resolve(appDir, "..");
const typesDir = join(appDir, "src", "backend", "types");
const scratchDir = join(repoDir, "target", "types-check");
const check = process.argv.includes("--check");

const outDir = check ? scratchDir : typesDir;
if (check) rmSync(scratchDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

// ts-rs writes one file per exported type when its generated tests run.
const run = spawnSync("cargo", ["test", "--locked", "-p", "tf-app", "-p", "tf-stress", "--features", "tf-stress/ts", "--lib", "export_bindings"], {
  cwd: repoDir,
  stdio: "inherit",
  env: { ...process.env, TS_RS_EXPORT_DIR: outDir },
});
if (run.error?.code === "ENOENT") {
  console.error("cargo is not on the PATH. In PowerShell run: . .\\tools\\env.ps1");
  process.exit(1);
}
if (run.status !== 0) process.exit(run.status ?? 1);

if (!check) process.exit(0);

const read = (dir) =>
  new Map(
    existsSync(dir)
      ? readdirSync(dir).map((name) => [name, readFileSync(join(dir, name), "utf8").replace(/\r\n/g, "\n")])
      : [],
  );
const fresh = read(scratchDir);
const committed = read(typesDir);
const stale = [...new Set([...fresh.keys(), ...committed.keys()])]
  .filter((name) => fresh.get(name) !== committed.get(name))
  .sort();

if (stale.length > 0) {
  console.error(`\nGenerated types are out of date: ${stale.join(", ")}`);
  console.error("Run `npm run types` in app/ and commit the result.");
  process.exit(1);
}
console.log(`Generated types are current (${fresh.size} files).`);
