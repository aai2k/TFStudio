import { describe, expect, it } from "vitest";
import { emptyDeviation } from "./deviationSpec.js";
import { deviatedDesign } from "./perturb.js";

const design = {
  name: "AR",
  incidentMedium: "Air",
  exitMedium: "Air",
  substrate: { material: "BK7", thickness: 1 },
  referenceWavelength: 550,
  frontLayers: [
    { id: "a", material: "TiO2", thickness: 100 },
    { id: "b", material: "SiO2", thickness: 50 },
  ],
  backLayers: [],
};

// A material of constant index 2, whatever the id.
const resolve = () => ({ getNK: () => [2, 0] });

describe("deviatedDesign", () => {
  it("leaves a design with no deviation as it was, with no definitions of its own", () => {
    const made = deviatedDesign(design, emptyDeviation(), resolve);
    expect(made.frontLayers.map(l => l.thickness)).toEqual([100, 50]);
    expect(made.frontLayers.map(l => l.material)).toEqual(["TiO2", "SiO2"]);
    expect(made.materials).toBeUndefined();
  });

  it("scales and offsets the thicknesses and holds one at zero", () => {
    const dev = { ...emptyDeviation(), globalThicknessScale: 1.1, globalThicknessOffset: -60 };
    const made = deviatedDesign(design, dev, resolve);
    expect(made.frontLayers[0]!.thickness).toBeCloseTo(50, 12);
    expect(made.frontLayers[1]!.thickness).toBe(0);
  });

  it("converts an offset in quarter waves with the index at the reference wavelength", () => {
    const dev = { ...emptyDeviation(), globalThicknessOffset: 0.1, globalThicknessOffsetUnit: "qw" };
    const made = deviatedDesign(design, dev, resolve);
    // 0.1 quarter waves of 550 nm in a film of index 2: 0.1 * 550 / (4 * 2) nm.
    expect(made.frontLayers[0]!.thickness).toBeCloseTo(100 + (0.1 * 550) / 8, 12);
  });

  it("shifts the coating layers by the global and per-material Δn and Δk, the media by the material's alone", () => {
    const dev = {
      ...emptyDeviation(),
      globalDeltaN: 0.01,
      globalDeltaK: 0.001,
      perMaterial: { TiO2: { dn: 0.02, dk: 0, dScale: 1, dOffset: 0, dOffsetUnit: "nm" }, BK7: { dn: -0.03, dk: 0, dScale: 1, dOffset: 0, dOffsetUnit: "nm" } },
    };
    const made = deviatedDesign(design, dev, resolve);
    const [first, second] = made.frontLayers;
    expect(made.materials![first!.material!]).toMatchObject({ shiftOf: "TiO2", dn: 0.03, dk: 0.001 });
    expect(made.materials![second!.material!]).toMatchObject({ shiftOf: "SiO2", dn: 0.01, dk: 0.001 });
    expect(made.incidentMedium).toBe("Air");
    expect(made.materials![made.substrate.material!]).toMatchObject({ shiftOf: "BK7", dn: -0.03, dk: 0 });
    expect(made.substrate.thickness).toBe(1);
  });

  it("gives a layer and a medium of one material a definition each", () => {
    const sameMaterial = { ...design, substrate: { material: "SiO2", thickness: 1 } };
    const dev = {
      ...emptyDeviation(),
      globalDeltaN: 0.01,
      perMaterial: { SiO2: { dn: 0.05, dk: 0, dScale: 1, dOffset: 0, dOffsetUnit: "nm" } },
    };
    const made = deviatedDesign(sameMaterial, dev, resolve);
    expect(made.materials![made.frontLayers[1]!.material!]!.dn).toBeCloseTo(0.06, 12);
    expect(made.materials![made.substrate.material!]!.dn).toBeCloseTo(0.05, 12);
    expect(made.frontLayers[1]!.material).not.toBe(made.substrate.material);
  });

  it("reports an offset in optical units on a material with no index", () => {
    const dev = { ...emptyDeviation(), globalThicknessOffset: 1, globalThicknessOffsetUnit: "ot" };
    expect(() => deviatedDesign(design, dev, () => ({ getNK: () => [NaN, 0] }))).toThrow(/no refractive index/);
  });
});
