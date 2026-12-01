import { legacyItems } from "./legacyStorage.js";
import { change, read, keyed, write, errors } from "./browserStorage.js";
import { demoCatalogs } from "./demoCatalogs.js";

type Catalog = { id: string; [key: string]: unknown };
type CatalogRow = { catalog: Catalog; mtime: number };
// null records a user's removal of a starter catalog.
type CatalogRows = Record<string, CatalogRow | null>;

let migration: Promise<void> | undefined;
function loadLegacy() {
  migration ??= importCatalogs().catch(error => {
    migration = undefined;
    throw error;
  });
  return migration;
}

async function importCatalogs() {
  if (await read("legacy-catalogs-v1", () => false)) return;
  const legacy = await legacyItems<Catalog>("catalogs").catch(() => []);
  if (legacy.length === 0) return;
  await change("catalogs", empty, source => {
    const saved = keyed(source);
    for (const catalog of legacy) {
      if (!Object.hasOwn(saved, catalog.id)) saved[catalog.id] = { catalog, mtime: 0 };
    }
  });
  await write("legacy-catalogs-v1", true);
}

const empty = (): CatalogRows => ({});

function catalogs<T extends object>(edit: (rows: CatalogRows) => T, save = false) {
  const use = (rows: CatalogRows) => ({ success: true, ...edit(keyed(rows)) });
  return loadLegacy().then(async () => save
    ? change("catalogs", empty, use)
    : use(await read("catalogs", empty))).catch(errors);
}

function catalogRow(rows: CatalogRows, id: string) {
  if (Object.hasOwn(rows, id)) return rows[id];
  if (Object.hasOwn(demoCatalogs, id)) return { catalog: structuredClone(demoCatalogs[id]!), mtime: 0 };
}

export const catalogStorage = {
  loadCatalogs: () => catalogs(rows => {
    const ids = new Set([...Object.keys(demoCatalogs), ...Object.keys(rows)]);
    const visible = [...ids].flatMap(id => {
      const row = catalogRow(rows, id);
      return row ? [[id, row] as const] : [];
    });
    return {
      catalogs: Object.fromEntries(visible.map(([id, { catalog }]) => [id, catalog])),
      mtimes: Object.fromEntries(visible.map(([id, { mtime }]) => [id, mtime])),
      unreadable: [], agfNames: [],
    };
  }),
  saveCatalog: (catalog: Catalog, expectedMtime?: number, mode?: string) => catalogs(rows => {
    if (!catalog.id?.trim()) throw new Error("Enter a catalog ID.");
    const previous = catalogRow(rows, catalog.id);
    if (previous && mode === "create") throw new Error("exists");
    if (expectedMtime !== undefined && previous?.mtime !== expectedMtime) {
      return { success: false, error: previous ? "changed-on-disk" : "missing", ...previous };
    }
    const mtime = Math.max(Date.now(), (previous?.mtime ?? 0) + 1);
    rows[catalog.id] = { catalog, mtime };
    return { mtime };
  }, true),
  deleteCatalog: (id: string) => catalogs(rows => {
    if (Object.hasOwn(demoCatalogs, id)) rows[id] = null;
    else delete rows[id];
    return {};
  }, true),
};
