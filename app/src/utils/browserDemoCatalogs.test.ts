import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const legacyItems = vi.hoisted(() => vi.fn());
vi.mock("../../demo/legacyStorage.js", () => ({ legacyItems }));

beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("indexedDB", undefined);
    localStorage.clear();
    legacyItems.mockReset().mockResolvedValue([]);
});

afterEach(() => vi.unstubAllGlobals());

const titaniaSilica = "pair_tio2_sio2";
const tantalaSilica = "pair_ta2o5_sio2";
const storedKey = "tfstudio:browser-demo:catalogs";

// Hashes of the two optical tables per catalog in the 2.1.0 web demo.
const legacyPairs = [
    [titaniaSilica, "AR/HR pair \u2014 TiO₂ / SiO₂", ["TiO2", "SiO2"], "79a02bc2672cf495b2475dd293ed8df1bcb925954e54708c1f154f84eea955e3"],
    [tantalaSilica, "AR/HR pair \u2014 Ta₂O₅ / SiO₂", ["Ta2O5", "SiO2"], "0c104e1ea2421e8ed0bafceea592dffd9d6e6331ba45f25bb4a4f72c72655b01"],
    ["pair_nb2o5_sio2", "AR/HR pair \u2014 Nb₂O₅ / SiO₂", ["Nb2O5", "SiO2"], "288bbe93131da4410b081ffd7d467d0e77d52f2c9e57a8b1f1edc62aa4d8a94b"],
    ["pair_tio2_mgf2", "AR pair \u2014 TiO₂ / MgF₂", ["TiO2", "MgF2"], "13af0e77ac3f7e467230e4325ff08d6617650b43562806cedad46d4db5c8c546"],
] as const;

it("loads all four legacy material pairs and their optical tables on a fresh browser", async () => {
    const { catalogStorage } = await import("../../demo/catalogStorage.js");
    const result = await catalogStorage.loadCatalogs();
    expect(result.success).toBe(true);
    if (!("catalogs" in result)) throw new Error("Missing catalogs");
    expect(Object.keys(result.catalogs)).toEqual(legacyPairs.map(([id]) => id));
    for (const [id, name, materials, hash] of legacyPairs) {
        const catalog = result.catalogs[id];
        expect(catalog).toMatchObject({ id, name, source: "user" });
        const entries = catalog?.materials as Record<string, { tabData: unknown }>;
        expect(Object.keys(entries)).toEqual(materials);
        const tables = materials.map(material => entries[material]?.tabData);
        expect(createHash("sha256").update(JSON.stringify(tables)).digest("hex")).toBe(hash);
        expect(result.mtimes[id]).toBe(0);
    }
});

it("prefers saved and migrated records with starter IDs and keeps a removed starter hidden", async () => {
    const saved = { id: titaniaSilica, name: "Saved TiO2 catalog", source: "user", materials: {} };
    const migrated = { id: tantalaSilica, name: "Legacy Ta2O5 catalog", source: "user", materials: {} };
    const custom = { id: "lab", name: "Lab catalog", source: "user", materials: {} };
    localStorage.setItem(storedKey, JSON.stringify({
        [titaniaSilica]: { catalog: saved, mtime: 91 }, [custom.id]: { catalog: custom, mtime: 92 },
    }));
    legacyItems.mockResolvedValue([{ ...saved, name: "Older TiO2 catalog" }, migrated]);

    const { catalogStorage } = await import("../../demo/catalogStorage.js");
    const loaded = await catalogStorage.loadCatalogs();
    expect(loaded).toMatchObject({
        success: true,
        catalogs: { [titaniaSilica]: saved, [tantalaSilica]: migrated, [custom.id]: custom },
        mtimes: { [titaniaSilica]: 91, [tantalaSilica]: 0, [custom.id]: 92 },
    });
    if (!("catalogs" in loaded)) throw new Error("Missing catalogs");
    const edited = { ...loaded.catalogs.pair_nb2o5_sio2!, name: "Edited niobia/silica catalog" };
    expect(await catalogStorage.saveCatalog(edited, 0)).toMatchObject({ success: true });
    const starter = "pair_tio2_mgf2";
    expect(await catalogStorage.deleteCatalog(starter)).toEqual({ success: true });

    vi.resetModules();
    const { catalogStorage: reopened } = await import("../../demo/catalogStorage.js");
    const result = await reopened.loadCatalogs();
    expect(result).toMatchObject({
        success: true, catalogs: { [titaniaSilica]: saved, [tantalaSilica]: migrated, [custom.id]: custom, [edited.id]: edited },
    });
    if (!("catalogs" in result)) throw new Error("Missing catalogs");
    expect(result.catalogs).not.toHaveProperty(starter);
});
