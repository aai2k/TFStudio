import { monteCarloCorridor, monteCarloPlotX, monteCarloViewAxis, monteCarloViewLabel } from './viewModel.js';
import type en from '../../../../constants/locales/en.js';
import type { CompletedMonteCarloView, MonteCarloResult } from './monteCarloTypes.js';
import type { buildSpectralSpread } from './trialModel.js';

type Spread = ReturnType<typeof buildSpectralSpread>;
type Summary = {
    label: string;
    spread: Spread | null;
    format: (value: number | null | undefined) => string;
    xUnit: string;
};

const formatPercent = (value: number | null | undefined) => value == null ? '—' : (value * 100).toFixed(2) + '%';

function summarizeView(completed: CompletedMonteCarloView, corridorSigma: number) {
    const { view, spread } = completed;
    const { lower, upper } = monteCarloCorridor(spread, view, corridorSigma);
    const x = monteCarloPlotX(view, spread.x);
    let sumSigma = 0;
    let sumWidth = 0;
    let peak = -1;
    let peakAt: number | null = null;
    let count = 0;
    for (let i = 0; i < spread.stdev.length; i++) {
        const sigma = spread.stdev[i];
        const lo = lower[i], hi = upper[i];
        if (sigma == null || lo == null || hi == null) continue;
        count++;
        sumSigma += sigma;
        sumWidth += hi - lo;
        if (sigma <= peak) continue;
        peak = sigma;
        peakAt = x[i]!;
    }
    return count ? { meanSig: sumSigma / count, meanWidth: sumWidth / count, maxSig: peak, maxLam: peakAt } : null;
}

export function trialViewSummary({ result, selectedView, legacy, corridorSigma, t }: {
    result: MonteCarloResult; selectedView?: CompletedMonteCarloView; legacy: Spread; corridorSigma: number; t: typeof en;
}): Summary {
    if (!selectedView) {
        const isSpectrum = !!result.lambda?.length;
        return { label: isSpectrum ? result.char : '', spread: isSpectrum ? legacy : null, format: formatPercent, xUnit: t.units.nm };
    }
    const axis = monteCarloViewAxis(selectedView.view, t, selectedView.spread);
    return {
        label: monteCarloViewLabel(selectedView.view, t),
        spread: summarizeView(selectedView, corridorSigma),
        format: value => value == null ? '—' : `${Number(value.toPrecision(5))} ${axis.yUnit}`,
        xUnit: axis.xUnit,
    };
}
