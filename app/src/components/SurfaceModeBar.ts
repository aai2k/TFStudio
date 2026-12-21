/**
 * Surface / evaluation mode — the single, app-wide model.
 *
 * Two design fields fully describe what is optimized and what is evaluated:
 *   • design.surfaceMode — which stack(s) the optimizer moves:
 *       front_only | back_only | both_independent | symmetric
 *   • design.mfEvalMode  — for a single-side mode, whether the merit function is
 *       scored against one surface ('side', semi-infinite substrate) or the
 *       whole filter ('total'). both_independent / symmetric are always total.
 *
 * This module exposes:
 *   • SurfaceModeControl — the ONE editable control, lives in the Design Editor:
 *       a Front / Back / Both dropdown, a "Symmetric" sub-checkbox (under Both),
 *       and an "Ignore other side" checkbox (disabled under Both).
 *   • EvalModeBadge      — read-only "Eval: FRONT/BACK/TOTAL" pill shown in every
 *       window whose result depends on the evaluation target.
 *   • OptimizeBadge      — read-only "Optimize: FRONT/BACK/BOTH" pill shown in the
 *       optimizer windows (Refinement / Needle / GE).
 *
 * The viewer/analysis windows read resolveEvalMode(design) (optimizer.js) so what you see, what specs
 * score, and what tolerances perturb can never disagree.
 *
 * Switching to `symmetric` regenerates the back stack as the mirror of the front
 * (front is stored air→substrate, back substrate→exit, so an identical coating on
 * both sides means back = reverse(front)). applySurfaceMode centralizes that.
 */

import { mirrorLayers, resolveEvalMode, makeConeSpec, coneIsActive } from '../utils/physics/optimizer.js';
import { Checkbox } from './ui/Checkbox.js';
import type { ChangeEvent, CSSProperties, ReactNode } from 'react';
import type { SavedDesign, SavedLayer } from '../utils/io/newDesign.js';
import type { Palette } from '../constants/colorPalettes.js';
import type en from '../constants/locales/en.js';
declare const React: typeof import('react');
type Design = { surfaceMode?: string | null; mfEvalMode?: string | null; frontLayers?: SavedLayer[] | null; cone?: object | null };
type Translation = { modeBar?: Partial<typeof en.modeBar>; designEditor?: { cone?: Partial<typeof en.designEditor.cone> }; analysisChrome?: object; environments?: object };
type BadgeProps = { design: Design | null | undefined; c?: object; t?: Translation; style?: CSSProperties; detail?: string[] | null };

const { createElement: h } = React;

// surfaceMode → display metadata (used by OptimizeBadge).
export const SURFACE_INFO: Record<string, { label: string; color: string }> & { front_only: { label: string; color: string } } = {
    front_only:       { label: 'FRONT',      color: '#1e88e5' },
    back_only:        { label: 'BACK',       color: '#e53935' },
    both_independent: { label: 'BOTH',       color: '#7e57c2' },
    symmetric:        { label: 'BOTH (sym)', color: '#00acc1' },
};

// resolveEvalMode() result → badge metadata.
const EVAL_INFO: Record<string, { label: string; color: string }> & { total: { label: string; color: string } } = {
    front: { label: 'FRONT', color: '#1e88e5' },
    back:  { label: 'BACK',  color: '#e53935' },
    total: { label: 'TOTAL', color: '#7e57c2' },
};

// surfaceMode → the Front/Back/Both dropdown value.
function surfaceToDropdown(sm: string) {
    if (sm === 'back_only') return 'back';
    if (sm === 'both_independent' || sm === 'symmetric') return 'both';
    return 'front';
}

/**
 * Apply a surfaceMode change with its correctness side-effects.
 * (Pure-ish: only calls updateDesign.)
 */
export function applySurfaceMode(design: Design | null | undefined, updateDesign: (patch: Partial<SavedDesign>) => void, m: string) {
    if (m === 'symmetric') {
        const front = design?.frontLayers || [];
        updateDesign({ surfaceMode: m, backLayers: mirrorLayers(front) });
    } else {
        updateDesign({ surfaceMode: m });
    }
}

// Shared pill style.
function pill(color: string, cursor?: string): CSSProperties {
    return {
        padding: '3px 9px', fontSize: 11, fontWeight: 700,
        background: `${color}33`, color, border: `1px solid ${color}66`,
        borderRadius: 7, whiteSpace: 'nowrap', cursor: cursor || 'default',
    };
}

/** The Eval badge's word for what `design` is evaluated on. */
export function evalModeWord(design: Design | null | undefined, t?: Translation) {
    const mode = resolveEvalMode(design);
    return t?.modeBar?.evalBadge?.[mode] || (EVAL_INFO[mode] || EVAL_INFO.total).label;
}

