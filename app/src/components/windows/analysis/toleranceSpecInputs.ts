import type { SavedDesign } from '../../../utils/io/newDesign.js';
import type { Deviation } from '../../../utils/physics/systematicDeviations/deviationSpec.js';
import type { Inhomogeneity } from './inhomogeneities/model.js';
import { designMaterialLookup } from '../../../utils/materials/designMaterials.js';
import { deviatedDesign } from '../../../utils/physics/systematicDeviations.js';
import { BASE_ENVIRONMENT, environmentDesign } from '../../../utils/environments/environments.js';
import { seenIn } from '../../../utils/environments/environmentSpecification.js';
import { interlayerDesign } from './inhomogeneities/model.js';

/**
 * The design a tolerance window judges its Specification on in environment `id` (environment 1
 * by default): `design` as that environment sees it, with a systematic `deviation` applied
 * (Systematic Deviations), or with `interlayers` inserted (Inhomogeneities). A deviation is made
 * on the recipe and seen in the environment; interlayers go between the materials that meet in
 * the environment. The recipe is built here from the same plain data for the badge and for the
 * checks the backend works out.
 *
 * Returns { design }.
 *
 * @throws {MaterialHasNoIndexError} for an offset in optical units on a material with no index at
 *         the design's reference wavelength
 */
export function toleranceSpecInputs(design: SavedDesign, { deviation, interlayers }: { deviation?: Deviation | null; interlayers?: Inhomogeneity | null } = {}, id: string = BASE_ENVIRONMENT) {
    if (deviation) return { design: deviatedDesign(design, deviation, designMaterialLookup(design), id) };
    if (!interlayers) return seenIn(design, id);
    return { design: interlayerDesign(environmentDesign(design, id), interlayers) };
}
