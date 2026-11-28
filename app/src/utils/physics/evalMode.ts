/**
 * Which spectrum is the physical answer for a design: the front coating alone,
 * the back coating alone, or the whole part. These are the two functions the
 * window shell needs from evalCore/tmmEval.js of the JavaScript app; the
 * evaluation itself runs in Rust.
 */

// Does this (surfaceMode, mfEvalMode) pair score the merit function against the
// FULL system (front + substrate + back) rather than a single surface?
//   symmetric / both_independent → always full system (two-sided by definition)
//   front_only / back_only       → full system iff the user picked 'total'
//                                   (mfEvalMode='total'); 'side' (default) keeps
//                                   the legacy single-surface evaluation.
// This DECOUPLES "which layers are optimized" (surfaceMode) from "how the MF is
// scored" (mfEvalMode): you can optimize only the front yet judge it against the
// whole filter including a fixed back coating.
export function isFullSystemEval(surfaceMode: string | null | undefined, mfEvalMode: string | null | undefined): boolean {
    if (surfaceMode === 'symmetric' || surfaceMode === 'both_independent') return true;
    return mfEvalMode === 'total';
}

// Single source of truth for "which spectrum is the physical answer" — derived
// purely from the design's surfaceMode + mfEvalMode. Every viewer / analysis
// window (Optical Evaluation, Color, Error Analysis, …) reads THIS instead of an
// independently-toggled local mode, so what you see, what specs score, and what
// tolerances perturb can never disagree.
//   front_only + side  → 'front'   (front coating on semi-infinite substrate)
//   back_only  + side  → 'back'    (back coating on semi-infinite substrate)
//   anything full-system → 'total' (front + substrate + back, incoherent series)
export function resolveEvalMode(design: { surfaceMode?: string | null; mfEvalMode?: string | null } | null | undefined): 'front' | 'back' | 'total' {
    const sm = design?.surfaceMode || 'front_only';
    const me = design?.mfEvalMode  || 'side';
    if (isFullSystemEval(sm, me)) return 'total';
    return sm === 'back_only' ? 'back' : 'front';
}
