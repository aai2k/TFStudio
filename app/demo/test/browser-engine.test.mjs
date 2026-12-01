import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import init, { analyze, read_design, run } from "../generated/tf_app_lib.js";

const bytes = await readFile(new URL("../generated/tf_app_lib_bg.wasm", import.meta.url));
await init({ module_or_path: bytes });

function evaluate(operation, payload, progress = () => false) {
  return JSON.parse(analyze(operation, JSON.stringify(payload), json => progress(JSON.parse(json))));
}
function near(actual, expected) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
    String(actual) + " differs from " + expected);
}
const ar = {
  referenceWavelength: 550, substrate: { material: "BK7", thickness: 1 },
  frontLayers: [{ id: "layer-1", material: "MgF2", thickness: 99.6 }], backLayers: [],
  incidentMedium: "Air", exitMedium: "Air",
};

test("the browser evaluates a stack, finds an oblique edge and can stop a search", () => {
  const [spectrum] = evaluate("opticalSpectra", {
    designs: [ar], params: { lambdas: [500, 550, 600], thetas: [0] }, evalModes: ["front"],
  });
  near(spectrum.series[0].R[0], 0.013217836919);
  near(spectrum.series[0].R[2], 0.013017961496360963);

  const search = { design: ar, runId: "edge", options: { a: "SiO2", b: "TiO2", angle: 45, edge: 550 } };
  const answer = evaluate("edgeSearchRun", search);
  assert.equal(answer.solutions[0].formula, "(0.15H 0.591999L 0.795543H 0.591999L 0.15H)^10");
  near(answer.solutions[0].zoneP, 81.20472421273564);
  assert.equal(evaluate("edgeSearchRun", search, () => true).stopped, true);
});

test("the wavenumber grid caps wavelengths across all requested angles", () => {
  const design = ar;
  const params = { lambdaStart: 400, lambdaEnd: 800, evenIn: "wavenumber", wavenumberStep: 0.8,
    thetas: [0, 1, 2, 3, 4, 5, 6] };
  assert.throws(() => evaluate("opticalSpectra", { designs: [design], params }), /points/i);
  const [one] = evaluate("opticalSpectra", { designs: [design], params: { ...params, wavenumberStep: 100 } });
  assert.equal(one.series.length, 7);
  assert.ok(one.lambda.length > 2);
});

test("the browser cancels plot points and pulse jobs without retaining the run", () => {
  const sweep = {
    runId: "surface", designs: [ar], quantity: { family: "optical" },
    points: Array.from({ length: 300 }, (_, index) => ({ lambda: 400 + index, theta: 10 })),
  };
  const progress = [];
  assert.deepEqual(evaluate("plotPointsRun", sweep, update => {
    if (update) progress.push(update.done);
    return update?.done > 0;
  }), { stopped: true });
  assert.ok(progress[1] > 0 && progress[1] < sweep.points.length);
  assert.deepEqual(evaluate("plotPointsRun", sweep), evaluate("plotPoints", sweep));

  const pulse = {
    runId: "pulse", design: ar,
    request: { target: "T", pulse: { shape: "gaussian", centerWavelengthNm: 550, durationFs: 30, gddFs2: 0, todFs3: 0 } },
  };
  assert.deepEqual(evaluate("pulseAnalysisRun", pulse, () => true), { stopped: true });
  const answer = evaluate("pulseAnalysisRun", pulse);
  assert.equal(answer.valid, true);
  assert.deepEqual(answer, evaluate("pulseAnalysis", pulse));
});

test("browser BBM and Mono match the committed monitoring reference", async () => {
  const fixture = JSON.parse(await readFile(new URL("../../../crates/tf-monitor/tests/data/monitoring-scenarios.json", import.meta.url), "utf8"));
  const design = fixture.design;
  for (const { mode, settings, expected } of fixture.scenarios) {
    const request = { runId: mode, design, simulator: mode, settings };
    const { layers } = evaluate("monitoringRun", request);
    assert.equal(layers.length, design.frontLayers.length);
    for (const [i, layer] of layers.entries()) {
      near(layer.actualNm, expected.asBuiltFront[i]);
      near(layer.estimatedNm, expected.estimatedFront[i]);
      near(layer.cutSeconds, expected.cutTimes[i]);
      assert.equal(layer.strategy, expected.cutStrategies?.[i] ?? null);
    }
    assert.equal(evaluate("monitoringRun", request, () => true).stopped, true);
  }
  const settings = fixture.scenarios[1].settings;
  const plan = evaluate("monitoringPlan", { design, settings, fullSearch: true });
  assert.deepEqual(plan.map(row => [row.lambda, row.strategy]), fixture.plans[1].map(row => [row.lambda, row.strategy]));
  const { layer, revision, broadband } = fixture.preview;
  const preview = evaluate("monitoringPreview", { design, simulator: "broadband", settings, layer, revision });
  for (const key of Object.keys(broadband)) {
    assert.equal(preview[key].length, broadband[key].length);
    preview[key].forEach((value, i) => near(value, broadband[key][i]));
  }
});

