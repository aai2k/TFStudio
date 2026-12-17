import { families, familyOf, pairLabel, symbols, type Curve, type Family, type Quantity, type Row } from './model.js';
import { constantsAt, type FitRecord } from './fitModel.js';
import { atWavelength, wrapDegrees, type Point } from './surfaceModel.js';

type Field =
    | { id: string; family: Family; constant?: 'n' | 'k'; quantity?: never }
    | { id: string; family?: never; constant?: never; quantity: Quantity; conditions: string };
export type SurfaceField = Field & { label: string; unit: string };
export type SurfaceRow = Row & { fits: Partial<Record<Family, FitRecord>> };

function conditions(curve: Curve) {
    const angular = familyOf(curve.quantity as Quantity) === 'ellipsometry';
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
    return { id: q + key, quantity: q, conditions: key, label: symbols[q] + ' · ' + detail, unit: familyOf(q) === 'ellipsometry' ? '°' : '%' };
}

export function surfaceFields(rows: SurfaceRow[], text: FieldText) {
    const fields = new Map<string, SurfaceField>();
    const fitted = families.filter(family => rows.some(row => row.fits[family]?.thickness != null));
    for (const family of fitted.length ? fitted : ['photometry'] as const) {
        fields.set(family, { id: family, family, label: text.thickness + ' · ' + pairLabel(family), unit: text.nm });
    }
    for (const family of families) {
        if (!rows.some(row => row.fits[family]?.fit)) continue;
        for (const constant of ['n', 'k'] as const) {
            const id = constant + '-' + family;
            fields.set(id, { id, family, constant, label: constant + ' · ' + pairLabel(family), unit: '' });
        }
    }
    for (const row of rows) for (const curve of Object.values(row.curves)) {
        if (curve.quantity === 'DEL' && curve.cosDelta) continue;
        const field = curveField(curve, text);
        fields.set(field.id, field);
    }
    return [...fields.values()];
}

function valueFor(row: SurfaceRow, field: Field, nm: number, center: number) {
    if (field.family) {
        const record = row.fits[field.family];
        return field.constant ? constantsAt(record?.fit, nm)?.[field.constant] ?? null : record?.thickness ?? null;
    }
    const curve = row.curves[field.quantity];
    if (!curve || JSON.stringify(conditions(curve)) !== field.conditions) return null;
    const value = atWavelength(curve, nm);
    if (value == null) return null;
    if (field.quantity === 'DEL') return wrapDegrees(value, center);
    return field.quantity === 'PSI' ? value : 100 * value;
}

export function surfacePoints(rows: SurfaceRow[], field: Field, nm: number, center: number) {
    const groups = new Map<string, Point & { count: number }>();
    const family = field.family;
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
    return { points: [...groups.values()], count, ambiguous: field.quantity === 'DEL' && high - low >= 180,
        outsideFitRange: field.constant && family && !count && rows.some(row => row.xy && row.fits[family]?.fit) };
}
