import { monteCarloCorridor, monteCarloPlotX, monteCarloViewAxis, monteCarloViewLabel } from './viewModel.js';
import type en from '../../../../constants/locales/en.js';
import type { ResultsColumn } from '../../../ui/ResultsSection.js';
import type { CompletedMonteCarloView } from './monteCarloTypes.js';

const ordinate = (value: number | null) => value == null ? '' : Number(value.toPrecision(8)).toString();

export function statisticsColumns(t: typeof en, result: CompletedMonteCarloView | undefined, corridorSigma: number): ResultsColumn<ReturnType<typeof statisticsRows>[number]>[] {
    if (!result) return [];
    const ea = t.errorAnalysis;
    const { xLabel, yUnit } = monteCarloViewAxis(result.view, t, result.spread);
    const label = (name: string) => `${name} (${yUnit})`;
    const nominal = ea.chartTheoretical(monteCarloViewLabel(result.view, t));
    return [
        { key: 'x', label: xLabel, fmt: ordinate },
        { key: 'theory', label: label(nominal), fmt: ordinate },
        { key: 'mean', label: label(ea.colMean), fmt: ordinate },
        { key: 'stdev', label: label('σ'), fmt: ordinate },
        { key: 'lower', label: label(`−${corridorSigma}σ`), fmt: ordinate },
        { key: 'upper', label: label(`+${corridorSigma}σ`), fmt: ordinate },
        { key: 'envLower', label: label(ea.colMin), fmt: ordinate },
        { key: 'envUpper', label: label(ea.colMax), fmt: ordinate },
        { key: 'n', label: ea.validTrials },
    ];
}

export function statisticsRows(result: CompletedMonteCarloView | undefined, corridorSigma: number) {
    if (!result) return [];
    const { view, spread } = result;
    const { lower, upper } = monteCarloCorridor(spread, view, corridorSigma);
    return monteCarloPlotX(view, spread.x).map((x, i) => ({
        x,
        theory: spread.theory[i] ?? null,
        mean: spread.mean[i] ?? null,
        stdev: spread.stdev[i] ?? null,
        lower: lower[i] ?? null,
        upper: upper[i] ?? null,
        envLower: spread.envLower[i] ?? null,
        envUpper: spread.envUpper[i] ?? null,
        n: spread.validCounts[i] ?? 0,
    }));
}
