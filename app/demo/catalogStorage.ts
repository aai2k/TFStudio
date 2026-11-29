import { legacyItems } from "./legacyStorage.js";
import { change, read, keyed, write, errors } from "./browserStorage.js";

type Catalog = { id: string; [key: string]: unknown };
type CatalogRow = { catalog: Catalog; mtime: number };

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
  const legacy = await legacyItems<Catalog>("catalogs");
  await change("catalogs", empty, source => {
    const saved = keyed(source);
    for (const catalog of legacy) {
      if (!Object.hasOwn(saved, catalog.id)) saved[catalog.id] = { catalog, mtime: 0 };
    }
  });
  await write("legacy-catalogs-v1", true);
}

const empty = (): Record<string, CatalogRow> => ({});

function catalogs(edit: (rows: Record<string, CatalogRow>) => object, save = false) {
  const use = (rows: Record<string, CatalogRow>) => ({ success: true, ...edit(keyed(rows)) });
  return loadLegacy().then(async () => save
    ? change("catalogs", empty, use)
    : use(await read("catalogs", empty))).catch(errors);
}

export const catalogStorage = {
  loadCatalogs: () => catalogs(rows => ({
    catalogs: Object.fromEntries(Object.entries(rows).map(([id, { catalog }]) => [id, catalog])),
    mtimes: Object.fromEntries(Object.entries(rows).map(([id, { mtime }]) => [id, mtime])),
    unreadable: [], agfNames: [],
  })),
  saveCatalog: (catalog: Catalog, expectedMtime?: number, mode?: string) => catalogs(rows => {
    if (!catalog.id?.trim()) throw new Error("Enter a catalog ID.");
    const nonexisting = !Object.hasOwn(rows, catalog.id);
    if (!nonexisting && mode === "create") throw new Error("exists");
    const previous = nonexisting ? undefined : rows[catalog.id];
    if (expectedMtime !== undefined && previous?.mtime !== expectedMtime) {
      return { success: false, error: previous ? "changed-on-disk" : "missing", ...previous };
    }
    const mtime = Math.max(Date.now(), (previous?.mtime ?? 0) + 1);
    rows[catalog.id] = { catalog, mtime };
    return { mtime };
  }, true),
  deleteCatalog: (id: string) => catalogs(rows => {
    delete rows[id];
    return {};
  }, true),
};
