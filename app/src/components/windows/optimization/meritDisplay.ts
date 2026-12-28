import { atDefaultSteps } from '../../../utils/physics/meritDisplay.js';
import type { SavedMeritOperand } from '../../../utils/io/newDesign.js';

type Evaluate = (operation: string, payload: unknown) => Promise<unknown>;
type Payload = { design?: { materials?: unknown }; operands?: object[] };
type Pending = { run: Evaluate; operands: object[]; materials: unknown; answer: Promise<unknown> };

// Both tables read the same immutable rows. Share their default-step copy too,
// so the two precisions can be distinguished by reference even on large tables.
const defaults = new WeakMap<SavedMeritOperand[], SavedMeritOperand[]>();
export function defaultMeritRows(rows: SavedMeritOperand[]) {
    let coarse = defaults.get(rows);
    if (!coarse) {
        coarse = atDefaultSteps(rows);
        defaults.set(rows, coarse);
    }
    return coarse;
}

const pending = new WeakMap<object, Set<Pending>>();

// Design identity includes layer edits, but embedding can pick up a newer
// catalog definition. Only compare definitions when two requests overlap.
export function evaluateMeritDisplay(run: Evaluate, design: object, sent: Payload) {
    const { operands, design: embedded, ...extra } = sent;
    // A preview sampled on another design's grid has additional inputs.
    if (!operands || Object.keys(extra).length) return run('meritDisplay', sent);
    const materials = embedded?.materials;
    const group = pending.get(design) ?? new Set<Pending>();
    for (const other of group) {
        if (other.run !== run || other.operands !== operands) continue;
        if (other.materials === materials || JSON.stringify(other.materials) === JSON.stringify(materials)) return other.answer;
    }
    const answer = run('meritDisplay', sent);
    const entry = { run, operands, materials, answer };
    group.add(entry);
    pending.set(design, group);
    const release = () => group.delete(entry);
    void answer.then(release, release);
    return answer;
}
