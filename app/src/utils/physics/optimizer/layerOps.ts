/**
 * Layer-geometry operations — pure design-array transforms.
 *
 * PURE: no
 * TMM / eval / merit dependencies — just mirror a stack and insert/split/merge
 * layers. Used by the eval core (symmetric back-stack), DLS, and the scanners.
 */
type Layer = { id?: string | null; material: string; thickness: number; locked?: boolean };
type Design = { frontLayers?: Layer[]; backLayers?: Layer[]; surfaceMode?: string };

// Mirror a front stack into its physically-symmetric back stack.
// Storage convention: front is air→substrate (front[0]=air, front[last]=sub);
// back is substrate→exit (back[0]=sub, back[last]=exit). A mirror-symmetric
// coating has the SAME physical layer sequence outward from the substrate on
// both sides, so the back stack is the REVERSE of the front stack — not a
// plain copy. `idPrefix` keeps back-layer ids distinct from their front twins.
export function mirrorLayers<T extends { id?: string | null }>(front: T[] | null | undefined, idPrefix = 'b-') {
    return [...(front || [])].reverse().map(l => ({ ...l, id: `${idPrefix}${l.id}` }));
}

// ── Layer utilities ───────────────────────────────────────────────────────────

export function insertNeedle<T extends Design>(design: T, pos: number, materialId: string, deltaNm: number, side = 'front') {
    const key    = side === 'back' ? 'backLayers' : 'frontLayers';
    const layers = design[key] || [];
    const needle = {
        id:        `n${Math.random().toString(36).slice(2, 10)}`,
        material:  materialId,
        thickness: deltaNm,
        locked:    false,
    };
    const newLayers = [...layers.slice(0, pos), needle, ...layers.slice(pos)];
    const out = { ...design, [key]: newLayers };
    // In symmetric mode the back stack is a mirror of the front (Macleod §2.6.4
    // identical coating on both substrate faces). Keep the design consistent
    // even between optimizer passes that would rebuild it.
    if ((design?.surfaceMode === 'symmetric') && side === 'front') {
        out.backLayers = mirrorLayers(newLayers);
    }
    return out;
}

export function cleanupLayers<T extends Layer>(layers: T[], pruneNm = 5.0) {
    // Iterate merge + prune to a fixpoint. A single pass merged-then-pruned, but
    // pruning a thin layer can make its two same-material neighbours adjacent
    // (e.g. [H 100, L 3, H 100] → prune L → [H 100, H 100]) — those must then be
    // merged. Loop until a pass changes nothing (matching designCleaner's fixpoint).
    let cur = layers.map(l => ({ ...l }));
    for (let iter = 0; iter < 100; iter++) {
        const before = cur.length;
        const merged: T[] = [];
        for (const layer of cur) {
            const prev = merged[merged.length - 1];
            if (prev && !prev.locked && !layer.locked && prev.material === layer.material) {
                merged[merged.length - 1] = { ...prev, thickness: prev.thickness + layer.thickness };
            } else {
                merged.push({ ...layer });
            }
        }
        cur = merged.filter(l => l.locked || l.thickness >= pruneNm);
        if (cur.length === before) break;   // no merge and no prune this pass → stable
    }
    return cur;
}

export function bestNeedlePerPosition<T extends { pos: number; dMF: number }>(candidates: T[]) {
    const map = new Map<number, T>();
    for (const c of candidates) {
        if (!map.has(c.pos) || c.dMF < map.get(c.pos)!.dMF) map.set(c.pos, c);
    }
    return Array.from(map.values()).sort((a, b) => a.pos - b.pos);
}

// ── Intra-layer needle insertion ──────────────────────────────────────────────

// `cand` locates the insertion: { layerK, frac, materialId } (the same candidate
// object the scanners/GE runners produce). The host layer `layerK` is split at
// `frac` and a `materialId` needle of thickness `deltaNm` is inserted between the
// halves.
export function insertNeedleIntra<T extends Design>(design: T, cand: { layerK: number; frac: number; materialId: string }, deltaNm: number, side = 'front') {
    const { layerK, frac, materialId } = cand;
    const key    = side === 'back' ? 'backLayers' : 'frontLayers';
    const layers = design[key] || [];
    const host   = layers[layerK];
    if (!host) return design;
    const dk = host.thickness || 0;
    // The host halves are floored at 1e-3 nm, as scanners/perturbCtx.js floors
    // them, so the inserted geometry is the one the scan optimized. The needle
    // layer itself keeps thickness = deltaNm below.
    const d1 = Math.max(frac * dk, 1e-3);
    const d2 = Math.max((1 - frac) * dk, 1e-3);
    const mkId = () => `n${Math.random().toString(36).slice(2, 10)}`;
    const part1  = { ...host, id: mkId(), thickness: d1 };
    const needle = { id: mkId(), material: materialId, thickness: deltaNm, locked: false };
    const part2  = { ...host, id: mkId(), thickness: d2 };
    const newLayers = [...layers.slice(0, layerK), part1, needle, part2, ...layers.slice(layerK + 1)];
    const out = { ...design, [key]: newLayers };
    if ((design?.surfaceMode === 'symmetric') && side === 'front') {
        out.backLayers = mirrorLayers(newLayers);
    }
    return out;
}
