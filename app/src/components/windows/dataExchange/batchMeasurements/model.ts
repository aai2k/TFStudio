import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { makeMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
import { defaultThicknessNm } from '../nkCharacterization/model.js';

export const quantities = ['T', 'R', 'PSI', 'DEL'] as const;
export const symbols = { T: 'T', R: 'R', PSI: 'Ψ', DEL: 'Δ' };
export const families = ['photometry', 'ellipsometry'] as const;
export const familyQuantities = { photometry: ['T', 'R'], ellipsometry: ['PSI', 'DEL'] } as const;
export type Quantity = typeof quantities[number];
export type Family = typeof families[number];
export type XY = [number, number];
export type Geometry = { shape: 'rectangle' | 'circle'; width: number; height: number };
export type Position = { id: string; number: number; xy: XY | null; refs: Partial<Record<Quantity, string>> };
export type FitSettings = { substrateId: string; substrateThicknessMm: number; thicknessNm: number; indexModel: string };
export type Worksheet = { geometry: Geometry; positions: Position[]; settings: FitSettings };
export type Curve = ReturnType<typeof makeMeasuredCurve> & { trimMin?: number | null; trimMax?: number | null };
export type Design = SavedDesign & {
    measuredCurves?: Curve[];
    measuredEllipsometry?: Curve[];
    batchMeasurements?: Worksheet;
};
export type Row = Position & { curves: Partial<Record<Quantity, Curve>> };

export function worksheet(design: Design): Worksheet {
    return design.batchMeasurements ?? {
        geometry: { shape: 'rectangle', width: 100, height: 100 },
        positions: [],
        settings: {
            substrateId: design.substrate?.material || 'BK7',
            substrateThicknessMm: design.substrate?.thickness ?? 1,
            thicknessNm: defaultThicknessNm(design),
            indexModel: 'cauchy',
        },
    };
}

export const label = (row: Position) => 'P' + String(row.number).padStart(2, '0');
export const familyOf = (q: Quantity): Family => q === 'T' || q === 'R' ? 'photometry' : 'ellipsometry';
export const pairLabel = (family: Family) => family === 'photometry' ? 'T / R' : 'Ψ / Δ';

export function library(design: Design) {
    const curves = [...(design.measuredCurves ?? []), ...(design.measuredEllipsometry ?? [])];
    return new Map(quantities.map(q => [q, curves.filter(curve => curve.quantity === q)]));
}

export function resolveRows(positions: Position[], curves: ReturnType<typeof library>): Row[] {
    const byQuantity = new Map([...curves].map(([q, list]) => [q, new Map(list.map(curve => [curve.id, curve]))]));
    return positions.map(row => {
        const assigned: Row['curves'] = {};
        for (const q of quantities) {
            const curve = byQuantity.get(q)?.get(row.refs[q] ?? '');
            if (curve) assigned[q] = curve;
        }
        return { ...row, curves: assigned };
    });
}

export function slots(row: Row, family: Family) {
    return familyQuantities[family].flatMap(q => row.curves[q] ? [row.curves[q]] : []);
}

export function polarToXY([radius, degrees]: XY): XY {
    const angle = degrees * Math.PI / 180;
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
}
export function xyToPolar([x, y]: XY): XY {
    return [Math.hypot(x, y), (Math.atan2(y, x) * 180 / Math.PI + 360) % 360];
}
export function dimensions(geometry: Geometry): XY {
    return [geometry.width, geometry.shape === 'circle' ? geometry.width : geometry.height];
}
export function inside(geometry: Geometry, [x, y]: XY) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const [w, h] = dimensions(geometry);
    const tolerance = Math.max(w, h) * 1e-12;
    return geometry.shape === 'circle' ? Math.hypot(x, y) <= w / 2 + tolerance
        : Math.abs(x) <= w / 2 + tolerance && Math.abs(y) <= h / 2 + tolerance;
}
export const number = (value: number, digits = 4) => String(Number(value.toFixed(digits)));

export type Pattern =
    | { type: 'grid'; columns: number; origin: XY; step: XY; serpentine: boolean }
    | { type: 'ring'; radius: number; start: number; step: number };
export function positionsFor(pattern: Pattern, count: number): XY[] {
    return Array.from({ length: count }, (_, index) => {
        if (pattern.type === 'ring') return polarToXY([pattern.radius, pattern.start + index * pattern.step]);
        const row = Math.floor(index / pattern.columns);
        const column = index % pattern.columns;
        const x = pattern.serpentine && row % 2 ? pattern.columns - 1 - column : column;
        return [pattern.origin[0] + x * pattern.step[0], pattern.origin[1] + row * pattern.step[1]];
    });
}
