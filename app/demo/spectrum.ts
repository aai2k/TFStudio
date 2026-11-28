import { instantiateTmmWasm, type Spectrum } from "tmmcore/wasm";
import wasmUrl from "tmmcore/tmm_kernel.wasm?url";
import type { SavedDesign, SavedLayer } from "../src/utils/io/newDesign.js";
import { resolveDesignMaterial } from "../src/utils/materials/designMaterials.js";
import { buildLambdaGrid } from "../src/utils/physics/thinFilmMath.js";
import { makeConeSpec } from "../src/utils/physics/optimizer/coneAngle/spec.js";
import { coneAverageResult } from "./cone/average.js";
import { makeTotalEvaluator } from "./totalSpectrum.js";

type Params = {
  lambdaStart?: number; lambdaEnd?: number; lambdaStep?: number; lambdas?: number[];
  thetas?: number[]; evenIn?: string; wavenumberStep?: number;
};
type Request = { designs: SavedDesign[]; params: Params; evalModes?: string[] };
const MAX_POINTS = 100_000;
const SPECTRUM_KEYS: (keyof Spectrum)[] = ["R", "T", "A", "Rs", "Ts", "As", "Rp", "Tp", "Ap"];
let kernel: ReturnType<typeof instantiateTmmWasm> | undefined;

async function loadKernel() {
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error(`Could not load the optical kernel (HTTP ${response.status}).`);
  return instantiateTmmWasm(await response.arrayBuffer());
}

function wavelengthGrid(params: Params, limit: number) {
  const { lambdaStart = 400, lambdaEnd = 800, lambdaStep = 5, wavenumberStep = 100 } = params;
  if (params.lambdas) {
    if (params.lambdas.length > 0 && params.lambdas.length <= limit &&
        params.lambdas.every(lambda => Number.isFinite(lambda) && lambda > 0)) return params.lambdas;
    throw new Error("The wavelength list is empty, invalid, or too long.");
  }
  const reciprocal = params.evenIn === "wavenumber";
  const first = reciprocal ? 1e7 / lambdaEnd : lambdaStart;
  const last = reciprocal ? 1e7 / lambdaStart : lambdaEnd;
  const step = reciprocal ? wavenumberStep : lambdaStep;
  if (!validRange(first, last, step)) throw new Error("The wavelength range or step is invalid.");
  if (Math.ceil((last - first) / step) + 1 > limit) {
    throw new Error("The requested wavelength grid is too large.");
  }
  if (!reciprocal) return buildLambdaGrid(first, last, step);
  const grid = buildLambdaGrid(0, last - first, step)
    .map(offset => Math.round(1e16 / (last - offset)) / 1e9);
  grid[0] = lambdaStart;
  grid[grid.length - 1] = lambdaEnd;
  return grid;
}

function validRange(first: number, last: number, step: number) {
  return [first, last, step].every(Number.isFinite) && first > 0 && last >= first && step > 0;
}

function sampleIndex(design: SavedDesign, id: string, lambda: number[]) {
  const { material, status } = resolveDesignMaterial(design, id);
  if (status === "missing") throw new Error(`Missing optical material ${id}.`);
  const row = { n: [] as number[], k: [] as number[] };
  for (const wavelength of lambda) {
    const [n, k] = material.getNK(wavelength);
    if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(k)) {
      throw new Error(`Material ${id} has no index at ${wavelength} nm.`);
    }
    row.n.push(n);
    row.k.push(k);
  }
  return row;
}

function makeEvaluator(
  wasm: Awaited<ReturnType<typeof instantiateTmmWasm>>,
  design: SavedDesign, lambda: number[], mode = "front",
) {
  const rows = new Map<string, ReturnType<typeof sampleIndex>>();
  const index = (id: string) => {
    const cached = rows.get(id);
    if (cached) return cached;
    const row = sampleIndex(design, id, lambda);
    rows.set(id, row);
    return row;
  };
  const layerRows = (list: SavedLayer[]) => list.flatMap(layer =>
    layer.thickness && layer.thickness > 0
      ? [{ ...index(layer.material || "Air"), d: layer.thickness }] : []);
  const substrate = index(design.substrate?.material || "BK7");
  if (mode === "back") {
    const stack = {
      incident: index(design.exitMedium || "Air"), substrate,
      layers: layerRows(design.backLayers ?? []).reverse(),
    };
    return (angle: number) => wasm.rtaSpectrum(stack, lambda, { angle, pol: "avg" });
  }
  const front = {
    incident: index(design.incidentMedium || "Air"), substrate,
    layers: layerRows(design.frontLayers ?? []),
  };
  if (mode === "total") {
    const back = {
      incident: substrate, substrate: index(design.exitMedium || "Air"),
      layers: layerRows(design.backLayers ?? []),
    };
    return makeTotalEvaluator(wasm, lambda, front, back, design.substrate?.thickness ?? 1);
  }
  if (mode !== "front") throw new Error(`Unknown optical evaluation mode: ${mode}.`);
  return (angle: number) => wasm.rtaSpectrum(front, lambda, { angle, pol: "avg" });
}

export async function opticalSpectra({ designs, params, evalModes }: Request) {
  const thetas = params.thetas?.length ? params.thetas : [0];
  const lambda = wavelengthGrid(params, Math.floor(MAX_POINTS / thetas.length));
  kernel ??= loadKernel().catch(error => {
    kernel = undefined;
    throw error;
  });
  const wasm = await kernel;
  return designs.map((design, i) => {
    const evaluate = makeEvaluator(wasm, design, lambda, evalModes?.[i]);
    const cone = makeConeSpec(design.cone ?? {});
    const maxCachedRays = Math.floor(MAX_POINTS / lambda.length);
    return {
      lambda,
      series: thetas.map(theta => {
        const { R, T, A, Rs, Ts, As, Rp, Tp, Ap }: Spectrum =
          coneAverageResult(cone, theta, evaluate, SPECTRUM_KEYS, maxCachedRays);
        return { theta, R: [...R], T: [...T], A: [...A], Rs: [...Rs], Ts: [...Ts], As: [...As],
          Rp: [...Rp], Tp: [...Tp], Ap: [...Ap] };
      }),
    };
  });
}
