// ── First-run welcome screen ───────────────────────────────────────────────────
//
// Shown automatically the first time TFStudio launches (tracked by the
// `welcomeSeen` setting) and re-openable any time from Help ▸ Welcome / Tour.
// Offers the four canonical entry points — new design, sample design, guided
// tour, documentation — plus a short list of built-in starter designs.
//
// Pure presentation: every action is a callback supplied by the renderer; this
// component owns no app state. All display text comes from `t.welcome.*`.

import { readRibbonLayout, ribbonDefaults, ribbonLayoutOptions, ribbonStyleOptions, type RibbonLayout } from '../ribbonLayout.js';
import { getPaletteNames } from '../../constants/colorPalettes.ts';
import { availableLocales } from '../../constants/locales/index.js';
import APP_ICON from '../../../src-tauri/icons/128x128.png';
import type en from '../../constants/locales/en.js';

declare const React: typeof import('react');
type Colors = { textDim: string; text: string; bg: string; border: string; hover: string; accent: string; panel: string };
type Sample = { key: string; name: string; description: string };
type Host = Window & { electronAPI?: { getAppVersion?: () => Promise<string> } };
const { createElement: h, useState, useEffect } = React;

// ── Compact labeled dropdown (theme / language on the welcome screen) ──────────
function PrefSelect({ label, value, onChange, c, children }: { label: string; value?: string; onChange: (event: import('react').ChangeEvent<HTMLSelectElement>) => void; c: Colors; children?: import('react').ReactNode }) {
    return h('label', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
        h('span', {
            style: {
                fontSize: 10, fontWeight: 600, color: c.textDim,
                textTransform: 'uppercase', letterSpacing: '0.04em',
            },
        }, label),
        h('select', {
            value, onChange,
            style: {
                padding: '6px 8px', backgroundColor: c.bg, color: c.text,
                border: `1px solid ${c.border}`, borderRadius: 6, fontSize: 12,
                minWidth: 0, width: '100%', cursor: 'pointer',
            },
        }, children),
    );
}

// ── Inline icons (20×20, currentColor) ─────────────────────────────────────────
const svg = (...kids: import('react').ReactNode[]) =>
    h('svg', { width: 26, height: 26, viewBox: '0 0 20 20', fill: 'none' }, ...kids);
