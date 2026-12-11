import { designMaterialName } from '../../../../utils/materials/designMaterials.js';
import { MaterialPicker } from '../../../ui/MaterialPicker.js';
import { ActionButton } from '../../analysis/chrome/controls.js';
import { DialogButton } from '../../analysis/chrome/dialogControls.js';
import { evaluateOnAnalysisWorker } from '../../analysis/useAnalysisEvaluation.js';
import { MonitorPlot } from './MonitorPlot.js';
import { LayerTabs, NumberControl, SetupTable } from './controls.js';
import type { SetupProps } from './ProcessSettings.js';
import { simulationRequest, storedLayers } from './model.js';
import type { Locale, Monitor, PlanRow, ScaleSetting, Simulator, Strategy } from './model.js';

declare const React: typeof import('react');
const { createElement: h, useEffect, useState } = React;
type OpticalProps = SetupProps & {
    t: Locale; simulator: Simulator;
    preview: { count: number; index: number; select: (index: number) => void };
};
type Curves = { axis: number[]; nominal: number[]; measured: number[]; target: number | null };
const CHANNELS = [
    ['T', 'avg', 'qTavg'], ['T', 's', 'qTs'], ['T', 'p', 'qTp'],
    ['R', 'avg', 'qRavg'], ['R', 's', 'qRs'], ['R', 'p', 'qRp'],
] as const;

export function OpticalSetup(props: OpticalProps) {
    const { c, words: w, settings: { mon }, design, set, t, simulator } = props;
    const update = (change: Partial<Monitor>) => set({ mon: { ...mon, ...change } });
    return h('div', { className: 'monitor-sim-split monitor-sim-optical' },
        h('div', { className: 'monitor-sim-fields' },
            h('select', { 'aria-label': t.monoSim.quantity, value: mon.char + mon.polarization,
                onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
                    const channel = CHANNELS.find(([char, pol]) => char + pol === event.target.value);
                    if (channel) update({ char: channel[0], polarization: channel[1] });
                } }, CHANNELS.map(([char, pol, label]) => h('option', { key: label, value: char + pol }, w[label]))),
            h('label', null, w.incidence, h(NumberControl, { c, label: w.incidence, value: mon.theta,
                min: 0, max: 89.99, onChange: theta => update({ theta }) })),
            h('label', null, w.scanInterval, h(NumberControl, { c, label: w.scanInterval, value: mon.scanIntervalSec,
                min: 0.001, onChange: scanIntervalSec => update({ scanIntervalSec }) })),
            simulator === 'monochromatic' && h('label', null, t.monoSim.confirmScans, h(NumberControl, { c, label: t.monoSim.confirmScans, value: mon.confirmScans,
                integer: true, step: 1, min: 1, max: 1000, onChange: confirmScans => update({ confirmScans }) })),
            h('div', { className: 'monitor-sim-chip-glass', title: w.chipGlassHint },
                h('span', null, w.chipGlass), h(MaterialPicker, { c, t,
                value: mon.chipMaterial || design.substrate?.material || 'builtin:BK7',
                onChange: chipMaterial => update({ chipMaterial }) })),
            simulator === 'broadband' && h('fieldset', { className: 'monitor-sim-band' },
                h('legend', null, `${t.bbmSim.band} (${t.units.nm})`),
                ...([['lambdaStart', 'lamMin'], ['lambdaEnd', 'lamMax'], ['nPoints', 'points']] as const).map(([key, label]) =>
                    h('label', { key }, t.bbmSim[label], h(NumberControl, { c, label: t.bbmSim[label], value: mon[key],
                        integer: key === 'nPoints', min: key === 'nPoints' ? 3 : 1, max: key === 'nPoints' ? 4000 : undefined,
                        step: 1, onChange: value => update({ [key]: value }) }))))),
        h(OpticalPreview, props));
}

export function NoiseSettings(props: OpticalProps & ScaleSetting) {
    const { c, words: w, t, settings: { sig }, set, yScale, setYScale } = props;
    const labels = { randomPct: w.randomErrors, absNoisePct: t.monoSim.absNoise, driftPctPer1000s: w.drift };
    const keys = props.simulator === 'monochromatic' ? ['randomPct', 'absNoisePct', 'driftPctPer1000s'] as const
        : ['randomPct', 'driftPctPer1000s'] as const;
    return h('div', { className: 'monitor-sim-split monitor-sim-optical' },
        h('div', { className: 'monitor-sim-fields' },
            keys.map(key => h('label', { key },
                labels[key], h(NumberControl, { c, label: labels[key], value: sig[key], step: 0.01,
                    onChange: value => set({ sig: { ...sig, [key]: value } }) })))),
        h(OpticalPreview, { ...props, noiseScale: { yScale, setYScale } }));
}

