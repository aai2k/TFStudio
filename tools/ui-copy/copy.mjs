// Brings the JavaScript TFStudio's renderer files into app/src/.
//
// app/src mirrors the JavaScript app's src/ folder. This script starts from the
// entry files listed in config.json, follows every import, and copies each file
// that app/src does not have yet from the JavaScript tree. A file already in
// app/src is never overwritten: it may have been changed at the seam where the
// Rust backend takes over, so the script reads its imports from app/src instead.
//
// Files named under "leave" are never copied. An import of one of them is
// listed at the end, and has to be removed from the importing file or answered
// by a file written by hand at that path.
//
// Usage: node tools/ui-copy/copy.mjs [--dry]
// The JavaScript tree is ../TFStudio Open-source GH/TFStudio, or TFSTUDIO_JS_DIR.
// It is only read.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..");
const jsRoot = path.join(
  process.env.TFSTUDIO_JS_DIR ?? path.resolve(repo, "..", "TFStudio Open-source GH", "TFStudio"),
  "src",
);
const appRoot = path.join(repo, "app", "src");
const config = JSON.parse(fs.readFileSync(path.join(here, "config.json"), "utf8"));
const dry = process.argv.includes("--dry");
const leave = new Set(config.leave);

const importPattern =
  /(?:import|export)\s+(?:[^'"`;]*?\s+from\s+)?['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g;

const visited = new Set();
const parentOf = new Map();
const copied = [];
const missing = [];
const leftButImported = [];

function rel(file, root) {
  return path.relative(root, file).split(path.sep).join("/");
}

function visit(relPath, importedBy) {
  if (visited.has(relPath)) return;
  visited.add(relPath);
  parentOf.set(relPath, importedBy);
  const inApp = path.join(appRoot, relPath);
  const inJs = path.join(jsRoot, relPath);
  let text;
  if (fs.existsSync(inApp)) {
    text = fs.readFileSync(inApp, "utf8");
  } else if (leave.has(relPath)) {
    leftButImported.push(`${relPath}  <- ${importedBy}`);
    return;
  } else if (fs.existsSync(inJs)) {
    text = fs.readFileSync(inJs, "utf8");
    copied.push(`${relPath}  <- ${importedBy}`);
    if (!dry) {
      fs.mkdirSync(path.dirname(inApp), { recursive: true });
      fs.copyFileSync(inJs, inApp);
    }
  } else {
    missing.push(`${relPath}  <- ${importedBy}`);
    return;
  }
  if (!relPath.endsWith(".js")) return;
  importPattern.lastIndex = 0;
  let match;
  while ((match = importPattern.exec(text))) {
    const target = path.resolve(path.dirname(path.join(jsRoot, relPath)), match[1] ?? match[2]);
    visit(rel(target, jsRoot), relPath);
  }
}

// --seed a.js b.js: copy just these files, without following their imports, so
// they can be changed before the rest of the tree is brought in.
const seedAt = process.argv.indexOf("--seed");
if (seedAt >= 0) {
  for (const file of process.argv.slice(seedAt + 1)) {
    const to = path.join(appRoot, file);
    if (fs.existsSync(to)) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(jsRoot, file), to);
    console.log("seeded " + file);
  }
  process.exit(0);
}

for (const entry of config.entries) visit(entry, "entry");
for (const asset of config.assets) {
  const from = path.join(jsRoot, asset);
  const to = path.join(appRoot, asset);
  if (!fs.existsSync(to) && fs.existsSync(from)) {
    copied.push(asset);
    if (!dry) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
  }
}

// --why <file> prints the chain of imports that reaches a file.
const whyAt = process.argv.indexOf("--why");
if (whyAt >= 0) {
  let at = process.argv[whyAt + 1];
  const chain = [];
  while (at && at !== "entry" && parentOf.has(at)) {
    chain.push(at);
    at = parentOf.get(at);
  }
  console.log(chain.join("\n  <- "));
  process.exit(0);
}

// --prune lists the files of app/src that no import reaches from the entries, and with
// --delete removes those that git does not track yet (a file copied in by mistake). A file
// git tracks is only listed.
if (process.argv.includes("--prune")) {
  const keep = ["backend/", "main.js", "globals.js", "styles.css", "vite-env.d.ts"];
  const orphans = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (full.endsWith(".js")) {
        const relPath = rel(full, appRoot);
        if (!visited.has(relPath) && !keep.some((k) => relPath.startsWith(k))) orphans.push(relPath);
      }
    }
  };
  walk(appRoot);
  for (const file of orphans) {
    const tracked = spawnSync("git", ["ls-files", "--error-unmatch", path.join("app", "src", file)], {
      cwd: repo,
      stdio: "ignore",
    }).status === 0;
    const remove = process.argv.includes("--delete") && !tracked;
    if (remove) fs.rmSync(path.join(appRoot, file));
    console.log(`${remove ? "deleted" : tracked ? "tracked, kept" : "orphan"}: ${file}`);
  }
  process.exit(0);
}

console.log(`${dry ? "would copy" : "copied"} ${copied.length} files`);
for (const file of copied) console.log("  " + file);
if (leftButImported.length) {
  console.log("imported but left out (remove the import or write the file):");
  for (const line of leftButImported) console.log("  " + line);
}
if (missing.length) {
  console.log("imported but in neither tree:");
  for (const line of missing) console.log("  " + line);
}