const unrefined = {
  ...ar,
  frontLayers: [{ ...ar.frontLayers[0], thickness: 45 }],
  surfaceMode: "front_only",
  meritOperands: [
    { id: "reflectance", enabled: true, type: "RAV", lambdaStart: 450, lambdaEnd: 650, aoi: 0, pol: "avg", target: 0, weight: 1 },
  ],
};

function optimize(tool, request, stop = () => false) {
  const events = [];
  run(tool, 7, JSON.stringify(request), json => {
    const event = JSON.parse(json);
    events.push(event);
    return stop(event);
  });
  return { events, finished: events.at(-1) };
}

test("all nine refinement methods run in the browser", () => {
  const methods = ["sqp", "dls", "cg", "newton", "newton-cg", "trust-region", "dls-multi", "de", "sa"];
  for (const method of methods) {
    const { finished, events } = optimize("start_refinement", {
      design: unrefined, methods: [method], maxIterations: 8, restarts: 2, seed: 777,
    });
    assert.equal(finished.kind, "finished", method);
    assert.equal(finished.error, null, method);
    assert.ok(Number.isFinite(finished.merit), method);
    assert.ok(events.some(event => event.kind === "record" && event.method === method), method);
  }
  const stop = optimize("start_refinement", { design: unrefined, methods: ["de"], maxIterations: 100, seed: 7 },
    event => event.kind === "progress");
  assert.equal(stop.finished.end, "stopped");
});

test("the browser completes Needle, Gradual Evolution, Structural and Deep Synthesis", () => {
  const common = {
    design: { ...unrefined, frontLayers: [] }, pool: ["SiO2", "TiO2", "MgF2"], maxLayers: 4,
    targetMerit: null, minThicknessNm: 4, refineIterations: 8, innerMethod: "dls",
    candidateSearch: "fast", sensitivity: "off", batchSize: 3, meritBefore: null, seeds: [],
  };
  const tasks = [
    ["start_needle", { ...common, deltaNm: 1 }],
    ["start_gradual", { ...common, maxSteps: 2, stepsBefore: 0, hasRows: false, preserveBulk: false,
      consolidate: true, consolidateTolerance: 0.001, deepSearch: false }],
    ["start_structural", { ...common, design: unrefined, maxIterations: 4, targetMerit: 0.0001,
      temperature: 0.025, jitter: 0.05, maxThicknessNm: null, addMaxNm: 300, threads: 2,
      deepSearch: false, kinds: ["add", "remove", "perturb"], seed: 9 }],
    ["start_deep", { ...common, design: unrefined, threads: 2, seed: 9, maxLayers: 3, maxThicknessNm: 300 }],
  ];
  for (const [tool, request] of tasks) {
    const { finished } = optimize(tool, request);
    assert.equal(finished.completed, true, tool);
    assert.ok(Number.isFinite(finished.merit), tool);
    assert.ok((finished.frontLayers || finished.layers).length > 0, tool);
  }
});

test("optimizer benchmark seed ranking and synthesis use a browser clock", () => {
  const common = {
    design: unrefined, seeds: [unrefined], operands: unrefined.meritOperands,
    pool: ["SiO2", "TiO2"], minThicknessNm: 4, engine: "dls", refineIterations: 5,
    budgetMs: 2500, maxLayers: 3, maxSteps: 2, consolidate: false, consolidateTolerance: 0,
  };
  for (const kind of ["seed", "ge"]) {
    const { finished } = optimize("start_benchmark", { ...common, kind });
    assert.equal(finished.end, "done", kind);
    assert.ok(Number.isFinite(finished.merit), kind);
    assert.ok(finished.frontLayers.length > 0, kind);
  }
  for (const kind of ["seed", "ge"]) {
    const stopped = optimize("start_benchmark", { ...common, kind }, event => event === null);
    assert.equal(stopped.finished.end, "stopped", kind);
  }
});

