import { catalogStorage } from "./catalogStorage.js";
import { presetStorage } from "./presetStorage.js";
import { files } from "./files.js";
import { projects } from "./projects.js";
import { evaluateAnalysis } from "./analysisHost.js";
import { legacyItems } from "./legacyStorage.js";
import { version } from "../package.json";
import { helpUrl } from "../src/backend/help.js";

const storeKey = (name: string) => `tfstudio:browser-demo:${name}`;
const read = (name: string) => JSON.parse(localStorage.getItem(storeKey(name)) ?? "null") as unknown;
const write = (name: string, value: unknown) => localStorage.setItem(storeKey(name), JSON.stringify(value));

async function currentSettings() {
  const saved = read("settings") as object | null;
  if (saved) return saved;
  const previous = await legacyItems<{ k: string; v: object }>("meta").catch(() => []);
  return read("settings") as object | null ?? previous.find(row => row.k === "settings")?.v ?? null;
}

async function savePreference(name: string, block: unknown) {
  write("preferences", { ...read("preferences") as object | null, [name]: block });
  return { success: true };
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
  loadSettings: async () => ({ success: true, settings: await currentSettings() }),
  async saveSettings(settings: object) {
    const previous = await currentSettings();
    write("settings", { ...(read("settings") as object | null ?? previous), ...settings });
    return { success: true };
  },
  loadPreferences: async () => ({ success: true, prefs: read("preferences") }),
  saveAnalysisSettings: (block: unknown) => savePreference("analysis", block),
  saveQuickAccess: (block: unknown) => savePreference("quickAccess", block),
  saveToolState: (block: unknown) => savePreference("toolState", block),
  runScript: async () => ({ state: "unavailable" }),
  stopScript: async () => false,
  onScriptOutput: async () => () => {},
  analysisEvaluate: evaluateAnalysis,
  openExternal(value: string) {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") window.open(url, "_blank", "noopener,noreferrer");
  },
  openHelp(options?: Parameters<typeof helpUrl>[0]) {
    host.openExternal(helpUrl(options));
  },
};

export function installElectronApi() {
  Object.assign(window, { electronAPI: host });
}
