import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { EChartsType } from 'echarts';
import { drawChart, useChartTeardown } from '../../components/ui/plotSurface.js';
import { ChoiceGroup } from '../../components/windows/analysis/chrome/controls.js';
import { useAnalysisEvaluation } from '../../components/windows/analysis/useAnalysisEvaluation.js';
import { buildPreviewOption, type PreviewPlotSpec } from '../../components/windows/design/coatingLibrary/PreviewPlot.js';
import type { Palette } from '../../constants/colorPalettes.js';
import type en from '../../constants/locales/en.js';
import { bandsText, entrySpectrumOf, requestedPreviewRange } from '../../utils/coatingLibrary/entryModel.js';
import type { SavedDesign } from '../../utils/io/newDesign.js';
import { designMaterialName } from '../../utils/materials/designMaterials.js';
import { spectrumPlan, validPreviewSpectrum } from './previewSpectrum.js';
import { useCatalogRevision } from '../../utils/materials/useCatalogRevision.js';
import type { CoatingSource } from './coatingSources.js';
import './coatingStackPreview.css';

export type CoatingPreviewDestination = { exterior?: string; blackBacking?: boolean };
type Props = { source: CoatingSource | undefined; c: Palette; t: typeof en; destination?: CoatingPreviewDestination; onSwitching?: (pending: boolean) => void };
type Theme = Pick<Props, 'c' | 't'>;
type Spectrum = NonNullable<ReturnType<typeof entrySpectrumOf>>;

const visibleRange = [380, 780] as const;
const visiblePlot: PreviewPlotSpec = { aoi: 0, polarization: 'avg', bands: [] };

function SpectrumPlot({ spectrum, spec, c, t }: Theme & { spectrum: Spectrum; spec: PreviewPlotSpec }) {
    const element = useRef<HTMLDivElement>(null);
    const chart = useRef<EChartsType>(null);
    useLayoutEffect(() => {
        const plot = buildPreviewOption(spectrum, spec, c, t.coatingLibrary, t.spectralAxis.lambdaShort);
        // A body-level HTML tooltip sits behind a native modal dialog.
        drawChart(element.current, chart, { ...plot, animation: false, tooltip: { ...plot.tooltip, renderMode: 'richText' } });
    }, [spectrum, spec, c, t]);
    useChartTeardown(element, chart);
    return <div ref={element} className="coating-stack-preview-plot" role="img" aria-label={t.coatingLibrary.previewHeading}/>;
}

function StackTable({ design, blackBacking, t }: Pick<Theme, 't'> & { design: SavedDesign; blackBacking?: boolean }) {
    const ts = t.coatingLibrary;
    // The staged stack starts at the incident medium. The table numbers layers from the substrate.
    const layers = [...design.frontLayers].reverse();
    const total = layers.reduce((sum, layer) => sum + (layer.thickness ?? NaN), 0);
    const thickness = (nm: number | undefined) => Number.isFinite(nm) ? nm!.toFixed(2) : '?';
    const substrate = design.substrate?.material ? designMaterialName(design, design.substrate.material) : '?';
    return <table aria-label={ts.stackHeading}>
        <thead><tr><th scope="col">{ts.layerNo}</th><th scope="col">{ts.material}</th><th scope="col">{ts.thicknessNm}</th></tr></thead>
        <tbody>
            <tr className="coating-stack-preview-medium"><td/><td colSpan={2}>{blackBacking ? t.coatingChooser.matchedBacking : ts.substrate} · {substrate}</td></tr>
            {layers.map((layer, i) => <tr key={i}>
                <td>{i + 1}</td><td>{layer.material ? designMaterialName(design, layer.material) : '?'}</td><td>{thickness(layer.thickness)}</td>
            </tr>)}
            <tr className="coating-stack-preview-medium"><td/><td colSpan={2}>{ts.incidentMedium} · {designMaterialName(design, design.incidentMedium || 'Air')}</td></tr>
        </tbody>
        <tfoot><tr><th scope="row" colSpan={2}>{ts.totalThickness}</th><td>{thickness(total)} {t.units.nm}</td></tr></tfoot>
    </table>;
}

function previewDesign(design: SavedDesign | undefined, exterior?: string, blackBacking?: boolean) {
    if (!design || (!exterior && !blackBacking)) return design;
    const medium = exterior || design.incidentMedium || 'Air';
    return { ...design, incidentMedium: medium, exitMedium: medium,
        substrate: blackBacking ? { material: medium, thickness: 1 } : design.substrate };
}

