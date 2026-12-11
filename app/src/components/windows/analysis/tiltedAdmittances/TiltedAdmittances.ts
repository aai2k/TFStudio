import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import { DesignContext } from '../../../../state/DesignContext.js';
import { resolveDesignMaterial } from '../../../../utils/materials/designMaterials.js';
import { uncoveredMaterialRegions } from '../../../../utils/materials/materialRange.js';
import { useCatalogRevision } from '../../../../utils/materials/useCatalogRevision.js';
import { useMaterialsRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { materialCoverageBands } from '../../../ui/chartOptions.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { csvFromRows, ResultsGrid, ResultsSection } from '../../../ui/ResultsSection.js';
import { ChartSurface } from '../../optimization/synthesisShared/ChartSurface.js';
import { useWindowSession } from '../../windowSession.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../chrome/layout.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import { tiltedChart } from './chart.js';
import { requestForMaterials, resultColumns, resultRows, type Response } from './model.js';
import { tiltedAdmittancesSession } from './sessionState.js';
import { TiltedControls } from './TiltedControls.js';

declare const React: typeof import('react');
const { createElement: h, useContext, useMemo } = React;

export function TiltedAdmittances({ c, t }: { c: Palette; t: typeof en; theme?: unknown }) {
    const design = useContext(DesignContext)?.design ?? null;
    const [state, set, patch] = useWindowSession(tiltedAdmittancesSession, design);
    const { material, comparison, compare, incidentMedium, start, end, step, angle, normalization, component } = state;
    const revision = useCatalogRevision();
    const ids = useMemo(() => compare && comparison !== material ? [material, comparison] : [material],
        [compare, material, comparison]);
    const selected = useMemo(() => [...new Set([incidentMedium, ...ids])].map(id =>
        ({ id, ...resolveDesignMaterial(design, id) })), [design, incidentMedium, ids, revision]);
    const missing = selected.find(entry => entry.status === 'missing');
    const payload = useMemo(() => requestForMaterials(design, {
        materials: ids, incidentMedium, from: start, to: end, step, angle, normalization,
    }), [design, ids, incidentMedium, start, end, step, angle, normalization, revision]);
    const text = t.tiltedAdmittances;
    let message: string | null = null;
    if (missing) message = t.materialResolution.pickedMissing(missing.id);
    else if (!(start > 0 && end > start && step > 0)) message = text.invalidGrid;
    else if (!(angle >= 0 && angle < 90)) message = text.invalidAngle;
    const answer = useAnalysisEvaluation<Response, typeof payload>(!message, 'tiltedAdmittances', payload);
    const current = !message && answer.payload === payload;
    const result = current ? answer.data : null;
    if (current && answer.error) message = answer.errorDetail || text.calculationFailed;

    const rangeNotice = useMaterialsRangeNotice(selected, start, end, t, ([start, end]) => patch({ start, end }));
    const bands = useMemo(() => materialCoverageBands(uncoveredMaterialRegions(selected, [start, end]),
        t.materialRange.bandLabel), [selected, start, end, t]);
    const notices = [
        rangeNotice,
        result?.series.some(m => m.p.re.some((v, i) => v === null && m.s.re[i] !== null)) && { label: text.critical },
        result?.series.some(m => m.s.re.includes(null)) && { label: text.unavailableSamples },
    ];

    const rows = useMemo(() => resultRows(result), [result]);
    const columns = useMemo(() => resultColumns(t), [t]);
    const csv = useCsvExport(() => csvFromRows(columns, rows), () => 'tilted-admittances.csv');
    const dt = t.dataTable;
    const colors = useAnalysisColors('tiltedAdmittances');
    const title = `${selected[0]?.material.name || incidentMedium} · θ₀ = ${angle}° · ${text.normalizations[normalization]}`;
    return h(AnalysisWindow, { c },
        h(TiltedControls, { c, t, state, set, notices }),
        h(PlotArea, null, result
            ? h(ChartSurface, {
                c, hasData: true,
                buildOption: () => tiltedChart({ result, component, title, lambdaAxis: t.spectralAxis.nm, c, colors, bands }),
            })
            : h(CenteredMessage, { c, message: message || t.analysisEvaluation.computing })),
        h(ResultsSection, {
            c, label: dt.results, count: rows.length, countLabel: dt.rowCount,
            open: state.showTable, setOpen: value => set('showTable', value),
            actions: h(ExportMenu, {
                c, enabled: rows.length > 0, ...csv, labels: {
                    export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                    copied: dt.csvCopied, saved: dt.csvSaved,
                },
            }),
        }, h(ResultsGrid<(typeof rows)[number]>, { c, columns, rows })),
    );
}
