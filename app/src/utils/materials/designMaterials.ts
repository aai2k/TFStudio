/**
 * Design-scoped material resolution.
 *
 * A design references materials by id (`builtin:SiO2`, `user_hr:Ta2O5`,
 * `agf:N-BK7`). Ids outside the built-in library resolve only against catalogs
 * held on the machine that created them, so a design loses those materials when
 * it travels to another installation, or when its catalog is renamed or
 * deleted locally. Resolving such an id to Air yields a plausible spectrum for a
 * coating nobody designed, so resolution reports it as `missing` instead.
 *
 * A design therefore carries the dispersion definition of every non-built-in
 * material it uses in a `materials` block, as a backup. A catalog on this
 * machine that holds the id comes first, so an edit in the Material Editor
 * reaches every design that uses the material, and each save writes the
 * catalog's current definition into the block. The block is consulted for an id
 * no catalog here holds: a file received from another installation, or a
 * catalog deleted since the design was saved.
 *
 * An id alone does not say which catalog a material came from: two computers
 * can each have a catalog called `user_my_catalog` or `zemax_coating` with
 * different data. So every catalog the user can change carries a random stamp
 * (`uid`), and each definition a save writes records the stamp of its catalog
 * (`catalogUid`). A definition stamped by another catalog than the one holding
 * the id here is the design's own, and the design computes with it, unless its
 * n,k are that catalog's (catalogStamps.js). A definition with no stamp,
 * written before stamps existed, follows the catalog. A catalog never gives a
 * deleted material's id to a new one, so a design that kept the deleted
 * material keeps computing with it.
 *
 * Built-in materials are referenced by id, never embedded. Their dispersion is
 * JavaScript in materialDatabase.js rather than data, so embedding one would
 * mean resampling it into a table, an approximation of a material every
 * installation already holds exactly.
 */
import { environmentMaterialIds } from '../environments/environments.js';
import { baseMaterialId, parseThermalId, resolvedAtTemperature } from '../environments/temperatureModel.js';
import { getMaterialById, materialLabel } from './catalogManager.js';
import { fromAnotherCatalog, localCatalogUid } from './catalogStamps.js';
import { makeGetNK } from './catalogManager/dispersion.js';
import { stripGetNK } from './catalogManager/persistence.js';
import { herpinMaterialRecord } from './herpinMaterial.js';
import { getMaterial, MATERIAL_MAP } from './materialDatabase.js';
import { hasTabulatedComponent, interpolationRuleOf } from './pchip.js';
import type { CatalogMaterial } from './catalogManager/state.js';
import type { SavedMaterial } from '../io/newDesign.js';
type Layer = { material?: string | null; herpin?: { version?: number; equivalentIndex?: number; referenceWavelength?: number; originalLayers?: readonly Layer[] } | null };
type Design = { incidentMedium?: string | null; exitMedium?: string | null; substrate?: { material?: string | null } | null; frontLayers?: readonly Layer[] | null; backLayers?: readonly Layer[] | null; materials?: Record<string, unknown> | null };
type Material = CatalogMaterial & { getNK: NonNullable<ReturnType<typeof makeGetNK>> };
type Resolution = { material: Material; status: 'embedded' | 'catalog' | 'missing' | 'unset'; conflict?: boolean };
const MAX_DERIVATION_DEPTH = 8;
const missing = (): Resolution => ({ material: getMaterial('Air') as Material, status: 'missing' });
const shiftModels = new WeakMap<object, Material>();

/** An offset leaves the validity range and data coverage of its base unchanged. */
export function offsetMaterialModel(material: object) {
    return shiftModels.get(material);
}

// Material objects built from embedded records, keyed by the record itself.
// Embedded records live on the design, which is React state and is posted to
// workers by structured clone, so the getNK closure is cached here rather than
// attached to the record the way getMaterialById attaches it to catalog entries.
const embeddedCache = new WeakMap<SavedMaterial, Material | null>();

/** Raised when calculation code asks for a material the design cannot resolve. */
export class UnresolvedDesignMaterialError extends Error {
    code: string;
    materialId: string | null | undefined;
    constructor(id: string | null | undefined) {
        super(`Unresolved design material: ${id}`);
        this.name = 'UnresolvedDesignMaterialError';
        this.code = 'UNRESOLVED_DESIGN_MATERIAL';
        this.materialId = id;
    }
}

// The material an embedded record describes, or null when its optical constants
// cannot be computed here (see makeGetNK).
function embeddedMaterial(record: SavedMaterial) {
    if (embeddedCache.has(record)) return embeddedCache.get(record) as Material | null;
    const getNK = makeGetNK(record as CatalogMaterial);
    const material = getNK && {
        ...record,
        ...(hasTabulatedComponent(record as Parameters<typeof hasTabulatedComponent>[0]) ? { interp: interpolationRuleOf(record as CatalogMaterial) } : {}),
        getNK,
    };
    embeddedCache.set(record, material);
    return material;
}

