import { computeRIProfile } from '../../../../utils/physics/thinFilmMath.js';
import { resolveColor } from '../../../../utils/materials/catalogManager.js';
import { designMaterialLookup } from '../../../../utils/materials/designMaterials.js';
import type { SavedDesign, SavedLayer } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';
import type { Profile, Region } from './profileViewModel.js';

type Layer = Profile['validLayers'][number];
type Material = { getNK: (wavelengthNm: number) => [number, number]; name?: string };
type ProfileRegion = Region & { title: string };

export function buildMatColorMap(design: SavedDesign, layers: Layer[]) {
    const resolveMaterial = designMaterialLookup(design);
    const map: Record<string, string> = {};
    for (const l of layers) {
        const key = l.materialId;
        if (key && !map[key]) {
            const mat = resolveMaterial(key);
            map[key] = mat ? resolveColor(mat) : '#555555';
        }
    }
    return map;
}

// Profiles always run from the incident medium through the coating to the substrate.
export function computeProfileForSide(design: SavedDesign, lambda_nm: number, side: string) {
    const rawLayers = side === 'back'
        ? (design?.backLayers || [])
        : (design?.frontLayers || []);
    if (!rawLayers.length) return null;

    const n0Id = side === 'back' ? design.exitMedium : design.incidentMedium;
    const resolveMaterial = designMaterialLookup(design);
    const n0mat = resolveMaterial(n0Id) as Material;
    const nsmat = resolveMaterial(design.substrate?.material) as Material;
    const [n0n, n0k] = n0mat.getNK(lambda_nm);
    const [nsn, nsk] = nsmat.getNK(lambda_nm);

    const ordered = side === 'back' ? [...rawLayers].reverse() : rawLayers;
    const layers = ordered
        .filter(l => l.material && l.thickness! > 0)
        .map(l => {
            const mat = resolveMaterial(l.material) as Material;
            const [nr, nk] = mat.getNK(lambda_nm);
            return {
                n: nr, k: nk, d: l.thickness!,
                materialId: l.material,
                name: mat?.name || l.material,
            };
        });

    if (!layers.length) return null;
    return computeRIProfile({ n: n0n, k: n0k }, { n: nsn, k: nsk }, layers);
}

// Region coordinates are local and use left-hand horizontal-vertical step nodes.
export function buildRegionProfile(layers: Layer[] | null | undefined) {
    if (!layers?.length) return null;
    const z = [0];
    const n = [layers[0]!.n];
    const k = [layers[0]!.k];
    let acc = 0;
    const layerBounds = [0];
    for (let i = 0; i < layers.length; i++) {
        acc += layers[i]!.d;
        layerBounds.push(acc);
        const next = layers[i + 1] || layers[i]!;
        z.push(acc);
        n.push(next.n);
        k.push(next.k);
    }
    return { z, n, k, layerBounds, validLayers: layers, totalThk: acc };
}

export function computeTotalRegions(design: SavedDesign, lambda_nm: number, rp?: (Pick<typeof en.riProfile, 'front' | 'back'> & { substrate?: string }) | null) {
    const resolveMaterial = designMaterialLookup(design);
    const sampleLayers = (rawLayers: SavedLayer[] | null | undefined) => (rawLayers || [])
        .filter(l => l.material && l.thickness! > 0)
        .map(l => {
            const mat = resolveMaterial(l.material) as Material;
            const [nr, nk] = mat.getNK(lambda_nm);
            return { n: nr, k: nk, d: l.thickness!, materialId: l.material,
                     name: mat?.name || l.material };
        });

    const regions: ProfileRegion[] = [];
    const frontLayers = sampleLayers(design?.frontLayers);
    if (frontLayers.length) {
        const prof = buildRegionProfile(frontLayers);
        regions.push({
            key: 'front',
            label: rp?.front || 'Front',
            unit: 'nm',
            title: `${rp?.front || 'Front'} (nm)`,
            ...prof!,
        });
    }

    const subThkMm = design?.substrate?.thickness;
    if (subThkMm && subThkMm > 0) {
        const subMat = resolveMaterial(design?.substrate?.material) as Material;
        const [sn, sk] = subMat.getNK(lambda_nm);
        const subThkNm = subThkMm * 1e6;
        regions.push({
            key: 'substrate',
            label: rp?.substrate || 'Substrate',
            unit: 'mm',
            title: `${rp?.substrate || 'Substrate'} (mm)`,
            z: [0, subThkMm],
            n: [sn, sn],
            k: [sk, sk],
            layerBounds: [0, subThkMm],
            validLayers: [{ n: sn, k: sk, d: subThkNm,
                            materialId: design?.substrate?.material,
                            name: subMat?.name || design?.substrate?.material }],
            totalThk: subThkMm,
        });
    }

    const backLayers = sampleLayers(design?.backLayers);
    if (backLayers.length) {
        const prof = buildRegionProfile(backLayers);
        regions.push({
            key: 'back',
            label: rp?.back || 'Back',
            unit: 'nm',
            title: `${rp?.back || 'Back'} (nm)`,
            ...prof!,
        });
    }

    return regions;
}