test("the Filter Design wizard can generate a prototype, search and build it", async () => {
  const fixture = JSON.parse(await readFile(new URL("../../../crates/tf-filter/tests/data/filter_design.json", import.meta.url), "utf8"));
  const { p: params, search } = fixture.searches[0];
  const design = unrefined;
  assert.ok(evaluate("filterSetup", { design, params }).family.length > 0);
  const result = evaluate("filterSearchRun", { design, params, runId: "filter", search: { ...search, restarts: 2 } });
  const choice = result.candidates[0];
  assert.ok(result.candidates.length > 0);
  const { mirrors, spacers } = choice;
  assert.ok(evaluate("filterBuild", { design, params, mirrors, spacers, arMode: "none" }).layers.length > 0);
});

test("refinement improves the merit and Monte Carlo evaluates the requested trials", () => {
  const design = unrefined;
  const { finished } = optimize("start_refinement", { design, methods: ["dls"], maxIterations: 8 });
  assert.equal(finished.kind, "finished");
  assert.equal(finished.run, 7);
  assert.ok(finished.merit < finished.initialMerit);
  const result = evaluate("monteCarloRun", {
    runId: "tolerance", design, params: { lambdaStart: 400, lambdaEnd: 700, lambdaStep: 100, polarization: "avg" },
    options: { char: "R", evalMode: "front", nTrials: 10, seed: 7, rmsRelPct: 2, recordTrials: true },
  });
  assert.equal(result.trials.length, 10);
  assert.equal(result.mean.length, 4);
});

test("the browser reuses Monte Carlo trials across views and preserves the saved trial's optics", () => {
  const design = {
    ...ar,
    name: "Two coatings",
    surfaceMode: "both_independent",
    backLayers: [{ id: "back-1", material: "TiO2", thickness: 68 }],
  };
  const run = {
    design,
    params: { lambdaStart: 450, lambdaEnd: 650, lambdaStep: 50, polarization: "avg" },
    options: {
      char: "R", evalMode: "front", nTrials: 3, seed: 39, rmsRelPct: 2, rmsReN: 0.02,
      recordTrials: true, retainAllSides: true, samplesOnly: true,
    },
  };
  const { trials } = evaluate("monteCarloRun", { ...run, runId: "draw-both" });
  assert.equal(trials.length, 3);
  assert.ok(trials.every(record => record.dThkF.length === 1 && record.dThkB.length === 1));
  const spectrum = {
    kind: "spectrum", side: "total", theta: 0, polarization: "avg", char: "R",
    lambdaStart: 450, lambdaEnd: 650, lambdaStep: 50,
  };
  const field = {
    kind: "field", side: "back", theta: 0, polarization: "avg", wavelengthNm: 550,
    quantity: "fractionSquared", component: "total", xUnit: "nm",
  };
  const allSpectra = evaluate("monteCarloView", { ...run, records: trials, view: spectrum, runId: "spectrum" });
  const fieldProgress = [];
  const fields = evaluate("monteCarloView", { ...run, records: trials, view: field, runId: "field" }, message => {
    fieldProgress.push(message);
    return false;
  });
  assert.deepEqual(allSpectra.x, [450, 500, 550, 600, 650]);
  assert.ok(fields.x.length > 2);
  assert.ok(fields.validCounts.every(count => count === trials.length));
  assert.ok(fieldProgress.some(message => message.i === trials.length && message.total === trials.length));
  assert.equal(evaluate("monteCarloView", {
    ...run, records: trials, view: field, runId: "cancelled-field",
  }, () => true), null);

  const delay = {
    kind: "delay", side: "front", theta: 0, polarization: "avg", response: "R",
    quantity: "gd", lambdaStart: 550, lambdaEnd: 552,
  };
  const delayInput = { ...run, records: trials, view: delay, runId: "delay" };
  const delayProgress = [];
  const delays = evaluate("monteCarloView", delayInput, message => {
    delayProgress.push([message.stage, message.stageDone, message.total]);
    return false;
  });
  assert.ok(delays.validCounts.every(count => count === trials.length));
  assert.deepEqual(delayProgress, [
    ["delayGrid", 0, 3], ["delayGrid", 3, 3],
    ["delayTrials", 0, 3], ["delayTrials", 3, 3],
  ]);
  assert.equal(evaluate("monteCarloView", delayInput, ({ stage }) => stage === "delayTrials"), null);

  const record = trials[1];
  const selected = evaluate("monteCarloTrialView", { ...run, record, view: spectrum });
  const saved = evaluate("monteCarloTrialDesign", {
    design, record, name: "Two coatings (trial 2)", offsetLabel: "trial offset",
  });
  assert.equal(saved.name, "Two coatings (trial 2)");
  assert.equal(saved.backLayers.length, 1);
  const reopened = JSON.parse(read_design(new TextEncoder().encode(JSON.stringify(saved))));
  const [result] = evaluate("opticalSpectra", {
    designs: [reopened], params: { lambdas: selected.x, thetas: [0] }, evalModes: ["total"],
  });
  selected.values.forEach((value, index) => near(value, result.series[0].R[index] * 100));
});

