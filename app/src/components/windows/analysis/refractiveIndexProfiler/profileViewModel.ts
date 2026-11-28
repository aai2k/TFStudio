import type { computeRIProfile } from '../../../../utils/physics/thinFilmMath.js';

export type Profile = NonNullable<ReturnType<typeof computeRIProfile>>;
export type Region = { key: string; label: string; unit: string; z: number[]; n: number[]; k: number[];
    layerBounds: number[]; validLayers: Profile['validLayers']; totalThk: number };
type Units = Record<string, string>;
type Summary = { minN: number; maxN: number; coatThk: number; coatOpt: number; coatN: number };

// `units` is t.units; a region's row names its unit by key.
const singleColumns = (units: Units) => [
    { key: 'z', label: `z (${units.nm})`, align: 'left' as const, fmt: (v: number) => v.toFixed(1) },
    { key: 'n', label: 'n',                      fmt: (v: number) => v.toFixed(4) },
    { key: 'k', label: 'k',                      fmt: (v: number) => v.toFixed(5) },
];

const totalColumns = (units: Units) => [
    { key: 'region', label: 'region', align: 'left' as const, fmt: (v: string) => v },
    { key: 'z',      label: 'z',       align: 'left' as const, fmt: (v: number) => (+v).toFixed(3) },
    { key: 'unit',   label: 'unit',    align: 'left' as const, fmt: (v: string) => units[v] || '' },
    { key: 'n',      label: 'n',                       fmt: (v: number) => v.toFixed(4) },
    { key: 'k',      label: 'k',                       fmt: (v: number) => v.toFixed(5) },
];

function accumulateNRange(summary: Summary, values: number[]) {
    for (const value of values) {
        if (value < summary.minN) summary.minN = value;
        if (value > summary.maxN) summary.maxN = value;
    }
}

function accumulateCoating(summary: Summary, layers: Profile['validLayers']) {
    for (const layer of layers) {
        summary.coatThk += layer.d;
        summary.coatOpt += layer.n * layer.d;
        summary.coatN++;
    }
}

function buildTotalSummary(regions: Region[], hasProfile: boolean) {
    const summary = { minN: Infinity, maxN: -Infinity, coatThk: 0, coatOpt: 0, coatN: 0 };
    for (const region of regions) {
        accumulateNRange(summary, region.n || []);
        if (region.key !== 'substrate') {
            accumulateCoating(summary, region.validLayers || []);
        }
    }
    return {
        nRangeStr: hasProfile && isFinite(summary.minN)
            ? `${summary.minN.toFixed(3)} – ${summary.maxN.toFixed(3)}`
            : '—',
        totalThkStr: hasProfile ? summary.coatThk.toFixed(1) : '—',
        optThkStr: hasProfile ? summary.coatOpt.toFixed(1) : '—',
        layerCount: summary.coatN,
    };
}

function buildSingleSummary(profile: Profile | null | undefined) {
    return {
        nRangeStr: profile ? `${profile.minN.toFixed(3)} – ${profile.maxN.toFixed(3)}` : '—',
        totalThkStr: profile ? profile.totalThk.toFixed(1) : '—',
        optThkStr: profile ? profile.optThk.toFixed(1) : '—',
        layerCount: profile?.validLayers?.length ?? 0,
    };
}

export function buildProfileTable(isTotal: boolean, profile: Profile | null | undefined, regions: Region[], units: Units) {
    if (!isTotal) {
        return {
            columns: singleColumns(units),
            rows: profile?.z
                ? profile.z.map((z, i) => ({ z, n: profile.n[i], k: profile.k[i] }))
                : [],
        };
    }

    const rows = [];
    for (const r of regions) {
        if (!r.z) continue;
        for (let i = 0; i < r.z.length; i++) {
            rows.push({ region: r.label, unit: r.unit, z: r.z[i], n: r.n[i], k: r.k[i] });
        }
    }
    return { columns: totalColumns(units), rows };
}

export function buildProfileViewModel(side: string, profile: Profile | null | undefined, regions: Region[], units: Units) {
    const isTotal = side === 'total';
    const hasProfile = isTotal ? regions.length > 0 : !!profile;
    const summary = isTotal
        ? buildTotalSummary(regions, hasProfile)
        : buildSingleSummary(profile);
    const table = buildProfileTable(isTotal, profile, regions, units);
    return { isTotal, hasProfile, ...summary, tableColumns: table.columns, tableRows: table.rows };
}
