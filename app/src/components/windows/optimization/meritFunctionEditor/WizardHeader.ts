import { EvalModeBadge, OptimizeBadge } from '../../../SurfaceModeBar.js';
import { provisionalMark } from '../provisionalMark.js';
import type { ComponentType } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type BadgeProps = { design: SavedDesign; c: Palette; t: typeof en };
const Optimize = OptimizeBadge as ComponentType<BadgeProps>;
const EvalMode = EvalModeBadge as ComponentType<BadgeProps>;

const { createElement: h } = React;

function chevron(open: boolean, c: Palette) {
    return h('svg', {
        width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none',
        stroke: c.textDim, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round',
        style: { flexShrink: 0 },
    }, h('path', { d: open ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6' }));
}

// A value read with some rows at their default steps is marked until the value
// at the rows' own Steps comes (provisionalMark.js).
function meritValue(label: string, value: number | null, mark: ReturnType<typeof provisionalMark>, c: Palette) {
    return h('span', { title: mark.title, style: { whiteSpace: 'nowrap', opacity: mark.opacity } },
        label + ' ',
        // Reserve room for six decimals and the provisional mark after the label.
        h('span', { style: {
            color: c.text, fontWeight: 600, fontVariantNumeric: 'tabular-nums',
            display: 'inline-block', minWidth: '10ch', textAlign: 'left',
        } }, value == null ? '–' : mark.prefix + value.toFixed(6)));
}

/**
 * The bar above the wizard. The chevron folds the form away; the bar itself
 * stays, carrying the evaluation badges and the merit values, and a one-line
 * summary of the form while it is folded.
 */
export function WizardHeader({ open, onToggle, summary, design, mf, omf, mfProvisional, c, t, te }: BadgeProps & { open: boolean; onToggle: () => void; summary: string; mf: number | null; omf: number | null; mfProvisional: boolean; te: (typeof en)['meritFunctionEditor'] }) {
    const tw = te.wizard;
    const optical = mf == null ? null : omf;
    return h('div', {
        style: {
            display: 'flex', alignItems: 'center', gap: 6, height: 26, padding: '0 8px',
            background: c.panel, borderBottom: `1px solid ${c.border}`, flexShrink: 0,
            boxSizing: 'border-box', fontSize: 11, color: c.textDim, overflow: 'hidden',
        },
    },
        h('button', {
            onClick: onToggle,
            title: open ? tw.collapse : tw.expand,
            'aria-expanded': open ? 'true' : 'false',
            style: {
                display: 'flex', alignItems: 'center', gap: 8, padding: 0,
                border: 'none', background: 'transparent', cursor: 'pointer',
                color: c.text, fontFamily: 'inherit', fontSize: 11, fontWeight: 600,
                whiteSpace: 'nowrap', minWidth: 14,
            },
        }, chevron(open, c), h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, tw.title)),
        h('span', {
            style: { flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
        }, !open && summary),
        h(Optimize, { design, c, t }),
        h(EvalMode, { design, c, t }),
        meritValue(te.mfLabel, mf, provisionalMark(mf != null && mfProvisional, te.provisionalTip), c),
        meritValue(te.omfLabel, optical, provisionalMark(optical != null && mfProvisional, te.provisionalTip, te.omfTip), c),
    );
}
