/**
 * Where the materials of an imported CODE V coating go: a user catalog named
 * after the file, made on the first import and merged into on every later one.
 */

import { addCatalog, getCatalogs, materialIdTaken } from '../../../../utils/materials/catalogManager.js';
import { randomHex } from '../../../../utils/materials/catalogManager/randomHex.js';
import type { codevStackToDesign } from '../../../../utils/io/codevCoatingFile.js';

type Material = { id?: string; name?: string; [key: string]: unknown };
type Catalog = { id: string; name: string; sourceFile?: string | null; materials: Record<string, Material>; [key: string]: unknown };
type Materials = ReturnType<typeof codevStackToDesign>['materials'];

const baseName = (fileName: string) => String(fileName || 'coating').replace(/\.[^.]*$/, '');
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'coating';
const nameKey = (material: Material | undefined) => String(material?.name ?? '').trim().toUpperCase();

/**
 * The catalog an import from this file goes into.
 *
 * A file imported before (the same path) goes back into its own catalog. A new
 * one gets the file's base name plus a random part as its id, as a new user
 * catalog does: two files of one name, on one computer or on two, would
 * otherwise share an id, and a design made with one would be computed with the
 * other's material of the same name.
 *
 * @param {string} fileName  base name shown to the user, e.g. `AR4.seq`
 * @param {string} [filePath]  full path, used to recognise a re-import
 * @param {Object[]} [catalogs]  the catalogs to look in
 * @returns {{ id: string, name: string, existing: Object|null }}
 */
export function catalogIdFor(fileName: string, filePath?: string, catalogs: Catalog[] = getCatalogs()) {
    const own = filePath && catalogs.find(cat => cat.id.startsWith('codev_') && cat.sourceFile === filePath);
    if (own) return { id: own.id, name: own.name, existing: own };

    const base = baseName(fileName);
    const taken = new Set(catalogs.map(cat => cat.id));
    let id;
    do id = `codev_${slug(base)}_${randomHex(4)}`; while (taken.has(id));
    return { id, name: `CODE V ${base}`, existing: null };
}

// `base`, or the first of `base_2`, `base_3`, … that `taken` says is free.
function freeId(taken: (id: string) => boolean, base: string) {
    let id = base;
    let suffix = 2;
    while (taken(id)) id = `${base}_${suffix++}`;
    return id;
}

// The id under which the catalog held a material of this name before the
// import, or null.
function heldId(existing: Catalog | null, material: Material) {
    const held = existing?.materials || {};
    return Object.keys(held).find(id => nameKey(held[id]) === nameKey(material)) || null;
}

/**
 * What an import of these materials writes to the file's catalog, without
 * writing it.
 *
 * A material the catalog already holds under the same name is kept as it is,
 * edits made in the Material Editor included, and the coating is built with
 * it; any other is added under an id the catalog never gave out (see
 * materialIdTaken). Nothing else of the catalog is touched. A file never
 * imported gets the catalog a first import would make, whose random part (see
 * catalogIdFor) is drawn anew on each call.
 *
 * @param {Array<{ key: string, material: Object }>} materials  as codevStackToDesign returns them
 * @param {string} fileName
 * @param {string} [filePath]
 * @returns {{ cat: Object, idOf: Object<string, string> }}  the catalog as it
 *   would be written, and each key's `catalogId:materialId`
 */
export function codevRegistration(materials: Materials, fileName: string, filePath?: string) {
    const { id: catId, name, existing } = catalogIdFor(fileName, filePath);
    const held = { ...(existing?.materials || {}) };
    const idOf: Record<string, string> = {};
    for (const { key, material } of materials) {
        let id = heldId(existing, material);
        if (!id) {
            id = freeId(candidate => !!held[candidate] || materialIdTaken(existing, candidate), material.id || 'material');
            held[id] = { ...material, id };
        }
        idOf[key] = `${catId}:${id}`;
    }
    const cat = existing
        ? { ...existing, materials: held }
        : { id: catId, name, source: 'user', sourceFile: filePath || null, materials: held };
    return { cat, idOf };
}

/**
 * Put the materials of one import into the file's catalog, as
 * codevRegistration describes.
 *
 * @returns {{ cat: Object, catName: string, idOf: Object<string, string> }}  the
 *   catalog as written, its name, and each key's `catalogId:materialId`
 */
export function registerCodevMaterials(materials: Materials, fileName: string, filePath?: string) {
    const { cat, idOf } = codevRegistration(materials, fileName, filePath);
    return { cat, catName: addCatalog(cat).name, idOf };
}
