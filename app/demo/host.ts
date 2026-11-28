import { projects } from "./projects.js";
import { opticalSpectra } from "./spectrum.js";
import { version } from "../package.json";
import { helpUrl } from "../src/backend/help.js";

const storeKey = (name: string) => `tfstudio:browser-demo:${name}`;
const read = (name: string) => JSON.parse(localStorage.getItem(storeKey(name)) ?? "null") as unknown;
const write = (name: string, value: unknown) => localStorage.setItem(storeKey(name), JSON.stringify(value));
const desktopOnly = (feature: string) => async () => ({
  success: false, error: `${feature} is available in the desktop app.`,
});

async function savePreference(name: string, block: unknown) {
  write("preferences", { ...read("preferences") as object | null, [name]: block });
  return { success: true };
}

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

const host = {
  ...projects,
  nativeWindows: false,
  getDevAllowed: async () => false,
  getAppVersion: async () => version,
  loadSettings: async () => ({ success: true, settings: read("settings") }),
  async saveSettings(settings: unknown) {
    write("settings", { ...read("settings") as object | null, ...settings as object });
    return { success: true };
  },
  loadPreferences: async () => ({ success: true, prefs: read("preferences") }),
  saveAnalysisSettings: (block: unknown) => savePreference("analysis", block),
  saveQuickAccess: (block: unknown) => savePreference("quickAccess", block),
  saveToolState: (block: unknown) => savePreference("toolState", block),
  importTfs: desktopOnly("Opening a TFStudio design file"),
  importDesignFiles: desktopOnly("Importing design files"),
  async analysisEvaluate(operation: string, payload: unknown) {
    if (operation === "opticalSpectra") return opticalSpectra(payload as Parameters<typeof opticalSpectra>[0]);
    throw new Error(`${operation} is available in the desktop app.`);
  },
  async spectrumSaveFile(text: string, name: string) {
    download(text, name);
    return { success: true };
  },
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
