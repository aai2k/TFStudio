import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { ReactNode, CSSProperties } from 'react';
declare const React: typeof import('react');
type Design = Parameters<typeof quantizeDesignSide>[0] & { id?: string; meritOperands?: Parameters<typeof useMeritValues>[1] | null };
type Strings = typeof en.designEditor.layerTools;
export type DialogProps = { design: Design; side: string; c: Palette; t: typeof en; hold: boolean; onApply: (design: Parameters<typeof quantizeDesignSide>[0]) => void; onClose: () => void };
import {
    herpinCollapsePreview, makePerturbationMap,
    perturbDesignSide, quantizeDesignSide,
    MAX_DECIMALS, PERTURB_DEFAULT_PERCENT, QUANTIZE_DEFAULTS,
} from './layerTools.js';
import { parseNumberStrict } from '../../../../utils/misc/numberParsing.ts';
import { stepKeys } from '../../../ui/numberField.js';
import { useMeritValues, MERIT_ONLY } from '../../optimization/useMeritValues.js';
import { provisionalMark } from '../../optimization/provisionalMark.js';

const { createElement: h, useMemo, useState } = React;
const NO_OPERANDS: NonNullable<Design['meritOperands']> = [];

export function DialogFrame({ title, c, children }: { title: string; c: Palette; children?: ReactNode; onClose: () => void }) {
    return h('div', {
        style: {
            position: 'fixed', inset: 0, zIndex: 1100, display: 'flex',
            alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.68)',
        },
    }, h('div', {
        style: {
            width: 470, maxWidth: '92vw', maxHeight: '86vh', overflow: 'auto',
            padding: 20, borderRadius: 8, border: `1px solid ${c.border}`,
            background: c.panel, color: c.text, boxShadow: '0 12px 42px rgba(0,0,0,.35)',
            fontFamily: 'system-ui, -apple-system, sans-serif', fontSize: 12,
        },
    },
        h('h2', { style: { margin: '0 0 14px', fontSize: 17 } }, title),
        children,
    ));
}

export function FormRow({ label, c, children }: { label: string; c: Palette; children?: ReactNode }) {
    return h('label', {
        style: { display: 'flex', alignItems: 'center', gap: 10, margin: '9px 0' },
    }, h('span', { style: { width: 145, color: c.textDim, flexShrink: 0 } }, label), children);
}

// Hands up the text as typed, so a dialog previews every keystroke; the dialog
// reads it with parseNumberStrict, which takes a comma or a dot decimal. The
// arrow keys step it by `step` within `min` and `max`.
export function NumberInput({ value, onChange, min, max, step, c, width = 90 }: { value: string; onChange: (value: string) => void; min?: number; max?: number; step: number; c: Palette; width?: number }) {
    return h('input', {
        type: 'text', inputMode: 'decimal', value,
        onChange: event => onChange(event.target.value),
        onKeyDown: stepKeys(value, onChange, { step, min, max }),
        style: {
            width, height: 25, padding: '0 6px', boxSizing: 'border-box',
            color: c.text, background: c.bg, border: `1px solid ${c.border}`,
            borderRadius: 4, outline: 'none', textAlign: 'right',
        },
    });
}

export function Footer({ c, strings, onClose, onApply, applyLabel, disabled = false }: { c: Palette; strings: Strings; onClose: () => void; onApply: () => void; applyLabel?: string; disabled?: boolean }) {
    const button = (primary: boolean): CSSProperties => ({
        // A native button does not inherit the dialog's font, so every one of
        // them has to ask for it or they render in the browser default.
        font: 'inherit',
        padding: '6px 15px', borderRadius: 5, cursor: disabled && primary ? 'default' : 'pointer',
        border: `1px solid ${primary ? c.accent : c.border}`,
        color: primary ? '#fff' : c.text, background: primary ? c.accent : 'transparent',
        opacity: disabled && primary ? 0.45 : 1,
    });
    return h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 } },
        h('button', { onClick: onClose, style: button(false) }, strings.cancel),
        h('button', { onClick: onApply, disabled, style: button(true) }, applyLabel || strings.apply),
    );
}

// A value read with a row at its default step in place of its own Step is
// marked until the value at the rows' own Steps comes (provisionalMark.js).
function markedValue(text: string, provisional: boolean, tip: string, style?: CSSProperties) {
    const mark = provisionalMark(provisional, tip);
    return h('span', { title: mark.title, style: { ...style, opacity: mark.opacity } }, mark.prefix + text);
}

