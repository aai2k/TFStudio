import { expect, it, vi } from "vitest";
import { catalogStorage } from "../../demo/catalogStorage.js";
import { presetStorage } from "../../demo/presetStorage.js";
import { projects } from "../../demo/projects.js";

const archive = vi.hoisted(() => ({
    folders: [{ name: "Examples", expanded: true }],
    designs: [{
        folder: "Examples", name: "Edited example", mtime: 100,
        design: {
            id: "demo-mgf2-ar", name: "Edited example",
            substrate: { material: "BK7", thickness: 1 },
            frontLayers: [{ id: "first", material: "MgF2", thickness: 83 }], backLayers: [],
        },
    }],
    catalogs: [{
        id: "lab", name: "Lab index data", source: "user",
        materials: { witness: { id: "witness", name: "Witness", formulaNum: 102, coefficients: [1.46] } },
    }],
    presets: [{
        key: "report\u0000Inspection", kind: "report", name: "Inspection",
        preset: { name: "Inspection", paper: "A4", lang: "en", blocks: [] },
    }],
}));

vi.mock("../../demo/legacyStorage.js", () => ({
    legacyItems: async (store: keyof typeof archive) => archive[store],
}));

it("restores the catalog records and report templates saved by the 2.1.0 browser demo", async () => {
    const materials = await catalogStorage.loadCatalogs();
    expect(materials).toMatchObject({ success: true, catalogs: { lab: archive.catalogs[0] } });
    const reports = await presetStorage.listReportPresets();
    expect(reports).toMatchObject({ success: true, presets: [{ name: "Inspection", file: "Inspection.tfsr" }] });
    const report = await presetStorage.loadReportPreset("Inspection");
    expect(report).toEqual({ success: true, preset: archive.presets[0]!.preset });
});

it("recovers an edited legacy example over the factory copy with the same ID", async () => {
    const result = await projects.loadFolders();
    expect(result.success).toBe(true);
    if (!result.folders) throw new Error("No saved folders");
    const examples = result.folders.flatMap(folder => folder.items).filter(item => item.id === "demo-mgf2-ar");
    expect(examples).toHaveLength(1);
    expect(examples[0]?.name).toBe("Edited example");
    expect(examples[0]?.design.frontLayers[0]?.thickness).toBe(83);
});
