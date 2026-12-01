// A new design as the app makes one, and unique ids for its layers. The app's
// design store and the headless API both start designs here.

export type SavedLayer = { id?: string | null; material?: string; thickness?: number; locked?: boolean;
    herpin?: { version: number; referenceWavelength: number; equivalentIndex: number; originalLayers: SavedLayer[] } };

export type NewSavedDesign = {
    id: string;
    name: string;
    incidentMedium: string;
    substrate: { material: string; thickness: number };
    exitMedium: string;
    surfaceMode: string;
    mfEvalMode: string;
    frontLayers: SavedLayer[];
    backLayers: SavedLayer[];
    referenceWavelength: number;
    notes: string;
};

// Project loading supplies the layer arrays. Other fields can be absent in
// older files or carry tool-specific data that must survive an edit.
export type SavedMaterial = { catalogUid?: unknown } & Record<string, unknown>;
export type SavedMeritOperand = {
    id?: string | number | null;
    type?: string;
    enabled?: boolean;
    weight?: number;
    refId?: string;
    refId1?: string;
    refId2?: string;
} & Record<string, unknown>;
export type SavedDesign = Partial<NewSavedDesign>
    & Pick<NewSavedDesign, 'id' | 'frontLayers' | 'backLayers'>
    & {
        materials?: Record<string, SavedMaterial> | null;
        meritOperands?: SavedMeritOperand[] | null;
        qualifiers?: Record<string, unknown>[] | null;
    }
    & Record<string, unknown>;

function uid() { return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`; }

// A layer id unique within this session: two layers made in the same
// millisecond still differ by the counter.
let _layerSeq = 0;
export function newLayerId() { return `l-${Date.now()}-${(_layerSeq++).toString(36)}`; }

export function copyLayerWithFreshIds<T extends SavedLayer>(layer: T): T & { id: string } {
    const copy = { ...layer, id: newLayerId() };
    if (Array.isArray(layer.herpin?.originalLayers)) {
        copy.herpin = { ...layer.herpin, originalLayers: layer.herpin.originalLayers.map(copyLayerWithFreshIds) };
    }
    return copy;
}

/**
 * `layers` with every layer carrying a unique `id`. Layers from a loaded or
 * imported design may have none (a Zemax COATING.DAT import writes only
 * material, thickness and lock) or share one, which would make an edit reach
 * the wrong row. Only missing and repeated ids are filled in, and the array is
 * returned as it is when nothing changes.
 */
export function ensureLayerIds<T extends SavedLayer>(layers: T[]): T[];
export function ensureLayerIds<T extends SavedLayer>(layers: T[] | null | undefined): T[] | null | undefined;
export function ensureLayerIds<T extends SavedLayer>(layers: T[] | null | undefined): T[] | null | undefined {
    if (!Array.isArray(layers) || layers.length === 0) return layers;
    const seen = new Set<string>();
    let changed = false;
    const out = layers.map((l) => {
        let id = l && l.id;
        if (id == null || id === '' || seen.has(id)) { id = newLayerId(); changed = true; }
        seen.add(id);
        return (l && l.id === id) ? l : { ...l, id };
    });
    return changed ? out : layers;
}

/**
 * A bare BK7 substrate 1 mm thick in air, with no layers, its reference
 * wavelength at 550 nm. surfaceMode says which side the optimizers work on:
 * 'front_only' (the default; the back is bare), 'back_only', 'both_independent'
 * (both sides are design variables, scored as the full system) or 'symmetric'
 * (the back mirrors the front). mfEvalMode says how a one-sided design is
 * scored: 'side' on that surface alone, 'total' as the full system with the
 * substrate and the other side.
 */
export function makeDefaultDesign(name = 'New Design', id: string | null = null): NewSavedDesign {
    return {
        id: id ?? `design-${uid()}`,
        name,
        incidentMedium: 'Air',
        substrate: { material: 'BK7', thickness: 1.0 },
        exitMedium: 'Air',
        surfaceMode: 'front_only',
        mfEvalMode: 'side',
        frontLayers: [],
        backLayers: [],
        referenceWavelength: 550,
        notes: '',
    };
}
