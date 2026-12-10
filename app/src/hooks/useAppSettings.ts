/**
 * Everything the app keeps in settings.json and the preferences file: the
 * palette and the themes imported into it, the language, the ribbon style, the
 * opt-out update check, the opt-in switch that has the live link listen for
 * programs from the start, the
 * Python the Script Console runs Python scripts in, the quick-access list and
 * the analysis-window defaults.
 *
 * The saved values are read once on mount, and settings.json is written back
 * whenever one of them changes, but only after the read has finished, or the
 * defaults of the first frame would be saved over what the user had.
 */

import { getPalette, registerCustomThemes } from '../constants/colorPalettes.ts';
import { getLocale, getCurrentLocale, setCurrentLocale, subscribeLocale } from '../constants/locales/index.js';
import { parseVscodeTheme } from '../utils/theme/vscodeTheme.ts';
import {
    cachedAppearance, initialTheme, applyPaletteVariables, uniqueThemeName, readRibbonLayout, type RibbonLayout,
} from '../utils/theme/appearance.ts';
import { createSettingsWriter, readAppSettings, readPreferences } from '../utils/io/settingsFile.js';
import { setToolState, toolState, patchToolState } from '../utils/misc/toolState.ts';

import type { Dispatch, SetStateAction } from 'react';
import type { PaletteSeed } from '../constants/colorPalettes.ts';
import type { AnalysisOverrides } from '../utils/analysisSettings.js';
import type { electronApi } from '../backend/electronApi.js';
declare const React: typeof import('react');
type Themes = Record<string, PaletteSeed>;
type Loaded = { customThemes: Themes | null; theme: string | null | undefined; locale: string | null; ribbonStyle: string | null; ribbonLayout: RibbonLayout;
    updateCheckEnabled: boolean; skippedVersion: string | null; liveBridge: boolean; pythonPath: string };
type Setters = { customThemes: Dispatch<SetStateAction<Themes>>; theme: Dispatch<SetStateAction<string>>;
    locale: (locale: string) => void; ribbonStyle: Dispatch<SetStateAction<string>>; ribbonLayout: Dispatch<SetStateAction<RibbonLayout>>;
    updateCheckEnabled: Dispatch<SetStateAction<boolean>>; skippedVersion: Dispatch<SetStateAction<string | null>>;
    liveBridge: Dispatch<SetStateAction<boolean>>; pythonPath: Dispatch<SetStateAction<string>> };
type Host = Window & { electronAPI?: Partial<Pick<typeof electronApi, 'getDevAllowed' | 'getAppVersion' | 'saveQuickAccess'>> & {
    setLiveBridge?: (enabled: boolean) => Promise<{ open: boolean; error?: string }>;
    importVscodeTheme?: () => Promise<{ canceled?: boolean; success: boolean; error?: string; text: string; fileName?: string }> } };
const { useState, useEffect, useCallback, useSyncExternalStore } = React;

// Apply what the settings file named, leaving anything it did not name on the
// value the app started with.
function applyLoadedSettings(loaded: Loaded | null, set: Setters) {
    if (!loaded) return;
    // Imported themes are registered BEFORE the theme name is applied, so a
    // custom theme resolves on the very first paint (no default-theme flash).
    if (loaded.customThemes) {
        registerCustomThemes(loaded.customThemes);
        set.customThemes(loaded.customThemes);
    }
    if (loaded.theme)       set.theme(loaded.theme);
    if (loaded.locale)      set.locale(loaded.locale);
    set.ribbonLayout(loaded.ribbonLayout);
    if (loaded.ribbonStyle) set.ribbonStyle(loaded.ribbonStyle);
    set.updateCheckEnabled(loaded.updateCheckEnabled);
    if (loaded.skippedVersion !== null) set.skippedVersion(loaded.skippedVersion);
    set.liveBridge(loaded.liveBridge);
    set.pythonPath(loaded.pythonPath);
}

function useStoredSettings(set: Setters) {
    const [status, setStatus] = useState<'loading' | 'missing' | 'ready'>('loading');
    useEffect(() => {
        let active = true;
        readAppSettings().catch(() => null).then(loaded => {
            if (!active) return;
            applyLoadedSettings(loaded, set);
            setStatus(loaded?.missing ? 'missing' : 'ready');
        });
        return () => { active = false; };
    }, []);
    return status;
}

