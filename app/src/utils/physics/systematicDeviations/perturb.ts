/**
 * A design with a deviation applied, written as a design the backend evaluates: the layers
 * carry the deviated thicknesses, and a material whose n or k is shifted is a definition of the
 * design that shifts another one (`shiftOf`, `dn`, `dk`), which the backend's material
 * resolution reads.
 */

import { MaterialHasNoIndexError } from '../../materials/materialIndexAt.js';
import { BASE_ENVIRONMENT, environmentDesign } from '../../environments/environments.js';
import { baseMaterialId } from '../../environments/temperatureModel.js';
import { embedDesignMaterials } from '../../materials/designMaterials.js';
import { emptyDeviation, needsRefIndex } from './deviationSpec.js';
import { effectiveForMaterial, effectiveForMedium, effectiveOffsetNm } from './materials.js';
import type { NewSavedDesign, SavedLayer, SavedMaterial } from '../../io/newDesign.js';
import type { Deviation } from './deviationSpec.js';
export type MaterialResolver = (id: string | undefined) => { getNK?: (wavelength: number) => number[] } | null | undefined;
export type DeviationDesign = Partial<NewSavedDesign> & { materials?: Record<string, SavedMaterial> | null };

// Shifts below this change nothing, as in the JavaScript app's wrapMaterial.
const NEGLIGIBLE = 1e-12;

const isShift = ({ dn, dk }: { dn: number; dk: number }) => Math.abs(dn) >= NEGLIGIBLE || Math.abs(dk) >= NEGLIGIBLE;

/**
 * The thickness of `layer` with the scale and the offset of `dev` applied, nm: max(0, d·s + o).
 * An offset in optical units needs the material's n at `lamRef`, the design's reference
 * wavelength.
 *
 * @throws {MaterialHasNoIndexError} when the offset is in optical units and the material has no
 *         index at `lamRef`, so the offset has no thickness
 */
function deviatedThickness(layer: { material?: string | { id?: string }; thickness?: number }, dev: Deviation, resolveMat: MaterialResolver, lamRef: number) {
    const matId = typeof layer.material === 'string' ? layer.material : layer.material?.id;
    const { dScale } = effectiveForMaterial(dev, matId);
    let offsetNm = 0;
    if ((dev?.globalThicknessOffset || 0) || (matId && dev?.perMaterial?.[matId]?.dOffset)) {
        let nRef = 0;
        if (needsRefIndex(dev)) {
            const nk = resolveMat(matId)?.getNK?.(lamRef);
            nRef = Array.isArray(nk) ? nk[0]! : 0;
        }
        offsetNm = effectiveOffsetNm(dev, matId, nRef, lamRef);
        if (Number.isNaN(offsetNm)) throw new MaterialHasNoIndexError(matId!, lamRef);
    }
    return Math.max(0, (layer.thickness || 0) * dScale + offsetNm);
}

/**
 * `design` with the deviation `dev` applied and seen in environment `envId` (environment 1, the
 * design itself, by default). Each layer takes the thickness of deviatedThickness; in an
 * environment of a design with environments the deviation is made on the recipe and seen there:
 * each layer f·(d·s + o) thick, f the factor of its material there times the change its
 * temperature makes, made of the environment's material for it at its temperature moved by the
 * Δn and Δk of the recipe's material, between the environment's media. A layer and a medium can
 * share a material id (an SiO2 film on an SiO2 substrate) yet need different shifts, so a layer
 * whose material is shifted gets a material of its own, and so does a medium. A shift on a
 * coating layer is the global Δn and Δk plus those of its material; a medium takes those of its
 * material alone (effectiveForMedium). `resolveMat` gives the materials, and the constants of the
 * environment's temperature.
 *
 * @throws {MaterialHasNoIndexError} as deviatedThickness
 */
export function deviatedDesign(design: DeviationDesign, dev: Deviation | null | undefined, resolveMat: MaterialResolver, envId = BASE_ENVIRONMENT) {
    const d = dev || emptyDeviation();
    const lamRef = design?.referenceWavelength || 550;
    const recipe = (layers: SavedLayer[] | undefined) => (layers || []).map(layer => ({ ...layer, thickness: deviatedThickness(layer, d, resolveMat, lamRef) }));
    const applyEnvironment = environmentDesign as unknown as (design: DeviationDesign, id: string, resolve: MaterialResolver) => DeviationDesign & { frontLayers: SavedLayer[]; backLayers: SavedLayer[]; environments?: unknown };
    const seen = applyEnvironment(
        { ...design, frontLayers: recipe(design?.frontLayers), backLayers: recipe(design?.backLayers) }, envId, resolveMat);
    const shifted: Record<string, { id: string; shiftOf: string | undefined; dn: number; dk: number }> = {};
    const relabel = (layers: SavedLayer[] | undefined, side: 'front' | 'back') => (layers || []).map((layer, i) => {
        const shown = seen[`${side}Layers`][i]!;
        const shift = effectiveForMaterial(d, layer.material);
        if (!isShift(shift)) return { ...layer, material: shown.material, thickness: shown.thickness };
        const id = `__sdLayer:${side}:${i}`;
        shifted[id] = { id, shiftOf: shown.material, dn: shift.dn, dk: shift.dk };
        return { ...layer, material: id, thickness: shown.thickness };
    });
    const medium = (id: string | undefined, role: string) => {
        if (!id) return id;
        const shift = effectiveForMedium(d, baseMaterialId(id));
        if (!isShift(shift)) return id;
        const named = `__sdMedium:${role}`;
        shifted[named] = { id: named, shiftOf: id, dn: shift.dn, dk: shift.dk };
        return named;
    };
    // eslint-disable-next-line no-unused-vars
    const { environments, ...own } = seen;
    const frontLayers = relabel(design?.frontLayers, 'front');
    const backLayers = relabel(design?.backLayers, 'back');
    const incidentMedium = medium(seen.incidentMedium, 'incident');
    const exitMedium = medium(seen.exitMedium, 'exit');
    const substrate = { ...seen.substrate, material: medium(seen.substrate?.material, 'substrate') };
    const { materials } = embedDesignMaterials(own);
    return {
        ...own, frontLayers, backLayers, incidentMedium, exitMedium, substrate,
        ...(materials || Object.keys(shifted).length ? { materials: { ...materials, ...shifted } } : {}),
    };
}
