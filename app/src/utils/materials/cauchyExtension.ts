export type Band = [number, number];
export type Extension = { range: Band; fitTo: number; fitFrom: number; step: number };
export type Point = [number, number, number];
export type Tail = { rows: Point[]; rms: number; count: number; slope: number; absorbing: boolean };
type Failure = 'fitBand' | 'step' | 'tooMany' | 'invalidIndex';
const MAX_ROWS = 100000;

// Macleod, Thin-Film Optical Filters, 5th ed., p. 421, Cauchy expression
// preceding Eq. (11.18), C = 0. Fit n - n_edge against the change in
// 1 / lambda² (micrometres), with zero intercept so the join is exact.
function cauchy(rows: number[][], edge: number[]) {
    const w = edge[0]!, index = edge[1]!;
    const x = (nm: number) => (1000 / nm) ** 2 - (1000 / w) ** 2;
    let xx = 0, xy = 0;
    for (const point of rows) {
        const delta = x(point[0]!);
        xx += delta * delta;
        xy += delta * (point[1]! - index);
    }
    const slope = xy / xx;
    const n = (nm: number) => index + slope * x(nm);
    const sum = rows.reduce((v, row) => v + (n(row[0]!) - row[1]!) ** 2, 0);
    return { n, slope, rms: Math.sqrt(sum / rows.length) };
}

function grid(edge: number, target: number, step: number) {
    const intervals = Math.abs(target - edge) / step;
    // Do not add a near-duplicate endpoint when decimal steps divide the range.
    const count = Math.max(1, Math.ceil(intervals - 4 * Number.EPSILON * intervals));
    const increment = target > edge ? step : -step;
    const points: number[] = [];
    let prev = edge;
    for (let i = 1; i <= count; i++) {
        const nm = i === count ? target : Number((edge + i * increment).toPrecision(15));
        if (increment * (nm - prev) <= 0) return null;
        points.push(nm);
        prev = nm;
    }
    return points;
}

function tail(table: number[][], target: number, inner: number, step: number, left: boolean): Tail | Failure {
    if (!(inner >= table[0]![0]! && inner <= table.at(-1)![0]!)) return 'fitBand';
    const fit = table.filter(row => left ? row[0]! <= inner : row[0]! >= inner);
    if (fit.length < 2) return 'fitBand';
    const edge = left ? table[0]! : table.at(-1)!;
    const wavelengths = grid(edge[0]!, target, step);
    if (!wavelengths) return 'step';
    if (left) wavelengths.reverse();
    const { n, slope, rms } = cauchy(fit, edge);
    const k = Math.max(0, edge[2] ?? 0);
    const rows = wavelengths.map((nm): Point => [nm, n(nm), k]);
    if (rows.some(([, index]) => !Number.isFinite(index) || index <= 0)) return 'invalidIndex';
    return { rows, slope, rms, count: fit.length, absorbing: fit.some(row => (row[2] ?? 0) > 0) };
}

export function extendTable(table: number[][], { range: [lo, hi], step, fitFrom, fitTo }: Extension) {
    const low = table[0]![0]!, high = table.at(-1)![0]!;
    if (!(Number.isFinite(step) && step > 0)) return 'step';
    if (Math.ceil((low - lo) / step) + Math.ceil((hi - high) / step) > MAX_ROWS) return 'tooMany';
    const left = lo < low ? tail(table, lo, fitTo, step, true) : undefined;
    if (typeof left === 'string') return left;
    const right = hi > high ? tail(table, hi, fitFrom, step, false) : undefined;
    if (typeof right === 'string') return right;
    return { left, right, tabData: [...(left?.rows ?? []), ...table, ...(right?.rows ?? [])] };
}