/** The Cone badge's text for the cone `design` computes under, or null when none is active. */
export function coneText(design: Design | null | undefined, t?: Translation) {
    const spec = makeConeSpec(design?.cone || {});
    if (!coneIsActive(spec)) return null;
    const cc: Partial<typeof en.designEditor.cone> = (t && t.designEditor && t.designEditor.cone) || {};
    const half = Math.round(spec.halfAngleDeg * 10) / 10;
    return `${cc.badge || 'Cone'} ±${half}° · ${(cc as Record<string, unknown>)[spec.distribution] || spec.distribution}`;
}

// A badge's hover: what it says, and below it `detail`, one line each, when given.
const withDetail = (tip: string, detail?: string[] | null) => (detail?.length ? `${tip}\n\n${detail.join('\n')}` : tip);

/**
 * Read-only "Eval: FRONT/BACK/TOTAL" badge — shown in every window that
 * evaluates a spectrum, scores a spec, or perturbs a tolerance. `detail`,
 * lines added to its hover, names each environment's where a window shows
 * several.
 */
export function EvalModeBadge({ design, t, style, detail }: BadgeProps) {
    const mb: Partial<typeof en.modeBar> = (t && t.modeBar) || {};
    const info = EVAL_INFO[resolveEvalMode(design)] || EVAL_INFO.total;
    return h('span', {
        title: withDetail(mb.evalBadgeTip
            || 'What the spectra, Specification and tolerances are scored against (set in the Design Editor: Surface + Ignore other side).', detail),
        style: { ...pill(info.color, 'help'), ...(style || {}) },
    }, (mb.evalBadgeLabel || 'Eval') + ': ' + evalModeWord(design, t));
}

/**
 * Read-only "Cone ±Θ°" badge — shown on viewers/optimizers when cone-angle
 * averaging is active, so the user always knows the displayed/
 * scored R/T/A is averaged over an illumination cone rather than collimated.
 * Renders nothing when no cone is active. amber = "non-default evaluation".
 * `detail` as EvalModeBadge's.
 */
export function ConeBadge({ design, t, style, detail }: BadgeProps) {
    const text = coneText(design, t);
    if (!text) return null;
    const cc: Partial<typeof en.designEditor.cone> = (t && t.designEditor && t.designEditor.cone) || {};
    return h('span', {
        title: withDetail(cc.enableTip
            || 'R/T/A is averaged over an illumination cone (convergent/divergent beam) instead of a single collimated ray. Edit in the Design Editor.', detail),
        style: { ...pill('#ef9800', 'help'), ...(style || {}) },
    }, text);
}

/**
 * Read-only "Optimize: FRONT/BACK/BOTH" badge — shown in optimizer windows.
 */
export function OptimizeBadge({ design, t, style }: BadgeProps) {
    const mb: Partial<typeof en.modeBar> = (t && t.modeBar) || {};
    const sm = design?.surfaceMode || 'front_only';
    const info = SURFACE_INFO[sm] || SURFACE_INFO.front_only;
    const label = (mb.optimizeBadge && (mb.optimizeBadge as Record<string, string>)[sm]) || info.label;
    return h('span', {
        title: mb.optimizeBadgeTip || 'Which coating the optimizer is moving (set in the Design Editor).',
        style: { ...pill(info.color, 'help'), ...(style || {}) },
    }, (mb.optimizeBadgeLabel || 'Optimize') + ': ' + label);
}

/**
 * The editable control — Design Editor only.
 *
 * @param {object}   props
 * @param {object}   props.design
 * @param {Function} props.updateDesign
 * @param {object}   props.c               theme colors
 * @param {object}   [props.t]             locale root (uses t.modeBar.* with fallbacks)
 * @param {Function} [props.onModeChange]  (primarySide:'front'|'back') => void, fired
 *                                         after a change so the DE can follow with its
 *                                         active-tab selection.
 * @param {object}   [props.style]
 */
function surfaceOptionLabel(mb: Partial<typeof en.modeBar>, k: 'front_only' | 'back_only' | 'both') {
    return (mb.surface && mb.surface[k])
        || { front_only: 'Front', back_only: 'Back', both: 'Both' }[k];
}

// Switching to Both keeps the existing symmetric flag if one was set, otherwise
// defaults to independent.
function handleSurfaceChange(v: string, { design, updateDesign, onModeChange, isSymmetric }: { design: Design; updateDesign: (patch: Partial<SavedDesign>) => void; onModeChange?: (side: 'front' | 'back') => void; isSymmetric: boolean }) {
    if (v === 'front') { applySurfaceMode(design, updateDesign, 'front_only'); onModeChange && onModeChange('front'); }
    else if (v === 'back') { applySurfaceMode(design, updateDesign, 'back_only'); onModeChange && onModeChange('back'); }
    else {
        applySurfaceMode(design, updateDesign, isSymmetric ? 'symmetric' : 'both_independent');
        onModeChange && onModeChange('front');
    }
}

