import type { ResultsColumn } from '../../../ui/ResultsSection.js';
/**
 * The readout under the plot and the Results table, from the worker's numbers.
 *
 * Durations carry four significant figures, trailing zeros kept so 15.00 and
 * 15.42 read alike, and whole femtoseconds from a picosecond up.
 */

import type en from '../../../../constants/locales/en.js';

type Metrics = { flpFwhmFs: number; inputFwhmFs: number; outputFwhmFs: number; outputRmsFs: number;
    peakVsFlp: number; transformLimitedRatio: number; energyRatio: number; delayFs: number;
    residualGddFs2: number; residualTodFs3: number; inputBandwidthNm: number;
    outputBandwidthNm: number; outputTimeBandwidth: number };
export type Row = { quantity: string; value: number; format: (value: number) => string; unit: string | undefined };

const finite = (value: number) => Number.isFinite(value);
const duration = (value: number) => {
    if (!finite(value)) return '–';
    return Math.abs(value) >= 1000 ? value.toFixed(0) : value.toPrecision(4);
};
const fixed = (digits: number) => (value: number) => (finite(value) ? value.toFixed(digits) : '–');
const percent = (value: number) => (finite(value) ? (100 * value).toFixed(1) : '–');

/** The one line under the plot, as separate parts the window joins. */
export function readoutParts(metrics: Metrics, text: typeof en.pulseAnalysis) {
    return [
        text.readoutFlp(duration(metrics.flpFwhmFs)),
        text.readoutOut(duration(metrics.outputFwhmFs)),
        text.readoutPeak(percent(metrics.peakVsFlp)),
        text.readoutDelay(fixed(1)(metrics.delayFs)),
        text.readoutGdd(fixed(1)(metrics.residualGddFs2)),
    ];
}

/**
 * Every number the run produced, one row each, for the Results strip and CSV.
 * A row holds the raw value and how it is shown, so the CSV keeps every digit.
 * `units` is t.units.
 */
export function resultsTable(view: { metrics: Metrics; chirped: boolean }, text: typeof en.pulseAnalysis, units: Partial<typeof en.units> = {}) {
    const m = view.metrics;
    const rows = [
        { quantity: text.rowFlp, value: m.flpFwhmFs, format: duration, unit: units.fs },
        ...(view.chirped ? [{ quantity: text.rowInput, value: m.inputFwhmFs, format: duration, unit: units.fs }] : []),
        { quantity: text.rowOutput, value: m.outputFwhmFs, format: duration, unit: units.fs },
        { quantity: text.rowRms, value: m.outputRmsFs, format: duration, unit: units.fs },
        { quantity: text.rowPeak, value: 100 * m.peakVsFlp, format: fixed(1), unit: '%' },
        { quantity: text.rowTransformLimit, value: 100 * m.transformLimitedRatio, format: fixed(1), unit: '%' },
        { quantity: text.rowEnergy, value: 100 * m.energyRatio, format: fixed(1), unit: '%' },
        { quantity: text.rowDelay, value: m.delayFs, format: fixed(1), unit: units.fs },
        { quantity: text.rowGdd, value: m.residualGddFs2, format: fixed(1), unit: units.fs2 },
        { quantity: text.rowTod, value: m.residualTodFs3, format: duration, unit: units.fs3 },
        { quantity: text.rowInputBand, value: m.inputBandwidthNm, format: fixed(1), unit: units.nm },
        { quantity: text.rowOutputBand, value: m.outputBandwidthNm, format: fixed(1), unit: units.nm },
        { quantity: text.rowTbp, value: m.outputTimeBandwidth, format: fixed(3), unit: '' },
    ];
    const columns: ResultsColumn<Row>[] = [
        { key: 'quantity', label: text.quantityColumn, align: 'left' },
        { key: 'value', label: text.valueColumn, fmt: (value: number, row: Row) => row.format(value) },
        { key: 'unit', label: text.unitColumn, align: 'left' },
    ];
    return { columns, rows };
}