const path = (d: string, w = 1.5) =>
    h('path', { d, stroke: 'currentColor', strokeWidth: w, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' });

const ICON = {
    new:   svg(h('rect', { x: 3, y: 2, width: 11, height: 16, rx: 1, stroke: 'currentColor', strokeWidth: 1.5, fill: 'none' }),
               path('M10 2v4h4'), path('M8 11h4M8 14h4M8 8h2')),
    tour:  svg(h('circle', { cx: 10, cy: 10, r: 7.5, stroke: 'currentColor', strokeWidth: 1.5, fill: 'none' }),
               path('M10 6v4l3 2'), h('circle', { cx: 10, cy: 10, r: 1, fill: 'currentColor' })),
    docs:  svg(path('M5 3h7l3 3v11H5z'), path('M12 3v3h3'), path('M7.5 10h5M7.5 12.5h5M7.5 7.5h3')),
    learn: svg(path('M3 6l7-3 7 3-7 3-7-3z'), path('M6 7.5v4c0 1 2 2 4 2s4-1 4-2v-4'), path('M17 6v4')),
    sample: svg(h('rect', { x: 3, y: 12, width: 3, height: 5, fill: 'currentColor' }),
                h('rect', { x: 8.5, y: 8, width: 3, height: 9, fill: 'currentColor' }),
                h('rect', { x: 14, y: 4, width: 3, height: 13, fill: 'currentColor' })),
};

// ── Action card ────────────────────────────────────────────────────────────────
// A card with no action yet is shown dimmed and does nothing.
function Card({ icon, title, desc, c, onClick }: { icon: import('react').ReactNode; title: string; desc: string; c: Colors; onClick?: () => void }) {
    const [hov, setHov] = useState(false);
    const off = !onClick;
    return h('button', {
        className: 'tf-welcome-card',
        onClick,
        disabled: off,
        onMouseEnter: () => setHov(true),
        onMouseLeave: () => setHov(false),
        style: {
            display: 'flex', flexDirection: 'column', alignItems: 'flex-start',
            textAlign: 'left', borderRadius: 10, cursor: off ? 'default' : 'pointer',
            background: hov && !off ? c.hover : 'transparent',
            border: `1px solid ${hov && !off ? c.accent : c.border}`,
            color: c.text, transition: 'background-color 0.12s, border-color 0.12s',
            fontFamily: 'inherit',
            opacity: off ? 0.4 : 1,
        },
    },
        h('span', { style: { color: c.accent, display: 'flex' } }, icon),
        h('span', { style: { fontSize: 14, fontWeight: 600 } }, title),
        h('span', { style: { fontSize: 11.5, color: c.textDim, lineHeight: 1.35 } }, desc),
    );
}

// ── Sample row ──────────────────────────────────────────────────────────────────
function SampleRow({ name, desc, c, onClick }: { name: string; desc: string; c: Colors; onClick: () => void }) {
    const [hov, setHov] = useState(false);
    return h('button', {
        onClick,
        onMouseEnter: () => setHov(true),
        onMouseLeave: () => setHov(false),
        style: {
            display: 'flex', alignItems: 'center', gap: 12, width: '100%',
            padding: '9px 12px', borderRadius: 7, cursor: 'pointer', textAlign: 'left',
            background: hov ? c.hover : 'transparent',
            border: `1px solid ${hov ? c.accent : 'transparent'}`,
            color: c.text, fontFamily: 'inherit',
            transition: 'background-color 0.1s',
        },
    },
        h('span', { style: { color: c.accent, display: 'flex', flexShrink: 0 } }, ICON.sample),
        h('span', { style: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 } },
            h('span', { style: { fontSize: 13, fontWeight: 600 } }, name),
            h('span', { style: { fontSize: 11, color: c.textDim, lineHeight: 1.3 } }, desc),
        ),
    );
}

export function WelcomeScreen({ c, t, samples = [], theme, setTheme, locale, setLocale, ribbonLayout = ribbonDefaults.layout, setRibbonLayout, ribbonStyle, setRibbonStyle, onNewDesign, onOpenSample, onDocs, onTour, onTutorials, onClose }: { c: Colors; t: typeof en; samples?: Sample[]; ribbonStyle: string; setRibbonStyle: (value: string) => void; theme?: string; setTheme?: (value: string) => void; ribbonLayout?: RibbonLayout; setRibbonLayout?: (value: RibbonLayout) => void; locale?: string; setLocale?: (value: string) => void; onNewDesign?: () => void; onOpenSample: (sample: Sample) => void; onDocs?: () => void; onTour?: () => void; onTutorials?: () => void; onClose: () => void }) {
    const w = t.welcome;
    const [version, setVersion] = useState('');
    const showPrefs = typeof setTheme === 'function' && typeof setLocale === 'function';

    useEffect(() => {
        (window as Host).electronAPI?.getAppVersion?.().then(v => setVersion(v)).catch(() => {});
    }, []);

    // Localized sample text with English fallback from the sample definition.
    const sampleText = (s: Sample) => {
        const loc = w.samples && (w.samples as Record<string, { name: string; desc: string }>)[s.key];
        return { name: loc?.name || s.name, desc: loc?.desc || s.description };
    };

    return h('div', {
        style: {
            position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.72)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10001,
        },
    },
        h('div', {
            className: 'tf-welcome-panel',
            style: {
                backgroundColor: c.panel, border: `1px solid ${c.border}`, borderRadius: 14,
                boxShadow: '0 12px 48px rgba(0,0,0,0.55)', width: 720, maxWidth: '94vw',
            },
        },
            // ── Header ──────────────────────────────────────────────────────────
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginBottom: 'var(--tf-welcome-header-gap)', justifyContent: 'space-between' } },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 16, minWidth: 0 } },
                    h('img', {
                        src: APP_ICON, alt: '',
                        style: { width: 64, height: 64, objectFit: 'contain', flexShrink: 0 },
                    }),
                    h('div', null,
                        h('h2', { style: { margin: 0, fontSize: 24, fontWeight: 700, color: c.text } }, w.title),
                        version && h('div', {
                            style: { fontSize: 11, color: c.textDim, marginTop: 4 },
                        }, t.dialogs.about.version, ' ', version),
                    ),
                ),
                showPrefs && h('div', { className: 'tf-welcome-prefs' },
                    h(PrefSelect, { label: t.settings.colorTheme, value: theme, onChange: (e) => setTheme!(e.target.value), c },
                        getPaletteNames().map(name => h('option', { key: name, value: name }, name))),
                    h(PrefSelect, { label: t.settings.language, value: locale, onChange: (e) => setLocale!(e.target.value), c },
                        availableLocales.map(loc => h('option', { key: loc.code, value: loc.code }, loc.name))),
                    h(PrefSelect, { label: t.settings.ribbonLayout, value: ribbonLayout, onChange: e => setRibbonLayout?.(readRibbonLayout(e.target.value)), c }, ribbonLayoutOptions(t)),
                    h(PrefSelect, { label: t.settings.ribbonStyle, value: ribbonStyle, onChange: e => setRibbonStyle(e.target.value), c }, ribbonStyleOptions(t)),
                ),
            ),
            // ── Primary action cards (2×2) ──────────────────────────────────────
            h('div', {
                style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, marginBottom: 'var(--tf-welcome-section-gap)' },
            },
                h(Card, { icon: ICON.new,   title: w.newTitle,      desc: w.newDesc,      c, onClick: onNewDesign }),
                h(Card, { icon: ICON.learn, title: w.tutorialsTitle, desc: w.tutorialsDesc, c, onClick: onTutorials }),
                h(Card, { icon: ICON.tour,  title: w.tourTitle,     desc: w.tourDesc,     c, onClick: onTour }),
                h(Card, { icon: ICON.docs,  title: w.docsTitle,     desc: w.docsDesc,     c, onClick: onDocs }),
            ),

            // ── Samples ─────────────────────────────────────────────────────────
            samples.length > 0 && h('div', null,
                h('div', {
                    style: {
                        fontSize: 11, fontWeight: 600, color: c.textDim, textTransform: 'uppercase',
                        letterSpacing: '0.05em', marginBottom: 8,
                    },
                }, w.samplesHeading),
                h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
                    samples.map(s => {
                        const txt = sampleText(s);
                        return h(SampleRow, {
                            key: s.key, name: txt.name, desc: txt.desc, c,
                            onClick: () => onOpenSample(s),
                        });
                    }),
                ),
            ),

            // ── Footer ──────────────────────────────────────────────────────────
            h('div', {
                style: {
                    display: 'flex', justifyContent: 'flex-end', alignItems: 'center',
                    marginTop: 'var(--tf-welcome-footer-gap)', paddingTop: 'var(--tf-welcome-footer-padding)', borderTop: `1px solid ${c.border}`,
                },
            },
                h('button', {
                    onClick: onClose,
                    style: {
                        padding: '9px 26px', background: c.accent, color: '#fff', border: 'none',
                        borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                    },
                }, w.close),
            ),
        ),
    );
}
