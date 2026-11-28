/**
 * What is said of the results of a specification's checks. The checks themselves are worked out
 * in Rust (tf-merit qualifier.rs, the analysis `qualifierChecks`); see
 * utils/environments/environmentSpecification.js for how a design's checks are asked for.
 */

import { effectiveBackLayers } from '../../physics/optimizer.js';
import { resolveEvalMode } from '../../physics/evalMode.js';

// The front stack and the back stack a design is evaluated with: the back as
// effectiveBackLayers gives it (the mirrored front on a symmetric design). A
// design scored on one side alone has no other: a front-only design scored on
// its front lists no back, a back-only design scored on its back no front, so a
// stack stored but never evaluated is never counted.
export function evaluatedStacks(design: Parameters<typeof effectiveBackLayers>[0]) {
    const mode = resolveEvalMode(design);
    return {
        front: mode === 'back' ? [] : (design?.frontLayers || []),
        back: mode === 'front' ? [] : effectiveBackLayers(design),
    };
}
// Aggregate verdict: { passing, total, allPass, anyFail }.
export function aggregateVerdict(results: ({ pass?: boolean | null } | null | undefined)[]) {
    let passing = 0, total = 0;
    for (const r of results) {
        if (r && r.pass === null) continue;     // skip disabled
        total += 1;
        if (r && r.pass === true) passing += 1;
    }
    return { passing, total, allPass: total > 0 && passing === total, anyFail: passing < total };
}
