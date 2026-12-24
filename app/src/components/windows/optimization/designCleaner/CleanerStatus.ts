import { provisionalMark } from '../provisionalMark.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { ReactNode } from 'react';
declare const React: typeof import('react');
type Words = (typeof en)['designCleaner'];
type Progress = { step: number; iters: number; mf: number | null };
type Merit = { c: Palette; dc: Words; mfBefore: number | null; mfAfter: number | null; beforeProvisional: boolean; afterProvisional: boolean; hasMerit: boolean; tip: string };
type Summary = Merit & { preview: { layersBefore: { front: number; back: number }; layersAfter: { front: number; back: number } } | null; ops: unknown[]; removedOps: unknown[]; mergedOps: unknown[]; resultMsg: string | null; progress: Progress | null };

const { createElement: h } = React;

// One MF of the summary, marked while it is read at the default steps
// (provisionalMark.js).
function meritItem(key: string, label: string, value: number | null, provisional: boolean, { c, tip, color }: { c: Palette; tip: string; color?: string }) {
    const mark = provisionalMark(value != null && provisional, tip);
    return h('div', { key, title: mark.title, style: { opacity: mark.opacity, whiteSpace: 'nowrap' } },
        h('span', { style: { color: c.textDim, marginRight: 4 } }, label + ':'),
        h('span', { style: { color, display: 'inline-block', minWidth: '11ch', fontVariantNumeric: 'tabular-nums' } },
            value == null ? '–' : mark.prefix + value.toFixed(6)));
}

function afterColor({ mfAfter, mfBefore, beforeProvisional, afterProvisional, c }: Merit) {
    if (mfBefore == null || mfAfter == null || beforeProvisional !== afterProvisional) return c.text;
    if (mfAfter > mfBefore + 1e-9) return c.error;
    return mfAfter < mfBefore - 1e-9 ? c.success : c.text;
}

function meritItems(merit: Merit) {
    const { c, dc, mfBefore, mfAfter, beforeProvisional, afterProvisional, hasMerit, tip } = merit;
    if (!hasMerit) return [];
    return [
        meritItem('before', dc.mfBefore, mfBefore, beforeProvisional, { c, tip }),
        meritItem('after', dc.mfAfter, mfAfter, afterProvisional, { c, tip, color: afterColor(merit) }),
    ];
}

export function CleanerPlaceholder({ message, c }: { message: ReactNode; c: Palette }) {
    return h('div', {
        style: {
            flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: c.textDim, fontSize: 13, fontStyle: 'italic',
            fontFamily: 'system-ui, -apple-system, sans-serif', padding: 16, textAlign: 'center',
        }
    }, message);
}

// The re-optimize pass's step and best merit while it runs, else the result
// of the last Apply.
function statusMessage(dc: Words, progress: Progress | null, resultMsg: string | null) {
    return progress ? dc.refining(progress.step, progress.iters, progress.mf as number) : resultMsg;
}

export function CleanerSummary(props: Summary) {
    const { c, dc, preview, ops, removedOps, mergedOps, resultMsg, progress } = props;
    const message = statusMessage(dc, progress, resultMsg);
    return h('div', {
        style: {
            display: 'flex', gap: 18, flexWrap: 'wrap',
            padding: '6px 10px', borderBottom: `1px solid ${c.border}`,
            background: c.panel + 'aa', flexShrink: 0,
            fontSize: 11,
        }
    },
        h('div', null,
            h('span', { style: { color: c.textDim, marginRight: 4 } }, dc.layersBefore + ':'),
            h('span', null,
                `${preview?.layersBefore.front ?? 0}F + ${preview?.layersBefore.back ?? 0}B`)
        ),
        h('div', null,
            h('span', { style: { color: c.textDim, marginRight: 4 } }, dc.layersAfter + ':'),
            h('span', { style: { color: ops.length ? c.accent : c.text, fontWeight: ops.length ? 600 : 400 } },
                `${preview?.layersAfter.front ?? 0}F + ${preview?.layersAfter.back ?? 0}B`)
        ),
        h('div', null,
            h('span', { style: { color: c.textDim, marginRight: 4 } }, dc.toRemove + ':'),
            h('span', { style: { color: removedOps.length ? c.error : c.text } }, removedOps.length)
        ),
        h('div', null,
            h('span', { style: { color: c.textDim, marginRight: 4 } }, dc.toMerge + ':'),
            h('span', { style: { color: mergedOps.length ? c.warning : c.text } }, mergedOps.length)
        ),
        ...meritItems(props),
        message && h('div', { style: { color: c.accent, marginLeft: 'auto' } }, message),
    );
}