/**
 * True for ids the built-in library serves: the `builtin:` prefix, or a bare
 * legacy name such as `BK7` from designs saved before compound ids existed.
 * Another bare id, such as the one a Herpin equivalent layer gets, names a
 * material only the design holds, and has to be written with it.
 */
export function isBuiltinId(id: string) {
    return id.startsWith('builtin:') || (!id.includes(':') && id in MATERIAL_MAP);
}

// Herpin equivalent layers saved by 1.6.3 to 1.8.4 lost their material, but each
// layer still holds its equivalent index; the material is rebuilt from that. In
// an environment at another temperature the layer names the material at that
// temperature, made from this one.
const herpinCache = new WeakMap<Design, Map<string, SavedMaterial | null>>();
function herpinRecordFromLayers(design: Design | null | undefined, id: string) {
    if (!design || !String(id).startsWith('herpin-')) return null;
    let byId = herpinCache.get(design);
    if (!byId) herpinCache.set(design, byId = new Map());
    if (!byId.has(id)) {
        const layer = [...(design.frontLayers || []), ...(design.backLayers || [])]
            .find(candidate => baseMaterialId(candidate.material as string) === id && candidate.herpin?.version === 1);
        const E = layer?.herpin?.equivalentIndex;
        byId.set(id, Number.isFinite(E) && E! > 0
            ? herpinMaterialRecord(id, E, layer!.herpin!.referenceWavelength) : null);
    }
    return byId.get(id);
}

/**
 * `design` with a definition for each Herpin layer material it does not carry,
 * rebuilt from the layer as herpinRecordFromLayers does. The Design Editor
 * reads a layer's material from the design's `materials` block, which files
 * written by 1.6.3 to 1.8.4 lack for these. The same object when none is
 * missing.
 */
export function withHerpinRecords<T extends Design | null | undefined>(design: T): T {
    const added: Record<string, SavedMaterial> = {};
    for (const id of designMaterialIds(design)) {
        if (design!.materials?.[id]) continue;
        const record = herpinRecordFromLayers(design, id);
        if (record) added[id] = record;
    }
    return (Object.keys(added).length ? { ...design, materials: { ...(design!.materials || {}), ...added } } : design) as T;
}

/**
 * Resolve one material id against a design: the local catalogs first, then the
 * definition the design carries.
 *
 * `missing` still carries Air as its material so callers can render a layer
 * list without crashing, but it must not be treated as a result; see
 * `unresolvedMaterials`. A definition the design carries but this program
 * cannot compute is `missing` too when no catalog here holds the id, or when
 * it came from another catalog than the one that does: computing with that
 * catalog would mean computing a different material.
 *
 * `conflict` is set on an `embedded` result when a catalog here holds the id
 * with other n,k: the design computes with its own copy, and a catalog row of
 * the same id is another material.
 *
 * A material at another temperature (environments/temperatureModel.js)
 * resolves as the material it is made from does, with its index changed.
 *
 * @returns {{ material: Object, status: 'embedded'|'catalog'|'missing'|'unset', conflict?: true }}
 */
export function resolveDesignMaterial(design: Design | null | undefined, id: string | null | undefined): Resolution {
    return resolveAt(design, id, 0);
}

function resolveAt(design: Design | null | undefined, id: string | null | undefined, depth: number): Resolution {
    if (!id) return { material: getMaterial('Air') as Material, status: 'unset' };
    if (parseThermalId(id)) {
        return depth >= MAX_DERIVATION_DEPTH ? missing() : resolvedAtTemperature(resolveAt(design, baseMaterialId(id), depth + 1), id);
    }

    const record = (design?.materials?.[id] ?? herpinRecordFromLayers(design, id)) as SavedMaterial | null | undefined;
    return typeof record?.shiftOf === 'string' ? fromShift(design, record, depth) : resolveStored(id, record);
}

function resolveStored(id: string, record: SavedMaterial | null | undefined): Resolution {
    const registered = getMaterialById(id);
    const conflict = !!registered && fromAnotherCatalog(record, id, registered);
    if (registered && !conflict && record?.frozen !== true) return { material: registered, status: 'catalog' };
    if (record) return fromRecord(record, conflict);

    // Reachable before initCatalogs runs, when the registry is still empty.
    const legacy = (MATERIAL_MAP as Record<string, Material>)[id];
    return legacy ? { material: legacy, status: 'catalog' } : missing();
}