function OpticalPreview({ c, t, words: w, design, settings, simulator, preview, noiseScale, showLayerTabs = true }: OpticalProps & {
    noiseScale?: ScaleSetting; showLayerTabs?: boolean;
}) {
    const { count, index: layer, select } = preview;
    const [curves, setCurves] = useState<Curves | null>(null);
    const [error, setError] = useState('');
    const [revision, refresh] = useState(0);
    useEffect(() => {
        let live = true;
        void evaluateOnAnalysisWorker('monitoringPreview', { ...simulationRequest(design, simulator, settings), layer, revision }).then(
            result => { if (live) { setCurves(result as Curves); setError(''); } },
            failure => { if (live) { setCurves(null); setError(String(failure)); } });
        return () => { live = false; };
    }, [design, layer, simulator, settings, revision]);
    return h('div', { className: 'monitor-sim-preview' },
        error && h('p', { role: 'status' }, error),
        curves && h(MonitorPlot, { c, axis: curves.axis,
            xLabel: simulator === 'broadband' ? t.bbmSim.wavelengthAxis : t.monoSim.thicknessAxis,
            yLabel: `${settings.mon.char}, %`, fill: true, showLegend: !!noiseScale,
            percentScale: noiseScale?.yScale, mark: curves.target ?? undefined, curves: [
                { name: w.seriesTheory, values: curves.nominal.map(y => y * 100) },
                ...(noiseScale ? [{ name: w.fluctuations, values: curves.measured.map(y => y * 100) }] : []),
            ] }),
        showLayerTabs && h(LayerTabs, { count, index: layer, label: w.layerWord, onSelect: select }),
        h('div', { className: 'monitor-sim-controls' },
            h(DialogButton, { c, compact: true, label: w.update, onClick: () => refresh(revision + 1) }),
            noiseScale && h(DialogButton, { c, compact: true, label: w[noiseScale.yScale], title: w.yAxisScale,
                onClick: () => noiseScale.setYScale(noiseScale.yScale === 'fixed' ? 'auto' : 'fixed') })));
}

const STRATEGIES: Strategy[] = ['turning', 'level', 'time'];
export function WavelengthPlan(props: OpticalProps & {
    plan: { load: (fullSearch: boolean) => void; pending: boolean; error: string };
}) {
    const { c, t, design, settings, set, preview, plan } = props;
    const w = t.monoSim;
    const layers = storedLayers(design);
    const [bulk, setBulk] = useState(design.referenceWavelength || 550);
    const names: Record<Strategy, string> = { turning: w.stratTurning, level: w.stratLevel, time: w.stratTime };
    const update = (i: number, patch: Partial<PlanRow>) =>
        set({ monTable: settings.monTable.map((row, j) => j === i ? { ...row, ...patch } : row) });
    const options = STRATEGIES.map(strategy => h('option', { key: strategy, value: strategy }, names[strategy]));
    return h('div', { className: 'monitor-sim-split monitor-sim-wavelength-plan' },
        h('div', null,
            h('div', { className: 'monitor-sim-controls' },
                h(ActionButton, { c, title: w.autoLambdaHint, label: plan.pending ? w.computing : w.autoLambda, disabled: plan.pending,
                    onClick: () => plan.load(true) }),
                h(NumberControl, { c, label: w.bulkLambda, value: bulk, min: 1, step: 1, onChange: setBulk }),
                h(ActionButton, { c, label: w.setAllLambda, title: w.setAllLambdaHint, disabled: plan.pending,
                    onClick: () => set({ monTable: settings.monTable.map(row => ({ ...row, lambda: bulk })) }) }),
                h('select', { title: w.allStrategy, value: '', disabled: plan.pending,
                    onChange: (e: React.ChangeEvent<HTMLSelectElement>) => set({ monTable: settings.monTable.map(row => ({ ...row, strategy: e.target.value as Strategy })) }) },
                    h('option', { value: '', disabled: true }, w.allStrategy), options)),
            plan.error && h('p', { role: 'alert' }, plan.error),
            h(SetupTable, { headers: [w.colNum, w.colMaterial, w.colLambda, w.colStrategy, w.colOrder, w.colRelThkErr],
                rows: [...settings.monTable.slice(0, layers.length).entries()].reverse().map(([i, row]) => {
                    const number = layers.length - i;
                    const selected = i === preview.index;
                    const layerButton = h('button', { type: 'button', className: 'monitor-sim-layer-select',
                        'aria-label': `${w.layerWord} ${number}`, 'aria-pressed': selected }, number);
                    return { key: i, selected, onClick: () => preview.select(i), cells: [layerButton, designMaterialName(design, layers[i]?.material),
                        h(NumberControl, { c, label: w.colLambda, value: row.lambda, min: 1, step: 1, width: 66, compact: true,
                            onChange: lambda => update(i, { lambda }) }),
                        h('select', { title: w.colStrategy, value: row.strategy, onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                            update(i, { strategy: e.target.value as Strategy }) }, options),
                        h(NumberControl, { c, label: w.colOrder, value: row.order, min: 1, step: 1, integer: true, width: 44, compact: true,
                            onChange: order => update(i, { order }) }),
                        row.strategy === 'time' ? h(NumberControl, { c, label: w.colRelThkErr, value: row.sigmaRelPct, width: 62, compact: true,
                            onChange: sigmaRelPct => update(i, { sigmaRelPct }) }) : null] };
                }) })),
        h(OpticalPreview, { ...props, showLayerTabs: false }));
}
