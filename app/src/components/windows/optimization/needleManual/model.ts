/**
 * The Needle Manual insertion window's model: its computation from insertion.js and the
 * backend, the P-function plot data builder, the selection's labels, and the refine that
 * polishes the stack after an insertion.
 */

import { mirrorLayers } from '../../../../utils/physics/optimizer.js';
import { DEFAULT_REFINE_METHOD } from '../../../../utils/optimizers/index.ts';
import { designWithPool } from '../../../../utils/synthesis/poolRequest.js';
import { matFriendlyName, matColor } from '../synthesisShared/synthesisHelpers.js';
import { refineOffThread } from '../synthesisShared/workerRefine.js';
import { evaluateOnAnalysisWorker } from '../../analysis/useAnalysisEvaluation.js';
import { candidateDepth, scanLayerNumber, profileOf, startingThickness } from './insertion.js';
import type { Candidate, ProfileAnswer } from './insertion.js';
import type en from '../../../../constants/locales/en.js';
import type { SavedDesign, SavedLayer, SavedMeritOperand } from '../../../../utils/io/newDesign.js';
type Design = Parameters<typeof profileOf>[1];
type Side = Parameters<typeof profileOf>[2];
type Operand = Parameters<typeof insertionRefineJob>[0][number];
type Scan = NonNullable<ReturnType<typeof profileOf>>;
type Words = (typeof en)['needleManual'];
type Pool = { id: string; mat?: object };
type Job = ReturnType<typeof insertionRefineJob>;
type Layer = SavedLayer & { material: string; thickness: number };
type Progress = { frontLayers: Layer[]; backLayers: Layer[]; mf: number | null; step: number; iters: number };

export {
    sideKey, enabledRows, runOperands, scanOperands, depthBoundaries, candidateDepth, insertForSelection, scanLayerNumber,
    resolveDRange,
} from './insertion.js';

// The answer of `promise`, or null when `signal` aborts first; the answer that comes after is
// dropped.
function unlessAborted<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T | null> {
    if (!signal) return promise;
    if (signal.aborted) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
        const abort = () => resolve(null);
        signal.addEventListener('abort', abort, { once: true });
        promise.then(
            (answer) => { signal.removeEventListener('abort', abort); resolve(answer); },
            (error) => { signal.removeEventListener('abort', abort); reject(error); },
        );
    });
}

/**
 * The profile scan in the backend, on `candidateMats`, the pool's { id, mat }. Resolves with
 * { scan }, scan null when no candidate is found, or null when `signal` aborts first; rejects
 * when the scan fails.
 */
export function profileScanOffThread({ operands, design, candidateMats, deltaNm, nIntra, side }: { operands: Operand[]; design: Design; candidateMats: Pool[]; deltaNm: number; nIntra: number; side: Side }, signal?: AbortSignal) {
    return unlessAborted(evaluateOnAnalysisWorker('needleProfile', {
        operands, design, deltaNm, nIntra, side,
        poolIds: candidateMats.map(p => p.id),
        poolMaterials: designWithPool(design, candidateMats).materials,
    }) as Promise<ProfileAnswer & { mf0: number | null }>, signal).then(answer => answer && { scan: profileOf(answer, design, side) });
}

/**
 * The starting thickness of `candidate`, from the backend's search. Resolves with the thickness
 * in nm, or null when `signal` aborts first; a search that fails starts the needle at `dMin`.
 */
export function startingThicknessOffThread({ operands, design, candidate, dMin, side }: { operands: Operand[]; design: Design; candidate: Candidate; dMin: number; side: Side }, signal?: AbortSignal) {
    return unlessAborted(evaluateOnAnalysisWorker('needleStart', {
        operands, design, candidate, dMin, side,
        poolMaterials: designWithPool(design, [{ id: candidate.materialId }]).materials,
    }).then(answer => (answer as { dNew: number }).dNew, () => dMin), signal)
        .then(found => found == null ? null : startingThickness({ found, design, candidate, dMin, side }));
}

// The optional pass after Apply: the app's default refinement method on the inserted stack, at
// most `iters` steps, no layer below `dMin` (nm). Like the scan, it scores every environment
// that is on.
export function insertionRefineJob(operands: SavedMeritOperand[], design: Design, dMin: number, iters: number) {
    return { method: DEFAULT_REFINE_METHOD, operands, design, iters, dMin };
}

// A symmetric design keeps its back stack the mirror of the front.
export function withMirroredBack<T extends Design>(design: T) {
    return design.surfaceMode === 'symmetric'
        ? { ...design, backLayers: mirrorLayers(design.frontLayers) }
        : design;
}

