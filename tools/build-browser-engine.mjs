import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = path.join(root, "target", "wasm32-unknown-unknown", "release", "tf_app_lib.wasm");
const generated = path.join(root, "app", "demo", "generated");
const lock = readFileSync(path.join(root, "Cargo.lock"), "utf8");
const version = /^name = "wasm-bindgen"\r?\nversion = "([^"]+)"/m.exec(lock)?.[1];

function run(command, args, options = {}) {
  const child = spawnSync(command, args, { cwd: root, encoding: "utf8", stdio: options.capture ? "pipe" : "inherit", env: options.env });
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error(command + " failed during the browser engine build.");
  return child.stdout?.trim();
}

if (!version || run("wasm-bindgen", ["--version"], { capture: true }) !== "wasm-bindgen " + version) {
  throw new Error("Install the version from Cargo.lock with cargo install --locked wasm-bindgen-cli --version " + version);
}
run("cargo", ["build", "--locked", "--release", "--lib", "-p", "tf-app", "--target", "wasm32-unknown-unknown", "--target-dir", path.join(root, "target")], {
  env: { ...process.env, CARGO_PROFILE_RELEASE_STRIP: "debuginfo" },
});
run("wasm-bindgen", ["--target", "web", "--out-dir", generated, output]);
