import { afterEach, beforeEach, expect, it, vi } from "vitest";

const design = { id: "local", name: "Local design", frontLayers: [], backLayers: [] };

beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it("keeps a design across reloads when IndexedDB is unavailable and local storage works", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const first = await import("../../demo/projects.js");
    expect(await first.projects.saveDesign("My Designs", design)).toMatchObject({ success: true });

    vi.resetModules();
    const next = await import("../../demo/projects.js");
    const loaded = await next.projects.loadFolders();
    expect(loaded.folders?.find(folder => folder.id === "My Designs")?.items[0]?.design).toEqual(design);
});

it("shows examples and reports a failed save when browser storage is disabled", async () => {
    vi.stubGlobal("indexedDB", undefined);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new DOMException("Browser storage disabled", "SecurityError");
    });
    const { projects } = await import("../../demo/projects.js");
    expect(await projects.loadFolders()).toMatchObject({ success: true });
    expect(await projects.saveDesign("My Designs", design)).toMatchObject({
        success: false,
        error: expect.stringContaining("site storage"),
    });
});

it.each(["onblocked", "onerror"] as const)("keeps cached records readable on IndexedDB %s and reports failed writes", async (event) => {
    localStorage.setItem("tfstudio:browser-demo:projects:v1", JSON.stringify([
        { id: "My Designs", name: "My Designs", items: [{ id: design.id, design, mtime: 1 }] },
    ]));
    vi.stubGlobal("indexedDB", {
        open() {
            const request: Partial<IDBOpenDBRequest> = {};
            queueMicrotask(() => request[event]?.call(request as IDBOpenDBRequest, new Event(event.slice(2)) as IDBVersionChangeEvent));
            return request;
        },
    });
    const { projects } = await import("../../demo/projects.js");
    const { catalogStorage } = await import("../../demo/catalogStorage.js");
    const { presetStorage } = await import("../../demo/presetStorage.js");
    const loaded = await projects.loadFolders();
    expect(loaded.folders?.[0]?.items[0]?.design).toEqual(design);
    expect(await catalogStorage.loadCatalogs()).toMatchObject({ success: true, catalogs: {} });
    expect(await presetStorage.listMFPresets()).toMatchObject({ success: true, presets: [] });
    expect(await projects.saveDesign("My Designs", { ...design, name: "Changed" })).toMatchObject({
        success: false,
        error: expect.stringContaining("database is unavailable"),
    });
    expect((await projects.loadFolders()).folders?.[0]?.items[0]?.design).toEqual(design);
});
