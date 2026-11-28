import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { DialogButton, DialogSegment, dialogField, dialogLabel } from '../../analysis/chrome/dialogControls.js';
import { MaterialPicker } from '../../../ui/MaterialPicker.js';
import { NumberField } from '../../../ui/numberField.js';
import type { EdgeOptions } from './useEdgeSearch.js';

declare const React: typeof import('react');
const { createElement: h } = React;
type Props = { c: Palette; t: typeof en; options: EdgeOptions; substrate: string; busy: boolean;
    onOption: <K extends keyof EdgeOptions>(key: K, value: EdgeOptions[K]) => void;
    onSubstrate: (value: string) => void; onSearch: () => void; onStop: () => void };

export function EdgeInputs({ c, t, options, substrate, busy, onOption, onSubstrate, onSearch, onStop }: Props) {
    const z = t.edgeFilter;
    const field = (key: 'edge' | 'angle' | 'periods' | 'lower' | 'upper' | 'step', label: string, width: number, step: number) =>
        h('label', { style: dialogLabel(c) }, label,
            h(NumberField, { c, value: options[key], spin: true, disabled: busy && key !== 'periods',
                integer: key === 'periods', min: 0, step, positive: key === 'edge' || key === 'periods' || key === 'step',
                onChange: value => { if (value != null) onOption(key, value); }, style: dialogField(c, width) }));
    const material = (value: string, label: string, onChange: (value: string) => void) =>
        h('label', { style: { ...dialogLabel(c), width: 190, maxWidth: '48%' } }, label, h(MaterialPicker, { c, t, value, onChange }));
    const row = (...children: React.ReactNode[]) => h('div', { style: { display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' } }, children);
    return h('div', { style: { flex: '1 1 340px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 } },
        h('div', { style: { color: c.textDim, fontSize: 12 } }, z.intro),
        h('div', null, h(DialogSegment<EdgeOptions['pass']>, { c, label: z.title, value: options.pass,
            items: [['short', z.shortPass], ['long', z.longPass]], onChange: value => onOption('pass', value) })),
        row(field('edge', z.edgeLambda, 90, 1), field('angle', z.angle, 70, 1), field('periods', z.periods, 60, 1)),
        row(material(options.incident, z.incidentMedium, value => onOption('incident', value)),
            material(substrate, z.substrate, onSubstrate)),
        row(material(options.a, z.materialA, value => onOption('a', value)),
            material(options.b, z.materialB, value => onOption('b', value))),
        row(field('lower', z.lower, 64, 0.05), field('upper', z.upper, 64, 0.05), field('step', z.step, 64, 0.01),
            h(DialogButton, { c, primary: !busy, label: busy ? z.stop : z.search, onClick: busy ? onStop : onSearch })),
        options.angle === 0 && h('div', { style: { color: c.textDim, fontSize: 11, lineHeight: 1.4 } }, z.normalIncidence));
}
