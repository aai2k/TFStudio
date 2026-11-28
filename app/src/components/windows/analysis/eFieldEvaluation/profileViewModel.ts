import { depthScale } from './xScale.js';
import {
    componentOf, curveLabel, formatCell, incidentAmplitudeVpm, plotValue, yScaleOf,
} from './yScale.js';
import type en from '../../../../constants/locales/en.js';
export type FieldCurve = { z: number[]; e2: number[]; e2Tangential: number[]; e2Normal: number[]; layerBounds: number[]; nLayers: number };
export type FieldProfile = { validLayers: { n: [number, number]; nRef: number; d: number; materialId: string }[];
    side: string; incidentIndex: number | null; refLambda: number; s?: FieldCurve; p?: FieldCurve; avg?: FieldCurve };
export type Display = { quantity: string; component: string; xUnit: string };

// Which polarizations are drawn, in drawing order. Choosing avg shows the mean
// with the two polarizations behind it; choosing one shows only that one.
const CURVE_KEYS = { avg: ['avg', 's', 'p'], s: ['s'], p: ['p'] } as const;

/**
 * The curves on the plot, in the chosen quantity and component.
 *
 * `display` is `{ quantity, component, xUnit }` from the window's settings
 * menu. The engine returns each component as a fraction of the incident |E|²,
 * so an absolute reading needs the incident index, which the profile carries.
 * `z` comes back in the chosen depth unit, so the plot and the table place
 * every reading at the same coordinate.
 */
export function plottedCurves(profileData: FieldProfile | null | undefined, pol: string, tr: typeof en.eField, display: Display) {
    if (!profileData) return [];
    const { quantity, component } = display;
    const toAxis = plotValue(quantity, incidentAmplitudeVpm(profileData.incidentIndex));
    const toDepth = depthScale(profileData, display.xUnit).map;
    const key = componentOf(component).key as 'e2' | 'e2Tangential' | 'e2Normal';
    const polSuffix = { avg: tr.polSuffixAvg, s: tr.polSuffixS, p: tr.polSuffixP };
    return (CURVE_KEYS[pol as keyof typeof CURVE_KEYS] || CURVE_KEYS.avg)
        .map(curveKey => ({ curveKey, profile: profileData[curveKey] }))
        .filter(({ profile }) => profile?.[key] && profile.z)
        .map(({ curveKey, profile }) => ({
            key: curveKey,
            label: curveLabel(quantity, component, polSuffix[curveKey]),
            z: toDepth(profile!.z),
            y: profile![key].map(toAxis),
        }));
}

/**
 * The results table. Column headers carry the unit, so a file exported from
 * here is not read later as though it held percentages.
 */
export function buildProfileTable(profile: FieldProfile | null | undefined, pol: string, tr: typeof en.eField, display: Display) {
    const curves = plottedCurves(profile, pol, tr, display);
    if (!curves.length) return null;
    const unit = yScaleOf(display.quantity).unit;
    const depth = depthScale(profile, display.xUnit);
    const columns = [
        {
            key: 'z', label: tr.xColumns[depth.id as keyof typeof tr.xColumns], align: 'left' as const,
            fmt: (value: number | string | undefined) => (value as number).toFixed(depth.decimals),
        },
        ...curves.map((curve, index) => ({
            key: 'c' + index,
            label: `${curve.label} [${unit}]`,
            fmt: (value: number | string | undefined) => formatCell(display.quantity, value as number | undefined),
        })),
    ];
    const rows = curves[0]!.z.map((z, index) => {
        const row: Record<string, number | string | undefined> = { z };
        curves.forEach((curve, column) => { row['c' + column] = curve.y[index]; });
        return row;
    });
    return { columns, rows };
}
