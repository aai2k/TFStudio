/**
 * Inhomogeneities & Interlayers — model graded-index regions in a thin-film
 * stack by SLICING them into N homogeneous sub-layers (Macleod 5th ed.,
 * "Inhomogeneous Layers"; the Marseille method uses a model for the layer
 * consisting of at least 10 homogeneous sublayers with linearly varying values
 * of n).
 *
 * Two grading mechanisms are supported:
 *
 *   1. INTERLAYERS — a graded transition layer INSERTED at the interface
 *      between two adjacent layers (or between the incident medium and the
 *      first layer / between the last layer and the substrate). Its material
 *      varies smoothly from layer-A material to layer-B material across its
 *      thickness, using a chosen profile.
 *
 *   Only interlayers between two materials are modelled. A single layer whose
 *   own n,k varies through its thickness is not: grading a material into
 *   itself gives its constant index.
 *
 * The mixing rule between two materials at fraction f ∈ [0,1] is LINEAR
 * (n_eff = (1-f)·n_A + f·n_B). This matches the Macleod-Marseille
 * "linearly varying n" convention. More sophisticated effective-medium
 * approximations (Bruggeman, Maxwell-Garnett, Lorentz-Lorenz) are not used: the
 * linear rule is the canonical starting point in the reference literature and
 * is the one the standard "10 sub-layers" guidance assumes.
 */

// ── Profile functions: t ∈ [0,1] → f ∈ [0,1] (B-fraction) ────────────────────

export const PROFILES: Record<string, (t: number) => number> = {
    /** Pure linear ramp — matches Macleod-Marseille. */
    linear:      (t) => t,
    /** Parabolic (concave): more A at start, ramp accelerates. */
    parabolic:   (t) => t * t,
    /** Inverse parabolic (convex): ramps fast then plateaus. */
    invParabolic:(t) => 1 - (1 - t) * (1 - t),
    /** Gentle exponential (e^3 scale, normalized to [0,1] at endpoints). */
    exponential: (t) => (Math.exp(t * 3) - 1) / (Math.exp(3) - 1),
    /** Sigmoid (logistic, slope 12 at midpoint, normalized to [0,1]). */
    sigmoid:     (t) => {
        const s = 1 / (1 + Math.exp(-12 * (t - 0.5)));
        const s0 = 1 / (1 + Math.exp( 6));       // value at t=0
        const s1 = 1 / (1 + Math.exp(-6));       // value at t=1
        return (s - s0) / (s1 - s0);
    },
};

export const PROFILE_IDS = Object.keys(PROFILES);

/**
 * Apply the named profile, falling back to linear if the id is unknown.
 */
export function applyProfile(profileId: string, t: number) {
    const f = PROFILES[profileId] || PROFILES.linear!;
    // Clamp to [0,1] defensively — profiles SHOULD already do this but we
    // want a hard guarantee for the mixing of the sublayers.
    const v = f(Math.max(0, Math.min(1, t)));
    return Math.max(0, Math.min(1, v));
}

// ── Graded sublayers, as a design the backend evaluates ──────────────────────

/**
 * Slice a graded transition between the materials `idA` and `idB` into N homogeneous
 * sublayers. Each is sampled at its MIDPOINT (t = (i+0.5)/N), so the piecewise-constant
 * approximation has O(1/N²) error against the continuous profile instead of O(1/N) for
 * left-edge sampling. A sublayer is a material of its own, a linear mix of the two at its
 * fraction: a definition `{ mixOf: [idA, idB], fraction }` of the design, which the backend's
 * material resolution reads (n = (1-f)·n_A + f·n_B, k mixed alike and held at 0 or more).
 *
 * @param {string}  idA        "before" material (f → 0)
 * @param {string}  idB        "after" material  (f → 1)
 * @param {number}  thickness  total interlayer thickness (nm); must be > 0
 * @param {string}  profile    one of PROFILE_IDS; default 'linear'
 * @param {number}  slices     sublayer count; clamped to ≥ 2
 * @param {string}  label      what the sublayers' ids start with
 * @returns {{ layers: {id:string, material:string, thickness:number, locked:boolean}[],
 *             materials: Object<string, object> }}
 */
export function gradedSlices(idA: string | undefined, idB: string | undefined, thickness: number, profile = 'linear', slices = 10, label = 'slice') {
    if (!(thickness > 0)) return { layers: [], materials: {} };
    const N = Math.max(2, Math.floor(slices));
    const dz = thickness / N;
    const layers = [];
    const materials: Record<string, { id: string; mixOf: (string | undefined)[]; fraction: number }> = {};
    for (let i = 0; i < N; i++) {
        const fraction = applyProfile(profile, (i + 0.5) / N);
        const id = `__ilMix:${label}:${i}`;
        materials[id] = { id, mixOf: [idA, idB], fraction };
        layers.push({ id: `__ilLayer:${label}:${i}`, material: id, thickness: dz, locked: false });
    }
    return { layers, materials };
}

// The enabled, positive-thickness interlayers by afterIndex. Later entries with the same index
// win; the window does not allow duplicates but tolerates them.
type Interlayer = { afterIndex: number; thickness: number; profile?: string; slices?: number; enabled?: boolean };
type Inhomogeneity = { interlayers?: Interlayer[] | null; backInterlayers?: Interlayer[] | null };
type Layer = { material?: string };

