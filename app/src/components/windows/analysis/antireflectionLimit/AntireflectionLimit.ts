import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { useDesign } from '../../../../state/DesignContext.js';
import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { environmentDesign } from '../../../../utils/environments/environments.js';
import { useCurrentEnvironment } from '../../design/environments/currentEnvironment.js';
import { formatChartReadout } from '../../../ui/chartOptions.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { csvFromRows, ResultsGrid, ResultsSection, type ResultsColumn } from '../../../ui/ResultsSection.js';
import { AnalysisWindow, CenteredMessage, PlotArea } from '../chrome/layout.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import { LimitChart, type LimitResult, type LimitRow } from './LimitChart.js';
import { LimitControls, useLimitSession } from './LimitControls.js';

declare const React: typeof import('react');
const { createElement: h, useMemo } = React;

function inputError(input: { from: number; to: number; n0: number; nL: number; nH: number }, words: typeof en.antireflectionLimit) {
    if (input.to <= input.from) return words.bandOrder;
    if (input.to / input.from < 1.4) return words.bandRatio;
    if (input.nH <= input.nL || input.nL <= input.n0) return words.indexOrder;
    return null;
}

function useComparisonDesign() {
    const { hasActiveDesign } = useDesign();
    const { design } = useLiveDesign();
    const { id } = useCurrentEnvironment(design);
    return useMemo(() => hasActiveDesign ? environmentDesign(design, id) : null, [design, hasActiveDesign, id]);
}

function limitColumns(t: typeof en): ResultsColumn<LimitRow>[] {
    const words = t.antireflectionLimit;
    return [
        { key: 'cluster', label: words.cluster },
        { key: 'opticalThicknessNm', label: words.opticalThickness + ' (' + t.units.nm + ')',
            fmt: value => formatChartReadout(value) },
        { key: 'amotchkinaPercent', label: words.amotchkina + ' (%)', fmt: value => formatChartReadout(value) },
        { key: 'willeyPercent', label: words.willey + ' (%)', fmt: (value, row) => row.willeyExtrapolated
            ? h('span', { title: words.extrapolated }, formatChartReadout(value) + '*') : formatChartReadout(value) },
    ];
}

export function AntireflectionLimit({ c, t }: { c: Palette; t: typeof en; theme?: string }) {
    const [state, set] = useLimitSession();
    const design = useComparisonDesign();
    const { lambdaStart, lambdaEnd, n0, ns, nL, nH, b, clusters } = state;
    const input = useMemo(() => ({ from: lambdaStart, to: lambdaEnd, n0, ns, nL, nH, b, clusters, ...(design && { design }) }),
        [lambdaStart, lambdaEnd, n0, ns, nL, nH, b, clusters, design]);
    const error = inputError(input, t.antireflectionLimit);
    const evaluation = useAnalysisEvaluation<LimitResult, typeof input>(!error, 'antireflectionLimit', input);
    const current = !error && evaluation.payload === input;
    const completed = error ? null : evaluation.data;
    const result = completed?.currentDesign && evaluation.payload?.design !== input.design
        ? { ...completed, currentDesign: null } : completed;
    const rows = result?.rows ?? [];
    const columns = limitColumns(t);
    const csv = useCsvExport(() => current ? csvFromRows<LimitRow>([
        ...columns, { key: 'willeyExtrapolated', label: t.antireflectionLimit.extrapolatedColumn },
    ], rows) : null, () => 'antireflection-limit.csv');
    const dt = t.dataTable;
    return h(AnalysisWindow, { c },
        h(LimitControls, { c, t, state, set, floor: result?.rInfinityPercent, extrapolated: result?.willeyExtrapolated }),
        h(PlotArea, null, result
            ? h(LimitChart, { c, t, result, target: state.target })
            : h(CenteredMessage, { c, message: error || (current && evaluation.error
                ? evaluation.errorDetail || t.analysisEvaluation.failed : t.windowChrome.working) })),
        h(ResultsSection, { c, label: dt.results, count: rows.length, pending: !error && !current, countLabel: dt.rowCount,
            open: state.showTable, setOpen: value => set('showTable', value),
            actions: h(ExportMenu, { c, enabled: current && rows.length > 0, ...csv, labels: {
                export: dt.export, saveCsv: dt.saveCsv, copyCsv: dt.copyCsv, copied: dt.csvCopied, saved: dt.csvSaved,
            } }),
        }, h(ResultsGrid<LimitRow>, { c, columns, rows })),
    );
}
