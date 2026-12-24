import type { Palette } from '../../../../constants/colorPalettes.js';
import { designMaterialLookup, designMaterialName } from '../../../../utils/materials/designMaterials.js';
import { buildCumulativeTimes } from '../../../../utils/monitoring/depositionTiming.js';
import { resolveEvalMode } from '../../../../utils/physics/evalMode.js';
import { TimelineScrubber } from '../../../ui/TimelineScrubber.js';
import { ActionButton, ChoiceGroup } from '../../analysis/chrome/controls.js';
import { DialogButton } from '../../analysis/chrome/dialogControls.js';
import { useAnalysisEvaluation } from '../../analysis/useAnalysisEvaluation.js';
import { MonitorPlot } from './MonitorPlot.js';
import { LayerTabs, SetupTable } from './controls.js';
import { depositedDesign, theoreticalLayer } from './model.js';
import type { LayerResult, Locale, ScaleSetting, SpectrumScale, Words } from './model.js';
import type { Completed, useSimulation } from './useSimulation.js';

declare const React: typeof import('react');
const { createElement: h, useEffect, useMemo, useState } = React;
type Props = ScaleSetting & { c: Palette; words: Words; t: Locale; run: ReturnType<typeof useSimulation>;
    start: () => void; lastPlayedRun: React.RefObject<number | null> };
const SCALES = ['auto', 'fixed'] as const;

export function Deposition({ c, words: w, t, run, start, lastPlayedRun, yScale, setYScale }: Props) {
    const controls = h('div', { className: 'monitor-sim-controls' },
            h(DialogButton, { c, primary: true, label: run.result ? w.restart : w.start, disabled: Boolean(run.progress), onClick: start }),
            run.progress && h(DialogButton, { c, label: t.bbmSim.stop, onClick: run.stop }),
            run.progress && h('progress', { value: run.progress.done, max: Math.max(run.progress.total, 1), 'aria-label': w.computing }),
            run.progress && h('span', { role: 'status' }, w.computing),
            run.error && h('p', { role: 'alert', style: { color: c.error } }, run.error));
    return h(Playback, { key: run.result?.id ?? 'idle', c, t, words: w, completed: run.result,
        controls, lastPlayedRun, yScale, setYScale });
}

function currentLayer(times: number[], elapsed: number) {
    const count = times.length - 1;
    for (let i = 0; i < count; i++) {
        const start = times[i]!;
        const end = times[i + 1]!;
        if (elapsed < end || i === count - 1) {
            const ratio = end > start ? Math.min(1, (elapsed - start) / (end - start)) : 1;
            return { index: count - i - 1, ratio };
        }
    }
    return { index: 0, ratio: 0 };
}

