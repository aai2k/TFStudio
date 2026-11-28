/**
 * The branding profile: logo, company line, accent color, footer text and the
 * default designer name. Set once, kept in the Branding folder, used by every
 * report. One module-level copy is shared by every mount of the window.
 */

import { DEFAULT_ACCENT } from '../../../../utils/report/template.js';

declare const React: typeof import('react');
type Branding = { company: string; line2: string; accent: string; footer: string; designer: string; logoDataUrl: string | null };
type Bridge = { loadReportBranding?: () => Promise<{ success?: boolean; branding?: unknown }>; saveReportBranding?: (value: Branding) => Promise<{ success?: boolean; error?: string }> };
const bridge = () => (window as unknown as { electronAPI?: Bridge }).electronAPI;

export const DEFAULT_BRANDING = Object.freeze({
    company: '', line2: '', accent: DEFAULT_ACCENT, footer: '', designer: '', logoDataUrl: null,
});

let current: Branding = { ...DEFAULT_BRANDING };
let loaded = false;
let loading: Promise<Branding> | null = null;
const listeners = new Set<(value: Branding) => void>();

function notify() { for (const fn of listeners) fn(current); }

function sanitize(raw: unknown): Branding {
    const out: Branding = { ...DEFAULT_BRANDING };
    if (!raw || typeof raw !== 'object') return out;
    const input = raw as Record<string, unknown>;
    for (const key of ['company', 'line2', 'footer', 'designer'] as const) {
        if (typeof input[key] === 'string') out[key] = input[key];
    }
    if (/^#[0-9a-fA-F]{6}$/.test((input.accent || '') as string)) out.accent = input.accent as string;
    if (typeof input.logoDataUrl === 'string' && input.logoDataUrl.startsWith('data:image/')) out.logoDataUrl = input.logoDataUrl;
    return out;
}

/** Read the profile from disk once; later calls return the same promise. */
export function loadBranding() {
    if (loaded) return Promise.resolve(current);
    if (!loading) {
        loading = Promise.resolve(bridge()?.loadReportBranding?.())
            .then(r => { if (r?.success && r.branding) current = sanitize(r.branding); })
            .catch(() => {})
            .then(() => { loaded = true; notify(); return current; });
    }
    return loading;
}

/** Change the profile in memory; every open window sees it at once. */
export function updateBranding(patch: Partial<Branding>) {
    current = sanitize({ ...current, ...patch });
    notify();
    return current;
}

/** Write the profile to the Branding folder. */
export async function saveBranding() {
    const r = await bridge()?.saveReportBranding?.(current);
    if (!r?.success) throw new Error(r?.error || 'save failed');
}

/** The profile as React state, loaded on first use. */
export function useBranding() {
    const { useEffect, useState } = React;
    const [branding, setBranding] = useState(current);
    useEffect(() => {
        listeners.add(setBranding);
        loadBranding();
        return () => { listeners.delete(setBranding); };
    }, []);
    return branding;
}
