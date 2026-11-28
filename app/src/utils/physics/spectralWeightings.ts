/**
 * Spectral weighting library — sources × detectors → weighting w(λ).
 *
 * The Integral Values tool computes
 *
 *     C̄ = ∫ C(λ)·w(λ) dλ  /  ∫ w(λ) dλ
 *
 * where C(λ) is one of T/R/A. Real measurement chains have *two* spectral
 * factors: the **source SPD** S(λ) (what light hits the sample) and the
 * **detector responsivity** D(λ) (what the receiver does with it). The
 * end-to-end weighting is their product
 *
 *     w(λ) = S(λ) · D(λ)
 *
 * This file is the catalog of built-in sources and detectors, plus the
 * `composeWeighting(...)` factory that produces an integralValues-compatible
 * weighting from any combination.
 *
 * Built-in sources:
 *   - D65    — CIE 15:2004 Table T.1, 380–780 nm
 *   - D50    — CIE 15:2004 (ICC profile values), 380–780 nm
 *   - A      — CIE Planckian formula, Tc ≈ 2856 K (any λ > 0)
 *   - AM1.5G — ASTM G173-03 / NREL, 280–2500 nm
 *   - E      — equal-energy (S(λ) ≡ 1), unbounded
 *   - blackbody — Planck's law at user-supplied T_K, unbounded
 *   - custom — user table [[λ, value], …]
 *
 * Built-in detectors:
 *   - photopic — CIE 1924 V(λ) = ȳ-CMF, 380–780 nm
 *   - flat     — D(λ) ≡ 1, unbounded   (i.e. "no detector / pure source")
 *   - custom   — user table
 *
 * Provenance: see colorimetry.js (D65/D50/A/V(λ)) and solarSpectrum.js
 * (AM1.5G). All tables are CC0 / public domain.
 */

import {
    illuminantSPD,
    photopicV,
    PHOTOPIC_RANGE_NM,
    D65_RANGE_NM,
    D50_RANGE_NM,
} from './colorimetry.js';
import { solarIrradianceAt, SOLAR_RANGE_NM } from './solarSpectrum.js';
import type en from '../../constants/locales/en.js';
type Spec = { id?: string; T?: number; table?: number[][] | null; label?: string };
type Resolved = { sampler: (lambda: number) => number; lamMin: number; lamMax: number; label: string; rawTable?: number[][] };
type CatalogEntry = { id: string; name?: string; descTr?: string; labelTr?: string; lamMin?: number | null; lamMax?: number | null; needsT?: boolean };

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Planck's law, relative intensity (no absolute normalization).
 *  Returns spectral radiance B_λ(λ, T) up to a constant factor. */
export function planckSPD(lambda_nm: number, T_K: number) {
    if (!(T_K > 0)) return 0;
    const c2 = 1.4388e7; // hc/k in nm·K
    const lam5 = Math.pow(lambda_nm, 5);
    return 1 / (lam5 * (Math.exp(c2 / (lambda_nm * T_K)) - 1));
}

/** Linear interpolation on a sorted [λ, value] table; out-of-range = 0. */
function tableSampler(table: number[][] | null | undefined) {
    if (!table?.length) return () => 0;
    const lams = new Float64Array(table.length);
    const vals = new Float64Array(table.length);
    for (let i = 0; i < table.length; i++) { lams[i] = table[i]![0]!; vals[i] = table[i]![1]!; }
    const lo = lams[0]!, hi = lams[lams.length - 1]!;
    return (lam: number) => {
        if (lam < lo || lam > hi) return 0;
        let l = 0, r = lams.length - 1;
        while (l + 1 < r) {
            const m = (l + r) >> 1;
            if (lams[m]! <= lam) l = m; else r = m;
        }
        const t = (lam - lams[l]!) / (lams[r]! - lams[l]! || 1);
        return vals[l]! * (1 - t) + vals[r]! * t;
    };
}

// ── Source catalog ───────────────────────────────────────────────────────────

/**
 * BUILTIN_SOURCES — UI-facing list. Each entry has `{ id, label, lamMin, lamMax,
 * needsT? }`. `needsT` flags entries that take a user temperature parameter
 * (blackbody only). Bounds are the meaningful range; analytic sources (A, E,
 * blackbody) are sampled wherever asked but typically bounded by the user band.
 */