function Playback({ c, t, words: w, completed, controls, lastPlayedRun, yScale, setYScale }: ScaleSetting & {
    c: Palette; t: Locale; words: Words; completed: Completed | null; controls: React.ReactNode; lastPlayedRun: Props['lastPlayedRun'];
}) {
    const [playing, setPlaying] = useState(false);
    const [speed, setSpeed] = useState(10);
    const [elapsed, setElapsed] = useState(0);
    const layers = completed?.layers;
    // Playback starts at the substrate, the last layer in the stored results.
    const times = useMemo(() => buildCumulativeTimes((layers ?? []).map(layer => layer.durationSeconds).reverse()), [layers]);
    const count = times.length - 1;
    const total = times.at(-1)!;
    const runId = completed?.id;
    useEffect(() => {
        if (runId === undefined || lastPlayedRun.current === runId) return;
        lastPlayedRun.current = runId;
        setPlaying(total > 0);
    }, [runId, lastPlayedRun, total]);
    useEffect(() => {
        if (!playing) return;
        const started = performance.now();
        const timer = setInterval(() => {
            const next = elapsed + (performance.now() - started) / 1000 * speed;
            setElapsed(Math.min(next, total));
            if (next >= total) setPlaying(false);
        }, 180);
        return () => clearInterval(timer);
    // Elapsed is the playback origin. The timer advances it while playing.
    }, [playing, speed, total]);
    const seek = (t: number) => { setPlaying(false); setElapsed(t); };
    const { index, ratio } = currentLayer(times, elapsed);
    const layer = layers?.[index];
    const values = layer ? [layer.estimatedNm, ratio * layer.actualNm, layer.targetNm] : [0, 0, 0];
    return h('div', { className: 'monitor-sim-split monitor-sim-optical' },
        h('div', { className: 'monitor-sim-fields' }, controls,
            h('small', { style: { color: c.textDim } }, w.eatLegend),
            h('div', { style: { height: 155 } }, h(MonitorPlot, { c, axis: [0, 1, 2], categories: [w.barE, w.barA, w.barT],
                curves: [{ name: '', values }], bars: true, barColors: ['#e5484d', '#19b3c4', '#2da44e'],
                xLabel: '', yLabel: t.units.nm, showLegend: false, fill: true, zero: true })),
            h('strong', null, w.yAxisScale),
            SCALES.map(choice => h('label', { key: choice, className: 'monitor-sim-inline' },
                h('input', { type: 'radio', name: 'monitor-playback-scale', checked: yScale === choice, onChange: () => setYScale(choice) }),
                w[choice]))),
        h('div', { className: 'monitor-sim-preview' },
            completed ? h(SpectrumPlot, { c, words: w, t, completed, elapsed, index, yScale })
                : h('div', { style: { flex: 1, display: 'grid', placeItems: 'center', color: c.textDim, fontStyle: 'italic' } }, w.pressStart),
            completed && h(LayerTabs, { count, index, label: w.layerWord,
                onSelect: chosen => seek(times[count - 1 - chosen]!) }),
            completed && h('div', { className: 'monitor-sim-timeline' },
            h(ActionButton, { c, label: playing ? w.pause : w.play, disabled: total <= 0,
                onClick: () => { if (!playing && elapsed >= total) setElapsed(0); setPlaying(!playing); } }),
            h(ActionButton, { c, label: w.reset, onClick: () => { setPlaying(false); setElapsed(0); } }),
            h('select', { value: speed, title: t.bbmSim.timeMult,
                onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setSpeed(Number(event.target.value)) },
                [1, 2, 5, 10, 50, 100].map(value => h('option', { key: value, value }, `${value}×`))),
            h(TimelineScrubber, { c, times, value: elapsed, step: 'any', disabled: total <= 0, label: w.timeAxis, onChange: seek }),
            h('span', null, w.layerOf(count - index, count)),
            h('span', null, `${elapsed.toFixed(1)} / ${total.toFixed(1)} s`))));
}

type Series = { lambda: number[]; series: Record<string, number[]>[] };
function SpectrumPlot({ c, t, words: w, completed, elapsed, index, yScale }: {
    c: Palette; t: Locale; words: Words; completed: Completed; elapsed?: number; index?: number; yScale: SpectrumScale;
}) {
    const { source, settings, layers } = completed;
    const mode = resolveEvalMode(source);
    const request = useMemo(() => {
        const { lambdaStart, lambdaEnd, theta } = settings.mon;
        const references = index === undefined ? [source] : [0.8, 0.9, 1].map(fraction => theoreticalLayer(source, index, fraction));
        const designs = [...references, depositedDesign(source, layers, elapsed)].map(design => ({ ...design, cone: undefined }));
        const lambdaStep = index === undefined ? Math.max(0.5, (lambdaEnd - lambdaStart) / 300)
            : Math.max(0.8, (lambdaEnd - lambdaStart) / 160);
        return { designs, evalModes: designs.map(() => mode), params: { lambdaStart, lambdaEnd, lambdaStep, thetas: [theta] } };
    }, [source, layers, elapsed, settings, mode, index]);
    const { data, error } = useAnalysisEvaluation<Series[]>(true, 'opticalSpectra', request);
    if (!data) return h('p', { role: 'status', className: error ? undefined : 'tf-delayed-show' }, error || w.computing);
    const channel = settings.mon.char + (settings.mon.polarization === 'avg' ? '' : settings.mon.polarization);
    const names = index === undefined ? [w.seriesTheory, w.seriesManufactured] : ['80 %', '90 %', w.seriesTheory, w.seriesManufactured];
    const colors = index === undefined ? ['#2da44e', '#e5484d'] : ['#d9a400', '#1f6feb', '#2da44e', '#e5484d'];
    const curves = data.flatMap((item, i) => item?.series?.[0]?.[channel]
        ? [{ name: names[i]!, color: colors[i], values: item.series[0][channel]!.map(y => y * 100) }] : []);
    return h(MonitorPlot, { c, axis: data[0]?.lambda ?? [], curves,
        xLabel: t.bbmSim.wavelengthAxis, yLabel: `${channel}, %`, fill: true,
        showLegend: index === undefined, percentScale: yScale });
}

