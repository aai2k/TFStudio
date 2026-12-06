import { enteredWavelength, METRICS, parseBand, parseLevels, type Metric, type WavelengthBand } from './bandMeasurements.js';
import { stepFlags } from '../../../../utils/synthesis/qualifiers.js';
import { extremumStepNm } from '../../../../utils/physics/optimizer.js';
import { fromNm } from '../../../../utils/physics/spectralAxis.js';
import type en from '../../../../constants/locales/en.js';
import type { ChangeEvent } from 'react';

declare const React: typeof import('react');
const { createElement: h, useId, useState } = React;
const steps = stepFlags({ kind: 'FWHM' });
type Words = typeof en.opticalEval.measurement;
type RangeDraft = { band: WavelengthBand; spectralUnit: string; text: [string, string]; invalid: boolean };

export function BandRange({ band, limits, onChange, words, unit, spectralUnit }: {
    band: WavelengthBand; limits: WavelengthBand; onChange: (band: WavelengthBand) => void; words: Words; unit: string; spectralUnit: string;
}) {
    const id = useId();
    const [draft, setDraft] = useState<RangeDraft | null>(null);
    const current = draft?.band === band && draft.spectralUnit === spectralUnit ? draft : null;
    const display = (nm: number) => enteredWavelength(fromNm(nm, spectralUnit));
    const text: [string, string] = current?.text ?? [display(band[0]), display(band[1])];
    const labels = [words.start, words.end];
    function apply() {
        if (!current) return;
        const next = parseBand(current.text, limits, spectralUnit, band);
        if (next) {
            setDraft(null);
            onChange(next);
        } else {
            setDraft({ ...current, invalid: true });
        }
    }
    const input = (index: 0 | 1) => h('input', {
        id: id + index, type: 'text', className: 'oe-band-bound', inputMode: 'decimal',
        value: text[index], 'aria-label': labels[index],
        'aria-invalid': current?.invalid || undefined,
        onChange: event => {
            const next: [string, string] = [...text];
            next[index] = event.currentTarget.value;
            setDraft({ band, spectralUnit, invalid: false, text: next });
        },
        onBlur: apply,
        onKeyDown: event => { if (event.key === 'Enter') apply(); },
    });
    return h(React.Fragment, null,
        h('div', { className: 'oe-band-row' }, h('label', { htmlFor: id + '0' }, words.band),
            input(0), h('span', { 'aria-hidden': true }, '–'), input(1), unit),
        current?.invalid && h('div', { role: 'status', className: 'oe-band-error' },
            words.rangeError(display(limits[0]), display(limits[1]), unit)));
}

type SettingsProps = {
    words: Words; notch: boolean; setNotch: (on: boolean) => void; absolute: boolean; setAbsolute: (on: boolean) => void;
    levels: number[]; setLevels: (levels: number[]) => void; metrics: readonly Metric[]; toggleMetric: (metric: Metric) => void;
    extrema: boolean; setExtrema: (on: boolean) => void; peakWord: string; notchWord: string;
    flag: number; setFlag: (flag: number) => void; stepLabel: string; stepHint: string; unit: string;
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
        h('div', { className: 'oe-band-row' }, h('label', { htmlFor: id + 'step' }, props.stepLabel),
            h('select', { id: id + 'step', title: props.stepHint, value: props.flag,
                onChange: (event: ChangeEvent<HTMLSelectElement>) => props.setFlag(Number(event.currentTarget.value)),
            }, ...steps.map(flag => h('option', { key: flag, value: flag }, extremumStepNm({ flag }) + ' ' + props.unit)))),
        h('fieldset', null, h('legend', null, words.fields),
            ...METRICS.map(key => h('label', { key },
                h('input', { type: 'checkbox', checked: metrics.includes(key), onChange: () => toggleMetric(key) }), words.metrics[key])),
            h('label', null, h('input', { type: 'checkbox', checked: extrema, onChange: e => setExtrema(e.currentTarget.checked) }), words.extrema)));
}
