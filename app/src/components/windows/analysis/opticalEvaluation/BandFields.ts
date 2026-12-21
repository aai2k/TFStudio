import { bandRangeText, METRICS, parseBand, parseLevels, type Metric, type WavelengthBand } from './bandMeasurements.js';
import { SpinInput, stepKeys, stepValue } from '../../../ui/numberField.js';
import type { StepModifiers } from '../../../ui/wheelStep.js';
import { parseNumberStrict } from '../../../../utils/misc/numberParsing.js';
import { stepFlags } from '../../../../utils/synthesis/qualifiers.js';
import { extremumStepNm } from '../../../../utils/physics/optimizer.js';
import { spectralRangeControl } from '../../../../utils/physics/spectralAxis.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { ChangeEvent, KeyboardEvent } from 'react';

declare const React: typeof import('react');
const { createElement: h, useId, useRef, useState } = React;
const steps = stepFlags({ kind: 'FWHM' });
type Words = typeof en.opticalEval.measurement;
type RangeDraft = { band: WavelengthBand; spectralUnit: string; text: [string | null, string | null]; invalid: boolean };

function withBoundText(text: RangeDraft['text'] | undefined, index: 0 | 1, value: string) {
    const entered: RangeDraft['text'] = text ? [...text] : [null, null];
    entered[index] = value;
    return entered;
}

function boundSteps(value: string, shown: string, bounds: Parameters<typeof stepValue>[3], commit: () => void, apply: (text: string) => void) {
    const stepTo = (next: string) => { if (next !== shown) apply(next); };
    const stepKey = stepKeys(value, stepTo, bounds);
    return {
        onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') commit(); else stepKey(event); },
        onStep: (direction: number, modifiers: StepModifiers) => {
            const next = stepValue(parseNumberStrict(value), direction, modifiers, bounds);
            if (next != null) stepTo(String(next));
        },
    };
}

export function BandRange({ c, band, limits, onChange, words, unit, spectralUnit }: {
    c: Palette;
    band: WavelengthBand; limits: WavelengthBand; onChange: (band: WavelengthBand) => void; words: Words; unit: string; spectralUnit: string;
}) {
    const id = useId();
    const refs = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)] as const;
    const [draft, setDraft] = useState<RangeDraft | null>(null);
    const current = draft?.band === band && draft.spectralUnit === spectralUnit ? draft : null;
    const draftText = current?.text;
    const text = bandRangeText(band, spectralUnit);
    const [low, high] = bandRangeText(limits, spectralUnit);
    const { step } = spectralRangeControl(spectralUnit, ...band);
    const bounds = { min: Math.min(Number(low), Number(high)), max: Math.max(Number(low), Number(high)), step };
    const labels = [words.start, words.end];
    function apply(entered: RangeDraft['text'] | undefined, showError: boolean) {
        if (!entered) return;
        const next = parseBand(entered, limits, spectralUnit, band);
        if (next) {
            setDraft(null);
            onChange(next);
        } else if (showError) {
            setDraft({ band, spectralUnit, invalid: true, text: entered });
        }
    }
    const commit = () => apply(draftText, true);
    const input = (index: 0 | 1) => {
        const value = draftText?.[index] ?? text[index];
        const { onStep, onKeyDown } = boundSteps(value, text[index], bounds, commit,
            next => apply(withBoundText(draftText, index, next), false));
        return h(SpinInput, {
            c, onStep,
            input: {
                ref: refs[index], id: id + index, type: 'text', className: 'oe-band-bound', inputMode: 'decimal',
                value, 'aria-label': labels[index], 'aria-invalid': current?.invalid,
                onChange: event => setDraft({ band, spectralUnit, invalid: false, text: withBoundText(draftText, index, event.currentTarget.value) }),
                onBlur: commit, onKeyDown,
            },
        });
    };
    return h(React.Fragment, null,
        h('div', { className: 'oe-band-row' }, h('label', { htmlFor: id + '0' }, words.band),
            input(0), h('span', { 'aria-hidden': true }, '–'), input(1), unit),
        current?.invalid && h('div', { role: 'status', className: 'oe-band-error' },
            words.rangeError(low, high, unit)));
}

type SettingsProps = {
    words: Words; notch: boolean; setNotch: (on: boolean) => void; absolute: boolean; setAbsolute: (on: boolean) => void;
    levels: number[]; setLevels: (levels: number[]) => void; metrics: readonly Metric[]; toggleMetric: (metric: Metric) => void;
    extrema: boolean; setExtrema: (on: boolean) => void; peakWord: string; notchWord: string;
    flag?: number; setFlag: (flag: number) => void; stepLabel: string; stepHint: string; unit: string;
};

export function BandFields(props: SettingsProps) {
    const { words, absolute, setAbsolute, notch, setNotch, levels, setLevels, metrics, toggleMetric, extrema, setExtrema } = props;
    const id = useId();
    const [draft, setDraft] = useState<string | null>(null);
    const [invalid, setInvalid] = useState(false);
    function apply() {
        if (draft == null) return;
        const next = parseLevels(draft, absolute);
        setInvalid(!next);
        if (next) {
            setLevels(next);
            setDraft(null);
        }
    }
    return h('div', { className: 'oe-band-settings' },
        h('div', { className: 'oe-band-row' }, h('label', { htmlFor: id + 'feature' }, words.feature),
            h('select', { id: id + 'feature', value: notch ? 'min' : 'max', onChange: (e: ChangeEvent<HTMLSelectElement>) => setNotch(e.currentTarget.value === 'min') },
                h('option', { value: 'max' }, props.peakWord), h('option', { value: 'min' }, props.notchWord))),
        h('div', { className: 'oe-band-row' }, h('label', { htmlFor: id + 'basis' }, words.basis),
            h('select', { id: id + 'basis', value: absolute ? 'abs' : 'rel', onChange: (e: ChangeEvent<HTMLSelectElement>) => {
                setAbsolute(e.currentTarget.value === 'abs');
                setDraft(null);
                setInvalid(false);
            } }, h('option', { value: 'rel' }, notch ? words.notchFraction : words.fraction),
                h('option', { value: 'abs' }, words.absolute))),
        h('div', { className: 'oe-band-row' }, h('label', { htmlFor: id + 'levels' }, words.levels),
            h('input', { id: id + 'levels', value: draft ?? levels.join(', '), title: words.levelExample,
                'aria-invalid': invalid || undefined, onBlur: apply, onChange: e => { setDraft(e.currentTarget.value); setInvalid(false); },
                onKeyDown: e => { if (e.key === 'Enter') apply(); } })),
        invalid && h('div', { role: 'status', className: 'oe-band-error' }, absolute ? words.absoluteError : words.relativeError),
        props.flag != null && h('div', { className: 'oe-band-row' }, h('label', { htmlFor: id + 'step' }, props.stepLabel),
            h('select', { id: id + 'step', title: props.stepHint, value: props.flag,
                onChange: (event: ChangeEvent<HTMLSelectElement>) => props.setFlag(Number(event.currentTarget.value)),
            }, ...steps.map(flag => h('option', { key: flag, value: flag }, extremumStepNm({ flag }) + ' ' + props.unit)))),
        h('fieldset', null, h('legend', null, words.fields),
            ...METRICS.map(key => h('label', { key },
                h('input', { type: 'checkbox', checked: metrics.includes(key), onChange: () => toggleMetric(key) }), words.metrics[key])),
            h('label', { title: words.extremaTip },
                h('input', { type: 'checkbox', checked: extrema, onChange: e => setExtrema(e.currentTarget.checked) }), words.extrema)));
}
