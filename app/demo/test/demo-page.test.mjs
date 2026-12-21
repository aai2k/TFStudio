import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the demo has a landing page before the editor mounts", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /<meta name="description" content="[^"]+"/);
  assert.match(html, /<link rel="canonical" href="https:\/\/tfstudio\.xyz\/demo\/"/);
  assert.match(html, /<h1>[^<]+<\/h1>/);
  // The telemetry script counts the first child of #root as a successful boot.
  assert.ok(html.includes('<div id="root"></div>'));
});