// `tour` is the `data-tour` anchor a tutorial step points at the box by.
function ModeCheckbox({ c, checked, onChange, disabled, text, tip, tour }: { c: Palette; checked: boolean; onChange: (event: ChangeEvent<HTMLInputElement>) => void; disabled?: boolean; text: string; tip?: string; tour?: string }) {
    return h('label', {
        title: tip, 'data-tour': tour,
        style: {
            display: 'inline-flex', alignItems: 'center', gap: 5,
            cursor: disabled ? 'not-allowed' : 'pointer',
            opacity: disabled ? 0.45 : 1,
        },
    },
        h(Checkbox, { c, checked, onChange, disabled, compact: true }),
        h('span', { style: { whiteSpace: 'nowrap' } }, text),
    );
}

export function SurfaceModeControl({ design, updateDesign, c, t, onModeChange, style, backSide = null }: { design: Design; updateDesign: (patch: Partial<SavedDesign>) => void; c: Palette; t?: Translation; onModeChange?: (side: 'front' | 'back') => void; style?: CSSProperties; backSide?: { value: string; set: (value: string) => void; tag?: ReactNode } | null }) {
    const mb: Partial<typeof en.modeBar> = (t && t.modeBar) || {};
    const surfMode   = design?.surfaceMode || 'front_only';
    // `backSide`, in environment 2 or later of a design with environments,
    // is that environment's Ignore other side: `value` its mfEvalMode, `set`
    // the edit, `tag` the tag after the checkbox.
    const mfEvalMode = backSide ? backSide.value : (design?.mfEvalMode || 'side');
    const dd         = surfaceToDropdown(surfMode);
    const isBoth     = dd === 'both';
    const isSymmetric = surfMode === 'symmetric';
    const ignoreOther = mfEvalMode === 'side';

    const container: CSSProperties = {
        display: 'inline-flex', alignItems: 'center', gap: 12,
        flexWrap: 'wrap', rowGap: 4,
        fontSize: 11, color: c.textDim,
        fontFamily: 'system-ui, -apple-system, sans-serif',
        userSelect: 'none',
        ...(style || {}),
    };

    const selStyle: CSSProperties = {
        background: c.bg, color: c.text, border: `1px solid ${c.border}`,
        borderRadius: 3, fontSize: 11, height: 22, padding: '2px 6px',
        fontFamily: 'inherit', outline: 'none', cursor: 'pointer',
        flexShrink: 0, minWidth: 72,
    };

    const surfOpt = (k: 'front_only' | 'back_only' | 'both') => surfaceOptionLabel(mb, k);
    const onSurface   = (e: ChangeEvent<HTMLSelectElement>) => handleSurfaceChange(e.target.value, { design, updateDesign, onModeChange, isSymmetric });
    const onSymmetric = (e: ChangeEvent<HTMLInputElement>) => applySurfaceMode(design, updateDesign, e.target.checked ? 'symmetric' : 'both_independent');
    const onIgnore    = backSide
        ? (e: ChangeEvent<HTMLInputElement>) => backSide.set(e.target.checked ? 'side' : 'total')
        : (e: ChangeEvent<HTMLInputElement>) => updateDesign({ mfEvalMode: e.target.checked ? 'side' : 'total' });
    const checkboxLabel = (checked: boolean, onChange: (event: ChangeEvent<HTMLInputElement>) => void, disabled: boolean, text: string, tip: string) =>
        h(ModeCheckbox, { c, checked, onChange, disabled, text, tip });

    return h('div', { style: container },
        // Surface dropdown
        h('label', {
            style: { display: 'inline-flex', alignItems: 'center', gap: 5 },
            title: mb.surfaceTip
                || 'Which coating you are designing and the optimizer moves:\nFront — front coating; Back — back coating; Both — optimize both stacks against the full-system merit.',
        },
            h('span', { style: { whiteSpace: 'nowrap' } }, (mb.surfaceLabel || 'Surface') + ':'),
            h('select', { value: dd, onChange: onSurface, style: selStyle },
                h('option', { value: 'front' }, surfOpt('front_only')),
                h('option', { value: 'back'  }, surfOpt('back_only')),
                h('option', { value: 'both'  }, surfOpt('both')),
            ),
        ),
        // Symmetric sub-checkbox — only under Both
        isBoth && checkboxLabel(
            isSymmetric, onSymmetric, false,
            mb.symmetricLabel || 'Symmetric (back = front)',
            mb.symmetricTip || 'Back coating is an exact mirror of the front; both sides optimized together as one identical stack.',
        ),
        // Ignore-other-side checkbox — disabled (forced full-system) under Both
        h(ModeCheckbox, {
            c, checked: isBoth ? false : ignoreOther, onChange: onIgnore, disabled: isBoth,
            text: mb.ignoreLabel || 'Ignore other side',
            tip: mb.ignoreTip
                || 'Checked: evaluate this surface alone on a semi-infinite substrate (no back-surface reflection) — the merit function, Specification and all analysis windows score this one side.\nUnchecked: evaluate the full system (front + substrate + back).\nDisabled for "Both" (always full system).',
            tour: 'ignore-other-side',
        }),
        backSide?.tag,
    );
}
