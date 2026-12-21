import { useState, type ReactNode } from 'react';
import { DEFAULT_CONSTRAINT_LAST_LAYER } from '../utils/physics/optimizer/operandModel.js';
import { DIRECT_MONITOR_META, FACT_MONITOR_META, DERIVED_MONITOR_META } from '../utils/physics/statusMonitorEvaluation.js';
import { useIntegralPresets } from '../utils/physics/integralValues/presets.js';
import { ActionButton, ChoiceGroup, FieldLabel, NumInput, RangeField, SelectField } from './windows/analysis/chrome/controls.js';
import type { Palette } from '../constants/colorPalettes.js';
import type en from '../constants/locales/en.js';

export type Form = { type: string; qty?: string; fact?: string; lambda?: number; lambdaStart?: number; lambdaEnd?: number; aoi?: number; pol?: string; layerStart?: number; layerEnd?: number; target?: number; level?: number; direction?: string; presetKey?: string; presetLabel?: string; source?: object; detector?: object };
export type Monitor = Form & { id: string };
export type Strings = typeof en.statusMonitors & { units: typeof en.units & typeof en.statusMonitors.units };
type Props = { c: Palette; t: typeof en };

const MONITOR_TYPE_GROUPS: [string, string[]][] = [
    ['spectral', ['point', 'avg', 'min', 'max', 'integral', 'fwhm', 'edgeLeft', 'edgeRight']],
    ['phase', ['PR', 'PT', 'GD', 'GDT', 'GDD', 'GDDT', 'TOD', 'TODT',
        'GDFLAT', 'GDTFLAT', 'GDDFLAT', 'GDDTFLAT', 'TODFLAT', 'TODTFLAT']],
    ['field', ['EFMX', 'PSI', 'DEL']],
    ['featureWavelength', ['MXWT', 'MXWR', 'MXWA', 'MNWT', 'MNWR', 'MNWA']],
    ['designFacts', ['TT', 'STR', 'MNT', 'MXT', ...Object.keys(FACT_MONITOR_META).map(key => `fact:${key}`)]],
];

export function monitorStringsOf(t: typeof en): Strings {
    const own = t?.statusMonitors || {};
    return { ...own, units: { ...t?.units, ...own.units } };
}

function genId() { return Math.random().toString(36).slice(2, 9); }

// The fields picking a type in the form sets. An MNT or MXT monitor covers
// layers 1 to DEFAULT_CONSTRAINT_LAST_LAYER, as a merit row does, so it keeps
// covering the layers synthesis adds.
export function monitorTypePatch(form: Form, value: string) {
    if (value === 'integral' && form.type !== 'integral') return {
        type: value, presetKey: undefined, presetLabel: undefined, source: undefined, detector: undefined,
    };
    if (value.startsWith('fact:')) return { type: 'fact', fact: value.slice(5) };
    if (value === 'MNT' || value === 'MXT') return {
        type: value, layerStart: form.layerStart ?? 1,
        layerEnd: form.layerEnd ?? DEFAULT_CONSTRAINT_LAST_LAYER,
    };
    return { type: value };
}


