import { solveLeastSquaresQR } from '../../../../utils/math/qrLeastSquares.js';
import { measuredCurveData } from '../../../../utils/io/spectrumTable.js';
import { families, symbols, type Curve, type Family, type Quantity, type Row, type XY } from './model.js';
import type { FitRecord } from './fitModel.js';

export type Point = { x: number; y: number; z: number };
type Field = { id: string; family?: Family; quantity?: Quantity; conditions?: string };
export type SurfaceField = Field & { label: string; unit: string };
export type SurfaceRow = Row & { fits: Partial<Record<Family, FitRecord>> };

function conditions(curve: Curve) {
    const angular = curve.quantity === 'PSI' || curve.quantity === 'DEL';
    return [curve.aoi ?? 0, angular ? '' : curve.pol || 'avg', curve.side || 'front',
        curve.quantity === 'DEL' ? curve.deltaConvention || 'azzam' : ''] as const;
}

type FieldText = { thickness: string; nm: string; front: string; back: string; average: string };
function curveField(curve: Curve, text: FieldText): SurfaceField {
    const q = curve.quantity as Quantity;
    const [angle, pol, side, delta] = conditions(curve);
    const key = JSON.stringify([angle, pol, side, delta]);
    const detail = [angle + '°', pol === 'avg' ? text.average : pol, side === 'back' ? text.back : text.front,
        delta === 'reversed' ? '360° − Δ' : delta].filter(Boolean).join(', ');
    return { id: q + key, quantity: q, conditions: key, label: symbols[q] + ' · ' + detail, unit: q === 'PSI' || q === 'DEL' ? '°' : '%' };
}

export function surfaceFields(rows: SurfaceRow[], text: FieldText) {
    const fields = new Map<string, SurfaceField>();
    const fitted = families.filter(family => rows.some(row => row.fits[family]?.thickness != null));
    for (const family of fitted.length ? fitted : ['photometry'] as const) {
        const pair = family === 'photometry' ? 'T / R' : 'Ψ / Δ';
        fields.set(family, { id: family, family, label: text.thickness + ' · ' + pair, unit: text.nm });
    }
    for (const row of rows) for (const curve of Object.values(row.curves)) {
        if (curve.quantity === 'DEL' && curve.cosDelta) continue;
        const field = curveField(curve, text);
        fields.set(field.id, field);
    }
    return [...fields.values()];
}

export const wrapDegrees = (value: number, center: number) => center + ((value - center + 180) % 360 + 360) % 360 - 180;

export function atWavelength(curve: Curve, nm: number) {
    if (curve.quantity === 'DEL' && curve.cosDelta) return null;
    const { x, y } = measuredCurveData(curve);
    if (!x.length || nm < x[0]! || nm > x.at(-1)!) return null;
    let low = 0, high = x.length - 1;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (x[middle]! < nm) low = middle + 1;
        else high = middle;
    }
    if (nm === x[low]) return y[low]!;
    const raw = y[low]! - y[low - 1]!;
    const change = curve.quantity === 'DEL' ? wrapDegrees(raw, 0) : raw;
    if (curve.quantity === 'DEL' && Math.abs(change) === 180) return null;
    return y[low - 1]! + change * (nm - x[low - 1]!) / (x[low]! - x[low - 1]!);
}

function valueFor(row: SurfaceRow, field: Field, nm: number, center: number) {
    if (field.family) return row.fits[field.family]?.thickness ?? null;
    const curve = field.quantity && row.curves[field.quantity];
    if (!curve || JSON.stringify(conditions(curve)) !== field.conditions) return null;
    const value = atWavelength(curve, nm);
    if (value == null) return null;
    if (field.quantity === 'DEL') return wrapDegrees(value, center);
    return field.quantity === 'PSI' ? value : 100 * value;
}

export function surfacePoints(rows: SurfaceRow[], field: Field, nm: number, center: number) {
    const groups = new Map<string, Point & { count: number }>();
    let low = Infinity, high = -Infinity, count = 0;
    for (const row of rows) {
        if (!row.xy) continue;
        const value = valueFor(row, field, nm, center);
        if (value === null || !Number.isFinite(value)) continue;
        const [x, y] = row.xy;
        const key = x.toFixed(8) + '/' + y.toFixed(8);
        const point = groups.get(key) ?? { x, y, z: 0, count: 0 };
        point.count++;
        point.z += (value - point.z) / point.count;
        groups.set(key, point);
        low = Math.min(low, value);
        high = Math.max(high, value);
        count++;
    }
    return { points: [...groups.values()], count, ambiguous: field.quantity === 'DEL' && high - low >= 180 };
}