export const BUILTIN_SOURCES = [
    { id: 'D65',       name: 'D65',                    descTr: 'd65',          lamMin: D65_RANGE_NM[0],   lamMax: D65_RANGE_NM[1]   },
    { id: 'D50',       name: 'D50',                    descTr: 'd50',          lamMin: D50_RANGE_NM[0],   lamMax: D50_RANGE_NM[1]   },
    { id: 'A',         name: 'A',                      descTr: 'incandescent', lamMin: 200,               lamMax: 4000              },
    { id: 'AM1.5G',    name: 'AM1.5G (ASTM G173-03)',                          lamMin: SOLAR_RANGE_NM[0], lamMax: SOLAR_RANGE_NM[1] },
    { id: 'E',         name: 'E',                      descTr: 'equalEnergy',  lamMin: 0,                 lamMax: 1e9               },
    { id: 'blackbody',                                 labelTr: 'blackbody',   lamMin: 0,                 lamMax: 1e9, needsT: true },
    { id: 'custom',                                    labelTr: 'customTable', lamMin: null,              lamMax: null              },
];

/**
 * Display name for a source, detector or illuminant. `tr` is t.illuminants.
 * A standard designation lives in `name` and is never translated; `descTr`
 * names the description that follows it, `labelTr` a label that is all words.
 */
export function describedLabel(entry: CatalogEntry, tr: typeof en.illuminants) {
    if (entry.labelTr) return tr[entry.labelTr as keyof typeof tr];
    return entry.descTr ? `${entry.name} (${tr[entry.descTr as keyof typeof tr]})` : entry.name;
}

/**
 * BUILTIN_DETECTORS — UI-facing list. Same shape as BUILTIN_SOURCES.
 */
export const BUILTIN_DETECTORS = [
    { id: 'photopic', labelTr: 'photopic',    lamMin: PHOTOPIC_RANGE_NM[0], lamMax: PHOTOPIC_RANGE_NM[1] },
    { id: 'flat',     labelTr: 'flat',        lamMin: 0,                    lamMax: 1e9                  },
    { id: 'custom',   labelTr: 'customTable', lamMin: null,                 lamMax: null                 },
];

// ── Spec resolution ───────────────────────────────────────────────────────────

/**
 * Sort+wrap a user table into the common `{sampler, lamMin, lamMax, label,
 * rawTable}` shape shared by custom sources and custom detectors. Returns
 * null for an empty/missing table so the caller can apply its own fallback.
 */
function resolveCustomTable(spec: Spec, fallbackLabel: string): Resolved | null {
    if (!spec.table?.length) return null;
    const sorted = [...spec.table].sort((a, b) => a[0]! - b[0]!);
    return {
        sampler: tableSampler(sorted),
        lamMin:  sorted[0]![0]!,
        lamMax:  sorted[sorted.length - 1]![0]!,
        label:   spec.label || fallbackLabel,
        rawTable: sorted,
    };
}

// The integration range comes from the BUILTIN_SOURCES metadata.
// The resolvers run inside the optimizer as well as the UI, so they have no
// locale. `label` here is the standard designation, which is what the integral
// formula wants to read ("T(λ) × D65"); the described form for a picker comes
// from describedLabel above.
function resolveIlluminantSource(spec: Spec): Resolved {
    const meta = BUILTIN_SOURCES.find(s => s.id === spec.id)!;
    return {
        sampler: (lam) => illuminantSPD(spec.id!, lam),
        lamMin: meta.lamMin!, lamMax: meta.lamMax!,
        label:  meta.name!,
    };
}

function resolveSolarSource(): Resolved {
    return {
        sampler: solarIrradianceAt,
        lamMin: SOLAR_RANGE_NM[0]!, lamMax: SOLAR_RANGE_NM[1]!,
        label:  'AM1.5G',
    };
}

function resolveBlackbodySource(spec: Spec): Resolved {
    const T = Number.isFinite(spec.T) ? spec.T! : 5778;
    return {
        sampler: (lam) => planckSPD(lam, T),
        lamMin: 0, lamMax: 1e9,
        label:  `Blackbody ${Math.round(T)} K`,
    };
}

