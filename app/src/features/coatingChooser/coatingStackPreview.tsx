import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { EChartsType } from 'echarts';
import { drawChart, useChartTeardown } from '../../components/ui/plotSurface.js';
import { ChoiceGroup } from '../../components/windows/analysis/chrome/controls.js';
import { useAnalysisEvaluation } from '../../components/windows/analysis/useAnalysisEvaluation.js';
import { buildPreviewOption, previewCurves, type PreviewPlotSpec } from '../../components/windows/design/coatingLibrary/PreviewPlot.js';
import type { Palette } from '../../constants/colorPalettes.js';
import type en from '../../constants/locales/en.js';
import { bandsText, entrySpectrumOf, requestedPreviewRange, PREVIEW_POINTS } from '../../utils/coatingLibrary/entryModel.js';
import type { SavedDesign } from '../../utils/io/newDesign.js';
import { computedMaterialIds, designMaterialName, resolveDesignMaterial } from '../../utils/materials/designMaterials.js';
import { designRangeCoverage } from '../../utils/materials/materialRange.js';
import { useCatalogRevision } from '../../utils/materials/useCatalogRevision.js';
import type { CoatingSource } from './coatingSources.js';
import './coatingStackPreview.css';

export type CoatingPreviewDestination = { exterior?: string; blackBacking?: boolean };
type Props = { source: CoatingSource | undefined; c: Palette; t: typeof en; destination?: CoatingPreviewDestination };
type Theme = Pick<Props, 'c' | 't'>;
type Spectrum = NonNullable<ReturnType<typeof entrySpectrumOf>>;

const visibleRange = [380, 780] as const;
const visiblePlot: PreviewPlotSpec = { aoi: 0, polarization: 'avg', bands: [] };

function spectrumPlan(design: SavedDesign, range: readonly number[], angle: number) {
    if (missingMaterials(design)) return { issue: 'materials' } as const;
    const [from, to] = range as readonly [number, number];
    if (!range.every(Number.isFinite) || from <= 0 || from >= to) return { issue: 'evaluation' } as const;
    if (design.frontLayers.some(layer => !Number.isFinite(layer.thickness))) return { issue: 'evaluation' } as const;
    const { covered, offenders } = designRangeCoverage(design, range, 'front');
    const lambdaStart = Math.max(from, covered?.[0] ?? from);
    const lambdaEnd = Math.min(to, covered?.[1] ?? to);
    if (lambdaEnd <= lambdaStart || (!covered && offenders.length)) return { issue: 'coverage' } as const;
    const clipped = lambdaStart !== from || lambdaEnd !== to;
    const request = { designs: [design], evalModes: ['front'],
        params: { lambdaStart, lambdaEnd, lambdaStep: (lambdaEnd - lambdaStart) / (PREVIEW_POINTS - 1), thetas: [angle] } };
    return { request, clipped };
}

function missingMaterials(design: SavedDesign) {
    return !design.substrate?.material || design.frontLayers.some(layer => !layer.material) ||
        computedMaterialIds(design, 'front').some(id => resolveDesignMaterial(design, id).status === 'missing');
}

function SpectrumPlot({ spectrum, spec, c, t }: Theme & { spectrum: Spectrum; spec: PreviewPlotSpec }) {
    const element = useRef<HTMLDivElement>(null);
    const chart = useRef<EChartsType>(null);
    useEffect(() => {
        const plot = buildPreviewOption(spectrum, spec, c, t.coatingLibrary, t.spectralAxis.lambdaShort);
        // A body-level HTML tooltip sits behind a native modal dialog.
        drawChart(element.current, chart, { ...plot, tooltip: { ...plot.tooltip, renderMode: 'richText' } });
    }, [spectrum, spec, c, t]);
    useChartTeardown(element, chart);
    return <div ref={element} className="coating-stack-preview-plot" role="img" aria-label={t.coatingLibrary.previewHeading}/>;
}

