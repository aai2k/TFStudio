import { describe, expect, it } from "vitest";
import { monteCarloRequest, trialCurveRequest } from "./monteCarloRequest.js";

const layer = (id: string, material: string, thickness: number) => ({ id, material, thickness, locked: false });

const design = {
  name: "AR",
  incidentMedium: "builtin:Air",
  exitMedium: "builtin:Air",
  substrate: { material: "builtin:BK7", thickness: 1 },
  referenceWavelength: 550,
  surfaceMode: "front_only",
  mfEvalMode: "side",
  frontLayers: [layer("a", "builtin:TiO2", 100), layer("b", "builtin:SiO2", 50)],
  backLayers: [],
};

const params = { lambdaStart: 400, lambdaEnd: 500, lambdaStep: 50, theta: 10, polarization: "p" };

const withEnvironments = {
  ...design,
  environments: [
    { id: "base", name: "Air" },
    { id: "wet", name: "Thick", thicknessFactors: { "builtin:TiO2": 1.1 } },
    { id: "dry", name: "Off", enabled: false },
  ],
};

describe("monteCarloRequest", () => {
  it("sends the design, the grid and the settings of a run on a design without environments", () => {
    const request = monteCarloRequest(design, params, { char: "T", nTrials: 5, seed: 3 });
    expect(request.environments).toBeNull();
    expect(request.useEmbeddedMaterials).toBe(true);
    expect(request.params).toEqual({ ...params });
    expect(request.options).toMatchObject({ char: "T", nTrials: 5, seed: 3, qualifiers: [] });
    expect(request.design.frontLayers).toHaveLength(2);
  });

  it("gives each environment its design, the factor of each layer and the mode it is scored in", () => {
    const qualifiers = [
      { id: "q1", enabled: true, kind: "T_AT" },
      { id: "q2", enabled: true, kind: "T_AT", env: "wet" },
      { id: "q3", enabled: true, kind: "T_AT", env: "dry" },
    ];
    const { environments } = monteCarloRequest(withEnvironments, params, {
      char: "R", evalMode: "front", qualifiers, environments: ["base", "dry"],
    });
    expect.assert(environments);
    expect(environments.spreads).toEqual(["base", "dry"]);
    expect(environments.judged).toEqual(["base", "wet"]);
    expect(environments.qualifierEnvironments).toEqual([["base", "wet"], ["wet"], []]);
    const ids = environments.list.map((entry: { id: string }) => entry.id);
    expect(ids).toEqual(["base", "dry", "wet"]);
    const wet = environments.list.find((entry: { id: string }) => entry.id === "wet");
    expect(wet).toMatchObject({ number: 2, name: "Thick", evalMode: "front", frontFactors: [1.1, 1] });
    expect.assert(wet && "design" in wet);
    expect(wet.design.frontLayers).toHaveLength(2);
    const base = environments.list[0];
    expect(base).toBeDefined();
    expect(base && "design" in base).toBe(false);
  });

  it("freezes material records and keeps a bad inactive environment out of the samples-only request", () => {
    const film = { id: "film", name: "Film", formulaNum: 102, coefficients: [1.73] };
    const thermal = {
      ...design,
      frontLayers: [layer("f", film.id, 100)],
      materials: { [film.id]: film },
      environments: [
        { id: "base" },
        { id: "hot", enabled: false, temperatureC: 80, substrate: { material: "missing:glass" } },
      ],
    };
    const request = monteCarloRequest(thermal, params, {
      samplesOnly: true, environments: ["base", "hot"], qualifiers: [{ id: "T", env: "hot", enabled: true }],
    });
    expect(request.useEmbeddedMaterials).toBe(true);
    expect(request.design.materials?.film).toEqual({ ...film, frozen: true });
    expect(request.environments?.list.map(entry => entry.id)).toEqual(["base"]);
    expect(request.environments?.unavailable).toEqual([{ id: "hot", reason: expect.stringContaining("missing:glass") }]);
    expect(request.environments?.qualifierEnvironments).toEqual([[]]);

    thermal.environments[1]!.enabled = true;
    expect(() => monteCarloRequest(thermal, params, {
      samplesOnly: true, environments: ["base", "hot"], qualifiers: [{ id: "T", env: "hot", enabled: true }],
    })).toThrow("missing:glass");
  });
});

describe("trialCurveRequest", () => {
  it("names no environment for environment 1 and builds the others as a run does", () => {
    const record = { i: 1, dThkF: [0.5, -0.2] };
    const snapshot = monteCarloRequest(withEnvironments, params, { char: "R", evalMode: "front" });
    const own = trialCurveRequest(snapshot, record);
    expect(own.environment).toBeNull();
    expect(own.record).toBe(record);
    expect(own.useEmbeddedMaterials).toBe(snapshot.useEmbeddedMaterials);
    expect(own.options).toEqual({ char: "R", evalMode: "front" });
    expect(own.params).toBe(snapshot.params);
    const wet = trialCurveRequest(snapshot, record, "wet");
    expect(wet.environment).toMatchObject({ id: "wet", frontFactors: [1.1, 1] });
    expect(wet.environment).toBe(snapshot.environments?.list.find(entry => entry.id === "wet"));
  });
});
