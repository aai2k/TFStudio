import { dispersionFingerprint } from '../../../../utils/materials/catalogStamps.js';
import { isBuiltinId, savedMaterialIds, savedMaterialRecord } from '../../../../utils/materials/designMaterials.js';
import { baseMaterialId } from '../../../../utils/environments/temperatureModel.js';
import { newLayerId } from '../../../../utils/io/newDesign.js';
import { textClipboard, usesBrowserClipboard } from '../../../../utils/misc/textClipboard.js';
import type { SavedLayer, SavedMaterial } from '../../../../utils/io/newDesign.js';

const HEADER = 'TFStudio Layers v1';
const COLUMNS = 'Material\tThickness (nm)\tLocked';
type Layer = SavedLayer & { material: string; thickness: number };
type Materials = Record<string, SavedMaterial>;
type LayerDetails = { herpin?: SavedLayer['herpin']; materials?: Materials };
export type ClipboardLayer = Layer & LayerDetails;

function layerDetails(layer: Layer, seen: Set<string>, designMaterials?: Record<string, unknown> | null): LayerDetails {
    const design = { frontLayers: [layer], materials: designMaterials };
    const materials = Object.fromEntries(savedMaterialIds(design)
        .filter(id => !isBuiltinId(id) && !seen.has(id))
        .flatMap(id => {
            seen.add(id);
            const record = savedMaterialRecord(design, id);
            return record ? [[id, record]] : [];
        }));
    return {
        ...(layer.herpin ? { herpin: layer.herpin } : {}),
        ...(Object.keys(materials).length ? { materials } : {}),
    };
}

/** Stable, human-readable clipboard format that is also safe to parse. */
export function serializeLayers(layers: ClipboardLayer[] | null | undefined) {
    const rows = (layers || []).map(({ herpin, materials, ...layer }) => [
        String(layer.material || '').replace(/[\t\r\n]/g, ' '),
        Number(layer.thickness),
        layer.locked ? '1' : '0',
        ...(herpin || materials ? [JSON.stringify({ herpin, materials })] : []),
    ].join('\t'));
    return [HEADER, COLUMNS, ...rows].join('\n');
}

export function parseLayers(text: string | null | undefined) {
    if (typeof text !== 'string') return [];
    const lines = text.replace(/\r/g, '').split('\n');
    if (lines[0] !== HEADER || lines[1] !== COLUMNS) return [];
    return lines.slice(2).filter(Boolean).map<ClipboardLayer | null>(line => {
        const [material, thicknessText, lockedText, extra] = line.split('\t');
        const thickness = Number(thicknessText);
        if (!material || !Number.isFinite(thickness) || thickness < 0) return null;
        return { material, thickness, locked: lockedText === '1', ...parseLayerDetails(extra) };
    }).filter((layer): layer is ClipboardLayer => layer !== null);
}

// Older clipboard lines have three cells. The optional fourth carries JSON
// without changing the existing row format.
function parseLayerDetails(text?: string): LayerDetails {
    if (!text) return {};
    try {
        const details = JSON.parse(text) as LayerDetails | null;
        const herpin = isHerpin(details?.herpin) ? details.herpin : undefined;
        const materials = Object.fromEntries(Object.entries(details?.materials || {}).filter(([, record]) => isRecord(record)));
        return { herpin, materials };
    } catch { return {}; }
}

function isRecord(value: unknown) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isHerpin(value: SavedLayer['herpin']): value is NonNullable<SavedLayer['herpin']> {
    if (value?.version !== 1 || !(value.referenceWavelength > 0) || !(value.equivalentIndex > 0)) return false;
    return Array.isArray(value.originalLayers) && value.originalLayers.every(isOriginalLayer);
}

function isOriginalLayer(layer: SavedLayer) {
    if (!layer || typeof layer.material !== 'string' || !Number.isFinite(layer.thickness)) return false;
    return !layer.herpin || isHerpin(layer.herpin);
}

function sameDefinition(a: SavedMaterial, b: SavedMaterial) {
    const derived = (record: SavedMaterial) => JSON.stringify([
        record.shiftOf, record.dn, record.dk, record.trialOffset, record.mixOf,
        record.fraction, record.scatterOf, record.sigmaNm,
    ]);
    return (a.frozen === true) === (b.frozen === true) &&
        dispersionFingerprint(a) === dispersionFingerprint(b) && derived(a) === derived(b);
}

