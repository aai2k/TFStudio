/**
 * The design's own curve behind each value column of a curve editor: the same
 * quantity, at the curve's angle, polarization and side, over the column's
 * span, in the column's units. It answers the first question about a typed or
 * edited curve, whether the design can reach it. A T, R or A column is its
 * spectrum over the span (designPreview.js); a Ψ or Δ column the Ellipsometry
 * window's spectral evaluation, Δ in the curve's own sign. The curves are
 * computed by the backend (the `designCurves` analysis): `backdropRequests`
 * says which, `designBackdrop` draws the answers in the table's units.
 */
import { measuredCurveData, nmToX, xToNm } from '../../../../utils/io/spectrumTable.js';
import { designSeriesKey, previewGrid } from '../spectrumExchange/designPreview.js';
import { columnSeries, isValueTable } from './curveTable.js';
import { fromStored } from './units.js';
import type { Table } from './curveTable.js';

type Conditions = { aoi?: number | null; pol?: string; side?: string; deltaConvention?: string };
type Curve = { lambda: number[]; values: number[] };

/** The conditions a new curve gets until its card says otherwise. */
export const NEW_CURVE_CONDITIONS = { aoi: 0, pol: 'avg', side: 'front', deltaConvention: 'azzam' };

/** A column's wavelengths in nm, ascending. */
function columnNm(table: Table, index: number) {
    return columnSeries(table, index).x
        .map(value => xToNm(value, table.xUnit))
        .filter(Number.isFinite)
        .sort((a, b) => a - b);
}

// A T, R or A column's request: the design's series over the span the curve shows.
function photometricRequest(nm: number[], quantity: string, conditions: Conditions) {
    const curve = { x: nm, y: nm, quantity, aoi: conditions.aoi ?? 0, pol: conditions.pol || 'avg' };
    const visible = measuredCurveData(curve);
    if (!visible.x.length) return null;
    return {
        kind: 'photometric', key: designSeriesKey(curve), aoi: curve.aoi,
        ...previewGrid(visible.x[0]!, visible.x[visible.x.length - 1]!),
    };
}

// A Ψ or Δ column's request.
function ellipsometricRequest(nm: number[], quantity: string, conditions: Conditions) {
    return {
        kind: 'ellipsometric', quantity, side: conditions.side || 'front', aoi: conditions.aoi ?? 0,
        deltaConvention: conditions.deltaConvention || 'azzam',
        ...previewGrid(nm[0]!, nm[nm.length - 1]!),
    };
}

/**
 * What the backend is asked for, one request per value column or null where there
 * is nothing to draw: a weighting or a gain, a column with no points, no design,
 * or a design material that is missing.
 */
export function backdropRequests(design: object | null | undefined, table: Table, conditions: Conditions, missing: string[] = []) {
    return table.columns.map((column, index) => {
        if (!design || missing.length || isValueTable(table.kind)) return null;
        const nm = columnNm(table, index);
        if (!nm.length) return null;
        return table.kind === 'ellipsometry'
            ? ellipsometricRequest(nm, column.quantity, conditions)
            : photometricRequest(nm, column.quantity, conditions);
    });
}

/**
 * One backdrop per value column, { x, y } in the table's units, or null where there
 * is none to draw: `curves` are the backend's answers to `backdropRequests`, each
 * `{ lambda, values }` or null where the design could not be evaluated.
 */
export function designBackdrop(table: Table, curves: Array<Curve | null> | null | undefined) {
    return table.columns.map((column, index) => {
        const curve = curves?.[index];
        if (!curve) return null;
        return {
            x: curve.lambda.map(lambda => nmToX(lambda, table.xUnit)),
            y: curve.values.map(value => fromStored(value, column.unit)),
        };
    });
}

// The shortest and longest wavelength of a column's points, in nm.
function spanNm(table: Table, index: number) {
    let low = Infinity;
    let high = -Infinity;
    for (const x of columnSeries(table, index).x) {
        const nm = xToNm(x, table.xUnit);
        if (nm < low) low = nm;
        if (nm > high) high = nm;
    }
    return `${low}/${high}`;
}

/**
 * What the backdrops depend on, as one string: the design aside, a change to a
 * value that leaves every column's span, quantity and unit as they were needs
 * no new evaluation.
 */
export function backdropKey(table: Table) {
    const spans = table.columns.map((column, index) => `${column.quantity}/${column.unit}/${spanNm(table, index)}`);
    return `${table.kind}|${table.xUnit}|${spans.join('|')}`;
}
