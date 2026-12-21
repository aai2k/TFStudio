import { useDesign } from '../state/DesignContext.js';
import { useLiveDesign } from '../state/useLiveDesign.js';
import { designMaterialLookup } from '../utils/materials/designMaterials.js';
import { useUnresolvedMaterials } from '../utils/materials/useUnresolvedMaterials.js';
import { makeConeSpec, coneIsActive } from '../utils/physics/optimizer/coneAngle/spec.js';
import {
    DIRECT_MONITOR_META, FACT_MONITOR_META, DERIVED_MONITOR_META,
    computeMonitor,
} from '../utils/physics/statusMonitorEvaluation.js';
import { tablerIcon } from './ui/tablerIcons.js';
import { useAnalysisEvaluation } from './windows/analysis/useAnalysisEvaluation.js';
import type { SavedDesign } from '../utils/io/newDesign.js';
import type { Palette } from '../constants/colorPalettes.js';
import type en from '../constants/locales/en.js';
import { AddForm, monitorStringsOf, type Form, type Monitor, type Strings } from './MonitorForm.js';
import { activeFill, rowButtonStyle } from './windows/analysis/chrome/controls.js';
export { AddForm, monitorTypePatch } from './MonitorForm.js';
declare const React: typeof import('react');
type Props = { c: Palette; t: typeof en };

const { createElement: h, useState, useEffect, useMemo } = React;

const MONITORS_KEY = 'tfstudio-monitors-v1';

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

function featureLabel(m: Form, strings: Strings) {
    const qty = `${m.qty || 'T'}${m.pol === 'avg' ? '' : m.pol || ''}`;
    const level = Number(((m.level ?? 0.5) * 100).toPrecision(12));
    const feature = m.direction === 'min' ? strings.notch : strings.peak;
    return `${qty} ${feature} @${level}${strings.units.percent} ${m.lambdaStart}–${m.lambdaEnd} ${strings.units.nm}`;
}

