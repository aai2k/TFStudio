/** Exercise the installed desktop's real profile, project folder, and editor over Chromium's local debug port. */
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { basename, dirname, join, normalize } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const [phase, exe, expectedVersion, data, sessionFile, stateFile, count] = process.argv.slice(2);
const rust = ['rust', 'relocated'].includes(phase);

async function until(read, description, timeout = 45000) {
  const limit = Date.now() + timeout;
  while (Date.now() < limit) {
    const result = await read();
    if (result) return result;
    await pause(150);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function freePort() {
  const server = createServer();
  await new Promise((ready, fail) => server.once('error', fail).listen(0, '127.0.0.1', ready));
  const port = server.address().port;
  await new Promise(done => server.close(done));
  return port;
}

async function evaluator(url) {
  const socket = new WebSocket(url);
  await new Promise((ready, fail) => Object.assign(socket, { onopen: ready, onerror: fail }));
  let id = 0;
  const pending = new Map();
  socket.onmessage = ({ data: message }) => {
    const reply = JSON.parse(message);
    pending.get(reply.id)?.(reply);
  };
  const evaluate = async expression => {
    const key = ++id;
    let timer;
    try {
      const reply = await new Promise((done, fail) => {
        pending.set(key, done);
        timer = setTimeout(() => fail(new Error('Timed out waiting for renderer evaluation')), 15000);
        socket.send(JSON.stringify({ id: key, method: 'Runtime.evaluate', params: {
          expression, returnByValue: true, awaitPromise: true,
        } }));
      });
      assert(!reply.error && !reply.result.exceptionDetails, JSON.stringify(reply));
      return reply.result.result.value;
    } finally {
      pending.delete(key);
      clearTimeout(timer);
    }
  };
  return { evaluate, close: () => socket.close() };
}

async function unsavedEdit(evaluate, design) {
  const ids = await until(async () => {
    const ids = await evaluate('[...document.querySelectorAll("[data-layer-id]")].map(el => el.dataset.layerId)');
    return ids.includes(design.frontLayers[0].id) && ids;
  }, 'saved fixture in the Design Editor');
  await evaluate('document.querySelector(\'[data-tour="add-layer"]\').click()');
  const added = await until(async () => {
    const current = await evaluate('[...document.querySelectorAll("[data-layer-id]")].map(el => el.dataset.layerId)');
    return current.find(layer => !ids.includes(layer));
  }, 'the unsaved new layer');
  const key = 'tfstudio-session-v4:' + design.id;
  const value = await until(async () => {
    const text = await evaluate(`localStorage.getItem(${JSON.stringify(key)})`);
    return text?.includes(added) && text;
  }, 'the working copy being saved to Electron localStorage');
  writeFileSync(stateFile, JSON.stringify({ key, added, value }));
}

async function verifyUserPresets(call) {
  const expected = file => JSON.parse(readFileSync(join(data, file), 'utf8'));
  for (const [list, load, file] of [
    ['listMFPresets', 'loadMFPreset', 'MeritFunctions/upgrade-merit.tfsm'],
    ['listQualifierPresets', 'loadQualifierPreset', 'Qualifiers/upgrade-spec.tfsq'],
    ['listCoatings', 'loadCoating', 'Coatings/upgrade-coating.tfsc'],
    ['listReportPresets', 'loadReportPreset', 'ReportPresets/upgrade-report.tfsr'],
  ]) {
    const preset = expected(file);
    const listing = await call(list);
    assert.equal(listing.success, true, list);
    assert(listing.presets.some(p => p.name === preset.name), file);
    const loaded = await call(load, preset.name);
    assert.equal(loaded.success, true, load);
    assert.deepEqual(loaded.preset, preset, file);
  }
  const integrals = await call('loadIntegralPresets');
  assert.equal(integrals.success, true);
  assert.deepEqual(integrals.presets.find(p => p.key === 'upgrade-integral'), expected('IntegralPresets/upgrade-integral.json'));
  const branding = await call('loadReportBranding');
  assert.equal(branding.success, true);
  assert.deepEqual(branding.branding, expected('Branding/branding.json'));
  const preferences = await call('loadPreferences');
  assert.equal(preferences.success, true);
  assert.deepEqual(preferences.prefs.toolState.upgradeExperiment, { sample: 37 });
}

async function verifyDesktop(evaluate) {
  await until(() => evaluate('Boolean(window.electronAPI?.loadFolders && document.querySelector("[data-tour=explorer]"))'), 'project explorer');
  const call = (name, ...args) => evaluate(`window.electronAPI[${JSON.stringify(name)}](...${JSON.stringify(args)})`);
  const version = await call('getAppVersion');
  assert.equal(version, expectedVersion);
  const paths = await call('listUserPaths');
  assert.equal(normalize(paths.root ?? paths.folders.root).toLowerCase(), normalize(data).toLowerCase(), 'configured data folder');
  await verifyUserPresets(call);
  const tree = await call('loadFolders');
  assert.equal(tree.success, true);
  assert.equal(tree.unreadable ?? 0, 0, JSON.stringify(tree.unreadFiles));
  const corpus = tree.folders.filter(folder => folder.id.startsWith('Compatibility/'));
  assert.equal(corpus.reduce((n, f) => n + f.items.length, 0), Number(count), 'designs from the legacy corpus');
  const folder = tree.folders.find(f => f.id === 'Upgrade checks');
  const sample = folder.items.find(item => item.design.id === 'upgrade-session').design;
  if (phase === 'legacy') {
    await unsavedEdit(evaluate, sample);
  } else if (phase === 'rust') {
    const design = { ...sample, id: 'rust-upgrade-save', name: 'Saved by Rust' };
    design.frontLayers[0].thickness = 125;
    const result = await call('saveDesign', folder.id, design);
    assert.equal(result.success, true, JSON.stringify(result));
  } else {
    const saved = folder.items.find(item => item.design.id === 'rust-upgrade-save');
    assert.equal(saved.design.frontLayers[0].thickness, 125, 'Rust explicit save reopened');
    if (phase === 'relocated') return { version, corpus: Number(count), userStores: 7, configuredRoot: data, phase };
    const { key, added, value } = JSON.parse(readFileSync(stateFile));
    assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(key)})`), value, 'Electron working copy survived');
    await until(() => evaluate(`[...document.querySelectorAll("[data-layer-id]")].some(el => el.dataset.layerId === ${JSON.stringify(added)})`), 'restored unsaved layer');
  }
  return { version, corpus: Number(count), userStores: 7, configuredRoot: data, phase };
}

async function run() {
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
  const port = await freePort();
  const flags = [`--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1'];
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(TFSTUDIO_|WEBVIEW2_|PORTABLE_EXECUTABLE_|ELECTRON_)/i.test(key)));
  if (rust) env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = flags.join(' ');
  const app = spawn(exe, [...(rust ? [] : flags), sessionFile], {
    cwd: dirname(exe), env, stdio: 'ignore', windowsHide: true,
  });
  let devtools;
  try {
    const page = await until(async () => {
      assert.equal(app.exitCode, null, `${basename(exe)} exited before showing a window`);
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(2000) });
        return (await response.json()).find(p => p.type === 'page' && /^(file:|http:\/\/tauri\.localhost)/.test(p.url));
      } catch { return false; }
    }, 'the installed renderer');
    devtools = await evaluator(page.webSocketDebuggerUrl);
    console.log(JSON.stringify(await verifyDesktop(devtools.evaluate)));
  } finally {
    if (devtools && app.exitCode === null) {
      await Promise.race([devtools.evaluate("window.electronAPI.windowControl('close')").catch(() => {}), pause(600)]);
      devtools.close();
      await until(() => app.exitCode !== null, 'the desktop to exit', 12000).catch(() => {});
    }
    if (app.exitCode === null && app.pid) {
      execFileSync('taskkill.exe', ['/T', '/F', '/PID', String(app.pid)], { windowsHide: true, stdio: 'ignore' });
      throw new Error('Desktop did not close cleanly; working-copy persistence cannot be verified');
    }
  }
}

await run();