function CoatingSpectrum({ design, entry, blackBacking, c, t, revision }: Theme & {
    design: SavedDesign; entry: CoatingSource['libraryEntry']; blackBacking?: boolean; revision: number;
}) {
    const [visible, setVisible] = useState(false);
    const native = visible ? undefined : entry;
    const spec = useMemo(() => ({ ...(native ?? visiblePlot), reflectionOnly: blackBacking }), [native, blackBacking]);
    const { issue, clipped, request = null } = useMemo(() =>
        spectrumPlan(design, native ? requestedPreviewRange(native) : visibleRange, spec.aoi), [design, native, spec.aoi, revision]);
    const answer = useAnalysisEvaluation<Parameters<typeof entrySpectrumOf>[0], typeof request>(!!request, 'opticalSpectra', request);
    const current = answer.payload === request;
    const spectrum = useMemo(() => current && !answer.error ? entrySpectrumOf(answer.data) : null, [current, answer.error, answer.data]);
    const w = t.coatingChooser;
    const valid = spectrum && spectrum.lambda.length > 1 && [spectrum.lambda, ...previewCurves(spec).map(([key]) => spectrum[key])]
        .every(values => values?.length === spectrum.lambda.length && values.every(Number.isFinite));
    const message = issue === 'materials' ? t.coatingLibrary.noPreview : issue === 'coverage' ? w.noCoverage
        : request && !current ? t.analysisEvaluation.computing : t.spectrumExchange.previewErrors.evaluation;
    return <>
        {entry && <ChoiceGroup c={c} ariaLabel={t.coatingLibrary.previewHeading} activeId={visible ? 'visible' : 'band'}
            items={[{ id: 'band', label: w.designBands }, { id: 'visible', label: w.visibleNormal }]}
            onSelect={id => setVisible(id === 'visible')}/>}
        {valid && spectrum ? <SpectrumPlot spectrum={spectrum} spec={spec} c={c} t={t}/>
            : <p className="coating-stack-preview-status" role="status">{message}</p>}
        {clipped && request && <div className="coating-stack-preview-detail">{w.partialCoverage(
            `${request.params.lambdaStart}–${request.params.lambdaEnd} ${t.units.nm}`,
        )}</div>}
    </>;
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

export function CoatingStackPreview({ source, c, t, destination }: Props) {
    const revision = useCatalogRevision();
    const w = t.coatingAppearance;
    const { exterior, blackBacking } = destination ?? {};
    const design = useMemo(() => previewDesign(source?.design, exterior, blackBacking), [source, exterior, blackBacking]);
    const reference = source?.sourceDesign?.referenceWavelength;
    const side = source?.side ? (source.side === 'back' ? w.rearFace : w.frontFace) : undefined;
    const detail = [source?.folderPath, side].filter(Boolean).join(' · ');
    const colors = { color: c.text, '--coating-preview-dim': c.textDim, '--coating-preview-border': c.border } as CSSProperties;
    return <section className="coating-stack-preview" aria-label={w.preview} style={colors}>
        {source && design ? <>
            <header>
                <h3>{source.kind === 'bare' ? w.bare : source.name || w.activeDesign}</h3>
                {detail && <div className="coating-stack-preview-detail">{detail}</div>}
                {source.libraryEntry && <div className="coating-stack-preview-detail">
                    {t.coatingChooser.designBands} · {bandsText(source.libraryEntry, t.units.nm)}
                </div>}
                {reference && Number.isFinite(reference) && reference > 0 ? <div className="coating-stack-preview-detail">
                    {t.coatingLibrary.referenceWavelength} · {reference} {t.units.nm}
                </div> : null}
            </header>
            <CoatingSpectrum design={design} entry={source.libraryEntry} blackBacking={blackBacking} c={c} t={t} revision={revision}/>
            <StackTable design={design} blackBacking={blackBacking} t={t}/>
        </> : <p className="coating-stack-preview-status" role="status">{t.coatingLibrary.selectHint}</p>}
    </section>;
}