export function MeritDelta({ merit, c, strings, computingLabel, tip }: { merit: ReturnType<typeof useMeritPreview>; c: Palette; strings: Strings; computingLabel: string; tip: string }) {
    const { before, after, busy } = merit;
    // Keep the dialog and its buttons in place while either reading updates.
    const box = { marginTop: 12, padding: 9, border: `1px solid ${c.border}`, borderRadius: 5 };
    if (busy || before == null || after == null) {
        return h('div', { style: { ...box, color: c.textDim } },
            busy ? h('span', { className: 'tf-delayed-show', role: 'status' }, computingLabel) : strings.meritUnavailable);
    }
    const delta = after - before;
    return h('div', {
        style: {
            ...box, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, fontVariantNumeric: 'tabular-nums',
        },
    },
        markedValue(`${strings.mfBefore}  ${before.toFixed(6)}`, merit.beforeProvisional, tip),
        markedValue(`${strings.mfAfter}  ${after.toFixed(6)}`, merit.afterProvisional, tip),
        markedValue(`Δ ${delta >= 0 ? '+' : ''}${delta.toExponential(3)}`,
            merit.beforeProvisional || merit.afterProvisional, tip,
            { color: delta > 0 ? c.error : delta < 0 ? c.success : c.text }),
    );
}

const finiteOrNull = (value: number | null | undefined) => (Number.isFinite(value) ? value : null);

/**
 * The MF before and after a dialog's edit, as the Merit Function Editor shows
 * each design's (useMeritValues), with `beforeProvisional` and
 * `afterProvisional` marking a value read at the default steps. `hold` is on
 * while an optimizer run moves the design.
 */
export function useMeritPreview(design: Design, preview: Design, hold: boolean) {
    const operands = design?.meritOperands || NO_OPERANDS;
    const before = useMeritValues(design, operands, hold, MERIT_ONLY);
    const after = useMeritValues(preview, operands, hold, MERIT_ONLY);
    return {
        before: finiteOrNull(before.mf), after: finiteOrNull(after.mf),
        beforeProvisional: before.mfProvisional, afterProvisional: after.mfProvisional,
        busy: before.busy || after.busy || !!before.awaitingFirst || !!after.awaitingFirst,
    };
}

export function QuantizeDialog({ design, side, c, t, hold, onApply, onClose }: DialogProps) {
    const strings = t.designEditor.layerTools;
    const [mode, setMode] = useState<'decimals' | 'step' | 'qwot'>(QUANTIZE_DEFAULTS.mode as 'step');
    const [rawValue, setRawValue] = useState(String(QUANTIZE_DEFAULTS.value[QUANTIZE_DEFAULTS.mode as keyof typeof QUANTIZE_DEFAULTS.value]));
    const value = parseNumberStrict(rawValue);
    const options = { mode, value, referenceWavelength: design.referenceWavelength || 550 };
    const preview = useMemo(() => {
        try { return quantizeDesignSide(design, side, options); } catch { return design; }
    }, [design, side, mode, value]);
    const merit = useMeritPreview(design, preview, hold);
    const invalid = !Number.isFinite(value) || (mode !== 'decimals' && value <= 0) || (mode === 'decimals' && value < 0);
    const labels = {
        decimals: strings.decimalPlaces, step: strings.controllerStep, qwot: strings.qwotIncrement,
    };
    const sideLabel = side === 'front' ? strings.frontSide : strings.backSide;
    return h(DialogFrame, { title: strings.quantizeTitle, c, onClose },
        h('p', { style: { color: c.textDim, lineHeight: 1.45 } },
            strings.unlockedSide(sideLabel)),
        h(FormRow, { label: strings.method, c }, h('select', {
            value: mode,
            onChange: event => {
                const next = (event.target as HTMLSelectElement).value as 'decimals' | 'step' | 'qwot';
                setMode(next);
                setRawValue(String(QUANTIZE_DEFAULTS.value[next]));
            },
            style: { height: 25, color: c.text, background: c.bg, border: `1px solid ${c.border}`, borderRadius: 4 },
        },
            h('option', { value: 'decimals' }, labels.decimals),
            h('option', { value: 'step' }, labels.step),
            h('option', { value: 'qwot' }, labels.qwot),
        )),
        h(FormRow, { label: labels[mode], c },
            h(NumberInput, {
                value: rawValue, onChange: setRawValue, c,
                min: 0, max: mode === 'decimals' ? MAX_DECIMALS : undefined,
                step: mode === 'decimals' ? 1 : mode === 'qwot' ? 0.25 : 0.01,
            }),
            mode === 'qwot' && h('span', { style: { color: c.textDim } },
                strings.atReference(design.referenceWavelength || 550)),
        ),
        h(MeritDelta, {
            merit, c, strings, computingLabel: t.analysisEvaluation.computing,
            tip: t.meritFunctionEditor.provisionalTip,
        }),
        h(Footer, { c, strings, onClose, disabled: invalid, onApply: () => onApply(preview) }),
    );
}

