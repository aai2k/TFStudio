/**
 * Session-scoped in-memory cache for the parsed catalog tree and fetched
 * material documents. Shared by loadCatalog and fetchMaterial so a cleared
 * catalog also drops any materials fetched under it.
 */

export type RiiMaterial = { dataPath: string; references: string; comments: string; type: string; riiFormulaNum: number | null;
    formulaCoeffs: number[] | null; wavelengthRange: [number, number] | null; tableNK: Array<[number, number, number]> | null; tableK: Array<[number, number, number]> | null };
export type Page = { page: string; name: string; dataPath: string };
export type Book = { book: string; name: string; pages: Page[] };
export type Shelf = { shelf: string; name: string; books: Book[] };
export const cache: { catalog: Shelf[] | null; materials: Record<string, RiiMaterial> } = { catalog: null, materials: {} };

export function resetCache() {
    cache.catalog = null;
    cache.materials = {};
}
