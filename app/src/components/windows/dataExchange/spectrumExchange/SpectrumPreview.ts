import { SpectrumChart } from '../../analysis/opticalEvaluation/SpectrumChart.js';
import { CenteredMessage, PlotArea } from '../../analysis/chrome/layout.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type ChartProps = Parameters<typeof SpectrumChart>[0];
type PreviewChartProps = Omit<ChartProps, 'onCreateTarget' | 'onEditTarget' | 'onDeleteTarget'>;
type Curve = NonNullable<ChartProps['overlays']>[number];
type Controller = { design: { id: string }; previewCurve: Curve | null; previewData: ChartProps['data']; previewRange: ChartProps['lamRange'] | null; previewShowCurves: ChartProps['showCurves'] };
const { createElement: h } = React;

export function SpectrumPreview({ controller, c, sx, t }: { controller: Controller; c: Palette; sx: typeof en.spectrumExchange; t: typeof en }) {
    const {
        design, previewCurve, previewData, previewRange, previewShowCurves,
    } = controller;
    if (!previewCurve?.x?.length) {
        return h(CenteredMessage, { c, message: sx.previewEmpty });
    }
    const overlay = { ...previewCurve, visible: true };
    return h(PlotArea, null,
        h(SpectrumChart as unknown as import('react').ComponentType<PreviewChartProps>, {
            data: previewData,
            designId: design.id,
            showCurves: previewShowCurves,
            targets: [],
            showTargets: false,
            c,
            editMode: false,
            lamRange: previewRange as ChartProps['lamRange'],
            yRange: { auto: true, min: 0, max: 100 },
            yScale: 'percent',
            spectralUnit: 'nm',
            overlays: [overlay],
            spectralTitles: t.spectralAxis,
            curveLabels: t.opticalEval.curveLabels, legendNames: t.legendNames,
        }),
    );
}