// Keep the base model's units, range and constants. Sample it before applying
// the net offset, so a table's interpolation and any dispersion fit are retained.
function fromShift(design: Design | null | undefined, record: SavedMaterial, depth: number): Resolution {
    let ds = depth;
    let nominalId = record.shiftOf as string;
    const shifts: SavedMaterial[] = [record];
    while (ds < MAX_DERIVATION_DEPTH) {
        ds++;
        const next = design?.materials?.[nominalId] as SavedMaterial | undefined;
        if (typeof next?.shiftOf !== 'string') {
            const base = resolveAt(design, nominalId, ds);
            if (base.status === 'missing') return base;
            const sum = (key: 'dn' | 'dk') => shifts.reduceRight((total, shift) => {
                const delta = shift[key];
                return total + (typeof delta === 'number' && Number.isFinite(delta) ? delta : 0);
            }, 0);
            const dn = sum('dn'), dk = sum('dk');
            const getNK = (lambda: number): [number, number] => {
                const [n, k] = base.material.getNK(lambda);
                return [n + dn, Math.max(0, k + dk)];
            };
            const material = {
                ...base.material, ...record, getNK,
                formulaNum: null, tabData: undefined, coefficients: undefined, kTable: undefined, dispersionFit: undefined,
            } as Material;
            shiftModels.set(material, base.material);
            return { material, status: 'embedded' };
        }
        shifts.push(next);
        nominalId = next.shiftOf;
    }
    return missing();
}

// resolveDesignMaterial's answer for the definition the design carries.
function fromRecord(record: SavedMaterial, conflict: boolean): Resolution {
    const material = embeddedMaterial(record);
    if (!material) return missing();
    return conflict ? { material, status: 'embedded', conflict } : { material, status: 'embedded' };
}

/**
 * The name a material id is shown by in a design: the material's own name, or
 * the id without its catalog prefix when the id resolves nowhere. An empty id
 * is Air, which is what the design computes with.
 */
export function designMaterialName(design: Design | null | undefined, id: string | null | undefined) {
    const { material, status } = resolveDesignMaterial(design, id);
    return (status !== 'missing' && material.name) || materialLabel(id);
}

/**
 * The same name without the qualifier in brackets, 'BK7' for 'BK7 (Schott)', for
 * a place with room for a word.
 */
export function designMaterialShortName(design: Design | null | undefined, id: string | null | undefined) {
    return designMaterialName(design, id).split(' (')[0]!;
}

/**
 * A memoized `(id) => material` bound to one design. This is what evaluation code
 * should use: it falls back to the definitions the design carries, which a bare
 * id lookup cannot, and refuses to turn an unresolved id into an optical result.
 */
export function designMaterialLookup(design: Design | null | undefined) {
    const cache = new Map<string | null | undefined, Material>();
    return (id: string | null | undefined) => {
        if (!cache.has(id)) {
            const resolved = resolveDesignMaterial(design, id);
            if (resolved.status === 'missing') throw new UnresolvedDesignMaterialError(id);
            cache.set(id, resolved.material);
        }
        return cache.get(id)!;
    };
}

/**
 * The ids `design` computes with a copy of its own while a catalog here holds
 * the id with other n,k (`conflict` above), among the ids it uses and the
 * copies it carries. In this design the id means its copy, so that catalog's
 * material is not offered for it.
 */
export function conflictingIds(design: Design | null | undefined) {
    const ids = new Set([...designMaterialIds(design), ...Object.keys(design?.materials || {})]);
    return new Set([...ids].filter(id => resolveDesignMaterial(design, id).conflict));
}

/**
 * Every distinct material id a design references: media and substrate
 * included, and those its other environments name (environments.js), so a
 * save embeds them with the rest.
 */
export function designMaterialIds(design: Design | null | undefined) {
    if (!design) return [];
    return [...new Set([...ownMaterialIds(design), ...environmentMaterialIds(design)])];
}

// Ids without duplicates or blanks, each material at another temperature by
// the material it is made from, which is what has to resolve.
const distinctMaterials = (ids: Array<string | null | undefined>) => [...new Set((ids.filter(Boolean) as string[]).map(baseMaterialId))] as string[];

// The ids of the design's own fields, those environment 1 computes with.
function ownMaterialIds(design: Design) {
    return distinctMaterials([
        design.incidentMedium,
        design.exitMedium,
        design.substrate?.material,
        ...(design.frontLayers || []).map(layer => layer.material),
        ...(design.backLayers || []).map(layer => layer.material),
    ]);
}

/**
 * The material ids a window computes with. With `side`, `'front'` or
 * `'back'`, those of a window that evaluates that side alone: the medium
 * light arrives from (the incident medium for the front, the exit medium for
 * the back), the substrate, and the side's layers. Without it, or with
 * `'total'` (both sides at once), every material of the design's own fields.
 * A window computing another environment passes the design that environment
 * computes (environmentDesign).
 */
