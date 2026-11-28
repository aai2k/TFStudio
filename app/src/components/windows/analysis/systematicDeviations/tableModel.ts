/**
 * The numbers behind whichever plot is on screen: the deviated spectrum against
 * the design in Single mode, and the swept grid itself in Sweep mode, one row
 * per parameter value and wavelength.
 */

import type en from '../../../../constants/locales/en.js';
export type Channel = 'T' | 'R' | 'A';
export type Spectrum = { lambda: number[] } & Record<Channel, number[]>;
export type SweepResult = { lambda: number[]; paramValues: number[]; T2D: number[][]; R2D: number[][]; A2D: number[][]; param?: string; paramName?: string; offsetUnit?: string; envId?: string };
type Column = { key: string; label: string; fmt: (value: number) => string; scale?: number };
const CHANNELS: Channel[] = ['T', 'R', 'A'];
const SWEEP_KEYS = { T: 'T2D', R: 'R2D', A: 'A2D' } as const;
// Fractions of 1, shown and written in percent.
const PERCENT = { fmt: (value: number | null | undefined) => (value == null ? '' : (value * 100).toFixed(4)), scale: 100 };

function channelsFor(channel: Channel | 'all') {
    return channel === 'all' ? CHANNELS : [channel];
}

export function deviationColumns(t: typeof en, channel: Channel | 'all') {
    const sd = t.systematicDeviations;
    const columns: Column[] = [{ key: 'lambda', label: t.spectralAxis.lambdaShort, fmt: value => value.toFixed(1) }];
    for (const key of channelsFor(channel)) {
        columns.push({ key: `${key}0`, label: `${key} ${sd.colBaseline}`, ...PERCENT });
        columns.push({ key, label: `${key} ${sd.colDeviated}`, ...PERCENT });
    }
    return columns;
}

export function deviationRows(baseline: Spectrum | null, deviated: Spectrum | null, channel: Channel | 'all') {
    if (!deviated?.lambda?.length) return [];
    const keys = channelsFor(channel);
    return deviated.lambda.map((lambda, index) => {
        const row: Record<string, number | null | undefined> = { lambda };
        for (const key of keys) {
            row[`${key}0`] = baseline ? baseline[key][index] : null;
            row[key] = deviated[key][index];
        }
        return row;
    });
}

export function sweepColumns(t: typeof en, channel: Channel | 'all') {
    const sd = t.systematicDeviations;
    return [
        { key: 'param', label: sd.colParam, fmt: (value: number) => String(Number(value.toPrecision(6))) },
        { key: 'lambda', label: t.spectralAxis.lambdaShort, fmt: (value: number) => value.toFixed(1) },
        ...channelsFor(channel).map(key => ({ key, label: `${key} (%)`, ...PERCENT })),
    ];
}

/** The swept grid flattened: one row per (parameter value, wavelength) pair. */
export function sweepRows(sweepResult: SweepResult | null, channel: Channel | 'all') {
    if (!sweepResult?.lambda?.length) return [];
    const keys = channelsFor(channel);
    const rows: Record<string, number | undefined>[] = [];
    sweepResult.paramValues.forEach((param, paramIndex) => {
        sweepResult.lambda.forEach((lambda, index) => {
            const row: Record<string, number | undefined> = { param, lambda };
            for (const key of keys) row[key] = sweepResult[SWEEP_KEYS[key]][paramIndex]![index];
            rows.push(row);
        });
    });
    return rows;
}
