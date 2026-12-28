import { BandReadout, type BandChoice } from './BandReadout.js';
import { calculatedBandCurves, measuredBandCurves } from './bandCurves.js';
import type { BandMark, WavelengthBand } from './bandMeasurements.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { SpectrumChart } from './SpectrumChart.js';
import { RetainedView } from '../../../ui/RetainedView.js';
import { useMaterialBands } from '../chrome/materialBands.js';
import type { ComponentProps } from 'react';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type ChartProps = ComponentProps<typeof SpectrumChart>;
type Props = Omit<ChartProps, 'designId' | 'overlays' | 'materialBands' | 'spectralTitles' | 'curveLabels' | 'legendNames'> & {
    measure: boolean; setMeasure: (on: boolean) => void; spectrumViews: { number: number; design: SavedDesign }[];
    design: { id?: string | number | null; measuredCurves?: ChartProps['overlays'] };
    rangeMaterials: Parameters<typeof useMaterialBands>[0]; showMaterialBands: boolean; lamRange: { min: number; max: number };
    error?: string | null; busy?: boolean; pending?: boolean; showEmpty?: boolean; oe: typeof en.opticalEval; t: typeof en };

const { createElement: h, useMemo } = React;
const firstCurve: BandChoice = { curve: '', mark: { level: 0.5 } };

// The band and its marks belong to the design. The Measure window belongs to the plot.
function useBandSelection(id: Props['design']['id'], { min, max }: Props['lamRange']) {
    const [bandDesign, setBandDesign] = React.useState(id);
    const [choice, setChoice] = React.useState(firstCurve);
    const [selection, selectBand] = React.useState<WavelengthBand | null>(null);
    const [marked, setMarked] = React.useState<BandMark | null>(null);
    if (bandDesign !== id) {
        setBandDesign(id);
        setChoice(firstCurve);
        selectBand(null);
        setMarked(null);
    }
    // A draft in the range fields belongs to this particular band, even for identical limits.
    const fullBand = useMemo<WavelengthBand>(() => [min, max], [id, min, max]);
    const band = selection && selection[0] >= fullBand[0] && selection[1] <= fullBand[1] ? selection : fullBand;
    const setBand = (band: WavelengthBand) => { selectBand(band); setMarked(null); };
    return { fullBand, band, setBand, marked, setMarked, choice, setChoice };
}

// Building empty axes delays the spectrum request. Overlays can already
// be drawn while the calculation is pending.
function showPlot(props: Props, materialBands: ReturnType<typeof useMaterialBands>) {
    if (!props.busy || props.data || props.editMode) return true;
    if (props.showTargets && props.targets?.length) return true;
    return !!props.design.measuredCurves?.length || materialBands.length > 0;
}

export function ChartPanel(props: Props) {
    const {
        data, showCurves, design, targets, rangeMaterials, showTargets, c, theme,
        editMode, editTool, editCurve, editPol, editKind, lamRange, yRange, yScale,
        spectralUnit, onCreateTarget, onEditTarget, onDeleteTarget,
        error, busy, showEmpty, oe, t,
    } = props;
    const materialBands = useMaterialBands(rangeMaterials, [lamRange.min, lamRange.max], t, props.showMaterialBands);
    const { fullBand, band, setBand, marked, setMarked, choice, setChoice } = useBandSelection(design.id, lamRange);
    const ready = !!data && !error && !busy;
    const open = props.measure && !editMode;
    const measuring = open && ready;
    const calculated = useMemo(() => open && data
        ? calculatedBandCurves(data, props.spectrumViews, showCurves, yScale, oe.curveLabels) : [],
        [open, data, props.spectrumViews, showCurves, yScale, oe.curveLabels]);
    const measured = useMemo(() => open
        ? measuredBandCurves(design.measuredCurves, showTargets ? targets : null, yScale, fullBand, oe) : [],
        [open, design.measuredCurves, showTargets, targets, yScale, fullBand, oe]);
    return h('div', { style: { flex: 1, minHeight: 200, display: 'flex', flexDirection: 'column', overflow: 'hidden' } },
        h('div', { style: { flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' } },
            h(RetainedView, { pending: busy }, showPlot(props, materialBands) && h(SpectrumChart, {
                data, designId: design.id, showCurves, targets, showTargets, c, theme,
                editMode, editTool, editCurve, editPol, editKind, lamRange, yRange, yScale,
                spectralUnit, overlays: design.measuredCurves, materialBands,
                spectralTitles: t.spectralAxis, curveLabels: t.opticalEval.curveLabels, legendNames: t.legendNames,
                onCreateTarget, onEditTarget, onDeleteTarget,
                band: measuring && band !== fullBand ? band : null, marked: measuring ? marked : null,
                onBand: measuring ? setBand : undefined,
                onMeasure: !editMode && data ? () => props.setMeasure(!open) : undefined,
            }), busy && h('div', {
                className: 'tf-delayed-show',
                style: {
                    position: 'absolute', inset: 0,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: c.textDim, fontSize: 12, fontStyle: 'italic', background: c.bg,
                },
            }, t.analysisEvaluation.computing)),
            (!busy && error) && h('div', {
                style: {
                    position: 'absolute', inset: 0,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: '#ef5350', fontSize: 12, padding: 16, textAlign: 'center',
                    background: c.bg
                }
            }, error === 'ANALYSIS_EVALUATION_FAILED' ? t.analysisEvaluation.failed : error),
            (!busy && !error && showEmpty) && h('div', {
                style: {
                    position: 'absolute', inset: 0,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: c.textDim, fontSize: 12, fontStyle: 'italic',
                    background: c.bg
                }
            }, oe.noFrontLayers),
            h(BandReadout, { c, curves: [...calculated, ...measured], band, limits: fullBand, open, ready, spectralUnit,
                spectrumPending: !!props.pending,
                t, choice, onChoice: setChoice, onMark: setMarked, onBand: setBand, close: () => props.setMeasure(false) }),
        ),
    );
}