// Commits the inserted stack, then runs `job` on it off the UI thread. The
// insertion is the edit: undo steps back over it, and the synthesis windows
// see it. The refine only moves thicknesses on top of it, as transient writes,
// the way a Refinement run does: one per progress report with the best point
// so far, then the result, or the inserted stack again when there is none.
// `write(patch, opts)` writes to the design the pass started on; once
// `isCurrent()` says that design is no longer the active one, nothing more is
// written and this resolves null. Aborting `signal` ends the pass on the best
// point so far. Resolves with { mfBest }, the refined stack's merit, or
// { mfBest: null } when the insertion stays unrefined: stopped before the
// first point, or the refine threw. `onProgress` gets { step, iters, mf } for
// each preview written.
export async function refineAndCommit({ inserted, job, resolveMat, signal, isCurrent, write, onProgress }: { inserted: Design; job: Job; resolveMat: unknown; signal?: AbortSignal; isCurrent: () => boolean; write: (patch: { frontLayers: Design['frontLayers']; backLayers: Design['backLayers'] }, options?: { transient: boolean }) => void; onProgress?: (progress: Progress) => void }) {
    write({ frontLayers: inserted.frontLayers, backLayers: inserted.backLayers });
    const preview = (p: Progress) => {
        if (!isCurrent()) return;
        write({ frontLayers: p.frontLayers, backLayers: p.backLayers }, { transient: true });
        if (onProgress) onProgress(p);
    };
    let res = null;
    try {
        res = await refineOffThread<Layer, Design>(job, resolveMat, { signal, onProgress: preview });
    } catch (err) {
        console.error('[NeedleManual] refine failed, the insertion is kept unrefined:', err);
    }
    if (!isCurrent()) return null;
    const result = res ? withMirroredBack(res.design) : inserted;
    write({ frontLayers: result.frontLayers, backLayers: result.backLayers }, { transient: true });
    return { mfBest: res ? res.mfBest : null };
}

// The status line for a finished profile scan: the "already optimal" note when
// it found no candidate, else how many candidates it found and how many improve.
export function scanStatus(scan: Scan | null, tn: Words) {
    if (!scan) return tn.alreadyOptimal;
    const improving = scan.candidates.filter(cc => (cc.grad as number) < 0).length;
    return tn.scanDone(scan.candidates.length, improving);
}

// Build renderer-neutral P-function material curves, layer boundaries
// and material bands from a completed scan result. Materials are named and
// coloured as `design` resolves them.
export function buildPlotData(scan: Scan | null, design: Design | null = null) {
    if (!scan) return { materials: [], boundaries: [], bands: [], totalZ: 1 };
    const zb = scan.zb;
    const totalZ = zb[zb.length - 1] || 1;

    const byMat = new Map<string, (Candidate & { z: number })[]>();
    for (const cand of scan.candidates) {
        const z = candidateDepth(cand, zb);
        const entry = byMat.get(cand.materialId) || [];
        entry.push({ ...cand, z });
        byMat.set(cand.materialId, entry);
    }
    const materials = [];
    for (const [matId, cands] of byMat) {
        cands.sort((a, b) => a.z - b.z);
        materials.push({
            materialId: matId, name: matFriendlyName(matId, design as Partial<SavedDesign> | null), color: matColor(matId, design as Partial<SavedDesign> | null),
            xs: cands.map(cc => cc.z), ys: cands.map(cc => cc.grad), cands,
        });
    }
    materials.sort((a, b) => (a.name < b.name ? -1 : 1));

    const bands = (scan.layers || []).map((l, k) => ({
        z0: zb[k]!, z1: zb[k + 1]!, color: matColor(l.material, design as Partial<SavedDesign> | null), k, materialId: l.material,
        number: scanLayerNumber(scan, k),
    }));
    return { materials, boundaries: zb, bands, totalZ };
}

// Selection → host geometry (intra-layer split or gap neighbours) + initial
// thickness range for the slider.
export function resolveHostInfo(selected: Candidate | null, scan: Scan | null, dMin: number, tn: Words, design: Design | null = null) {
    if (!selected || !scan) return null;
    if (selected.intra) {
        const layers = scan.layers;
        const host = layers[selected.layerK];
        const dk = host?.thickness || 0;
        return {
            hostMat: host?.material,
            hostNumber: scanLayerNumber(scan, selected.layerK),
            d1: Math.max(selected.frac * dk, dMin),
            d2: Math.max((1 - selected.frac) * dk, dMin),
            hostThickness: dk,
        };
    }
    // gap → describe neighbours. Gap p sits before stored layer p, so gap 0 is
    // at the outer medium on the front and at the substrate on the back.
    const layers = scan.layers, p = selected.pos, N = layers.length;
    const name = (index: number) => matFriendlyName(layers[index]?.material, design as Partial<SavedDesign> | null) || '—';
    const number = (index: number) => scanLayerNumber(scan, index);
    const back = scan.side === 'back';
    let gapLabel;
    if (N === 0)      gapLabel = tn.gapBare;
    else if (p === 0) gapLabel = (back ? tn.gapSubstrate : tn.gapIncident)(number(0), name(0));
    else if (p === N) gapLabel = (back ? tn.gapExit : tn.gapSubstrate)(number(N - 1), name(N - 1));
    else              gapLabel = tn.gapBetween(number(p - 1), name(p - 1), number(p), name(p));
    return { gapLabel, hostThickness: 0 };
}
