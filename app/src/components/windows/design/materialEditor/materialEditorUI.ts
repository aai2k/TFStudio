/**
 * Material Editor — shared presentational atoms.
 *
 * Small, self-contained building blocks (a KaTeX formula span, colored dots,
 * status badges, property rows, coefficient formatting, and button/tab styles)
 * used across the Material Editor's panels and forms.
 */

import { parseNumber } from '../../../../utils/misc/numberParsing.ts';
import { TabBtn } from '../../../ui/tabBtn.js';
import type { CSSProperties, ReactNode } from 'react';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
export type EditorColors = { bg: string; text: string; textDim: string; border: string; panel: string; accent: string };
type Words = typeof en.materialEditor;
type KatexHost = Window & { katex?: { render: (latex: string, element: HTMLElement, options: { displayMode: boolean; throwOnError: boolean; strict: boolean }) => void } };

const { createElement: h, useRef, useEffect, useState } = React;

// The pages the detail pane is split into. The editable form and the read-only
// view show the same strip, so a material reads the same way whichever catalog
// it came from, and one stored choice serves both.
export const DETAIL_TABS = ['nk', 'mechanical'] as const;

export function detailTabStrip({ tab, setTab, me, c, wrapStyle }: { tab: string; setTab: (tab: string) => void; me: Words; c: EditorColors; wrapStyle?: CSSProperties }) {
    const labels = { nk: me.nkTab, mechanical: me.mechanicalTab };
    return h('div', {
        style: {
            display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0,
            borderBottom: `1px solid ${c.border}`, backgroundColor: c.panel, ...wrapStyle,
        },
    }, DETAIL_TABS.map(id =>
        h(TabBtn, { key: id, c, active: tab === id, onClick: () => setTab(id) }, labels[id])));
}

/** "Young's modulus (GPa)", or the bare label where the value has no unit. */
export function unitLabel(label: string, unit: string | undefined) {
    return unit ? `${label} (${unit})` : label;
}

/** Wavelength in nm for display: up to two decimals, trailing zeros dropped. */
export function formatNm(nm: number | string) {
    return String(Number((+nm).toFixed(2)));
}

/** Extinction coefficient for display: five decimals, or exponent form below 1e-4. */
export function formatK(k: number) {
    if (k === 0) return '0';
    return Math.abs(k) >= 1e-4 ? k.toFixed(5) : k.toExponential(3);
}

/**
 * Refractive index for display, to eight decimals: the fewest that show the
 * n − 1 of a gas, about 3e-4, to five significant figures. At five decimals
 * air's dispersion from 230 to 1690 nm is 1.00031 to 1.00027.
 */
export function formatN(n: number) {
    return n.toFixed(8);
}

// n and k at one typed wavelength, read from a getNK(lambda_nm) function. A
// wavelength outside the material's stated range still evaluates the way the
// material always does beyond its data (clamped or extrapolated) and is marked.
export function NkProbe({ getNK, rangeNm, c, me }: { getNK: ((nm: number) => number[]) | null | undefined; rangeNm: number[] | null | undefined; c: EditorColors; me: Words }) {
    const [text, setText] = useState(() => {
        const [lo, hi] = rangeNm || [];
        const covers550 = lo == null || hi == null || (lo <= 550 && 550 <= hi);
        return covers550 ? '550' : formatNm((lo! + hi!) / 2);
    });
    const lam = parseNumber(text);
    let n = null, k = 0;
    if (getNK && Number.isFinite(lam) && lam > 0) {
        try {
            const nk = getNK(lam);
            if (Number.isFinite(nk?.[0])) { n = nk[0]; k = Number.isFinite(nk[1]) ? nk[1]! : 0; }
        } catch (_) { n = null; }
    }
    const outside = !!rangeNm && Number.isFinite(lam) && lam > 0 && (lam < rangeNm[0]! || lam > rangeNm[1]!);
    return h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, flexWrap: 'wrap' } },
        h('span', { style: { color: c.textDim, fontSize: 11, whiteSpace: 'nowrap' } }, me.nkAtLabel),
        h('input', {
            value: text,
            onChange: e => setText(e.target.value),
            style: { width: 84, height: 22, boxSizing: 'border-box', backgroundColor: c.bg, color: c.text,
                     border: `1px solid ${c.border}`, borderRadius: 3, fontSize: 12, padding: '0 6px',
                     outline: 'none', fontFamily: 'monospace' },
        }),
        h('span', { style: { fontFamily: 'monospace', color: c.text } }, n == null ? '–' : `n = ${formatN(n)}`),
        n != null && h('span', { style: { fontFamily: 'monospace', color: c.textDim } }, `k = ${formatK(k)}`),
        outside && h('span', { style: { fontSize: 11, color: '#e6a23c' } }, me.nkAtOutOfRange)
    );
}