// Has the live link listen for programs, or stop, as the switch says, once the
// saved value is known, and reports how that went: { open, error }, or null
// until the main process answers. Only the desktop app has the link.
function useLiveBridgeStatus(settingsLoaded: boolean, liveBridge: boolean) {
    const [status, setStatus] = useState<{ open: boolean; error?: string } | null>(null);
    useEffect(() => {
        if (!settingsLoaded || !(window as Host).electronAPI?.setLiveBridge) return undefined;
        let current = true;
        setStatus(null);
        (window as Host).electronAPI!.setLiveBridge!(liveBridge).then(answer => { if (current) setStatus(answer); });
        return () => { current = false; };
    }, [settingsLoaded, liveBridge]);
    return status;
}

export function useAppSettings(setMessageNotification: (notice: { type: string; message: string }) => void, liveReady = false) {
    const [theme,          setTheme]          = useState(initialTheme);
    // Imported VS Code themes: { [name]: paletteObject }. Registered into the
    // palette module so getPalette()/getPaletteNames() see them like built-ins,
    // and persisted in settings.json alongside the selected theme name.
    const [customThemes,   setCustomThemes]   = useState(() => cachedAppearance().customThemes || {});
    // The third argument is the snapshot a server render of the shell reads.
    const locale = useSyncExternalStore(subscribeLocale, getCurrentLocale, getCurrentLocale);
    // Ribbon appearance: 'minimalist' (default) keeps ribbon + docking-tab icons
    // monochrome; 'colorful' tints them by group hue.
    const [ribbonStyle,    setRibbonStyle]    = useState(
        () => cachedAppearance().ribbonStyle || 'minimalist');
    const [ribbonLayout, setRibbonLayout] = useState(() => readRibbonLayout(cachedAppearance().ribbonLayout));
    // Update check. On by default (opt-out): the request is an unauthenticated
    // GET to a public API that sends no identifiers and stores nothing, and the
    // toggle exists for restricted networks.
    const [updateCheckEnabled, setUpdateCheckEnabled] = useState(true);
    // Start listening when TFStudio starts (Preferences > Automation). Off
    // unless the user turns it on: while on, any program the user runs can ask
    // to read the designs and change the open one, without Interactive.
    const [liveBridge,     setLiveBridge]     = useState(false);
    // The Python the Script Console runs Python scripts in (Preferences >
    // Automation); '' looks for one on PATH. The main process reads it from
    // settings.json when a script runs.
    const [pythonPath,     setPythonPath]     = useState('');
    const [skippedVersion, setSkippedVersion] = useState<string | null>(null);
    const [appVersion,     setAppVersion]     = useState('');
    const [devAllowed,     setDevAllowed]     = useState(true);  // dev-only View items (Reload/DevTools)
    const storedSettings = useStoredSettings({
        customThemes: setCustomThemes, theme: setTheme, locale: setCurrentLocale, ribbonStyle: setRibbonStyle, ribbonLayout: setRibbonLayout,
        updateCheckEnabled: setUpdateCheckEnabled, skippedVersion: setSkippedVersion,
        liveBridge: setLiveBridge, pythonPath: setPythonPath,
    });
    const settingsLoaded = storedSettings !== 'loading';
    const [saveSettings] = useState(createSettingsWriter);
    // Analysis-window display overrides as stored in the preferences file;
    // resolved against the factory registry by AnalysisSettingsProvider.
    const [analysisSettings, setAnalysisSettings] = useState<AnalysisOverrides | null>(null);
    // null until the preferences file is read, and again if the user has never
    // chosen: the title bar falls back to its own default list.
    const [quickAccess,    setQuickAccessState] = useState<string[] | null>(null);
    // The Games window is not in the ribbon and is not offered in the menu until
    // it has been found once. See AboutDialog.
    const [gamesUnlocked,  setGamesUnlocked]  = useState(false);

    const t = getLocale(locale);
    // Register imported themes into the palette module before resolving `c` so a
    // custom theme name resolves this same render (useMemo runs in render order).
    React.useMemo(() => registerCustomThemes(customThemes), [customThemes]);
    const c = getPalette(theme);

    useEffect(() => {
        readPreferences().then(prefs => {
            setAnalysisSettings(prefs.analysis);
            setQuickAccessState(prefs.quickAccess);
            setToolState(prefs.toolState);
            setGamesUnlocked(!!toolState('games').unlocked);
        });
        (window as Host).electronAPI?.getDevAllowed?.().then(v => setDevAllowed(v !== false)).catch(() => {});
        (window as Host).electronAPI?.getAppVersion?.().then(v => setAppVersion(v || '')).catch(() => {});
    }, []);

    useEffect(() => {
        if (storedSettings !== 'loading') {
            const values = {
                theme, locale, ribbonStyle, ribbonLayout, customThemes, updateCheckEnabled, skippedVersion, liveBridge, pythonPath,
                windowBackground: c.bg,
            };
            saveSettings(values, storedSettings === 'missing').catch(error =>
                setMessageNotification({ type: 'error', message: t.settings.analysis.saveFailed(String(error)) }));
        }
    }, [storedSettings, theme, locale, ribbonStyle, ribbonLayout, customThemes, updateCheckEnabled, skippedVersion, liveBridge, pythonPath]);

    const liveBridgeStatus = useLiveBridgeStatus(settingsLoaded && liveReady, liveBridge);

    useEffect(() => { applyPaletteVariables(c); }, [c]);

    // Written straight through rather than on a debounce: the list changes one
    // button at a time, and it has to survive the app being closed right after.
    const setQuickAccess = useCallback((toolIds: string[] | null) => {
        setQuickAccessState(toolIds);
        (window as Host).electronAPI?.saveQuickAccess?.(toolIds);
    }, []);

    const unlockGames = useCallback(() => {
        setGamesUnlocked(true);
        patchToolState('games', { unlocked: true });
    }, []);

    // ── Import a VS Code colour theme ──────────────────────────────────────────
    // Picks a .json/.jsonc theme file, maps it onto a TFStudio palette, registers
    // + persists it, and switches to it. Name collisions get a numeric suffix so
    // re-importing never clobbers a built-in or a prior import.
    const importThemeFromVscode = useCallback(async () => {
        try {
            const res = await (window as Host).electronAPI?.importVscodeTheme?.();
            if (!res || res.canceled) return;
            if (!res.success) { setMessageNotification({ type: 'error', message: res.error || t.settings.themeImportError }); return; }
            const { name, palette } = parseVscodeTheme(res.text, res.fileName);
            const finalName = uniqueThemeName(name, customThemes);
            const next = { ...customThemes, [finalName]: palette };
            registerCustomThemes(next);
            setCustomThemes(next);
            setTheme(finalName);
            setMessageNotification({ type: 'success', message: t.settings.themeImportOk(finalName) });
        } catch (err) {
            setMessageNotification({ type: 'error', message: (t.settings.themeImportError || 'Import failed') + ': ' + (err as { message: string }).message });
        }
    }, [customThemes, t, setMessageNotification]);

    // Remove an imported theme; if it was active, fall back to the default Light.
    const deleteCustomTheme = useCallback((name: string) => {
        setCustomThemes((prev) => {
            if (!prev[name]) return prev;
            const next = { ...prev };
            delete next[name];
            registerCustomThemes(next);
            return next;
        });
        if (theme === name) setTheme('Light');
    }, [theme]);

    return {
        c, t,
        theme, setTheme, locale, setLocale: setCurrentLocale, ribbonStyle, setRibbonStyle, ribbonLayout, setRibbonLayout,
        customThemes, importThemeFromVscode, deleteCustomTheme,
        updateCheckEnabled, setUpdateCheckEnabled, skippedVersion, setSkippedVersion,
        liveBridge, setLiveBridge, liveBridgeStatus, pythonPath, setPythonPath,
        appVersion, devAllowed, settingsLoaded,
        analysisSettings, quickAccess, setQuickAccess,
        gamesUnlocked, unlockGames,
    };
}
