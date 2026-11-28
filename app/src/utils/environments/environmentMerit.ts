/**
 * How the merit function scores a design with environments (environments.js).
 *
 * The rows are scored in groups, one per environment that is switched on and
 * has a row to evaluate there. Group k computes with the design environment k
 * sees (environmentDesign) and holds the rows scored in it: the rows of every
 * environment and its own. Its merit MF_k is the merit of a design without
 * environments over those rows, and
 *
 *     MF² = (1/N) Σ MF_k²,
 *
 * N counting the groups that hold a row the merit scores, the form OptiLayer
 * documents for a merit over several conditions. The optical merit is the same
 * mean over the groups that hold an optical row. A design without
 * environments is never grouped; its merit is the one function it always was.
 * Nor is the merit of a design that counts environment 1 alone, every other
 * environment being off or holding no row it counts (environmentOneAlone):
 * the engines score it as that design without environments.
 */
import { isBlank, isConstant, isDmfs, isManufacturability, isMath, isPPEF } from '../physics/optimizer/operandModel.js';
import { BASE_ENVIRONMENT, environmentDeposit, environmentsOf, isEnvironmentOn, oneEnvironmentDesign } from './environments.js';
type Id = string | number | null | undefined;
type Operand = { id?: Id; type?: string; enabled?: boolean; weight?: number; target?: number; env?: string | null; refId?: Id; refId1?: Id; refId2?: Id; measuredCurveBlockId?: Id };
type Design = Parameters<typeof environmentsOf>[0];

const readsOf = (op: Operand) => [op.refId, op.refId1, op.refId2].filter(id => id != null);

// Rows that read other rows: a math row, and a PPEF row, which reads its
// curve block.
const readsRows = (type?: string) => isMath(type) || isPPEF(type);

// The rows `id` names in `operands`: the row of that id, or the point rows a
// run expanded the curve block of that id into (measuredCurveOperand.js).
function rowsNamed<T extends Operand>(operands: T[]) {
    const byId = new Map(operands.map(op => [op.id, op]));
    const points = new Map<Id, T[]>();
    for (const op of operands) {
        const block = op.measuredCurveBlockId;
        if (block == null) continue;
        if (!points.has(block)) points.set(block, []);
        points.get(block)!.push(op);
    }
    return (id: Id) => (byId.has(id) ? [byId.get(id)!] : points.get(id) || []);
}

// The environment each row is scored in, by id, or null for every
// environment. A math or PPEF row without an `env` of its own is scored where
// the rows it reads are: in the one environment they name between them, if
// they name one. Such a row reading rows of two environments is left to every
// environment, where the row it cannot find gives it no value and the merit
// says why.
function rowEnvironments<T extends Operand>(operands: T[]) {
    const rowsOf = rowsNamed(operands);
    const found = new Map<T, string | null>();
    const reading = new Set<T>();
    const envOf = (op: T): string | null => {
        if (op.env != null) return op.env;
        if (!readsRows(op.type) || reading.has(op)) return null;
        if (found.has(op)) return found.get(op)!;
        reading.add(op);
        const named = new Set(readsOf(op).flatMap(rowsOf).map(envOf).filter(env => env != null));
        reading.delete(op);
        const env = named.size === 1 ? [...named][0]! : null;
        found.set(op, env);
        return env;
    };
    return operands.map(envOf);
}

// Whether a row whose environment is `env` (rowEnvironments) is scored in environment `id`.
const scoredIn = (env: string | null | undefined, id: string) => env == null || env === id;

/**
 * The rows of `operands` scored in environment `id`, in their order: the rows
 * of every environment and its own, a math row being scored where the rows it
 * reads are.
 */
export function rowsScoredIn<T extends Operand>(operands: T[], id: string) {
    const envOf = rowEnvironments(operands);
    return operands.filter((_op, i) => scoredIn(envOf[i], id));
}

// A row with a value: switched on and not a comment (BLNK, or the DMFS marker).
const evaluated = (op: Operand) => !!op.enabled && !isBlank(op.type) && !isDmfs(op.type);

// A row the merit adds to its sum: one with a value, other than a constant, of
// a weight above 0.
const scores = (op: Operand) => evaluated(op) && !isConstant(op.type) && op.weight! > 0;

