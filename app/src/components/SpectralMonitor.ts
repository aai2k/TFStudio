import { useDesign } from '../state/DesignContext.js';
import { useLiveDesign } from '../state/useLiveDesign.js';
import { designMaterialLookup } from '../utils/materials/designMaterials.js';
import { useUnresolvedMaterials } from '../utils/materials/useUnresolvedMaterials.js';
import { DEFAULT_CONSTRAINT_LAST_LAYER } from '../utils/physics/optimizer/operandModel.js';
import { makeConeSpec, coneIsActive } from '../utils/physics/optimizer/coneAngle/spec.js';
import {
    DIRECT_MONITOR_META, FACT_MONITOR_META, DERIVED_MONITOR_META,
    computeMonitor,
} from '../utils/physics/statusMonitorEvaluation.js';
import { useIntegralPresets } from '../utils/physics/integralValues/presets.js';
import { DebouncedInput } from './ui/DebouncedInput.js';
import { parseNumberStrict } from '../utils/misc/numberParsing.ts';
import { tablerIcon } from './ui/tablerIcons.js';
import { useAnalysisEvaluation } from './windows/analysis/useAnalysisEvaluation.js';
import type { SavedDesign } from '../utils/io/newDesign.js';
import type { Palette } from '../constants/colorPalettes.js';
import type en from '../constants/locales/en.js';
import type { CSSProperties } from 'react';
declare const React: typeof import('react');
type Form = { type: string; qty?: string; fact?: string; lambda?: number; lambdaStart?: number; lambdaEnd?: number; aoi?: number; pol?: string; layerStart?: number; layerEnd?: number; target?: number; level?: number; direction?: string; presetKey?: string; presetLabel?: string; source?: object; detector?: object };
type Monitor = Form & { id: string };
type Strings = typeof en.statusMonitors & { units: typeof en.units & typeof en.statusMonitors.units };
type Props = { c: Palette; t: typeof en };

const { createElement: h, useState, useEffect, useMemo, Fragment } = React;

const MONITORS_KEY = 'tfstudio-monitors-v1';

const MONITOR_TYPE_GROUPS: [string, string[]][] = [
    ['spectral', ['point', 'avg', 'min', 'max', 'integral', 'fwhm', 'edgeLeft', 'edgeRight']],
    ['phase', ['PR', 'PT', 'GD', 'GDT', 'GDD', 'GDDT', 'TOD', 'TODT',
        'GDFLAT', 'GDTFLAT', 'GDDFLAT', 'GDDTFLAT', 'TODFLAT', 'TODTFLAT']],
    ['field', ['EFMX', 'PSI', 'DEL']],
    ['featureWavelength', ['MXWT', 'MXWR', 'MXWA', 'MNWT', 'MNWR', 'MNWA']],
    ['designFacts', ['TT', 'STR', 'MNT', 'MXT', ...Object.keys(FACT_MONITOR_META).map(key => `fact:${key}`)]],
];