test("browser design import uses the desktop file checks and legacy row fixups", () => {
  const design = { ...ar, tfs_version: "1.2", meritOperands: [
    { type: "DEL", enabled: false, env: "water", envEnabled: true },
  ] };
  const bytes = new TextEncoder().encode(JSON.stringify(design));
  const parsed = JSON.parse(read_design(bytes));
  assert.equal(parsed.meritOperands[0].enabled, true);
  assert.equal(parsed.meritOperands[0].deltaConvention, "reversed");
  assert.equal(parsed.tfs_version, undefined);
  assert.throws(() => read_design(new TextEncoder().encode('{"frontLayers":[]}')), /substrate/);
});

const constant = (n, k = 0) => ({
  formulaNum: 102, coefficients: [n], interp: "linear",
  kTable: [{ lam_um: 0.1, k }, { lam_um: 20, k }],
});
function whole({ incident = "Air", exit = "Air", slab, mm, front = [], back = [], angle, materials }) {
  const layers = rows => rows.map(([material, thickness]) => ({ material, thickness }));
  const design = {
    incidentMedium: incident, exitMedium: exit, substrate: { material: slab, thickness: mm },
    frontLayers: layers(front), backLayers: layers(back), materials,
  };
  const [result] = evaluate("opticalSpectra", { designs: [design], params: { lambdas: [550], thetas: [angle] }, evalModes: ["total"] });
  return result.series[0];
}

function checkPolarization(spectrum, polarization, expected) {
  for (const [i, quantity] of ["R", "T", "A"].entries()) {
    const got = spectrum[quantity + polarization][0];
    assert.ok(Math.abs(got - expected[i]) < 2e-13, quantity + polarization + ": " + got + " vs " + expected[i]);
  }
}

// Byrnes, tmm 0.2.0, inc_tmm and the sum of inc_absorp_in_each_layer over the finite layers.
test("browser whole-part optics handle absorbing media", () => {
  const lossless = whole({
    incident: "user:Incident", slab: "Air", mm: 1, front: [["user:Film", 100]], angle: 0,
    materials: { "user:Incident": constant(1.5, 0.1), "user:Film": constant(2) },
  });
  for (const pol of ["s", "p"]) checkPolarization(lossless, pol, [0.11978014276305407, 0.8424387486472146, 0]);

  const oblique = whole({ slab: "user:Slab", mm: 0.00015, angle: 78, materials: { "user:Slab": constant(1.2, 0.5) } });
  checkPolarization(oblique, "s", [0.5636130132774261, 0.02898504175410569, 0.40740194496846865]);
  checkPolarization(oblique, "p", [0.27150084678507136, 0.048316443524344756, 0.6801827096905838]);

  const both = whole({
    incident: "user:Incident", exit: "user:Exit", slab: "user:Slab", mm: 0.00023, angle: 58,
    front: [["user:High", 100]], back: [["user:Low", 77]],
    materials: {
      "user:Incident": constant(1.65, 0.08), "user:Exit": constant(1.55, 0.03),
      "user:Slab": constant(1.2, 0.35), "user:High": constant(2.1, 0.02), "user:Low": constant(1.38),
    },
  });
  checkPolarization(both, "s", [0.6076299428304497, 0.005498669633687073, 0.4945642995769075]);
  checkPolarization(both, "p", [0.16773097465649767, 0.005072985146185663, 0.8820386743624574]);
});