/**
 * The groups `operands` (merit rows, as the design holds them or as a run
 * samples them) are scored in on `design`, in the order of its environments:
 * `{ id, rows, scored, optical }`, `rows` the positions in `operands` of the
 * rows scored in environment `id`, `scored` whether one of them counts in the
 * merit and `optical` whether one of those is an optical row. An environment
 * switched off, or with no row but comments, has no group.
 */
export function meritGroups<T extends Operand>(design: Design, operands: T[]) {
    const envOf = rowEnvironments(operands);
    return environmentsOf(design).filter(isEnvironmentOn).map(env => {
        const rows = operands.flatMap((_op, i) => (scoredIn(envOf[i], env.id) ? [i] : []));
        const counted = rows.map(i => operands[i]!).filter(scores);
        return {
            id: env.id, rows,
            scored: counted.length > 0,
            optical: counted.some(op => !isManufacturability(op.type)),
        };
    }).filter(group => group.rows.some(i => evaluated(operands[i]!)));
}

/**
 * The rows of `operands` that some environment of `design` switched on scores
 * (meritGroups), in their order. A row of an environment that is off, or
 * whose rows are all comments, is scored nowhere.
 */
export function rowsOfEnvironmentsOn<T extends Operand>(design: Design, operands: T[]) {
    const scored = new Set(meritGroups(design, operands).flatMap(group => group.rows));
    return operands.filter((_, i) => scored.has(i));
}

/**
 * The bound the rows of `operands` of type `type` set on every layer of the
 * recipe of `design` made of one of `materials` (material ids), nm: for 'MNT'
 * the largest target, for 'MXT' the smallest; null without such a row. A row
 * is read in each environment that is on and scores it. A layer there is f
 * times as thick as in the recipe, f the factor of its material times the
 * change the environment's temperature makes (environments.js
 * environmentDeposit), so the row holds for every layer when the recipe keeps
 * target / f with the factor that binds among `materials`: the smallest, and
 * 1 for a material the environment does not scale, under MNT; the largest,
 * and at least 1, under MXT. A factor of a material outside `materials`
 * scales no layer and binds nothing. SQP's box reads each row the same way for
 * the material of each layer (optimizers/sqp.js); a run's floor and ceiling
 * are one thickness for every layer it holds and every material it inserts.
 */
export function thicknessBound<T extends Operand>(design: Design, operands: T[], type: string, materials: string[]) {
    const floor = type === 'MNT';
    const bounds = [];
    for (const group of meritGroups(design, operands)) {
        const deposit = environmentDeposit(design!, group.id);
        const factors = materials.map(id => deposit(id).factor);
        const binding = floor ? Math.min(1, ...factors) : Math.max(1, ...factors);
        for (const i of group.rows) {
            const op = operands[i]!;
            if (op.enabled && op.type === type && Number.isFinite(op.target)) bounds.push(op.target! / binding);
        }
    }
    if (bounds.length === 0) return null;
    return floor ? Math.max(...bounds) : Math.min(...bounds);
}

/**
 * `operands` with every row outside `rows` (positions) switched off, so an
 * evaluation of the list scores the group's rows and leaves the others
 * without a value, and a row keeps its position and its number.
 */
export function groupRows<T extends Operand>(operands: T[], rows: number[]) {
    const inGroup = new Set(rows);
    return operands.map((op, i) => (inGroup.has(i) || !op.enabled ? op : { ...op, enabled: false }));
}

/**
 * The design and rows a merit that counts environment 1 alone is scored on:
 * environment 1 as a design without environments, and the rows scored there.
 * Null when the merit counts another environment, or none: such a merit is
 * scored over its groups.
 */
export function environmentOneAlone<T extends Operand>(design: Design, operands: T[]) {
    const counted = meritGroups(design, operands).filter(group => group.scored);
    if (counted.length !== 1 || counted[0]!.id !== BASE_ENVIRONMENT) return null;
    return { design: oneEnvironmentDesign(design!), operands: counted[0]!.rows.map(i => operands[i]!) };
}

/**
 * √((1/N) Σ MF_k²) over the N merits given: null when one of them is null, 0
 * when none is given, as the merit of a design with no row to score is 0, and
 * the merit itself when one is given.
 */
export function meanSquareMerit(merits: (number | null | undefined)[]) {
    if (merits.some(mf => mf == null)) return null;
    if (merits.length === 0) return 0;
    if (merits.length === 1) return merits[0];
    let sum = 0;
    for (const mf of merits) sum += mf! * mf!;
    return Math.sqrt(sum / merits.length);
}
