import { parseNumberStrict } from '../../../../utils/misc/numberParsing.js';
import { crossingLevel } from '../../../../utils/synthesis/qualifiers/bandScan.js';
import { fromNm, spectralRangeControl, toNm } from '../../../../utils/physics/spectralAxis.js';

export type WavelengthBand = readonly [number, number];
export type Extremum = { nm: number; value: number; peak: boolean };
export type LevelCrossing = { level: number; value: number; left: number | null; right: number | null; width: number | null };
export type BandMark = { nm: number } | { crossing: LevelCrossing; quantity: string };
export type Reading = Record<Metric, number | null> & { levels: LevelCrossing[] };
export type Metric = typeof METRICS[number];
export const METRICS = ['peak', 'peakAt', 'center', 'mean', 'minimum', 'minimumAt'] as const;
export const nmMetric = (key: Metric) => key === 'peakAt' || key === 'center' || key === 'minimumAt';

export function bandRangeText([low, high]: WavelengthBand, unit: string): [string, string] {
    const { start, end } = spectralRangeControl(unit, low, high);
    if (start > 0 && end > 0 && start !== end) return [String(start), String(end)];
    return [String(fromNm(low, unit)), String(fromNm(high, unit))];
}

export function parseBand(text: readonly [string | null, string | null], limits: WavelengthBand, unit = 'nm', band = limits): WavelengthBand | null {
    const [low, high] = limits;
    const [displayLow, displayHigh] = bandRangeText(limits, unit).map(Number);
    const read = (index: 0 | 1) => {
        const draft = text[index];
        if (draft === null) return band[index];
        const value = parseNumberStrict(draft);
        const nm = toNm(value, unit);
        if (nm < low && value === displayLow) return low;
        if (nm > high && value === displayHigh) return high;
        return nm;
    };
    const from = read(0), to = read(1);
    return from >= low && from < to && to <= high ? [from, to] : null;
}

export function parseLevels(raw: string, absolute: boolean): number[] | null {
    const parts = raw.includes(';') ? raw.split(';') : raw.split(',');
    const levels = parts.map(parseNumberStrict);
    const valid = levels.every(level => absolute ? level >= 0 && level <= 100 : level === crossingLevel({ level }));
    return valid ? [...new Set(levels)] : null;
}

export const formatReading = (value: number | null) => value == null ? '–' : String(Number(value.toPrecision(6)));

export function crossingWidth(row: LevelCrossing, unit: string) {
    if (row.left == null || row.right == null) return null;
    return unit === 'nm' ? row.width : Math.abs(fromNm(row.right, unit) - fromNm(row.left, unit));
}

/** A flat extremum is listed once at its middle sample. Endpoints and gaps have no two-sided extremum. */
export function sampledExtrema(lambda: number[], values: number[], [low, high]: WavelengthBand): Extremum[] {
    const found: Extremum[] = [];
    let i = 1;
    while (i < values.length - 1) {
        const start = i;
        const value = values[i]!;
        while (i + 1 < values.length && values[i + 1] === value) i++;
        const before = values[start - 1]!;
        const after = values[i + 1]!;
        const nm = lambda[Math.floor((start + i) / 2)]!;
        const peak = before < value && value > after;
        const valley = before > value && value < after;
        if (nm >= low && nm <= high && (peak || valley) && [before, value, after].every(Number.isFinite)) {
            found.push({ nm, value, peak });
        }
        i++;
    }
    return found;
}