function remapDefinition(record: SavedMaterial, remapId: (id: string) => string) {
    if (typeof record.shiftOf === 'string') return { ...record, shiftOf: remapId(record.shiftOf) };
    for (const key of ['mixOf', 'scatterOf']) {
        const ids = record[key];
        if (Array.isArray(ids)) return { ...record, [key]: ids.map(id => typeof id === 'string' ? remapId(id) : id) };
    }
    return record;
}

type PasteDefinitions = {
    copied: Materials; materials: Map<string, SavedMaterial>; held?: Materials | null;
    remapped: Map<string, string>; visiting: Set<string>;
};

function pastedMaterialId(id: string, definitions: PasteDefinitions): string {
    const { copied, materials, held, remapped, visiting } = definitions;
    const base = baseMaterialId(id);
    const record = Object.hasOwn(copied, base) ? copied[base] : undefined;
    if (!record || isBuiltinId(base) || visiting.has(base)) return id;
    if (!remapped.has(base)) {
        visiting.add(base);
        const candidate = remapDefinition(record, dependency => pastedMaterialId(dependency, definitions));
        visiting.delete(base);
        const existing = savedMaterialRecord({ materials: held }, base);
        const key = existing && !sameDefinition(existing, candidate) ? `pasted-${newLayerId()}` : base;
        remapped.set(base, key);
        if (!materials.has(key)) materials.set(key, key === base ? candidate : { ...candidate, id: key });
    }
    return id.slice(0, id.length - base.length) + remapped.get(base)!;
}

export function materialDefinitionsForPaste(sources: ClipboardLayer[], held?: Materials | null) {
    const copied = Object.fromEntries(sources.flatMap(source => Object.entries(source.materials || {})));
    const ids = savedMaterialIds({ frontLayers: sources, materials: copied });
    const materials = new Map(Object.entries(held || {}));
    const remapped = new Map<string, string>();
    const definitions = { copied, materials, held, remapped, visiting: new Set<string>() };
    const remapId = (id: string) => pastedMaterialId(id, definitions);
    for (const id of ids) remapId(id);

    function remapLayer<T extends SavedLayer>(layer: T): T {
        const material = layer.material && remapId(layer.material);
        const herpin = layer.herpin;
        return { ...layer, material, ...(herpin ? { herpin: { ...herpin, originalLayers: herpin.originalLayers.map(remapLayer) } } : {}) };
    }
    return { materials: remapped.size ? { materials: Object.fromEntries(materials) } : {}, remapLayer };
}

/**
 * Only a blocked browser read (null) can use the table's last copy.
 * Empty or unavailable desktop text must never paste a stale selection.
 */
export async function readClipboardText(view?: Window) {
    try {
        const text = await textClipboard(view)?.readText();
        if (typeof text === 'string') return text;
    } catch { /* The clipboard can be unavailable or busy. */ }
    return usesBrowserClipboard() ? null : '';
}

export async function writeClipboardText(text: string, view?: Window) {
    try {
        const clipboard = textClipboard(view);
        if (!clipboard) return false;
        await clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
}

export async function readLayerClipboard(fallback: ClipboardLayer[] = [], view?: Window) {
    const text = await readClipboardText(view);
    return text === null ? fallback : parseLayers(text);
}

export function writeLayerClipboard(layers: Layer[] | null | undefined, materials?: Record<string, unknown> | null, view?: Window) {
    const seen = new Set<string>();
    const copied = (layers || []).map(layer => ({
        material: layer.material, thickness: layer.thickness, locked: layer.locked, ...layerDetails(layer, seen, materials),
    }));
    void writeClipboardText(serializeLayers(copied), view);
    return copied;
}

/** Spreadsheet-oriented export: deliberately not accepted by parseLayers(). */
export function serializeStackTable(layers: Layer[] | null | undefined, materialName: (id: string) => string = id => id, columns: { material: string; thickness: string }) {
    const rows = (layers || []).map(layer => [
        String(materialName(layer.material) || layer.material || '').replace(/[\t\r\n]/g, ' '),
        Number(layer.thickness),
    ].join('\t'));
    return [`${columns.material}\t${columns.thickness}`, ...rows].join('\n');
}

export function writeStackTableClipboard(layers: Layer[] | null | undefined, materialName: (id: string) => string, columns: { material: string; thickness: string }, view?: Window) {
    return writeClipboardText(serializeStackTable(layers, materialName, columns), view);
}