type Fields = { c: Palette; w: Strings; form: Form; set: (patch: Partial<Form>) => void };
const cluster = { display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' } as const;

function Labeled({ c, label, children }: { c: Palette; label: string; children: ReactNode }) {
    return <div style={cluster}><FieldLabel c={c}>{label}</FieldLabel>{children}</div>;
}

function MonitorType({ c, w, form, set }: Fields) {
    const value = form.type === 'fact' ? `fact:${form.fact || 'layerCount'}` : form.type;
    const label = (id: string) => w.types[id as keyof typeof w.types];
    return <Labeled c={c} label={w.type}>
        <select className="tf-monitor-type" value={value} title={label(value)} aria-label={w.type}
            onChange={event => set(monitorTypePatch(form, event.target.value))}
            style={{ height: 24, width: 180, backgroundColor: c.field, color: c.text,
                border: `1px solid ${c.border}`, borderRadius: 3, fontSize: 11, padding: '0 5px', cursor: 'pointer' }}>
            {MONITOR_TYPE_GROUPS.map(([group, types]) =>
                <optgroup key={group} label={w.groups[group as keyof typeof w.groups]} title="">
                    {types.map(id => <option key={id} value={id} title={label(id)}>{label(id)}</option>)}
                </optgroup>)}
        </select>
    </Labeled>;
}

function IntegralPreset({ c, w, form, set }: Fields) {
    const presets = useIntegralPresets();
    const choose = (key: string) => {
        const preset = presets.find(p => p.key === key);
        if (!preset) return;
        set({
            qty: preset.char, presetKey: key, presetLabel: preset.label,
            source: { ...preset.sourceSpec }, detector: { ...preset.detectorSpec },
            lambdaStart: preset.band![0], lambdaEnd: preset.band![1],
        });
    };
    return <Labeled c={c} label={w.preset}>
        <SelectField c={c} width={175} value={form.presetKey || ''} onChange={choose}
            ariaLabel={w.preset} title={form.presetLabel || w.pickPresetTip}
            options={[
                ...(!form.presetKey ? [{ id: '', label: w.pickPreset }] : []),
                ...(form.presetKey && !presets.some(p => p.key === form.presetKey)
                    ? [{ id: form.presetKey, label: form.presetLabel }] : []),
                ...presets.map(p => ({ id: p.key, label: p.label })),
            ]} />
        {form.presetKey && <FieldLabel c={c}>{form.lambdaStart}–{form.lambdaEnd} {w.units.nm}</FieldLabel>}
    </Labeled>;
}

function MonitorRange(props: Fields) {
    const { c, w, form, set } = props;
    const mode = DIRECT_MONITOR_META[form.type]?.mode;
    if (form.type === 'integral') return <IntegralPreset {...props} />;
    if (form.type === 'point' || mode === 'point') return <Labeled c={c} label="λ">
        <NumInput c={c} value={form.lambda ?? 550} positive onChange={v => set({ lambda: v! })} />
        <FieldLabel c={c}>{w.units.nm}</FieldLabel>
    </Labeled>;
    if (mode === 'layers') return <RangeField c={c} label={w.layerRange} width={72}
        from={{ value: form.layerStart ?? 1, min: 1, integer: true, onChange: v => set({ layerStart: v! }) }}
        to={{ value: form.layerEnd ?? DEFAULT_CONSTRAINT_LAST_LAYER, min: 1, integer: true, onChange: v => set({ layerEnd: v! }) }} />;
    if (mode !== 'band' && !DERIVED_MONITOR_META[form.type] && !['avg', 'min', 'max'].includes(form.type)) return null;
    return <RangeField c={c} label="λ" unit={w.units.nm}
        from={{ value: form.lambdaStart ?? 400, positive: true, onChange: v => set({ lambdaStart: v! }) }}
        to={{ value: form.lambdaEnd ?? 800, positive: true, onChange: v => set({ lambdaEnd: v! }) }} />;
}

function Crossing({ c, w, form, set }: Fields) {
    return <Labeled c={c} label={w.crossing}>
        <NumInput c={c} width={56} value={(form.level ?? 0.5) * 100} min={0.1} max={99.9}
            onChange={v => set({ level: v! / 100 })} />
        <FieldLabel c={c}>{w.units.percent}</FieldLabel>
        <SelectField c={c} value={form.direction || 'max'} onChange={direction => set({ direction })}
            options={[{ id: 'max', label: w.peak }, { id: 'min', label: w.notch }]} />
    </Labeled>;
}

function Geometry({ c, w, form, set }: Fields) {
    const meta = DIRECT_MONITOR_META[form.type];
    if (form.type === 'fact' || meta?.noGeometry) return null;
    return <>
        <Labeled c={c} label={w.angle}>
            <NumInput c={c} width={55} value={form.aoi ?? 0} onChange={v => set({ aoi: v! })} />
            <FieldLabel c={c}>{w.units.deg}</FieldLabel>
        </Labeled>
        {!meta?.noPol && <ChoiceGroup c={c} label={w.polarization} activeId={form.pol ?? 'avg'}
            onSelect={pol => set({ pol })} items={[{ id: 'avg', label: w.polAvg }, { id: 's', label: 's' }, { id: 'p', label: 'p' }]} />}
    </>;
}

type FormProps = Props & { onAdd: (monitor: Monitor) => void; onCancel: () => void; initial?: Monitor; mode: 'add' | 'edit' };

export function AddForm({ c, t, onAdd, onCancel, initial, mode }: FormProps) {
    const [form, setForm] = useState<Form>(() => ({
        qty: 'R', type: 'avg', lambda: 550, lambdaStart: 400, lambdaEnd: 800, aoi: 0, pol: 'avg', ...initial,
    }));
    const set = (patch: Partial<Form>) => setForm(prev => ({ ...prev, ...patch }));
    const w = monitorStringsOf(t);
    const props = { c, w, form, set };
    const meta = DIRECT_MONITOR_META[form.type];
    const derived = !!DERIVED_MONITOR_META[form.type];
    const integral = form.type === 'integral';
    const needsPreset = integral && !form.presetKey;
    return <div style={{ ...cluster, display: 'flex', flexWrap: 'wrap', gap: 8, padding: '5px 10px',
        borderTop: `1px solid ${c.border}`, backgroundColor: c.panel, userSelect: 'text' }}>
        <MonitorType {...props} />
        {(derived || ['point', 'avg', 'min', 'max', 'integral'].includes(form.type)) &&
            <ChoiceGroup c={c} label={w.quantity} activeId={form.qty ?? 'R'} onSelect={qty => set({ qty })}
                items={['T', 'R', 'A'].map(id => ({
                    id, label: id, disabled: integral, title: integral ? w.integralQuantityTip : undefined,
                }))} />}
        <MonitorRange {...props} />
        {meta?.level && <Labeled c={c} label={w.level}>
            <NumInput c={c} value={form.target ?? 0} onChange={v => set({ target: v! })} />
            <FieldLabel c={c}>{w.units[meta.unit as keyof typeof w.units]}</FieldLabel>
        </Labeled>}
        {derived && <Crossing {...props} />}
        <Geometry {...props} />
        <div style={cluster}>
            <ActionButton c={c} disabled={needsPreset} title={needsPreset ? w.needPreset : undefined}
                label={mode === 'edit' ? w.save : w.add}
                onClick={() => onAdd({ ...form, id: initial?.id ?? genId() })} />
            <ActionButton c={c} label={w.cancel} onClick={onCancel} />
        </div>
    </div>;
}
