// Drives the WebView2 window of the running app through the DevTools protocol.
//   node tools/drive-app/cdp.mjs <port> <script.js> [screenshot.png]
// The script is a JavaScript expression run in the page; its value is printed as JSON.
import { readFileSync, writeFileSync } from "node:fs";

const [port, scriptPath, shot] = process.argv.slice(2);
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
// The main window, which is the page the app serves: not a tool torn out of it nor the drag
// preview, which are blank pages of their own.
const page = targets.find((t) => t.type === "page" && /^https?:/.test(t.url));
if (!page) throw new Error("no page target: " + JSON.stringify(targets.map((t) => t.type)));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let id = 0;
const pending = new Map();
ws.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); }
};
const send = (method, params = {}) => new Promise((resolve) => {
  const mine = ++id;
  pending.set(mine, resolve);
  ws.send(JSON.stringify({ id: mine, method, params }));
});

if (scriptPath && scriptPath !== "-") {
  const expression = readFileSync(scriptPath, "utf8");
  const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  console.log(JSON.stringify(result.result?.result?.value ?? result.result, null, 1));
  if (result.result?.exceptionDetails) console.log("EXCEPTION", JSON.stringify(result.result.exceptionDetails));
}
if (shot) {
  const image = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(shot, Buffer.from(image.result.data, "base64"));
  console.log("screenshot", shot);
}
ws.close();