function loadMonitors(): Monitor[] {
    try {
        const raw = localStorage.getItem(MONITORS_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch { return []; }
}

function saveMonitors(m: Monitor[]) {
    try { localStorage.setItem(MONITORS_KEY, JSON.stringify(m)); } catch {}
}

function monitorMeta(m: Form) {
    if (m.type === 'fact') return FACT_MONITOR_META[m.fact!] || { unit: 'none', decimals: 3 };
    return DIRECT_MONITOR_META[m.type] || DERIVED_MONITOR_META[m.type]
        || { unit: 'percent', decimals: 3 };
}

// The monitor's strings with every unit it writes: the shared symbols (nm, fs,
// N/m) and its own (%, °).
function monitorStringsOf(t: typeof en): Strings {
    const own = t?.statusMonitors || {};
    return { ...own, units: { ...t?.units, ...own.units } };
}

function unitSuffix(unitCode: string, strings: Strings) {
    const unit = strings.units[unitCode as keyof typeof strings.units];
    if (!unit) return '';
    return `${unitCode === 'percent' || unitCode === 'deg' ? '' : ' '}${unit}`;
}

function formatMonitorValue(m: Form, value: number | null | undefined, strings: Strings) {
    if (value == null) return '–';
    const meta = monitorMeta(m);
    return `${value.toFixed(meta.decimals)}${unitSuffix(meta.unit, strings)}`;
}

function monitorScopeBadge(m: Form, design: SavedDesign, hasActiveDesign: boolean) {
    const meta = DIRECT_MONITOR_META[m.type];
    if (meta?.frontOnly) return 'front';
    // A phase is read on the side the design is evaluated from; with no design
    // open there is no side to name.
    if (!meta?.phase || !hasActiveDesign) return null;
    return design.surfaceMode === 'back_only' ? 'back' : 'front';
}

function monitorLabel(m: Form, strings: Strings = {} as Strings) {
    const localized = (key: string) => strings.types?.[key as keyof typeof strings.types];
    if (m.type === 'fact') return localized(`fact:${m.fact}`);
    const direct = DIRECT_MONITOR_META[m.type];
    if (direct) {
        const baseLabel = localized(m.type);
        if (direct.mode === 'fact') return baseLabel;
        if (direct.mode === 'layers') return `${baseLabel} L${m.layerStart ?? 1}–${m.layerEnd ?? strings.rangeEnd}`;
        const polStr = direct.noPol || m.pol === 'avg' ? '' : ` ${m.pol}`;
        const aoiStr = m.aoi ? ` @${m.aoi}${strings.units.deg}` : '';
        if (direct.mode === 'point') return `${baseLabel}${polStr} @${m.lambda} ${strings.units.nm}${aoiStr}`;
        const target = direct.level ? ` ${strings.about} ${m.target ?? 0}${unitSuffix(direct.unit, strings)}` : '';
        return `${baseLabel}${polStr}${target} ${m.lambdaStart}–${m.lambdaEnd} ${strings.units.nm}${aoiStr}`;
    }
    if (DERIVED_MONITOR_META[m.type]) {
        const qty = `${m.qty || 'T'}${m.pol === 'avg' ? '' : m.pol}`;
        const level = Math.round((m.level ?? 0.5) * 100);
        return `${localized(m.type)} ${qty} @${level}${strings.units.percent} ${m.lambdaStart}–${m.lambdaEnd} ${strings.units.nm}`;
    }
    const polStr = m.pol === 'avg' ? '' : m.pol;
    const qty = m.qty! + polStr!;
    // AOI suffix only at oblique incidence (normal incidence stays uncluttered).
    const aoiStr = m.aoi ? ` @${m.aoi}${strings.units.deg}` : '';
    if (m.type === 'point') return `${qty} @${m.lambda} ${strings.units.nm}${aoiStr}`;
    if (m.type === 'integral') {
        // Preset name (Tvis, Rsol, custom_…) is the canonical identity; the
        // band is implicit in the preset. Pol suffix only when not 'avg'.
        const lbl = m.presetLabel || m.presetKey || `${qty}·w(λ)`;
        return (polStr ? `${lbl}${polStr}` : lbl) + aoiStr;
    }
    if (m.type === 'min') return `${qty}${strings.minSuffix} ${m.lambdaStart}–${m.lambdaEnd} ${strings.units.nm}${aoiStr}`;
    if (m.type === 'max') return `${qty}${strings.maxSuffix} ${m.lambdaStart}–${m.lambdaEnd} ${strings.units.nm}${aoiStr}`;
    // U+27E8/27E9 = ⟨ ⟩ mathematical angle brackets
    return `⟨${qty}⟩ ${m.lambdaStart}–${m.lambdaEnd} ${strings.units.nm}${aoiStr}`;
}

/**
 * What each monitor reads on the design: nothing while no design is open, the
 * design then being a placeholder nobody opened, nothing while a material it
 * uses is unresolved, and nothing here while the cone response is computed in
 * the worker.
 */
export function monitorValues({ monitors, design, hasActiveDesign, missingMaterialIds, coneActive }: { monitors: Monitor[]; design: SavedDesign; hasActiveDesign: boolean; missingMaterialIds: string[]; coneActive: boolean }) {
    if (!hasActiveDesign || missingMaterialIds.length > 0 || coneActive) return monitors.map(() => null);
    const resolveMaterial = designMaterialLookup(design);
    return monitors.map(m => (computeMonitor as unknown as (monitor: Monitor, design: SavedDesign, resolve: typeof resolveMaterial) => null)(m, design, resolveMaterial));
}

function genId() { return Math.random().toString(36).slice(2, 9); }

// The fields picking a type in the form sets. An MNT or MXT monitor covers
// layers 1 to DEFAULT_CONSTRAINT_LAST_LAYER, as a merit row does, so it keeps
// covering the layers synthesis adds.
export function monitorTypePatch(form: Form, value: string) {
    if (value.startsWith('fact:')) return { type: 'fact', fact: value.slice(5) };
    if (value === 'MNT' || value === 'MXT') return {
        type: value, layerStart: form.layerStart ?? 1,
        layerEnd: form.layerEnd ?? DEFAULT_CONSTRAINT_LAST_LAYER,
    };
    return { type: value };
}

// ── Add / Edit monitor form ──────────────────────────────────────────────────

export function AddForm({ c, t, onAdd, onCancel, initial, mode }: Props & { onAdd: (monitor: Monitor) => void; onCancel: () => void; initial?: Monitor; mode: 'add' | 'edit' }) {
    // `initial` (optional) seeds the form when editing an existing monitor.
    // `mode` ∈ 'add' | 'edit' — controls the submit-button label and which
    // ID the resulting object carries (preserved when editing).
    const [form, setForm] = useState<Form>(() => initial || {
        qty: 'R', type: 'avg', lambda: 550, lambdaStart: 400, lambdaEnd: 800, aoi: 0, pol: 'avg'
    });
    const integralPresets = useIntegralPresets();
    const directMeta = DIRECT_MONITOR_META[form.type];
    const isFact = form.type === 'fact';
    const isDerived = !!DERIVED_MONITOR_META[form.type];
    const isLayerRange = directMeta?.mode === 'layers';
    const usesQuantity = ['point', 'avg', 'min', 'max', 'integral'].includes(form.type) || isDerived;
    const pointWavelength = form.type === 'point' || directMeta?.mode === 'point';
    const bandWavelength = ['avg', 'min', 'max'].includes(form.type) || isDerived || directMeta?.mode === 'band';
    const usesGeometry = !isFact && !directMeta?.noGeometry;
    const selectedType = isFact ? `fact:${form.fact || 'layerCount'}` : form.type;
    const monitorStrings = monitorStringsOf(t);

    const setF = (patch: Partial<Form>) => setForm(prev => ({ ...prev, ...patch }));
    const chooseType = (value: string) => setF(monitorTypePatch(form, value));

    // Picking an integral preset atomically fixes qty (= preset.char), band,
    // source/detector — same patch shape the MFE *IW picker writes.
    const applyPreset = (key: string) => {
        const p = integralPresets.find(pp => pp.key === key);
        if (!p) { setF({ presetKey: '', presetLabel: '' }); return; }
        setF({
            qty:         p.char,
            presetKey:   p.key,
            presetLabel: p.label,
            source:      { ...p.sourceSpec },
            detector:    { ...p.detectorSpec },
            lambdaStart: p.band![0],
            lambdaEnd:   p.band![1],
        });
    };

    const btnStyle = (active: boolean): CSSProperties => ({
        padding: '1px 7px', fontSize: 11, cursor: 'pointer', outline: 'none',
        border: `1px solid ${active ? c.accent : c.border}`, borderRadius: 3,
        backgroundColor: active ? c.accent + '33' : 'transparent',
        color: active ? c.accent : c.text,
        fontFamily: 'system-ui, -apple-system, sans-serif'
    });

    const miniInput = (val: number | undefined, onChange: (value: number) => void, width = 52) => h(DebouncedInput, {
        value: val!, inputMode: 'decimal',
        onChange: raw => { const value = parseNumberStrict(raw); if (Number.isFinite(value)) onChange(value); },
        style: {
            width, height: 20, backgroundColor: c.panel, color: c.text,
            border: `1px solid ${c.border}`, borderRadius: 3, fontSize: 11,
            padding: '0 4px', outline: 'none', textAlign: 'right',
            fontFamily: 'system-ui, -apple-system, sans-serif'
        }
    });

    const dim = { fontSize: 11, color: c.textDim, flexShrink: 0 };

    return h('div', {
        style: {
            display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
            padding: '4px 8px', borderTop: `1px solid ${c.border}`,
            backgroundColor: c.panel
        }
    },
        // Type
        h('span', { style: dim }, monitorStrings.type),
        h('select', {
            value: selectedType, onChange: event => chooseType((event.target as HTMLSelectElement).value),
            style: {
                height: 22, maxWidth: 205, backgroundColor: c.panel, color: c.text,
                border: `1px solid ${c.border}`, borderRadius: 3, fontSize: 11,
                padding: '0 4px', outline: 'none',
                fontFamily: 'system-ui, -apple-system, sans-serif',
            },
        }, MONITOR_TYPE_GROUPS.map(([group, options]) => h('optgroup', {
            key: group, label: monitorStrings.groups[group as keyof typeof monitorStrings.groups],
        }, options.map(value => h('option', { key: value, value },
            monitorStrings.types[value as keyof typeof monitorStrings.types]))))),
        usesQuantity && h(Fragment, null,
            h('div', { style: { width: 1, height: 16, background: c.border } }),
            h('span', { style: dim }, monitorStrings.quantity),
            h('div', { style: { display: 'flex', gap: 2 } },
                ['T', 'R', 'A'].map(q => h('button', {
                    key: q,
                    onClick: () => form.type === 'integral' ? null : setF({ qty: q }),
                    disabled: form.type === 'integral',
                    title: (form.type === 'integral' ? monitorStrings.integralQuantityTip : null) as string | undefined,
                    style: { ...btnStyle(form.qty === q), opacity: form.type === 'integral' ? 0.55 : 1 },
                }, q))
            )
        ),
        !isFact && h('div', { style: { width: 1, height: 16, background: c.border } }),
        // Wavelength inputs / integral preset picker
        pointWavelength
            ? h(Fragment, null,
                h('span', { style: dim }, 'λ:'),
                miniInput(form.lambda, v => setF({ lambda: v })),
                h('span', { style: dim }, monitorStrings.units.nm)
              )
            : form.type === 'integral'
            ? h(Fragment, null,
                h('span', { style: dim }, monitorStrings.preset),
                h('select', {
                    value: (form.presetKey && integralPresets.some(p => p.key === form.presetKey)) ? form.presetKey : '',
                    onChange: e => applyPreset((e.target as HTMLSelectElement).value),
                    title: form.presetLabel || monitorStrings.pickPresetTip,
                    style: {
                        height: 20, backgroundColor: c.panel, color: c.text,
                        border: `1px solid ${c.border}`, borderRadius: 3, fontSize: 11,
                        padding: '0 4px', outline: 'none',
                        fontFamily: 'system-ui, -apple-system, sans-serif'
                    }
                },
                    !form.presetKey && h('option', { key: '_none', value: '', style: { color: c.textDim } }, monitorStrings.pickPreset),
                    integralPresets.map(p => h('option', { key: p.key, value: p.key, title: p.label }, p.label))
                ),
                form.presetKey && h('span', { style: { ...dim, fontVariantNumeric: 'tabular-nums' } },
                    `${form.lambdaStart}–${form.lambdaEnd} ${monitorStrings.units.nm}`)
              )
            : bandWavelength ? h(Fragment, null,
                miniInput(form.lambdaStart, v => setF({ lambdaStart: v })),
                h('span', { style: dim }, '–'),
                miniInput(form.lambdaEnd, v => setF({ lambdaEnd: v })),
                h('span', { style: dim }, monitorStrings.units.nm)
              ) : isLayerRange ? h(Fragment, null,
                h('span', { style: dim }, monitorStrings.layerRange),
                miniInput(form.layerStart ?? 1, v => setF({ layerStart: Math.max(1, Math.round(v)) }), 42),
                h('span', { style: dim }, '–'),
                miniInput(form.layerEnd ?? DEFAULT_CONSTRAINT_LAST_LAYER, v => setF({ layerEnd: Math.max(1, Math.round(v)) }), 58)
              ) : null,
        directMeta?.level && h(Fragment, null,
            h('span', { style: dim }, monitorStrings.level),
            miniInput(form.target ?? 0, v => setF({ target: v }), 60),
            h('span', { style: dim }, monitorStrings.units[directMeta.unit as keyof typeof monitorStrings.units]),
        ),
        isDerived && h(Fragment, null,
            h('span', { style: dim }, monitorStrings.crossing),
            miniInput((form.level ?? 0.5) * 100, v => setF({ level: Math.max(0.1, Math.min(99.9, v)) / 100 }), 45),
            h('span', { style: dim }, monitorStrings.units.percent),
            h('select', {
                value: form.direction || 'max', onChange: event => setF({ direction: (event.target as HTMLSelectElement).value }),
                style: {
                    height: 20, padding: '0 4px', outline: 'none',
                    backgroundColor: c.panel, color: c.text,
                    border: `1px solid ${c.border}`, borderRadius: 3,
                    fontSize: 11, fontFamily: 'system-ui, -apple-system, sans-serif',
                },
            }, h('option', { value: 'max' }, monitorStrings.peak), h('option', { value: 'min' }, monitorStrings.notch)),
        ),
        usesGeometry && h('div', { style: { width: 1, height: 16, background: c.border } }),
        // AOI — applies to every monitor type (oblique incidence).
        usesGeometry && h(Fragment, null,
            h('span', { style: dim }, monitorStrings.angle),
            miniInput(form.aoi ?? 0, v => setF({ aoi: v }), 40),
            h('span', { style: dim }, monitorStrings.units.deg),
            !directMeta?.noPol && h('div', { style: { width: 1, height: 16, background: c.border } }),
        ),
        // Pol
        usesGeometry && !directMeta?.noPol && h(Fragment, null,
            h('span', { style: dim }, monitorStrings.polarization),
            h('div', { style: { display: 'flex', gap: 2 } },
                Object.entries({ avg: monitorStrings.polAvg, s: 's', p: 'p' }).map(([p, label]) =>
                    h('button', { key: p, onClick: () => setF({ pol: p }), style: btnStyle(form.pol === p) }, label))
            ),
        ),
        // Confirm / cancel
        h('button', {
            onClick: () => onAdd({
                ...(initial && mode === 'edit' ? { id: initial.id } : { id: genId() }),
                ...form,
            }),
            disabled: form.type === 'integral' && !form.presetKey,
            title: ((form.type === 'integral' && !form.presetKey) ? monitorStrings.needPreset : null) as string | undefined,
            style: {
                padding: '2px 10px', fontSize: 11,
                cursor: (form.type === 'integral' && !form.presetKey) ? 'default' : 'pointer',
                outline: 'none',
                border: `1px solid ${c.accent}`, borderRadius: 3,
                backgroundColor: c.accent + '33', color: c.accent,
                opacity: (form.type === 'integral' && !form.presetKey) ? 0.45 : 1,
                fontFamily: 'system-ui, -apple-system, sans-serif', marginLeft: 4
            }
        }, mode === 'edit' ? monitorStrings.save : monitorStrings.add),
        h('button', {
            onClick: onCancel,
            style: {
                padding: '2px 8px', fontSize: 11, cursor: 'pointer', outline: 'none',
                border: `1px solid ${c.border}`, borderRadius: 3,
                backgroundColor: 'transparent', color: c.textDim,
                fontFamily: 'system-ui, -apple-system, sans-serif'
            }
        }, monitorStrings.cancel)
    );
}

// ── Main component ────────────────────────────────────────────────────────────

// What the monitors read on the design on show. They are worked out on the
// analysis worker, since a band searched at the monitors' step can take longer
// than the interface can wait, and the values on show stay until the new ones
// arrive. Each value stays with the monitor it was worked out for, so a monitor
// removed, moved or edited meanwhile never shows another one's value; a new or
// edited monitor reads nothing until its own arrives. A run is followed four
// times a second, as the analysis windows follow it.
export function useMonitorReadings(monitors: Monitor[]) {
    const { evalMode, hasActiveDesign } = useDesign();
    const { design } = useLiveDesign();
    const missingMaterialIds = useUnresolvedMaterials(design);
    const missingMaterialKey = missingMaterialIds.join('\u0000');
    const [readings, setReadings] = useState<{ monitors: Monitor[]; values: (number | null)[] }>(() => ({ monitors, values: monitors.map(() => null) }));
    const coneActive = missingMaterialIds.length === 0
        && coneIsActive(makeConeSpec(design?.cone || {}));
    const evaluable = hasActiveDesign && missingMaterialIds.length === 0 && monitors.length > 0;
    const monitorPayload = useMemo(() => ({ design, monitors }), [design, monitors]);
    const evaluation = useAnalysisEvaluation<(number | null)[]>(evaluable, 'statusMonitors', monitorPayload);

    useEffect(() => {
        if (!evaluable) setReadings({ monitors, values: monitors.map(() => null) });
        else if (Array.isArray(evaluation.data)) setReadings({ monitors, values: evaluation.data });
        // Without a worker the monitors are worked out here.
        else if (evaluation.error) {
            const values = monitorValues({ monitors, design, hasActiveDesign, missingMaterialIds, coneActive });
            setReadings({ monitors, values });
        }
    }, [evaluable, evaluation.data, evaluation.error, monitors, design, evalMode,
        missingMaterialKey, coneActive, hasActiveDesign]);

    const valueOf = (monitor: Monitor) => {
        const at = readings.monitors.indexOf(monitor);
        return at < 0 ? null : readings.values[at];
    };
    return {
        design, evalMode, hasActiveDesign, missingMaterialIds, valueOf,
        // Only a cone design takes long enough to say so while it is worked out.
        computing: coneActive && evaluation.busy,
        failed: coneActive && Boolean(evaluation.error),
    };
}

export function SpectralMonitor({ c, t }: Props) {
    const monitorStrings = monitorStringsOf(t);
    const [monitors, setMonitors] = useState(loadMonitors);
    const { design, evalMode, hasActiveDesign, missingMaterialIds, valueOf, computing, failed } = useMonitorReadings(monitors);
    const [adding, setAdding]     = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);  // id of monitor being edited, or null
    const [dragOverId, setDragOverId] = useState<string | null>(null); // id under the pointer during drag (for drop-zone highlight)

    useEffect(() => { saveMonitors(monitors); }, [monitors]);

    const addMonitor = (m: Monitor) => {
        setMonitors(prev => [...prev, m]);
        setAdding(false);
    };
    const removeMonitor = (id: string) => setMonitors(prev => prev.filter(m => m.id !== id));
    const updateMonitor = (m: Monitor) => {
        setMonitors(prev => prev.map(x => x.id === m.id ? m : x));
        setEditingId(null);
    };

    // Drag-to-reorder via HTML5 DnD. The chip is `draggable`; on `dragstart`
    // we stash the source id in dataTransfer, and on `drop` we splice the
    // monitor array so the source lands before the target.
    const reorderMonitors = (sourceId: string, targetId: string) => {
        if (sourceId === targetId) return;
        setMonitors(prev => {
            const src = prev.findIndex(x => x.id === sourceId);
            const tgt = prev.findIndex(x => x.id === targetId);
            if (src < 0 || tgt < 0) return prev;
            const next = [...prev];
            const [item] = next.splice(src, 1);
            // If we removed before the target, the target index shifts down by one.
            const insertAt = src < tgt ? tgt - 1 : tgt;
            next.splice(insertAt, 0, item!);
            return next;
        });
    };

    const chipStyle: CSSProperties = {
        display: 'inline-flex', alignItems: 'center', gap: 4,
        padding: '1px 7px', borderRadius: 3,
        backgroundColor: c.bg, border: `1px solid ${c.border}`,
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontVariantNumeric: 'tabular-nums', flexShrink: 0
    };

    const addBtn: CSSProperties = {
        background: 'none', border: `1px solid ${adding ? c.accent : c.border}`,
        borderRadius: 3, cursor: 'pointer',
        color: adding ? c.accent : c.textDim,
        width: 18, height: 18,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 0, outline: 'none', flexShrink: 0
    };

    return h('div', {
        style: {
            borderTop: `1px solid ${c.border}`,
            backgroundColor: c.panel,
            flexShrink: 0,
            fontFamily: 'system-ui, -apple-system, sans-serif'
        }
    },
        // Chips row
        h('div', {
            style: {
                display: 'flex', alignItems: 'center', flexWrap: 'nowrap', gap: 6,
                padding: '3px 8px', minHeight: 26, overflowX: 'auto',
            }
        },
            h('span', { style: { fontSize: 10, color: c.textDim, flexShrink: 0, letterSpacing: '0.03em' } }, monitorStrings.title),
            // The side the open design is evaluated on; with none open, none.
            hasActiveDesign && h('span', {
                style: {
                    fontSize: 10, color: c.accent, flexShrink: 0,
                    padding: '0 5px', border: `1px solid ${c.accent}33`,
                    borderRadius: 3, backgroundColor: c.accent + '11'
                }
            }, evalMode === 'front' ? monitorStrings.evalFront
                : evalMode === 'back' ? monitorStrings.evalBack : monitorStrings.evalTotal),
            h('div', { style: { width: 1, height: 14, background: c.border } }),
            missingMaterialIds.length > 0 && h('span', {
                title: missingMaterialIds.join(', '),
                style: { color: c.error, fontSize: 11, fontWeight: 600 },
            }, `⚠ ${t.materialResolution.monitorsBlocked}`),
            computing && h('span', {
                className: 'tf-delayed-show',
                style: { color: c.textDim, fontSize: 10, fontStyle: 'italic', flexShrink: 0 },
            }, t.analysisEvaluation.computing),
            failed && h('span', {
                style: { color: c.error, fontSize: 10, flexShrink: 0 },
            }, t.analysisEvaluation.failed),
            monitors.map((m) => {
                const val = valueOf(m);
                const display = formatMonitorValue(m, val, monitorStrings);
                const scopeBadge = monitorScopeBadge(m, design, hasActiveDesign);
                const isDropTarget = dragOverId === m.id;
                return h('span', {
                    key: m.id,
                    draggable: true,
                    onDragStart: (e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', m.id); },
                    onDragOver:  (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dragOverId !== m.id) setDragOverId(m.id); },
                    onDragLeave: () => { if (dragOverId === m.id) setDragOverId(null); },
                    onDrop: (e) => {
                        e.preventDefault();
                        const sourceId = e.dataTransfer.getData('text/plain');
                        setDragOverId(null);
                        if (sourceId) reorderMonitors(sourceId, m.id);
                    },
                    onDragEnd: () => setDragOverId(null),
                    onClick: (e) => {
                        if ((e.target as Element).closest('button')) return;
                        setAdding(false);
                        setEditingId(prev => prev === m.id ? null : m.id);
                    },
                    title: monitorStrings.editTip,
                    style: {
                        ...chipStyle,
                        cursor: 'grab',
                        userSelect: 'none',
                        outline: isDropTarget ? `2px solid ${c.accent}` : 'none',
                        outlineOffset: isDropTarget ? 1 : 0,
                        backgroundColor: editingId === m.id ? (c.accent + '22') : chipStyle.backgroundColor,
                        borderColor:     editingId === m.id ? c.accent : c.border,
                    }
                },
                    scopeBadge && h('span', {
                        title: monitorStrings.scopeSideTip(scopeBadge === 'front'
                            ? monitorStrings.evalFront : monitorStrings.evalBack),
                        style: {
                            fontSize: 9, fontWeight: 700, letterSpacing: '0.04em',
                            padding: '0 4px', marginRight: 2,
                            color: '#7e57c2',
                            border: '1px solid #7e57c266',
                            backgroundColor: '#7e57c222',
                            borderRadius: 2,
                        }
                    }, scopeBadge === 'front' ? monitorStrings.scopeFront : monitorStrings.scopeBack),
                    h('span', { style: { fontSize: 11, color: c.textDim } }, monitorLabel(m, monitorStrings) + ' = '),
                    h('span', { style: { fontSize: 11, color: c.text, fontWeight: 600 } }, display),
                    h('button', {
                        onClick: (e) => {
                            e.stopPropagation();
                            removeMonitor(m.id);
                            if (editingId === m.id) setEditingId(null);
                        },
                        title: monitorStrings.remove,
                        style: {
                            display: 'flex', alignItems: 'center',
                            marginLeft: 3, background: 'none', border: 'none',
                            cursor: 'pointer', color: c.textDim,
                            padding: '0 1px', outline: 'none'
                        }
                    }, tablerIcon('x', 11))
                );
            }),
            monitors.length === 0 && !adding && h('span', { style: { fontSize: 11, color: c.textDim, fontStyle: 'italic' } }, monitorStrings.empty),
            h('button', {
                onClick: () => {
                    setEditingId(null); setAdding(p => !p);
                },
                title: adding ? monitorStrings.cancel : monitorStrings.addMonitor,
                style: addBtn,
            }, tablerIcon(adding ? 'x' : 'plus', 12))
        ),

        // Inline form — Add OR Edit (mutually exclusive)
        adding && h(AddForm, {
            c, t,
            mode: 'add', onAdd: addMonitor, onCancel: () => setAdding(false),
        }),
        editingId && (() => {
            const m = monitors.find(x => x.id === editingId);
            return m ? h(AddForm, {
                c, t,
                mode: 'edit', initial: m,
                onAdd: updateMonitor,
                onCancel: () => setEditingId(null),
            }) : null;
        })()
    );
}
