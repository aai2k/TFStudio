import type { SavedDesign, SavedLayer, SavedMaterial } from '../../utils/io/newDesign.js';
import { entryDesign } from '../../utils/coatingLibrary/entryModel.js';
import type { CoatingEntry } from '../../utils/coatingLibrary/types.js';
import { getCatalog } from '../../utils/materials/catalogManager.js';
import { designMaterialIds, isBuiltinId, savedMaterialIds, savedMaterialRecord } from '../../utils/materials/designMaterials.js';
import { parseThermalId, thermalMaterialId } from '../../utils/environments/temperatureModel.js';

type Side = 'front' | 'back';
type StackDesign = NonNullable<Parameters<typeof savedMaterialRecord>[0]> & {
    frontLayers: SavedLayer[]; backLayers: SavedLayer[]; surfaceMode?: string;
};
export type CoatingSource = {
    id: string;
    kind: 'front' | 'back' | 'bare' | 'builtin' | 'user' | 'file';
    name: string;
    side?: Side;
    readonly design: SavedDesign;
};
export type ImportedCoatingFile = { id: string; name: string; design: SavedDesign };

function exteriorLayers(design: StackDesign, side: Side): SavedLayer[] {
    if (side === 'front' || design.surfaceMode === 'symmetric') return design.frontLayers;
    return [...design.backLayers].reverse();
}

type Rename = (id: string) => string;

function transferRecord(record: SavedMaterial, id: string, rename: Rename) {
    const copy: SavedMaterial = { ...record, id, frozen: true };
    if (typeof copy.shiftOf === 'string') copy.shiftOf = rename(copy.shiftOf);
    for (const key of ['mixOf', 'scatterOf']) {
        const bases = copy[key];
        if (Array.isArray(bases)) copy[key] = bases.map(base => typeof base === 'string' ? rename(base) : base);
    }
    return copy;
}

function transferLayer(layer: SavedLayer, rename: Rename): SavedLayer {
    const copy = { ...layer };
    if (layer.material) copy.material = rename(layer.material);
    if (layer.herpin) copy.herpin = { ...layer.herpin, originalLayers: layer.herpin.originalLayers.map(original => transferLayer(original, rename)) };
    return copy;
}

function privateFilmId(sample: SavedDesign, sourceId: string): Rename {
    const occupied = [...Object.keys(sample.materials ?? {}), ...designMaterialIds(sample)];
    let group = 'face-film';
    while (getCatalog(group) || occupied.some(id => id.startsWith(group + ':'))) group += '_';
    const prefix = `${group}:${encodeURIComponent(sourceId)}:`;
    function rename(id: string): string {
        const thermal = parseThermalId(id);
        if (thermal) return thermalMaterialId(rename(thermal.baseId), thermal);
        return isBuiltinId(id) ? id : prefix + id;
    }
    return rename;
}

// A file and the sample may use the same local catalog id for different glass.
// Copy imported film definitions and their dependencies under private ids for this surface.
function transferredStack(sample: SavedDesign, from: StackDesign, layers: SavedLayer[], sourceId: string) {
    const materials = { ...sample.materials };
    const rename = privateFilmId(sample, sourceId);
    const context = { frontLayers: layers, materials: from.materials };
    for (const id of savedMaterialIds(context)) {
        if (isBuiltinId(id)) continue;
        const record = savedMaterialRecord(from, id);
        if (record) materials[rename(id)] = transferRecord(record, rename(id), rename);
    }
    return { frontLayers: layers.map(layer => transferLayer(layer, rename)), materials };
}

function surfaceDesign(sample: SavedDesign, source: StackDesign, side: Side, id: string): SavedDesign {
    const layers = id === 'bare' ? [] : exteriorLayers(source, side);
    const stack = source === sample ? { frontLayers: layers, materials: sample.materials } : transferredStack(sample, source, layers, id);
    return {
        id,
        incidentMedium: id === 'back' ? sample.exitMedium : sample.incidentMedium,
        exitMedium: sample.exitMedium,
        substrate: sample.substrate,
        referenceWavelength: sample.referenceWavelength,
        surfaceMode: 'front_only',
        backLayers: [],
        ...stack,
    };
}

// Listing a large library only needs its names. Resolve a stack the first time a face uses it.
function option(sample: SavedDesign, fields: Omit<CoatingSource, 'design'>, source: () => StackDesign): CoatingSource {
    let computed: SavedDesign;
    return { ...fields, get design() { return computed ??= surfaceDesign(sample, source(), fields.side ?? 'front', fields.id); } };
}

export function importedCoatingSources(sample: SavedDesign, file: ImportedCoatingFile): CoatingSource[] {
    return (['front', 'back'] as const).map(side => option(sample, {
        id: `file/${file.id}/${side}`, kind: 'file', name: file.name, side,
    }, () => file.design));
}

export function coatingSources(sample: SavedDesign, builtins: readonly CoatingEntry[], user: readonly CoatingEntry[], files: readonly ImportedCoatingFile[]): CoatingSource[] {
    const current = (['front', 'back', 'bare'] as const).map(kind => option(sample,
        { id: kind, kind, name: sample.name ?? '', side: kind === 'bare' ? undefined : kind }, () => sample));
    const library = (entries: readonly CoatingEntry[], kind: 'builtin' | 'user') => entries.map(entry => option(sample, {
        id: `${kind}/${entry.id}`, kind, name: entry.name,
    }, () => entryDesign(entry)));
    return [...current, ...library(builtins, 'builtin'), ...library(user, 'user'), ...files.flatMap(file => importedCoatingSources(sample, file))];
}