const SOURCE_RESOLVERS: Record<string, (spec: Spec) => Resolved | null> = {
    D65: resolveIlluminantSource,
    D50: resolveIlluminantSource,
    A: resolveIlluminantSource,
    E: resolveIlluminantSource,
    'AM1.5G': resolveSolarSource,
    blackbody: resolveBlackbodySource,
    custom: (spec) => resolveCustomTable(spec, 'Custom source'),
};

/**
 * A *spec* describes the user's choice on one slot. Shape:
 *   { id: 'D65' | 'D50' | 'A' | 'AM1.5G' | 'E' | 'blackbody' | 'custom',
 *     T?:     number,             // K, required for blackbody
 *     table?: [[λ_nm, value], …]} // required for custom
 *
 * Resolves to `{ sampler: (lam)=>value, lamMin, lamMax, label }`.
 */
export function resolveSourceSpec(spec: Spec | null | undefined): Resolved {
    if (!spec || !spec.id) return resolveSourceSpec({ id: 'E' });
    const resolver = SOURCE_RESOLVERS[spec.id];
    return (resolver && resolver(spec)) || resolveSourceSpec({ id: 'E' });
}

function resolvePhotopicDetector(): Resolved {
    return {
        sampler: photopicV,
        lamMin:  PHOTOPIC_RANGE_NM[0]!, lamMax: PHOTOPIC_RANGE_NM[1]!,
        label:   'Photopic V(λ)',
    };
}

function resolveFlatDetector(): Resolved {
    return {
        sampler: () => 1,
        lamMin:  0, lamMax: 1e9,
        label:   'Flat (unity)',
    };
}

const DETECTOR_RESOLVERS: Record<string, (spec: Spec) => Resolved | null> = {
    photopic: resolvePhotopicDetector,
    flat: resolveFlatDetector,
    custom: (spec) => resolveCustomTable(spec, 'Custom detector'),
};

/**
 * Same shape as resolveSourceSpec but for the detector slot.
 *   { id: 'photopic' | 'flat' | 'custom', table?: [[λ, value], …] }
 */
export function resolveDetectorSpec(spec: Spec | null | undefined): Resolved {
    if (!spec || !spec.id) return resolveDetectorSpec({ id: 'flat' });
    const resolver = DETECTOR_RESOLVERS[spec.id];
    return (resolver && resolver(spec)) || resolveDetectorSpec({ id: 'flat' });
}

// ── Composer ──────────────────────────────────────────────────────────────────

/**
 * Build an integralValues-compatible weighting from a source + detector + optional
 * user-imposed band. The effective band is the intersection of the source range,
 * the detector range, and the user band (if any); `range` is the intersection of
 * the source and detector ranges alone, in nm. A user band outside `range`
 * leaves the effective band empty (lamMin ≥ lamMax).
 *
 * @param {{source?:object, detector?:object, band?:[number,number], label?:string}} opts
 * @returns {{id,label,reference,kind,lamMin,lamMax,range,sampler,source,detector}}
 */
export function composeWeighting({ source, detector, band, label }: { source?: Spec; detector?: Spec; band?: [number, number]; label?: string } = {}) {
    const S = resolveSourceSpec(source || { id: 'E' });
    const D = resolveDetectorSpec(detector || { id: 'flat' });

    const range: [number, number] = [Math.max(S.lamMin, D.lamMin), Math.min(S.lamMax, D.lamMax)];
    let [lamMin, lamMax] = range;
    if (band && Number.isFinite(band[0])) lamMin = Math.max(lamMin, band[0]);
    if (band && Number.isFinite(band[1])) lamMax = Math.min(lamMax, band[1]);

    return {
        id:        'composed',
        kind:      'sampled',
        label:     label || `${S.label} × ${D.label}`,
        reference: `${S.label} × ${D.label}` + (band ? `  on ${band[0]}–${band[1]} nm` : ''),
        lamMin,
        lamMax,
        range,
        sampler:   (lam: number) => S.sampler(lam) * D.sampler(lam),
        source:    S,
        detector:  D,
    };
}
