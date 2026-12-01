import { BASE_ENVIRONMENT } from '../../../../utils/environments/environments.js';
import { fromNm } from '../../../../utils/physics/spectralAxis.js';
import { xAxisTitle } from '../eFieldEvaluation/xScale.js';
import { yAxisTitle, yScaleOf } from '../eFieldEvaluation/yScale.js';
import { yScaleOf as spectrumScale } from '../opticalEvaluation/yScale.js';
import { autoYRange } from '../gdGddEvaluation/viewModel.js';
import type en from '../../../../constants/locales/en.js';
import type { CompletedMonteCarloView, ErrorAnalysisSession, MonteCarloView, MonteCarloViewSpread, RunResult } from './monteCarloTypes.js';

type Words = typeof en;
type ViewAxis = { xLabel: string; xUnit: string; yLabel: string; yUnit: string; min?: number; max?: number };
const DELAY_UNITS = { phase: null, gd: 'fs', gdd: 'fs2', tod: 'fs3', cdc: 'fsPerNm' } as const;

export const monteCarloViewKey = (view: MonteCarloView, environmentId: string) => JSON.stringify([environmentId, view]);

export function monteCarloViewEnvironment(snapshot: RunResult['snapshot'], id: string) {
    return snapshot.environments?.list.find(entry => entry.id === id)
        ?? (id === BASE_ENVIRONMENT ? { id, number: 1, name: null } : null);
}

export function monteCarloViewPayload(snapshot: RunResult['snapshot'], view: MonteCarloView, environmentId: string) {
    return {
        design: snapshot.design,
        useEmbeddedMaterials: snapshot.useEmbeddedMaterials,
        params: snapshot.params,
        options: snapshot.options,
        view,
        environment: environmentId === BASE_ENVIRONMENT ? null : snapshot.environments?.list.find(entry => entry.id === environmentId),
    };
}

export function monteCarloViewLabel(view: MonteCarloView, t: Words) {
    if (view.kind === 'spectrum') return `${view.char} ${view.polarization}`;
    if (view.kind === 'field') return t.errorAnalysis.views.field;
    const quantity = view.quantity === 'phase' ? t.gdgdd.phase : t.gdgdd.quantityShort[view.quantity];
    return `${quantity} ${view.response} ${view.polarization}`;
}

export function monteCarloViewAxis(view: MonteCarloView, t: Words, result?: Pick<MonteCarloViewSpread, 'xUnit' | 'axisRefNm'>): ViewAxis {
    if (view.kind === 'spectrum') {
        const unit = spectrumScale(view.yScale).short;
        const { min, max } = spectrumBounds(view.yScale);
        return {
            xLabel: t.spectralAxis[view.spectralUnit], xUnit: t.units[view.spectralUnit],
            yLabel: `${view.char} (${unit})`, yUnit: unit, min, max,
        };
    }
    if (view.kind === 'field') {
        const xUnit = result?.xUnit ?? view.xUnit;
        const xLabel = xAxisTitle({ id: xUnit, optical: xUnit !== 'nm' }, result?.axisRefNm ?? view.axisRefNm, t.eField);
        return {
            xLabel: t.errorAnalysis.nominalDepth(xLabel), xUnit: xUnit === 'OT' || xUnit === 'nm' ? t.units.nm : xUnit,
            yLabel: yAxisTitle(view.quantity, view.component), yUnit: yScaleOf(view.quantity).unit, min: 0,
        };
    }
    const axisKey = `${view.quantity}Axis` as const;
    const unit = DELAY_UNITS[view.quantity];
    return { xLabel: t.spectralAxis.nm, xUnit: t.units.nm, yLabel: t.gdgdd[axisKey], yUnit: unit ? t.units[unit] : '°' };
}

/** The engine reports every spectrum's coordinates in nm. */
export function monteCarloPlotX(view: MonteCarloView, x: number[]) {
    return view.kind === 'spectrum' && view.spectralUnit !== 'nm' ? x.map(nm => fromNm(nm, view.spectralUnit)) : x;
}

function spectrumBounds(unit: string | undefined): Pick<ViewAxis, 'min' | 'max'> {
    if (unit === 'dB') return { max: 0 };
    if (unit === 'OD') return { min: 0 };
    return { min: 0, max: unit === 'fraction' ? 1 : 100 };
}

export function monteCarloManualRange(view: MonteCarloView, session: ErrorAnalysisSession): readonly [number | null, number | null] | undefined {
    if (view.kind === 'spectrum' && !session.spectrumYAuto) {
        const display = spectrumScale(view.yScale).fromPercent;
        const first = display(session.spectrumYMin);
        const last = display(session.spectrumYMax);
        const [low, high] = view.yScale === 'OD' ? [last, first] : [first, last];
        if (low >= high) return undefined;
        return [Number.isFinite(low) ? low : null, Number.isFinite(high) ? high : null];
    }
    if (view.kind === 'delay' && !session.delayYAuto && (session.delayYMin ?? -Infinity) < (session.delayYMax ?? Infinity)) {
        return [session.delayYMin, session.delayYMax];
    }
    return undefined;
}

/** The mean ± kσ band, clipped only to the physical bounds of its quantity. */
export function monteCarloCorridor(spread: MonteCarloViewSpread, view: MonteCarloView, k: number) {
    const lower: (number | null)[] = [];
    const upper: (number | null)[] = [];
    const multiple = k > 0 ? k : 1;
    const bounds = view.kind === 'spectrum' ? spectrumBounds(view.yScale) : { min: view.kind === 'field' ? 0 : undefined, max: undefined };
    const { min = -Infinity, max = Infinity } = bounds;
    for (let i = 0; i < spread.x.length; i++) {
        const mean = spread.mean[i];
        const stdev = spread.stdev[i];
        lower.push(mean == null || stdev == null ? null : Math.max(min, Math.min(max, mean - multiple * stdev)));
        upper.push(mean == null || stdev == null ? null : Math.max(min, Math.min(max, mean + multiple * stdev)));
    }
    return { lower, upper };
}

/** Automatic dispersion bounds include the corridor and every curve being shown. */
export function monteCarloDelayRange(completed: CompletedMonteCarloView | undefined, corridorSigma: number, showEnvelope: boolean) {
    if (completed?.view.kind !== 'delay') return null;
    const { spread, view } = completed;
    const { lower, upper } = monteCarloCorridor(spread, view, corridorSigma);
    const envelope = showEnvelope ? [spread.envLower, spread.envUpper] : [];
    return autoYRange({ y: spread.theory.concat(spread.mean, lower, upper, ...envelope) });
}
