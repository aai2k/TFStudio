import { dispersionFingerprint } from '../../../../utils/materials/catalogStamps.js';
import { isBuiltinId, savedMaterialIds, savedMaterialRecord } from '../../../../utils/materials/designMaterials.js';
import { newLayerId } from '../../../../utils/io/newDesign.js';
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

export function materialDefinitionsForPaste(sources: ClipboardLayer[], held?: Materials | null) {
    const ids = new Set(savedMaterialIds({ frontLayers: sources }));
    const materials = new Map(Object.entries(held || {}));
    const remapped = new Map<string, string>();
    const existingDesign = { materials: held };
    const copied = new Map(sources.flatMap(source => Object.entries(source.materials || {})));
    for (const [id, record] of copied) {
        if (!ids.has(id) || isBuiltinId(id)) continue;
        const existing = savedMaterialRecord(existingDesign, id);
        const key = existing && dispersionFingerprint(existing) !== dispersionFingerprint(record)
            ? `pasted-${newLayerId()}` : id;
        remapped.set(id, key);
        if (!materials.has(key)) materials.set(key, record);
    }
    function remapLayer<T extends SavedLayer>(layer: T): T {
        const material = layer.material && (remapped.get(layer.material) ?? layer.material);
        const herpin = layer.herpin;
        return { ...layer, material, ...(herpin ? { herpin: { ...herpin, originalLayers: herpin.originalLayers.map(remapLayer) } } : {}) };
    }
    return { materials: remapped.size ? { materials: Object.fromEntries(materials) } : {}, remapLayer };
}

/**
 * The clipboard's text, '' when it holds none, or null when it cannot be read:
 * a browser can refuse a page the read, and the in-app copy stands in then.
 */
export async function readClipboardText() {
    try {
        const text = await navigator.clipboard?.readText?.();
        return typeof text === 'string' ? text : null;
    } catch (_) {
        return null;
    }
}

export function writeClipboardText(text: string) {
    try { navigator.clipboard?.writeText?.(text)?.catch?.(() => {}); } catch (_) {}
}

export async function readLayerClipboard(fallback: ClipboardLayer[] = []) {
    const parsed = parseLayers(await readClipboardText());
    return parsed.length ? parsed : fallback;
}

export function writeLayerClipboard(layers: Layer[] | null | undefined, materials?: Record<string, unknown> | null) {
    const seen = new Set<string>();
    const copied = (layers || []).map(layer => ({
        material: layer.material, thickness: layer.thickness, locked: layer.locked, ...layerDetails(layer, seen, materials),
    }));
    writeClipboardText(serializeLayers(copied));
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

export async function writeStackTableClipboard(layers: Layer[] | null | undefined, materialName: (id: string) => string, columns: { material: string; thickness: string }) {
    const text = serializeStackTable(layers, materialName, columns);
    try {
        if (typeof navigator.clipboard?.writeText !== 'function') return false;
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
}
