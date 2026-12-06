import type { Palette } from '../../../../constants/colorPalettes.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { designMaterialName } from '../../../../utils/materials/designMaterials.js';
import { mulberry32, sampleOURatePath } from '../../../../utils/monitoring/monitoringSim/rng.js';
import { Checkbox } from '../../../ui/Checkbox.js';
import { DialogButton, dialogField } from '../../analysis/chrome/dialogControls.js';
import { MonitorPlot } from './MonitorPlot.js';
import { NumberControl, SetupTable } from './controls.js';
import { storedLayers } from './model.js';
import type { Settings, Words } from './model.js';

declare const React: typeof import('react');
const { createElement: h, useState } = React;
export type SetupProps = { c: Palette; words: Words; design: SavedDesign; settings: Settings;
    set: (patch: Partial<Settings>) => void };

export function RateSettings({ c, words: w, design, settings, set, nonce, randomize }: SetupProps & {
    nonce: number; randomize: () => void;
}) {
    const ids = Object.keys(settings.rates);
    const [selected, select] = useState(ids[0]!);
    const [zero, setZero] = useState(true);
    const rate = settings.rates[selected] ?? settings.rates[ids[0]!]!;
    const path = sampleOURatePath({ mean: rate.mean * 10, sigma: rate.sigma * 10,
        tau: rate.corrTime, dt: 1, n: 500, rng: mulberry32(nonce + 1) });
    const yMax = Math.max(rate.mean * 10 + 4 * Math.max(rate.sigma * 10, 0.1), rate.mean * 14);
    const fields = [['mean', w.meanRate, 10, 0.01, 200, 0.1],
        ['sigma', w.rms, 10, 0, 100, 0.05], ['corrTime', w.corrTime, 1, 0, 120, 0.5]] as const;
    return h('div', { className: 'monitor-sim-split monitor-sim-rate' },
        h('div', { className: 'monitor-sim-rate-fields' },
            h('label', { htmlFor: 'monitor-deposition-material', style: { fontWeight: 600 } }, w.material),
            h('select', { id: 'monitor-deposition-material', style: dialogField(c), value: selected,
                onChange: (event: React.ChangeEvent<HTMLSelectElement>) => select(event.target.value) },
                ids.map(id => h('option', { key: id, value: id }, designMaterialName(design, id)))),
            h('strong', { style: { marginTop: 4 } }, designMaterialName(design, selected)),
            ...fields.map(([key, label, units, min, max, step]) => h('label', { key }, label,
                h(NumberControl, { c, label, min, max, step, width: 110, size: 13, value: rate[key] * units,
                    onChange: value => set({ rates: { ...settings.rates, [selected]: { ...rate, [key]: value / units } } }) }))),
            h('label', { className: 'monitor-sim-inline' },
                h(Checkbox, { c, checked: zero, onChange: event => setZero(event.target.checked) }), w.yAxisAt0),
            h(DialogButton, { c, label: w.randomize, compact: true, onClick: randomize })),
        h(MonitorPlot, { c, axis: path.t, curves: [{ name: '', values: path.r }], showLegend: false,
            xLabel: w.timeAxis, yLabel: w.rateAxis, range: zero ? [0, yMax] : undefined, xEnd: 500, fill: true }));
}

export function Deviations({ c, words: w, design, settings, set }: SetupProps) {
    const headers = [w.material, w.colReNSyst, w.colReNRand, w.colSystInh];
    return h('div', { className: 'monitor-sim-split' },
        h('div', null,
            h('h4', null, w.systRandTitle),
            h(SetupTable, { headers, rows: Object.entries(settings.matDev).map(([id, dev]) => ({
                key: id, cells: [designMaterialName(design, id),
                    ...(['reNSyst', 'reNRand', 'systInh'] as const).map((key, i) => h(NumberControl, {
                        c, label: headers[i + 1]!, min: key === 'reNSyst' ? -99 : 0, step: 0.001, value: dev[key], width: 64, compact: true,
                        onChange: value => set({ matDev: { ...settings.matDev, [id]: { ...dev, [key]: value } } }),
                    }))],
            })) }),
            h('div', { className: 'monitor-sim-controls' },
                h('label', null, w.shutterMean, h(NumberControl, { c, label: w.shutterMean, value: settings.shutterDelayMeanS,
                    onChange: shutterDelayMeanS => set({ shutterDelayMeanS }) })),
                h('label', null, w.shutterRms, h(NumberControl, { c, label: w.shutterRms, value: settings.shutterDelayRmsS,
                    onChange: shutterDelayRmsS => set({ shutterDelayRmsS }) })))),
        h(LayerExclusions, { c, words: w, design, settings, set }));
}

function LayerExclusions({ c, words: w, design, settings, set }: SetupProps) {
    const layers = storedLayers(design);
    return h('div', null, h('h4', null, w.excludeTitle),
        h(SetupTable, { headers: [w.colNum, w.colMaterial, w.colPhysThk, w.colExclude, w.colRelThkErr],
            rows: [...layers.entries()].reverse().map(([i, layer]) => ({
                key: i, cells: [layers.length - i, designMaterialName(design, layer.material),
                    layer.thickness?.toFixed(3), h(Checkbox, { c, checked: settings.excludeLayers.includes(i),
                        title: w.colExclude, onChange: e => set({ excludeLayers: e.target.checked
                            ? [...settings.excludeLayers, i] : settings.excludeLayers.filter(layer => layer !== i) }) }),
                    h(NumberControl, { c, label: w.colRelThkErr, value: settings.relThkErrByLayer[i] || 0, width: 64, compact: true,
                        onChange: value => set({ relThkErrByLayer: { ...settings.relThkErrByLayer, [i]: value } }) })],
            })) }));
}
