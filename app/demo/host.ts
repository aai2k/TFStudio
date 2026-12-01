import { catalogStorage } from "./catalogStorage.js";
import { presetStorage } from "./presetStorage.js";
import { files } from "./files.js";
import { projects } from "./projects.js";
import { evaluateAnalysis } from "./analysisHost.js";
import { legacyItems } from "./legacyStorage.js";
import { change, read, write, errors } from "./browserStorage.js";
import { version } from "../package.json";
import { helpUrl } from "../src/backend/help.js";

const empty = () => ({});

async function currentSettings() {
  const saved = await read<object | null>("settings", () => null);
  if (saved) return saved;
  const previous = await legacyItems<{ k: string; v: object }>("meta").catch(() => []);
  return read<object | null>("settings", () => previous.find(row => row.k === "settings")?.v ?? null);
}

async function savePreference(name: string, block: unknown) {
  return change("preferences", empty, previous => {
    Object.assign(previous, { [name]: block });
    return { success: true };
  }).catch(errors);
}

const host = {
  ...projects,
  ...files,
  ...catalogStorage,
  ...presetStorage,
  nativeWindows: false,
  optimizerThreads: 1,
  getDevAllowed: async () => false,
  getAppVersion: async () => version,
  loadSettings: () => currentSettings().then(settings => ({ success: true, settings })).catch(errors),
  async saveSettings(settings: object) {
    try {
      const previous = await currentSettings();
      await change("settings", () => previous ?? {}, stored => { Object.assign(stored, settings); });
      return { success: true };
    } catch (error) {
      return errors(error);
    }
  },
  loadPreferences: () => read("preferences", empty).then(prefs => ({ success: true, prefs })).catch(errors),
  saveAnalysisSettings: (block: unknown) => savePreference("analysis", block),
  saveQuickAccess: (block: unknown) => savePreference("quickAccess", block),
  saveToolState: (block: unknown) => savePreference("toolState", block),
  loadReportBranding: () => read("report-branding", () => null).then(branding => ({ success: true, branding })).catch(errors),
  saveReportBranding: (branding: unknown) => write("report-branding", branding).then(() => ({ success: true })).catch(errors),
  runScript: async () => ({ state: "unavailable" }),
  stopScript: async () => false,
  onScriptOutput: async () => () => {},
  analysisEvaluate: evaluateAnalysis,
  openExternal(value: string) {
    if (/[\u0000-\u001f\u007f-\u009f]/.test(value)) return;
    let url: URL;
    try { url = new URL(value); } catch { return; }
    if (url.protocol === "https:" || url.protocol === "http:") {
      window.open(url, "_blank", "noopener,noreferrer");
    } else if (url.protocol === "mailto:" && !url.pathname.startsWith("/") && url.pathname) {
      const link = document.createElement("a");
      link.href = url.href;
      link.click();
    }
  },
  openHelp(options?: Parameters<typeof helpUrl>[0]) {
    host.openExternal(helpUrl(options));
  },
};

export function installElectronApi() {
  Object.assign(window, { electronAPI: host });
}