const cross = (a: Point, b: Point, p: Point) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
export function hullOf(points: Point[]) {
    const sorted = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    function half(order: Point[]) {
        const edge: Point[] = [];
        for (const p of order) {
            while (edge.length >= 2 && cross(edge.at(-2)!, edge.at(-1)!, p) <= 0) edge.pop();
            edge.push(p);
        }
        return edge.slice(0, -1);
    }
    return [...half(sorted), ...half(sorted.reverse())];
}

export const terms = { plane: ['1', 'x', 'y'], radial: ['1', '(x² + y²)'], quadratic: ['1', 'x', 'y', 'x²', 'xy', 'y²'] };
export type Method = 'idw' | keyof typeof terms;
const powers = { plane: [0, 1, 1], radial: [0, 2], quadratic: [0, 1, 1, 2, 2, 2] };
function basis(method: keyof typeof terms, x: number, y: number) {
    if (method === 'plane') return [1, x, y];
    if (method === 'radial') return [1, x * x + y * y];
    return [1, x, y, x * x, x * y, y * y];
}

function inverseDistance(points: Point[], x: number, y: number) {
    let sum = 0, total = 0;
    for (const p of points) {
        const squared = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (!squared) return p.z;
        const weight = 1 / squared;
        sum += weight * p.z;
        total += weight;
    }
    return sum / total;
}

export function fitSurface(points: Point[], method: Method) {
    const hull = hullOf(points);
    if (hull.length < 3) return { error: 'fewPositions' } as const;
    if (method === 'idw') return { hull, predict: (x: number, y: number) => inverseDistance(points, x, y) };
    let scale = 0;
    for (const p of points) scale = Math.max(scale, Math.abs(p.x), Math.abs(p.y));
    const fit = solveLeastSquaresQR(points.map(p => basis(method, p.x / scale, p.y / scale)), points.map(p => p.z));
    if (!fit) return { error: 'underdetermined' } as const;
    const predict = (x: number, y: number) => basis(method, x / scale, y / scale)
        .reduce((z, term, i) => z + term * fit.solution[i]!, 0);
    const coefficients = fit.solution.map((v, i) => v / scale ** powers[method][i]!);
    return { hull, predict, coefficients, rms: Math.sqrt(fit.residualSumOfSquares / points.length) };
}

export type Triangle = [Point, Point, Point];
export function mesh(hull: Point[], predict: (x: number, y: number) => number) {
    const result: Triangle[] = [];
    const root = hull[0]!;
    const divisions = Math.max(2, Math.min(48, Math.floor(Math.sqrt(5500 / Math.max(1, hull.length - 2)))));
    for (let edge = 1; edge < hull.length - 1; edge++) {
        const a = hull[edge]!, b = hull[edge + 1]!;
        const rows = Array.from({ length: divisions + 1 }, (_, i) => Array.from({ length: divisions + 1 - i }, (_, j) => {
            const x = root.x + ((a.x - root.x) * i + (b.x - root.x) * j) / divisions;
            const y = root.y + ((a.y - root.y) * i + (b.y - root.y) * j) / divisions;
            return { x, y, z: predict(x, y) };
        }));
        for (let i = 0; i < divisions; i++) for (let j = 0; j < divisions - i; j++) {
            result.push([rows[i]![j]!, rows[i + 1]![j]!, rows[i]![j + 1]!]);
            if (i + j < divisions - 1) result.push([rows[i + 1]![j]!, rows[i + 1]![j + 1]!, rows[i]![j + 1]!]);
        }
    }
    return result;
}

export function sliceContour(triangle: Triangle, level: number): XY[] {
    const points: XY[] = [];
    for (let i = 0; i < 3; i++) {
        const a = triangle[i]!, b = triangle[(i + 1) % 3]!;
        if ((a.z < level) === (b.z < level)) continue;
        const fraction = (level - a.z) / (b.z - a.z);
        points.push([a.x + (b.x - a.x) * fraction, a.y + (b.y - a.y) * fraction]);
    }
    return points;
}
