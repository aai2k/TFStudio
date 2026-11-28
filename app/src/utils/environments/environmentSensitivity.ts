/**
 * The environments a Layer Sensitivity probe reads the merit in, for the backend's
 * layerSensitivity (environments.js, environmentMerit.js).
 *
 * A probe of environment `env` reads that environment's rows on the design it sees; a probe of
 * 'all' reads every environment that is on and holds an optical row, and the merit is
 * MF² = (1/N) Σ MF_k². A layer is f times as thick in an environment as in the recipe, f the
 * thickness factor of its material there times the change its temperature makes
 * (environmentDeposit), so a step of the recipe thickness is seen there as f times the step.
 */
import { designMaterialLookup } from '../materials/designMaterials.js';
import { BASE_ENVIRONMENT, environmentDeposit, hasEnvironments, oneEnvironmentDesign } from './environments.js';
import { meritGroups, rowsScoredIn } from './environmentMerit.js';

type Layer = { material: string };
type Design = { frontLayers?: Layer[]; backLayers?: Layer[]; surfaceMode?: string };
type Operand = Record<string, unknown>;

// The layers the probe moves, in the order of the design's free layers: the front coating, the
// back coating of a back-only design, and the front followed by the back when both are independent.
function probedLayers(design: Design) {
    const front = design.frontLayers || [];
    const back = design.backLayers || [];
    switch (design.surfaceMode) {
        case 'back_only': return back;
        case 'both_independent': return [...front, ...back];
        default: return front;
    }
}

function probedIds(design: Design, operands: Operand[], env?: string | null) {
    if (env !== 'all') return [env ?? BASE_ENVIRONMENT];
    return meritGroups(design, operands).filter(group => group.optical).map(group => group.id);
}

/**
 * `[{ design, rows, factors }]` for each environment the probe reads, `rows` the positions in
 * `operands` of the rows scored there and `factors` the factor of each free layer; null for a
 * design without environments, which the backend reads as it is.
 */
export function sensitivityEnvironments(design: Design, operands: Operand[], env?: string | null) {
    if (!hasEnvironments(design)) return null;
    const resolve = designMaterialLookup(design);
    const layers = probedLayers(design);
    return probedIds(design, operands, env).map(id => {
        const deposit = environmentDeposit(design, id, resolve);
        const scored = new Set(rowsScoredIn(operands, id));
        return {
            design: oneEnvironmentDesign(design, id, resolve),
            rows: operands.flatMap((op, i) => (scored.has(op) ? [i] : [])),
            factors: layers.map(layer => deposit(layer.material).factor),
        };
    });
}
