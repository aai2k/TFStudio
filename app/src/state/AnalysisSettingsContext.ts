/**
 * Display defaults for the analysis windows — curve colours and ranges the user
 * configured in Settings.
 *
 * The provider stays mounted at App level, so a window that closes and reopens
 * picks the current values up again at mount. Windows read through
 * `useAnalysisDefaults(windowId)`, which returns values already merged over the
 * factory registry, so a window never has to know whether an override exists.
 */
import {
  resolveAnalysisSettings, setAnalysisOverride, resetAnalysisWindow, resetAllAnalysisWindows,
  isAnalysisWindowOverridden, hasAnalysisOverrides, sanitizeAnalysisOverrides,
} from '../utils/analysisSettings.js';
import { applyAnalysisDefaults } from '../utils/windowDefaults.js';
import type { ReactNode } from 'react';
import type { AnalysisOverrides, AnalysisSection } from '../utils/analysisSettings.js';
import type { electronApi } from '../backend/electronApi.js';

declare const React: typeof import('react');
type SettingsWindow = Window & { electronAPI?: Partial<Pick<typeof electronApi, 'saveAnalysisSettings'>> };
type ContextValue = {
  stored: AnalysisOverrides; ready: boolean; saveError: unknown;
  setField: (windowId: string, section: AnalysisSection, key: string, value: unknown) => void;
  resetWindow: (windowId: string) => void; resetAll: () => void;
  isOverridden: (windowId: string) => boolean; hasAnyOverride: boolean;
};

const { createElement: h, createContext, useContext, useState, useCallback, useMemo, useEffect } = React;

const AnalysisSettingsContext = createContext<ContextValue | null>(null);

export const AnalysisSettingsProvider = ({ initial, children }: { initial?: AnalysisOverrides | null; children?: ReactNode }) => {
  const [stored, setStored] = useState(() => sanitizeAnalysisOverrides(initial));
  const [ready, setReady] = useState(initial !== null && initial !== undefined);
  const [saveError, setSaveError] = useState<unknown>(null);

  // The preferences file is read asynchronously after mount, so the stored
  // block arrives once, after the provider already exists. Adopt it when it
  // does; later edits come through setField and must not be overwritten by this.
  useEffect(() => {
    if (initial === null || initial === undefined) return;
    setStored(sanitizeAnalysisOverrides(initial));
    setReady(true);
  }, [initial]);

  // A change the user can see on screen but that never reached disk is the
  // worst outcome here, so a failed or unavailable write is surfaced rather
  // than swallowed. A missing channel means the preload did not expose it,
  // which happens when the app was reloaded without a full restart.
  const persist = useCallback(async (next: AnalysisOverrides) => {
    const save = (window as SettingsWindow).electronAPI?.saveAnalysisSettings;
    if (typeof save !== 'function') {
      setSaveError('unavailable');
      return;
    }
    try {
      const result = await save(next);
      setSaveError(result?.success === false ? (result.error || 'failed') : null);
    } catch (err) {
      setSaveError((err as { message?: unknown } | null | undefined)?.message || 'failed');
    }
  }, []);

  // The window session stores read their starting values from the same block,
  // so they are pointed at it whenever it changes: once when the preferences
  // file arrives, and again after every edit here.
  useEffect(() => { applyAnalysisDefaults(stored); }, [stored]);

  const apply = useCallback((transform: (current: AnalysisOverrides) => AnalysisOverrides) => {
    setStored(current => {
      const next = transform(current);
      persist(next);
      return next;
    });
  }, [persist]);

  const setField = useCallback((windowId: string, section: AnalysisSection, key: string, value: unknown) => {
    apply(current => setAnalysisOverride(current, windowId, section, key, value));
  }, [apply]);

  const resetWindow = useCallback((windowId: string) => {
    apply(current => resetAnalysisWindow(current, windowId));
  }, [apply]);

  const resetAll = useCallback(() => apply(resetAllAnalysisWindows), [apply]);

  const value = useMemo(() => ({
    stored,
    ready,
    saveError,
    setField,
    resetWindow,
    resetAll,
    isOverridden: (windowId: string) => isAnalysisWindowOverridden(stored, windowId),
    hasAnyOverride: hasAnalysisOverrides(stored),
  }), [stored, ready, saveError, setField, resetWindow, resetAll]);

  return h(AnalysisSettingsContext.Provider, { value }, children);
};

export function useAnalysisSettings() {
  return useContext(AnalysisSettingsContext);
}

/**
 * Resolved defaults for one window: `{ colors, numbers, enums, booleans }`,
 * every field present, overrides already merged over the factory values.
 * Safe outside the provider (tests, isolated renders) — falls back to factory.
 */
export function useAnalysisDefaults(windowId: string) {
  const context = useContext(AnalysisSettingsContext);
  const stored = context?.stored;
  return useMemo(() => resolveAnalysisSettings(windowId, stored), [windowId, stored]);
}

/** Just the curve colours for one window. */
export function useAnalysisColors(windowId: string) {
  return useAnalysisDefaults(windowId).colors;
}