// KaTeX formula renderer. Falls back to raw LaTeX text if KaTeX is unavailable
// or throws, so a malformed formula can never blank the panel.
export function KaTeXSpan({ latex, displayMode }: { latex: string; displayMode?: boolean }) {
    const ref = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        if (!ref.current || !(window as KatexHost).katex) return;
        try {
            (window as KatexHost).katex!.render(latex, ref.current, { displayMode: !!displayMode, throwOnError: false, strict: false });
        } catch (_) { if (ref.current) ref.current.textContent = latex; }
    }, [latex, displayMode]);
    return h('span', { ref });
}

export function dotStyle(color: string | null | undefined, size = 10): CSSProperties {
    return { width: size, height: size, borderRadius: '50%', backgroundColor: color || '#888', flexShrink: 0, display: 'inline-block' };
}

export function statusBadge(status: number, t: typeof en) {
    const colors = ['#5dade2','#58d68d','#ec7063','#f39c12','#a569bd'];
    return h('span', {
        style: { fontSize: 10, padding: '1px 5px', borderRadius: 3, backgroundColor: (colors[status] || '#888') + '33', color: colors[status] || '#888', fontWeight: 600 }
    }, t.materialEditor.status(status));
}

// The value keeps its line breaks: a refractiveindex.info comment puts the
// page's note and its reference on separate lines.
export function propRow(label: string, value: ReactNode, c: EditorColors) {
    return [
        h('span', { key: label + 'L', style: { color: c.textDim, whiteSpace: 'nowrap', paddingBottom: 2 } }, label),
        h('span', { key: label + 'V', style: { color: c.text, paddingBottom: 2, whiteSpace: 'pre-line' } }, value)
    ];
}

export function formatCoeff(v: number) {
    if (Math.abs(v) >= 0.001 && Math.abs(v) < 10000) return v.toPrecision(7).replace(/\.?0+$/, '');
    return v.toExponential(4);
}

/**
 * A coefficient with every digit it has, in formatCoeff's notation: plain from
 * 0.001 to below 10000, exponent form outside, so one row of chips does not
 * mix 0.00000126878 with -1.95104e-9.
 */
export function formatCoeffFull(v: number) {
    if (Math.abs(v) >= 0.001 && Math.abs(v) < 10000) return String(v);
    return v.toExponential();
}

/** A formula's coefficients as "name = value" chips; a zero is not listed. */
export function coefficientChips(names: string[], values: number[], c: EditorColors, format = formatCoeff) {
    return h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 4, fontSize: 11 } },
        names.map((name, i) => {
            const v = values[i];
            if (v == null || v === 0) return null;
            return h('div', { key: i, style: { padding: '2px 6px', backgroundColor: c.panel, borderRadius: 3, border: `1px solid ${c.border}` } },
                h('span', { style: { color: c.textDim } }, name + ' = '),
                h('span', { style: { color: c.text, fontFamily: 'monospace' } }, format(v))
            );
        }).filter(Boolean)
    );
}

export function catTabStyle(active: boolean, c: EditorColors): CSSProperties {
    return {
        padding: '2px 7px', fontSize: 11,
        border: `1px solid ${active ? c.accent : c.border}`, borderRadius: 3,
        backgroundColor: active ? c.accent + '33' : 'transparent',
        color: active ? c.accent : c.textDim,
        cursor: 'pointer', outline: 'none',
        fontFamily: 'system-ui, -apple-system, sans-serif'
    };
}

export function smallBtn(c: EditorColors, extra?: CSSProperties): CSSProperties {
    return {
        padding: '2px 7px', fontSize: 11, border: `1px solid ${c.border}`, borderRadius: 3,
        backgroundColor: c.panel, color: c.text, cursor: 'pointer', outline: 'none',
        fontFamily: 'system-ui, -apple-system, sans-serif', ...extra
    };
}
