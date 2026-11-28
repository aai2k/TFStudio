import { cleanupDesign } from '../../../../utils/synthesis/designCleaner.js';
import { DEFAULT_REFINE_METHOD } from '../../../../utils/optimizers/index.ts';
import { refineOffThread } from '../synthesisShared/workerRefine.js';
import type { CleanerDesign, CleanupPreview } from '../../../../utils/synthesis/designCleaner.js';
import type { SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';
type Design = CleanerDesign & { meritOperands?: SavedMeritOperand[] };
type Side = 'front' | 'back' | 'both';
type Settings = { reoptimize: boolean; reoptIters: number; reoptMethod: string; dMin: number; side: Side; signal?: AbortSignal; onProgress?: NonNullable<Parameters<typeof refineOffThread>[2]>['onProgress'] };

/**
 * Whether the window offers a choice of side: on a design with layers on both
 * sides that is not symmetric, whose back mirrors its front. On any other
 * design it cleans whichever side has layers.
 */
export function offersSide(design: Design | null | undefined) {
    return design?.surfaceMode !== 'symmetric'
        && (design?.frontLayers?.length ?? 0) > 0 && (design?.backLayers?.length ?? 0) > 0;
}

export function computeCleanupPreview(design: Design | null | undefined, opts: { dMin: number; mergeAdjacent: boolean; side: Side }) {
    if (!design?.frontLayers) return null;
    return cleanupDesign(design, opts);
}

// The post-clean refinement: the chosen refiner, the app's default unless one
// is set, on the cleaned stack, its merit rows sampled as a Refinement run
// samples them at launch (the backend does that), the
// step budget clamped to 1..500 and the thickness floor to at least 1 nm.
// A side the cleanup leaves alone stays as it is through the pass: its layers
// are locked for the refiner and written back unchanged afterwards. A
// symmetric design's back is its front's mirror, so it is never held.
function heldSide(design: Design, side: Side) {
    if (design?.surfaceMode === 'symmetric') return null;
    return side === 'front' ? 'backLayers' : side === 'back' ? 'frontLayers' : null;
}

function refineJob(cleaned: CleanupPreview['design'], design: Design, { reoptIters, dMin, reoptMethod, side }: Settings) {
    const held = heldSide(cleaned, side);
    const job = held
        ? { ...cleaned, [held]: cleaned[held]!.map(layer => ({ ...layer, locked: true })) }
        : cleaned;
    return {
        method: reoptMethod || DEFAULT_REFINE_METHOD,
        operands: design.meritOperands!,
        design: job,
        iters: Math.max(1, Math.min(500, reoptIters)),
        dMin: Math.max(dMin, 1.0),
    };
}

// Runs the optional post-clean refinement pass, with `reoptMethod` or the app's
// default refiner, and builds the applied result message. Never touches app/undo state directly.
// Aborting `signal` ends the pass early on the best point so far, or before the
// first point with the cleaned design unrefined. `onProgress` gets { step, iters, mf }, mf the best merit so far. A
// refinement that throws leaves the cleaned design unrefined.
export async function applyCleanup(preview: CleanupPreview, design: Design, dc: (typeof en)['designCleaner'], settings: Settings, resolveMat: unknown) {
    const { reoptimize, signal, onProgress } = settings;
    let nextDesign = preview.design;
    let refined = null;

    if (reoptimize && design.meritOperands?.length) {
        try {
            const job = refineJob(nextDesign, design, settings);
            refined = await refineOffThread(job, resolveMat, { signal, onProgress });
            if (refined) {
                const held = heldSide(nextDesign, settings.side);
                nextDesign = held ? { ...refined.design, [held]: nextDesign[held] } : refined.design;
            }
        } catch (e) {
            console.error('[Cleaner] post-clean refinement failed', e);
        }
    }

    let msg = dc.appliedMsg(preview.removedCount, preview.mergedCount);
    if (refined) {
        msg += `  •  ${dc.mfRefineMsg(refined.mfInitial!, refined.mfBest!)}`;
    }
    return { nextDesign, msg };
}
