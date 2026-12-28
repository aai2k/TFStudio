import { useMemo } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { designMaterialLookup } from '../../../../utils/materials/designMaterials.js';
import { matName } from '../../simulation/wizardShared.js';
import { useCurrentEvaluation } from '../useAnalysisEvaluation.js';
import { offeredSides, resolveAvailableSide } from '../availableSide.js';
import { AnalysisWindow, CenteredMessage, ControlRow, PlotArea } from '../chrome/layout.js';
import { SideChoice } from '../chrome/sideChoice.js';
import { plotMargin } from '../chrome/plot.js';
import { ChartSurface } from '../../optimization/synthesisShared/ChartSurface.js';
import { createWindowSession, useWindowSession } from '../../windowSession.js';
import { axisTooltip, cartesianOption, formatChartReadout, valueAxis } from '../../../ui/chartOptions.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { RetainedView } from '../../../ui/RetainedView.js';
import { csvFromRows, ResultsGrid, ResultsSection, type ResultsColumn } from '../../../ui/ResultsSection.js';

type Side = 'front' | 'back';
type Words = typeof en.turningSensitivity;
type Answer = { layer: number; material: string; quarterWaves: number; sensitivity: number | null; status: keyof Words['reasons'] };
type Row = Omit<Answer, 'status'> & { status: string };
const session = createWindowSession({ side: 'front' as Side, showTable: true }, { scope: 'design' });

function columns(t: typeof en): ResultsColumn<Row>[] {
    const w = t.turningSensitivity;
    return [{ key: 'layer', label: t.layerSensitivity.axisLayer }, { key: 'material', label: t.layerSensitivity.colMaterial },
        { key: 'quarterWaves', label: w.quarterWaves, fmt: n => formatChartReadout(n, 6) },
        { key: 'sensitivity', label: w.relative, fmt: n => n === null ? 'N/A' : formatChartReadout(n, 6) },
        { key: 'status', label: w.status, align: 'left' }];
}

function bars(rows: Row[], t: typeof en, c: Palette) {
    return cartesianOption({
        colors: c, grid: plotMargin(), fileName: 'turning-point-monitoring-sensitivity',
        tooltip: axisTooltip({ colors: c, cross: false }),
        xAxis: { type: 'category', data: rows.map(row => String(row.layer)), name: t.layerSensitivity.axisLayer,
            nameLocation: 'middle', nameGap: 27, axisLabel: { color: c.text } },
        yAxis: valueAxis({ name: t.turningSensitivity.relative, color: c.text, gridColor: c.border, min: 0 }),
        series: [{ type: 'bar', name: t.turningSensitivity.relative, data: rows.map(row => row.sensitivity ?? '-'), itemStyle: {color: c.accent} }],
    });
}

export function TurningSensitivity({ c, t }: { c: Palette; t: typeof en }) {
    const { design } = useLiveDesign();
    const [state, set] = useWindowSession(session, design);
    const offered = offeredSides(design);
    const side = resolveAvailableSide(state.side, offered.front, offered.back);
    const request = useMemo(() => ({ design, side }), [design, side]);
    const { data, pending, error, errorDetail } = useCurrentEvaluation<Answer[]>(offered[side], 'turningSensitivity', request);
    const rows = useMemo(() => {
        const material = designMaterialLookup(design);
        return (data ?? []).map(row => ({ ...row, material: matName(material, row.material), status: t.turningSensitivity.reasons[row.status] }));
    }, [data, design, t]);
    const cols = columns(t);
    const dt = t.dataTable;
    const csv = useCsvExport(() => csvFromRows(cols, rows), () => 'turning-point-monitoring-sensitivity.csv');
    let message = t.turningSensitivity.noEligible;
    if (!offered[side]) message = t.layerSensitivity.noLayers;
    else if (error) message = errorDetail || t.analysisEvaluation.failed;
    else if (!data) message = t.analysisEvaluation.computing;
    return <AnalysisWindow c={c}>
        <ControlRow c={c}>
            <SideChoice c={c} labels={t.eField} activeId={side} offered={offered} onSelect={value => set('side', value)}/>
            <span>λ₀ · {design?.referenceWavelength ?? 550} {t.units.nm}</span>
        </ControlRow>
        <PlotArea>
            <RetainedView pending={pending}>
                {rows.some(row => row.sensitivity !== null)
                    ? <ChartSurface c={c} hasData buildOption={() => bars(rows, t, c)}/>
                    : <CenteredMessage c={c} message={message}/>}
            </RetainedView>
        </PlotArea>
        <ResultsSection c={c} label={dt.results} count={rows.length} countLabel={dt.rowCount}
            pending={pending} open={state.showTable}
            setOpen={value => set('showTable', value)} actions={<ExportMenu c={c} enabled={rows.length > 0} {...csv}
                labels={{ export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv, copied: dt.csvCopied, saved: dt.csvSaved }}/>}>
            <ResultsGrid c={c} columns={cols} rows={rows}/>
        </ResultsSection>
    </AnalysisWindow>;
}
