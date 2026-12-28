import {
    resolveScanSide, isPPEF, removeOperandsAndDependents,
} from '../../../../utils/physics/optimizer.js';
import { generateARSeeds } from '../../../../utils/synthesis/seedGenerator.js';
import { hasEnvironments } from '../../../../utils/environments/environments.js';
import { rowsOfEnvironmentsOn } from '../../../../utils/environments/environmentMerit.js';
type Layer = { material?: string; thickness?: number; [key: string]: unknown };
type Design = { surfaceMode?: Parameters<typeof resolveScanSide>[0]; referenceWavelength?: number; frontLayers?: Layer[]; backLayers?: Layer[]; [key: string]: unknown };
type Operand = { id: string | number; type: string; enabled?: boolean; weight?: number; refId?: string | number; [key: string]: unknown };

// ── Surface-mode-aware active synthesis side ────────────────────────────────────
// On a two-sided design this resolves to the front.
export const sideKeyFor = (d: Design | null | undefined) =>
    resolveScanSide(d?.surfaceMode || 'front_only', 'front') === 'back'
        ? 'backLayers' : 'frontLayers';
export const activeSide = (d: Design | null | undefined) => resolveScanSide(d?.surfaceMode || 'front_only', 'front');

type Coatings = { frontLayers?: readonly unknown[] | null; backLayers?: readonly unknown[] | null };

// Needle and Gradual Evolution report the last insertion side. Compare the
// stacks they optimized, counting a symmetric pair only once.
export function optimizedLayerCount(design: (Coatings & { surfaceMode?: string | null }) | null | undefined, stacks: Coatings | null | undefined = design) {
    const front = stacks?.frontLayers?.length ?? 0;
    const back = stacks?.backLayers?.length ?? 0;
    if (design?.surfaceMode === 'both_independent') return front + back;
    return design?.surfaceMode === 'back_only' ? back : front;
}

// ── Rows a synthesis run leaves out ─────────────────────────────────────────────
// A peak-to-peak (PPEF) row scores the highest less the lowest error over its
// curve block, so its gradient sits on the two worst wavelengths alone. The
// needle function is the derivative of a smooth least-squares merit, and with
// such a row in it the search stalls. Every synthesis run therefore takes the
// PPEF rows out, with any math row that reads one, since that row has no value
// without it. The curve block stays, so the search fits the curve; Refinement
// keeps the PPEF rows.
//
// The block then carries the weight its peak-to-peak requirement had: the PPEF
// row's own and that of any row reading it, never less than the block's own.
// A Specification writes the block at weight 0 and puts the requirement on the
// PPEF row or on a ceiling over it, so without this the run would have nothing
// left to fit.
export function withoutPPEF(operands: Operand[]) {
    const ppefRows = operands.filter(op => isPPEF(op.type));
    if (!ppefRows.length) return operands;
    const carried = new Map<string | number | undefined, number>();
    for (const row of ppefRows) {
        const kept = new Set(removeOperandsAndDependents(operands, [row.id]));
        const weight = operands.filter(op => !kept.has(op)).reduce((sum, op) => sum + (Number(op.weight) || 0), 0);
        carried.set(row.refId, Math.max(carried.get(row.refId) ?? 0, weight));
    }
    return (removeOperandsAndDependents(operands, ppefRows.map(op => op.id)) as Operand[]).map(op => {
        const weight = carried.get(op.id);
        return (weight as number) > (Number(op.weight) || 0) ? { ...op, weight } : op;
    });
}

// ── The rows a synthesis run fits ───────────────────────────────────────────────
// The enabled rows less the PPEF ones. On a design with environments, the rows
// an environment that is on scores (environmentMerit.js rowsOfEnvironmentsOn),
// each scored on that environment's stack, as the engine scores them: a row of
// an environment that is off is left out.
export function synthesisRows(design: Design | null | undefined, operands: Operand[]) {
    const enabled = operands.filter(op => op.enabled);
    return withoutPPEF(hasEnvironments(design) ? rowsOfEnvironmentsOn(design, enabled) : enabled);
}

// Smallest OMF (optical merit, display only) across synthesis generations;
// null when no generation carries one. Used to show "best OMF" alongside the
// best MF in the synthesis control bars (the best ROW is still chosen by MF).
export function minOmfOf(gens: Array<{ omf?: number | null } | null> | null | undefined) {
    let m = Infinity;
    for (const g of (gens || [])) if (g && g.omf != null && g.omf < m) m = g.omf;
    return Number.isFinite(m) ? m : null;
}

// ── Smart-seed generation (canonical QW/HW AR starting designs) ──────────────────
// Macleod ("Automatic Design"): synthesis works best from "a very good starting
// design", and needle/GE struggle to discover compact classics like the 3-layer
// quarter–half–quarter AR (its half-wave layer is absentee at λ0 → ~zero needle
// sensitivity). This builds the canonical QW/HW AR templates from the pool; the
// backend refines them and the run starts from the best.
//
// Candidate STARTING-design stacks for the in-run "smart seed" step.
// Returns the canonical QW/HW AR seeds AND the current design (placed
// FIRST so it is always in the running) as plain {name, frontLayers, backLayers}
// entries — NO refinement here, so the seed step can only match or improve the
// current starting point.
export function buildARSeedCandidates({ design, pool, maxLayers = Infinity }: { design: Design; pool: Parameters<typeof generateARSeeds>[0]['pool']; maxLayers?: number }) {
    const current = {
        name: 'current',
        frontLayers: (design?.frontLayers || []).map(l => ({ ...l })),
        backLayers:  (design?.backLayers  || []).map(l => ({ ...l })),
    };
    // Templates are front stacks, stored air to substrate. On a design coated on
    // the back alone the template goes on the back, substrate to exit, which is
    // the same stack reversed, and the front coating stays as it is. On any
    // other design the template is the front stack and the back stays as the
    // design has it.
    const backOnly = design?.surfaceMode === 'back_only';
    const active = backOnly ? current.backLayers : current.frontLayers;
    const out = [current];
    if (active.some(layer => layer.locked === true)) return out;
    const lambda0 = design?.referenceWavelength || 550;
    const seeds = generateARSeeds({ pool, lambda0, baseDesign: design, maxLayers });
    const own = (layers: Layer[] | undefined) => (layers || []).map(l => ({ ...l }));
    for (const s of seeds) {
        out.push(backOnly
            ? { name: s.name, frontLayers: own(design.frontLayers), backLayers: [...s.frontLayers].reverse() }
            : { name: s.name, frontLayers: s.frontLayers, backLayers: own(design?.backLayers) });
    }
    return out;
}

// ── Pareto front over synthesis generations ─────────────────────────────────────
// Designs not dominated in (layerCount, mf): a design survives unless another is no
// worse on both axes and strictly better on at least one. Sorted by layer count.
export function computePareto<T extends { layerCount: number; mf: number }>(gens: T[]) {
    return gens.filter(a =>
        !gens.some(b =>
            b !== a &&
            b.layerCount <= a.layerCount && b.mf <= a.mf &&
            (b.layerCount < a.layerCount || b.mf < a.mf)
        )
    ).sort((a, b) => a.layerCount - b.layerCount);
}