function PreviewHeading({ source, t }: Pick<Theme, 't'> & { source: CoatingSource }) {
    const w = t.coatingAppearance, reference = source.sourceDesign?.referenceWavelength;
    const side = source.side && (source.side === 'back' ? w.rearFace : w.frontFace);
    const detail = [source.folderPath, side].filter(Boolean).join(' · ');
    return <header>
        <h3>{source.kind === 'bare' ? w.bare : source.name || w.activeDesign}</h3>
        {detail && <div className="coating-stack-preview-detail">{detail}</div>}
        {source.libraryEntry && <div className="coating-stack-preview-detail">
            {t.coatingChooser.designBands} · {bandsText(source.libraryEntry, t.units.nm)}
        </div>}
        {reference && Number.isFinite(reference) && reference > 0 ? <div className="coating-stack-preview-detail">
            {t.coatingLibrary.referenceWavelength} · {reference} {t.units.nm}
        </div> : null}
    </header>;
}

function previewStatus(t: typeof en, issue: ReturnType<typeof spectrumPlan>['issue'], pending: boolean) {
    if (issue === 'materials') return t.coatingLibrary.noPreview;
    if (issue === 'coverage') return t.coatingChooser.noCoverage;
    return pending ? t.analysisEvaluation.computing : t.spectrumExchange.previewErrors.evaluation;
}

function usePreviewFrame({ source, destination, t }: Props, visible: boolean) {
    const revision = useCatalogRevision();
    const { exterior, blackBacking } = destination ?? {};
    const design = useMemo(() => previewDesign(source?.design, exterior, blackBacking), [source, exterior, blackBacking]);
    const entry = visible ? undefined : source?.libraryEntry;
    const spec = useMemo(() => ({ ...(entry ?? visiblePlot), reflectionOnly: blackBacking }), [entry, blackBacking]);
    const { issue, clipped, request = null } = useMemo(() =>
        spectrumPlan(design, entry ? requestedPreviewRange(entry) : visibleRange, spec.aoi),
        [design, entry, spec.aoi, revision]);
    const answer = useAnalysisEvaluation<Parameters<typeof entrySpectrumOf>[0], typeof request>(!!request, 'opticalSpectra', request);
    const pending = !!request && answer.payload !== request;
    const spectrum = useMemo(() => request && answer.payload === request && !answer.error
        ? validPreviewSpectrum(answer.data, spec) : null, [answer.data, answer.payload, answer.error, request, spec]);
    const message = previewStatus(t, issue, pending);
    const coverage = clipped && request ? t.coatingChooser.partialCoverage(
        `${request.params.lambdaStart}–${request.params.lambdaEnd} ${t.units.nm}`,
    ) : undefined;
    const frame = { source, design, spec, spectrum, message, coverage, blackBacking };
    // Keep the curve and the stack that produced it together until the next calculation settles.
    const lastDrawn = useRef<typeof frame | null>(null);
    useLayoutEffect(() => { if (!pending) lastDrawn.current = spectrum ? frame : null; });
    const retained = pending ? lastDrawn.current : null;
    return { frame: retained ?? frame, pending, switching: !!retained && retained.source?.id !== source?.id };
}

export function CoatingStackPreview(props: Props) {
    const { c, t, onSwitching } = props;
    const [visible, setVisible] = useState(false);
    const { frame, pending, switching } = usePreviewFrame(props, visible);
    useLayoutEffect(() => { onSwitching?.(switching); }, [onSwitching, switching]);
    const colors = { color: c.text, '--coating-preview-dim': c.textDim, '--coating-preview-border': c.border,
        '--coating-preview-bg': c.panel } as CSSProperties;
    const w = t.coatingChooser;
    return <section className="coating-stack-preview" aria-label={t.coatingAppearance.preview} aria-busy={pending} style={colors}>
        {frame.source && frame.design ? <>
            <PreviewHeading source={frame.source} t={t}/>
            {props.source?.libraryEntry && <ChoiceGroup c={c} ariaLabel={t.coatingLibrary.previewHeading} activeId={visible ? 'visible' : 'band'}
                items={[{ id: 'band', label: w.designBands }, { id: 'visible', label: w.visibleNormal }]}
                onSelect={id => setVisible(id === 'visible')}/>}
            <div className="coating-stack-preview-chart">
                {frame.spectrum ? <SpectrumPlot spectrum={frame.spectrum} spec={frame.spec} c={c} t={t}/>
                    : <p className="coating-stack-preview-status" role="status">{frame.message}</p>}
                {pending && frame.spectrum && <span className="coating-stack-preview-updating" role="status">{t.analysisEvaluation.computing}</span>}
            </div>
            {frame.coverage && <div className="coating-stack-preview-detail">{frame.coverage}</div>}
            <StackTable design={frame.design} blackBacking={frame.blackBacking} t={t}/>
        </> : <p className="coating-stack-preview-status" role="status">{t.coatingLibrary.selectHint}</p>}
    </section>;
}
