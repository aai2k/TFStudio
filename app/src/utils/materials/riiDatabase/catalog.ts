/**
 * Catalog tree loading (catalog-nk.yml) and offline-mirror status/update.
 */

import { fetchYamlCached, CATALOG_URL } from './fetch.js';
import { cache, resetCache } from './cache.js';
import { _stripHtml } from './htmlUtils.js';
import type { Page, Book, Shelf } from './cache.js';
import type { electronApi } from '../../../backend/electronApi.js';
type RawPage = { PAGE?: string; name?: string; data?: string };
type RawBook = { BOOK?: string; name?: string; content?: RawPage[] };
type RawShelf = { SHELF?: string; name?: string; content?: RawBook[] };
type DatabaseStatus = { hasLocal: boolean; lastUpdated: string | null; materialCount: number; previousMirror?: string | null; source?: string; error?: string };
const bridge = () => (window as unknown as { electronAPI?: typeof electronApi }).electronAPI;

function _buildPage(pageItem: RawPage): Page | null {
    if (pageItem.PAGE === undefined) return null;  // skip DIVIDERs within book
    return { page: pageItem.PAGE, name: _stripHtml(pageItem.name || pageItem.PAGE), dataPath: pageItem.data || '' };
}

function _buildBook(bookItem: RawBook): Book | null {
    if (bookItem.BOOK === undefined) return null;  // skip DIVIDERs within shelf
    const book: Book = { book: bookItem.BOOK, name: _stripHtml(bookItem.name || bookItem.BOOK), pages: [] };
    for (const pageItem of (bookItem.content || [])) {
        const page = _buildPage(pageItem);
        if (page) book.pages.push(page);
    }
    return book;
}

function _buildShelf(shelfItem: RawShelf): Shelf | null {
    if (shelfItem.SHELF === undefined) return null;  // skip top-level DIVIDERs
    const shelf: Shelf = { shelf: shelfItem.SHELF, name: _stripHtml(shelfItem.name || shelfItem.SHELF), books: [] };
    for (const bookItem of (shelfItem.content || [])) {
        const book = _buildBook(bookItem);
        if (book) shelf.books.push(book);
    }
    return shelf;
}

/**
 * Load and parse the catalog-nk.yml.
 * Returns an array of shelf objects:
 *   { shelf, name, books: [{ book, name, pages: [{ page, name, dataPath }] }] }
 */
export async function loadCatalog() {
    if (cache.catalog) return cache.catalog;

    const raw = await fetchYamlCached('catalog-nk.yml', CATALOG_URL);  // SHELF / DIVIDER items
    const shelves: Shelf[] = [];
    for (const shelfItem of raw as RawShelf[]) {
        const shelf = _buildShelf(shelfItem);
        if (shelf) shelves.push(shelf);
    }

    cache.catalog = shelves;
    return shelves;
}

/** Clear cached catalog (force re-fetch on next call). */
export function clearCatalogCache() {
    resetCache();
}

/** Current mirror details and the location of the previous database, when one was saved. */
export async function getDatabaseStatus(): Promise<DatabaseStatus> {
    if (!bridge()?.riiGetStatus) return { hasLocal: false, lastUpdated: null, materialCount: 0, source: 'none' };
    try { return await bridge()!.riiGetStatus() as unknown as DatabaseStatus; }
    catch (e) { return { hasLocal: false, lastUpdated: null, materialCount: 0, source: 'none', error: (e as { message: string }).message }; }
}

/**
 * Download the latest database from GitHub into the offline mirror, then drop
 * the in-session caches so subsequent reads use the refreshed data.
 * A successful update also returns the previous mirror's path when a database was replaced.
 */
export async function updateDatabase() {
    // No text here: the Material Editor names this case from the locale.
    if (!bridge()?.riiUpdate) return { success: false, unavailable: true };
    const res = await bridge()!.riiUpdate();
    if (res.success) clearCatalogCache();
    return res;
}
