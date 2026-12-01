// The web demo sends only a tab-scoped session ID, an event name, and a build stamp.
(() => {
  const dnt = navigator.doNotTrack || window.doNotTrack || navigator.msDoNotTrack;
  if (navigator.globalPrivacyControl === true || dnt === "1" || dnt === "yes") return;

  const build = document.currentScript.dataset.build;
  const root = document.getElementById("root");
  if (!root) return;

  function getSessionId() {
    const key = "tfstudio.demo.sid";
    const id = crypto.randomUUID();
    try {
      const previous = sessionStorage.getItem(key);
      if (previous) return previous;
      sessionStorage.setItem(key, id);
    } catch {
      // When storage is blocked, one ID still covers all events for this page.
    }
    return id;
  }

  const sessionId = getSessionId();
  let sent = 0;
  const endpoint = "/api/e";
  const contentType = "application/json";

  function send(name) {
    if (sent >= 120) return;
    sent += 1;
    const body = JSON.stringify({ s: sessionId, e: name, b: build });
    try {
      if (navigator.sendBeacon?.(endpoint, new Blob([body], { type: contentType }))) return;
    } catch {
      // Try fetch if the browser cannot queue the beacon.
    }
    fetch(endpoint, {
      method: "POST",
      body,
      keepalive: true,
      headers: { "Content-Type": contentType },
    }).catch(() => {});
  }

  if (root.hasChildNodes()) {
    send("boot");
  } else {
    const observer = new MutationObserver(() => {
      if (!root.hasChildNodes()) return;
      observer.disconnect();
      clearTimeout(mountTimeout);
      send("boot");
    });
    observer.observe(root, { childList: true });
    const mountTimeout = setTimeout(() => observer.disconnect(), 60_000);
  }

  let engaged = false;
  let interacted = false;
  function onInteraction(event) {
    if (!event.isTrusted) return;
    interacted = true;
    if (engaged) return;
    engaged = true;
    send("engaged");
  }

  for (const type of ["pointerdown", "keydown", "change"]) {
    document.addEventListener(type, onInteraction, { capture: true, passive: true });
  }
  setInterval(() => {
    if (!interacted) return;
    interacted = false;
    send("active");
  }, 60_000);
})();