const TABS = ['spectralPerf', 'relErrors', 'absErrors', 'thicknesses', 'refIndices'] as const;
type Tab = typeof TABS[number];
export function Results({ c, words: w, t, result, yScale, setYScale }: ScaleSetting & { c: Palette; words: Words; t: Locale; result: Completed | null }) {
    const [tab, setTab] = useState<Tab>('spectralPerf');
    if (!result) return h('p', null, w.runFirst);
    return h('div', { className: 'monitor-sim-results' },
        h('div', { className: 'monitor-sim-result-controls' },
            h(ChoiceGroup, { c, ariaLabel: w.p6Title, activeId: tab,
                items: TABS.map(id => ({ id, label: w[id] })), onSelect: id => setTab(id as Tab) }),
            tab === 'spectralPerf' && h(ChoiceGroup, { c, label: w.yAxisScale, activeId: yScale,
                items: SCALES.map(id => ({ id, label: w[id] })), onSelect: id => setYScale(id as SpectrumScale) })),
        tab === 'spectralPerf' ? h(SpectrumPlot, { c, t, words: w, completed: result, yScale })
            : h(LayerResults, { c, words: w, result, tab }));
}

function LayerResults({ c, words: w, result, tab }: { c: Palette; words: Words; result: Completed; tab: Exclude<Tab, 'spectralPerf'> }) {
    const layers = [...result.layers].reverse();
    if (tab === 'relErrors' || tab === 'absErrors') {
        const relative = tab === 'relErrors';
        return h(MonitorPlot, { c, axis: layers.map((_, i) => i + 1), xLabel: w.tblLayerNum,
            yLabel: relative ? w.deltaPct : w.deltaNm, bars: true, fill: true,
            curves: [{ name: w[tab], values: layers.map(layer => relative ? relativeError(layer) : layer.actualNm - layer.targetNm) }] });
    }
    if (tab === 'refIndices') return h(IndexTable, { words: w, result, layers });
    const headers = [w.tblLayerNum, w.tblName, w.tblTheor, w.tblDep, w.tblAbsErr, w.tblRelErr];
    return h(SetupTable, { headers, rows: layers.map((layer, i) => ({ key: i, cells: [
        i + 1, designMaterialName(result.source, layer.material), layer.targetNm.toFixed(3), layer.actualNm.toFixed(3),
        (layer.actualNm - layer.targetNm).toFixed(3), relativeError(layer).toFixed(3),
    ] })) });
}

function relativeError(layer: LayerResult) {
    return layer.targetNm ? 100 * (layer.actualNm - layer.targetNm) / layer.targetNm : 0;
}

function IndexTable({ words: w, result, layers }: { words: Words; result: Completed; layers: LayerResult[] }) {
    const resolve = designMaterialLookup(result.source);
    const ref = result.source.referenceWavelength || 550;
    return h(SetupTable, { headers: [w.tblLayerNum, w.riLayer, w.riTheor, w.riDep, w.riDeltaN, w.riInh],
        rows: layers.map((layer, i) => {
            const n = resolve(layer.material).getNK?.(ref)?.[0];
            const { dn, inh } = layer.indexDelta;
            return { key: i, cells: [i + 1, designMaterialName(result.source, layer.material),
                n?.toFixed(6), n === undefined ? '' : (n + dn).toFixed(6), dn.toFixed(6), inh.toFixed(3)] };
        }) });
}