export function computedMaterialIds(design: Design | null | undefined, side?: string) {
    const keys = SIDE_KEYS[side as keyof typeof SIDE_KEYS];
    if (!design) return [];
    if (!keys) return ownMaterialIds(design);
    return distinctMaterials([
        design[keys.medium],
        design.substrate?.material,
        ...(design[keys.layers] || []).map(layer => layer.material),
    ]);
}

// The design fields one side is computed with: the medium light arrives from
// and the side's layers.
const SIDE_KEYS = {
    front: { medium: 'incidentMedium', layers: 'frontLayers' },
    back: { medium: 'exitMedium', layers: 'backLayers' },
} as const;

/**
 * The ids a save has to write a definition for: the ones the design computes
 * with, and the ones inside its Herpin layers, which Expand brings back.
 */
export function savedMaterialIds(design: Design) {
    const ids = new Set(designMaterialIds(design));
    const pending = [...(design.frontLayers || []), ...(design.backLayers || [])];
    for (const layer of pending) {
        for (const original of layer.herpin?.originalLayers || []) {
            if (original.material) ids.add(original.material);
            pending.push(original);
        }
    }
    for (const id of ids) {
        const record = design.materials?.[id] as SavedMaterial | undefined;
        for (const base of materialDependencies(record)) ids.add(baseMaterialId(base));
    }
    return [...ids];
}

/** Material IDs used by the dispersion definition itself. */
export function materialDependencies(record: SavedMaterial | undefined) {
    return [record?.shiftOf, ...(Array.isArray(record?.mixOf) ? record.mixOf : []),
        ...(Array.isArray(record?.scatterOf) ? record.scatterOf : [])]
        .filter((id): id is string => typeof id === 'string');
}

/**
 * The definition a save writes for `id`, or null when there is none: the
 * catalog's current one with its catalog's stamp, else the one the design
 * carries, written back as it came even when it cannot be computed here (it is
 * still the author's data, for a program that can read it).
 */
export function savedMaterialRecord(design: Design | null | undefined, id: string) {
    const record = design?.materials?.[id] as SavedMaterial | undefined;
    if (typeof record?.shiftOf === 'string' || record?.frozen === true) return record;
    const { material, status } = resolveDesignMaterial(design, id);
    if (status === 'catalog') {
        const uid = localCatalogUid(id);
        return { ...stripGetNK(material), ...(uid ? { catalogUid: uid } : {}) };
    }
    if (status === 'embedded') return stripGetNK(material);
    return record ?? null;
}

/**
 * The fields a compute worker's table entry for `id` carries besides its
 * samples: `record`, the definition the worker builds `material` from for a
 * wavelength the table does not hold, except for a built-in id, which the
 * worker's own built-in library serves. The worker passes the record to
 * makeGetNK, the function every catalog and embedded material gets its n,k
 * from, so it computes the same values the material does here. The catalog
 * stamp is left out: it says where a saved copy came from, which decides how
 * an id resolves but not its n,k, so the record is the same whether the
 * material came from a catalog or from the design's copy.
 */
export function workerMaterialFields(id: string, material: Material) {
    if (isBuiltinId(id)) return {};
    // eslint-disable-next-line no-unused-vars
    const { catalogUid, ...record } = stripGetNK(material);
    return { record };
}

/** Ids the design references that resolve neither to an embedded definition nor a catalog. */
export function unresolvedMaterials(design: Design | null | undefined) {
    return designMaterialIds(design)
        .filter(id => resolveDesignMaterial(design, id).status === 'missing');
}

/**
 * Return the design with a `materials` block holding the definition of every
 * non-built-in material it references: the form written to a .tfs file.
 *
 * The block is rebuilt from the design's current ids, so materials no longer
 * referenced drop out, and a design that uses only built-ins carries no block at
 * all. Each material is written as savedMaterialRecord gives it, so a
 * catalog's current definition replaces an older one the design carried.
 * Materials that resolve nowhere have no definition to embed and are left for
 * `unresolvedMaterials` to report.
 */
export function embedDesignMaterials<T extends Design | null | undefined>(design: T): T {
    if (!design) return design;

    const materials: Record<string, SavedMaterial> = {};
    for (const id of savedMaterialIds(design)) {
        if (isBuiltinId(id)) continue;
        const record = savedMaterialRecord(design, id);
        if (record) materials[id] = record;
    }

    // eslint-disable-next-line no-unused-vars
    const { materials: previous, ...rest } = design;
    return (Object.keys(materials).length > 0 ? { ...rest, materials } : rest) as T;
}