export function PerturbDialog({ design, side, c, t, hold, onApply, onClose }: DialogProps) {
    const strings = t.designEditor.layerTools;
    const key = side === 'back' ? 'backLayers' : 'frontLayers';
    const [rawPercent, setRawPercent] = useState(String(PERTURB_DEFAULT_PERCENT));
    const [sample, setSample] = useState(() => makePerturbationMap(design[key] || []));
    const percent = parseNumberStrict(rawPercent);
    const preview = useMemo(
        () => perturbDesignSide(design, side, percent, sample),
        [design, side, percent, sample],
    );
    const merit = useMeritPreview(design, preview, hold);
    const invalid = !Number.isFinite(percent) || percent <= 0 || percent > 100;
    const sideLabel = side === 'front' ? strings.frontSide : strings.backSide;
    return h(DialogFrame, { title: strings.perturbTitle, c, onClose },
        h('p', { style: { color: c.textDim, lineHeight: 1.45 } },
            strings.perturbDescription(sideLabel)),
        h(FormRow, { label: strings.maximumKick, c },
            h(NumberInput, { value: rawPercent, onChange: setRawPercent, c, min: 0.001, max: 100, step: 0.25 }),
            h('button', {
                onClick: () => setSample(makePerturbationMap(design[key] || [])),
                style: {
                    font: 'inherit',
                    height: 25, padding: '0 9px', color: c.text, background: 'transparent',
                    border: `1px solid ${c.border}`, borderRadius: 4, cursor: 'pointer',
                },
            }, strings.reshuffle),
        ),
        h(MeritDelta, {
            merit, c, strings, computingLabel: t.analysisEvaluation.computing,
            tip: t.meritFunctionEditor.provisionalTip,
        }),
        h(Footer, { c, strings, onClose, disabled: invalid, onApply: () => onApply(preview), applyLabel: strings.applyKick }),
    );
}

// A layer whose material resolves nowhere is reported the way the rest of the
// app reports it, with its stored id so it can be found and replaced.
export function localizedHerpinError(error: unknown, t: typeof en) {
    const e = error as { code?: string; materialId?: string; detail?: string; message?: string } | null;
    if (e?.code === 'UNRESOLVED_DESIGN_MATERIAL') return t.materialResolution.rowMissing(e.materialId);
    const entry = t.designEditor.layerTools.errors?.[e?.code as keyof typeof t.designEditor.layerTools.errors];
    if (typeof entry === 'function') return entry(e?.detail);
    return entry || e?.message || String(error);
}

export function HerpinDialog({ design, side, selectedIds, c, t, onApply, onClose }: Omit<DialogProps, 'hold'> & { selectedIds: string[] }) {
    const strings = t.designEditor.layerTools;
    const result = useMemo(() => {
        try {
            return { preview: herpinCollapsePreview(design, side, selectedIds, design.referenceWavelength || 550), error: null };
        } catch (error) {
            return { preview: null, error: localizedHerpinError(error, t) };
        }
    }, [design, side, selectedIds, t]);
    const equivalent = result.preview?.equivalentLayer;
    return h(DialogFrame, { title: strings.herpinTitle, c, onClose },
        h('p', { style: { color: c.textDim, lineHeight: 1.45 } },
            strings.herpinDescription),
        result.error
            ? h('div', {
                style: { padding: 10, color: c.error, border: `1px solid ${c.error}66`, borderRadius: 5 },
            }, result.error)
            : h('div', {
                style: { padding: 10, border: `1px solid ${c.border}`, borderRadius: 5, lineHeight: 1.7 },
            },
                h('div', null, `${strings.selectedLayers}: ${result.preview!.group.length}`),
                h('div', null, `${strings.referenceLambda}: ${equivalent!.herpin.referenceWavelength} ${strings.nm}`),
                h('div', null, `${strings.herpinIndex}: ${equivalent!.herpin.equivalentIndex.toFixed(8)}`),
                h('div', null, `${strings.equivalentThickness}: ${equivalent!.thickness.toFixed(6)} ${strings.nm}`),
                h('div', { style: { marginTop: 5, color: c.textDim } },
                    strings.herpinLimit),
            ),
        h(Footer, {
            c, strings, onClose, disabled: !result.preview, applyLabel: strings.collapseGroup,
            onApply: () => onApply(result.preview!.design),
        }),
    );
}
