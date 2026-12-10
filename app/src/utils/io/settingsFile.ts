/**
 * settings.json and the preferences file, as the renderer reads and writes them.
 *
 * Neither read throws: the app must open with the values it ships when a file is
 * missing or unreadable, and the caller must still be told the read is over or
 * it waits for a block that never arrives.
 */

import { readRibbonLayout, readRibbonStyle, pruneBuiltInThemeNames, migrateThemeName, saveAppearance } from '../theme/appearance.ts';
import type { PaletteSeed } from '../../constants/colorPalettes.js';
import type { AnalysisOverrides } from '../analysisSettings.js';

type Settings = { customThemes?: Record<string, PaletteSeed>; theme?: string; locale?: string; ribbonStyle?: string; ribbonLayout?: string;
    updateCheckEnabled?: boolean; liveBridge?: boolean; pythonPath?: string; skippedVersion?: string | null; windowBackground?: string };
type Preferences = { analysis?: unknown; quickAccess?: unknown; toolState?: unknown };
type Bridge = { loadSettings?: () => Promise<{ success?: boolean; exists?: boolean; settings?: Settings | null }>;
    saveSettings?: (values: Settings) => Promise<{ success: boolean; error?: string }>; loadPreferences?: () => Promise<{ prefs?: Preferences | null }> };
type Host = Window & { electronAPI?: Bridge };

/**
 * The saved settings, normalized, or null when there are none to apply.
 * `theme`, `locale` and `skippedVersion` are null when the file
 * does not name them, which leaves the value the app started with in place.
 * The update check is opt-out: a missing setting reads as on. `liveBridge`,
 * whether the live link listens for programs from the start, is opt-in: only
 * a saved `true` turns it on. `pythonPath`, the
 * Python the Script Console runs Python scripts in, is '' when none is set.
 */
export async function readAppSettings() {
    let settings = null;
    let missing = false;
    try {
        if (!(window as Host).electronAPI?.loadSettings) return null;
        const result = await (window as Host).electronAPI!.loadSettings!();
        settings = (result?.success && result.settings) || null;
        missing = result?.exists === false;
    } catch (_) {
        return null;
    }
    if (!settings) return null;
    return {
        missing,
        customThemes: settings.customThemes && typeof settings.customThemes === 'object'
            ? pruneBuiltInThemeNames(settings.customThemes)
            : null,
        // A persisted theme that was a now-pruned dupe resolves to its built-in
        // twin by the same name — nothing else to do.
        theme:       settings.theme ? migrateThemeName(settings.theme) : null,
        locale:      settings.locale || null,
        ribbonStyle: readRibbonStyle(settings.ribbonStyle),
        ribbonLayout: readRibbonLayout(settings.ribbonLayout),
        updateCheckEnabled: settings.updateCheckEnabled !== false,
        liveBridge:         settings.liveBridge === true,
        pythonPath:         typeof settings.pythonPath === 'string' ? settings.pythonPath : '',
        skippedVersion: typeof settings.skippedVersion === 'string' ? settings.skippedVersion : null,
    };
}

// The first frame of the next launch reads the appearance mirror synchronously.
// Disk receives only changes made after loading the existing settings.
async function writeAppSettings(values: Settings, previous: Settings) {
    const { theme, ribbonStyle, ribbonLayout, customThemes } = values;
    saveAppearance({ theme, ribbonStyle, ribbonLayout, customThemes });
    const changed = Object.fromEntries(Object.entries(values).filter(([key, value]) => previous[key as keyof Settings] !== value));
    if (Object.keys(changed).length && (window as Host).electronAPI?.saveSettings) {
        const result = await (window as Host).electronAPI!.saveSettings!(changed);
        if (result?.success === false) throw new Error(result.error);
    }
}

/** A later edit sees the fields last saved successfully, even when its predecessor failed. */
export function createSettingsWriter() {
    let previous: Settings | null = null;
    let pending = Promise.resolve();
    return (values: Settings, missing: boolean) => {
        const write = pending.then(async () => {
            await writeAppSettings(values, previous ?? (missing ? {} : values));
            previous = values;
        });
        pending = write.catch(() => {});
        return write;
    };
}

const plainObject = (value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value) ? value : {};

/**
 * The analysis-window defaults live in the preferences file rather than in
 * settings.json, so they are in Documents and survive a reinstall. A missing or
 * unreadable file leaves every window on the values the release ships with.
 *
 * Every block the file holds must be returned: the caller seeds its in-memory
 * copy from this and the next save writes that copy back, so a block dropped
 * here is deleted from the file.
 */
export async function readPreferences() {
    let prefs = null;
    try { prefs = (await (window as Host).electronAPI?.loadPreferences?.())?.prefs || null; }
    catch (_) { /* shipped defaults */ }
    return {
        analysis: plainObject(prefs?.analysis) as AnalysisOverrides,
        quickAccess: Array.isArray(prefs?.quickAccess) ? prefs.quickAccess : null,
        toolState: plainObject(prefs?.toolState) as Parameters<typeof import('../misc/toolState.js').setToolState>[0],
    };
}