function monitorLabel(m: Form, strings: Strings = {} as Strings) {
    const localized = (key: string) => strings.types?.[key as keyof typeof strings.types];
    const aoiStr = m.aoi ? ` @${m.aoi}${strings.units.deg}` : '';
    if (m.type === 'fact') return localized(`fact:${m.fact}`);
    const direct = DIRECT_MONITOR_META[m.type];
    if (direct) {
        const baseLabel = localized(m.type);
        if (direct.mode === 'fact') return baseLabel;
        if (direct.mode === 'layers') return `${baseLabel} L${m.layerStart ?? 1}–${m.layerEnd ?? strings.rangeEnd}`;
        const polStr = direct.noPol || m.pol === 'avg' ? '' : ` ${m.pol}`;
        if (direct.mode === 'point') return `${baseLabel}${polStr} @${m.lambda} ${strings.units.nm}${aoiStr}`;
        const target = direct.level ? ` ${strings.about} ${m.target ?? 0}${unitSuffix(direct.unit, strings)}` : '';
        return `${baseLabel}${polStr}${target} ${m.lambdaStart}–${m.lambdaEnd} ${strings.units.nm}${aoiStr}`;
    }
    if (DERIVED_MONITOR_META[m.type]) return `${localized(m.type)} ${featureLabel(m, strings)}${aoiStr}`;
    const polStr = m.pol === 'avg' ? '' : m.pol;
    const qty = m.qty! + polStr!;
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
    const [readings, setReadings] = useState<{
        designId: string; evalMode: typeof evalMode; monitors: Monitor[]; values: (number | null)[];
    } | null>(null);
    const coneActive = missingMaterialIds.length === 0
        && coneIsActive(makeConeSpec(design?.cone || {}));
    const evaluable = hasActiveDesign && missingMaterialIds.length === 0 && monitors.length > 0;
    const monitorPayload = useMemo(() => ({ design, monitors }), [design, monitors]);
    const evaluation = useAnalysisEvaluation<(number | null)[], typeof monitorPayload>(evaluable, 'statusMonitors', monitorPayload);

    useEffect(() => {
        if (!evaluable) setReadings(null);
        // A previous answer can still be visible while the new order is computing.
        else if (evaluation.payload !== monitorPayload) return;
        else if (Array.isArray(evaluation.data)) setReadings({ designId: design.id, evalMode, monitors, values: evaluation.data });
        // Without a worker the monitors are worked out here.
        else if (evaluation.error) {
            const values = monitorValues({ monitors, design, hasActiveDesign, missingMaterialIds, coneActive });
            setReadings({ designId: design.id, evalMode, monitors, values });
        }
    }, [evaluable, evaluation.data, evaluation.error, evaluation.payload, monitorPayload, monitors, design, evalMode,
        missingMaterialKey, coneActive, hasActiveDesign]);

    const valueOf = (monitor: Monitor) => {
        if (!evaluable || !readings || readings.designId !== design.id || readings.evalMode !== evalMode) return null;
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

type ChipProps = {
    c: Palette; strings: Strings; monitor: Monitor; display: string; scope: 'front' | 'back' | null;
    editing: boolean; edit: () => void; remove: () => void; reorder: (source: string, target: string) => void;
};

const DRAG_TYPE = 'application/x-tfstudio-monitor';

function MonitorChip({ c, strings, monitor, display, scope, editing, edit, remove, reorder }: ChipProps) {
    const [over, setOver] = useState(false);
    const action = (title: string, icon: 'pencil' | 'x', onClick: () => void) => h('button', {
        title, 'aria-label': title, type: 'button', onClick,
        style: {
            display: 'grid', placeItems: 'center', height: 22, width: 21, cursor: 'pointer',
            backgroundColor: 'transparent', border: 0, color: c.textDim,
        },
    }, tablerIcon(icon, 14));

    return h('div', {
        onDragOver: event => {
            if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: event => {
            const source = event.dataTransfer.getData(DRAG_TYPE);
            if (!source) return;
            event.preventDefault();
            setOver(false);
            reorder(source, monitor.id);
        },
        style: {
            display: 'inline-flex', alignItems: 'center', flexShrink: 0, whiteSpace: 'nowrap',
            borderRadius: 6, height: 26, padding: '0 2px', fontSize: 11,
            backgroundColor: editing || over ? activeFill(c) : c.bg,
            border: `1px solid ${over ? c.accent : c.border}`, fontVariantNumeric: 'tabular-nums',
        },
    },
        h('span', {
            draggable: true, title: strings.dragTip, 'aria-label': strings.dragTip,
            style: { display: 'grid', placeItems: 'center', cursor: 'grab', userSelect: 'none', color: c.textDim, width: 18, height: '100%' },
            onDragStart: event => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData(DRAG_TYPE, monitor.id);
            },
            onDragEnd: () => setOver(false),
        }, h('svg', { width: 10, height: 16, viewBox: '0 0 10 16', fill: 'currentColor', 'aria-hidden': true },
            [3, 8, 13].flatMap(y => [3, 7].map(x => h('circle', { key: y * 10 + x, cx: x, cy: y, r: 1.15 }))))),
        scope && h('span', {
            title: strings.scopeSideTip(scope === 'front' ? strings.evalFront : strings.evalBack),
            style: { fontSize: 10, fontWeight: 600, color: c.text, marginRight: 5 },
        }, scope === 'front' ? strings.scopeFront : strings.scopeBack),
        h('span', { style: { color: c.textDim, cursor: 'text', userSelect: 'text', marginRight: 4 } },
            monitorLabel(monitor, strings) + ' = ',
            h('strong', { style: { color: c.text, fontWeight: 600 } }, display)),
        action(strings.editTip, 'pencil', edit),
        action(strings.remove, 'x', remove),
    );
}

export function SpectralMonitor({ c, t }: Props) {
    const monitorStrings = monitorStringsOf(t);
    const [monitors, setMonitors] = useState(loadMonitors);
    const { design, evalMode, hasActiveDesign, missingMaterialIds, valueOf, computing, failed } = useMonitorReadings(monitors);
    const [adding, setAdding]     = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);  // id of monitor being edited, or null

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

    // Only the grip starts a drag. The label and reading stay selectable.
    const reorderMonitors = (sourceId: string, targetId: string) => {
        if (sourceId === targetId) return;
        setMonitors(prev => {
            const src = prev.findIndex(x => x.id === sourceId);
            const tgt = prev.findIndex(x => x.id === targetId);
            if (src < 0 || tgt < 0) return prev;
            const next = [...prev];
            const [item] = next.splice(src, 1);
            next.splice(tgt, 0, item!);
            return next;
        });
    };

    return h('div', {
        style: {
            userSelect: 'text', color: c.text,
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
                    fontSize: 11, color: c.text, flexShrink: 0, fontWeight: 500,
                    padding: '2px 6px', borderRadius: 4, backgroundColor: activeFill(c)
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
            monitors.map(m => h(MonitorChip, {
                key: m.id, c, monitor: m, strings: monitorStrings,
                display: formatMonitorValue(m, valueOf(m), monitorStrings),
                scope: monitorScopeBadge(m, design, hasActiveDesign),
                editing: editingId === m.id, reorder: reorderMonitors,
                edit: () => {
                    setAdding(false);
                    setEditingId(prev => prev === m.id ? null : m.id);
                },
                remove: () => {
                    removeMonitor(m.id);
                    if (editingId === m.id) setEditingId(null);
                },
            })),
            monitors.length === 0 && !adding && h('span', { style: { fontSize: 11, color: c.textDim, fontStyle: 'italic' } }, monitorStrings.empty),
            h('button', {
                onClick: () => {
                    setEditingId(null); setAdding(p => !p);
                },
                title: adding ? monitorStrings.cancel : monitorStrings.addMonitor,
                style: { ...rowButtonStyle(c, { active: adding }), padding: '0 5px', flexShrink: 0 },
            }, tablerIcon(adding ? 'x' : 'plus', 15))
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
                key: m.id, mode: 'edit', initial: m,
                onAdd: updateMonitor,
                onCancel: () => setEditingId(null),
            }) : null;
        })()
    );
}