function interlayersByAfter(interlayers: Interlayer[]) {
    const byIndex = new Map<number, Interlayer>();
    for (const il of interlayers) {
        if (il.enabled === false) continue;
        if (!Number.isFinite(il.thickness) || il.thickness <= 0) continue;
        byIndex.set(il.afterIndex, il);
    }
    return byIndex;
}

/**
 * `layers`, as the design lists them, with the graded sublayers of each enabled interlayer
 * inserted: before the first layer (afterIndex -1, grading from `mediumInId`), between layers
 * i and i+1 (afterIndex i), and after the last (grading into `mediumOutId`). The thickness of
 * an interlayer is ADDED at the interface and does not come out of the layers beside it, as for
 * the extra layer a diffusion between two materials makes.
 *
 * @returns {{ layers: object[], materials: Object<string, object> }} the definitions of the
 *          sublayers' materials, to add to the design's `materials`
 */
export function expandWithInterlayers<T extends Layer>(layers: T[] | null | undefined, mediumInId: string | undefined, mediumOutId: string | undefined, interlayers: Interlayer[] | null | undefined, side = 'front') {
    const byIndex = interlayersByAfter(interlayers || []);
    if (!Array.isArray(layers) || layers.length === 0 || byIndex.size === 0) {
        return { layers: layers || [], materials: {} };
    }
    const out: (T | { id: string; material: string; thickness: number; locked: boolean })[] = [];
    const materials: Record<string, { id: string; mixOf: (string | undefined)[]; fraction: number }> = {};
    const add = (il: Interlayer, idA: string | undefined, idB: string | undefined, afterIndex: number) => {
        const slices = gradedSlices(idA, idB, il.thickness, il.profile, il.slices, `${side}:${afterIndex}`);
        out.push(...slices.layers);
        Object.assign(materials, slices.materials);
    };
    if (byIndex.has(-1)) add(byIndex.get(-1)!, mediumInId, layers[0]!.material, -1);
    layers.forEach((layer, i) => {
        out.push(layer);
        if (byIndex.has(i)) add(byIndex.get(i)!, layer.material, i + 1 < layers.length ? layers[i + 1]!.material : mediumOutId, i);
    });
    return { layers: out, materials };
}

// ── Interlayer specs ─────────────────────────────────────────────────────────

/**
 * Inhomogeneity spec — what gets stored in `design.inhomogeneity` or kept
 * locally in the window's state. Each interlayer entry:
 *   {
 *     afterIndex: -1 | 0 | 1 | ... | N-1
 *                       // -1     → between incident medium and layer 0
 *                       //  0..N-1 → between layer i and layer i+1 (or substrate at N-1)
 *     thickness:  nm
 *     profile:    'linear' | 'parabolic' | 'invParabolic' | 'exponential' | 'sigmoid'
 *     slices:     integer ≥ 2 (default 10)
 *     enabled:    bool (default true)
 *   }
 */

export function emptyInhomogeneity() {
    return { interlayers: [], backInterlayers: [] };
}

export function cloneInhomogeneity<T extends Interlayer>(inh: { interlayers?: T[] | null; backInterlayers?: T[] | null } | null | undefined): { interlayers: T[]; backInterlayers: T[] } {
    if (!inh) return emptyInhomogeneity();
    return {
        interlayers:     (inh.interlayers     || []).map(il => ({ ...il })),
        backInterlayers: (inh.backInterlayers || []).map(il => ({ ...il })),
    };
}

/**
 * Enumerate the (label, afterIndex) pairs that the UI should show as available
 * interface rows. The result is a stable list of N+1 entries (between every
 * adjacent pair, including media boundaries). `numberOf(i)` is the number the
 * labels give layer i, by default its position in `layers` counted from 1.
 *
 *   afterIndex = -1            → label "Inc → L<numberOf(0)>"
 *   afterIndex in [0..N-2]     → label "L<numberOf(i)> → L<numberOf(i+1)>"
 *   afterIndex = N-1           → label "L<numberOf(N-1)> → Sub"
 */
export function enumerateInterfaces(layers: unknown[] | null | undefined, mediumInName = 'Inc', mediumOutName = 'Sub', numberOf = (i: number) => i + 1) {
    const out: { afterIndex: number; label: string }[] = [];
    const N = layers?.length || 0;
    if (N === 0) return out;
    out.push({ afterIndex: -1, label: `${mediumInName} → L${numberOf(0)}` });
    for (let i = 0; i < N - 1; i++) {
        out.push({ afterIndex: i, label: `L${numberOf(i)} → L${numberOf(i + 1)}` });
    }
    out.push({ afterIndex: N - 1, label: `L${numberOf(N - 1)} → ${mediumOutName}` });
    return out;
}

/**
 * Total added thickness across all enabled interlayers — useful for the UI
 * status bar and for warnings when the user is about to insert an
 * unreasonable amount of extra physical thickness.
 */
export function totalInterlayerThickness(inh: Inhomogeneity | null | undefined) {
    if (!inh) return 0;
    let sum = 0;
    for (const il of [...(inh.interlayers || []), ...(inh.backInterlayers || [])]) {
        if (il.enabled === false) continue;
        if (Number.isFinite(il.thickness) && il.thickness > 0) sum += il.thickness;
    }
    return sum;
}
