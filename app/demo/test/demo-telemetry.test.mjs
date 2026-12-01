import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const script = await readFile(new URL("../public/demo-telemetry.js", import.meta.url), "utf8");

function openDemo({ privacy, storageBlocked, beaconAccepted = true } = {}) {
  const requests = [];
  const listeners = new Map();
  let mounted = false;
  let onMount;
  let onMinute;
  runInNewContext(script, {
    window: {},
    navigator: {
      ...privacy,
      sendBeacon(endpoint, body) {
        if (beaconAccepted) requests.push({ endpoint, body: body.text() });
        return beaconAccepted;
      },
    },
    document: {
      currentScript: { dataset: { build: "2.2.0+bcb733e82f46" } },
      getElementById: () => ({ hasChildNodes: () => mounted }),
      addEventListener: (type, handler) => listeners.set(type, handler),
    },
    crypto: { randomUUID: () => "new-tab" },
    sessionStorage: {
      getItem() {
        if (storageBlocked) throw new Error("storage blocked");
        return "existing-tab";
      },
    },
    MutationObserver: class {
      constructor(callback) { onMount = callback; }
      observe() {}
      disconnect() { onMount = undefined; }
    },
    setTimeout() {},
    clearTimeout() {},
    setInterval(callback, period) {
      assert.equal(period, 60_000);
      onMinute = callback;
    },
    Blob,
    fetch(endpoint, { body }) {
      requests.push({ endpoint, body });
      return Promise.resolve();
    },
  });
  return {
    mount() { mounted = true; onMount?.(); },
    interact(isTrusted) { listeners.get("pointerdown")?.({ isTrusted }); },
    minute() { onMinute?.(); },
    async events() {
      return Promise.all(requests.map(async ({ endpoint, body }) => {
        assert.equal(endpoint, "/api/e");
        return JSON.parse(await body);
      }));
    },
  };
}

test("the demo records a mount, one trusted engagement, and only active minutes", async () => {
  const demo = openDemo();
  assert.deepEqual(await demo.events(), []);
  demo.mount();
  demo.interact(false);
  demo.minute();
  demo.interact(true);
  demo.interact(true);
  demo.minute();
  demo.minute();
  assert.deepEqual(await demo.events(), ["boot", "engaged", "active"].map(e => ({
    s: "existing-tab", e, b: "2.2.0+bcb733e82f46",
  })));
});

test("GPC and DNT each disable all demo events", async () => {
  for (const privacy of [{ globalPrivacyControl: true }, { doNotTrack: "1" }]) {
    const demo = openDemo({ privacy });
    demo.mount();
    demo.interact(true);
    demo.minute();
    assert.deepEqual(await demo.events(), []);
  }
});

test("a full beacon queue and blocked storage still allow a single page-scoped session", async () => {
  const demo = openDemo({ beaconAccepted: false, storageBlocked: true });
  demo.mount();
  demo.interact(true);
  const events = await demo.events();
  assert.deepEqual(events.map(event => [event.s, event.e]), [
    ["new-tab", "boot"], ["new-tab", "engaged"],
  ]);
});
