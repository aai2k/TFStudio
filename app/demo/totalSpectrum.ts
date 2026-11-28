import {
  cabs2, cadd, cdiv, cmatvec, cmul, csub, layerLogScale, layerMatrix, matmul,
  rescaleMatrix, snellCosTheta, type Complex, type Matrix,
} from "tmmcore";
import type { instantiateTmmWasm, Spectrum, Stack } from "tmmcore/wasm";

type Kernel = Awaited<ReturnType<typeof instantiateTmmWasm>>;
type Pass = [reflectance: number, transmittance: number];
type Polarization = "s" | "p";
type Surface = { stack: Stack; spectrum: Spectrum };
type Ray = {
  i: number; wavelength: number; reference: Complex; sin: Complex; cos: Complex;
  inside: number | null; bulk: number; absorbingEntrance: boolean;
};

function substrateRay(front: Stack, i: number, wavelength: number, theta: number, thicknessMm: number): Ray {
  const radians = theta * Math.PI / 180;
  const sin: Complex = [Math.sin(radians), 0], cos: Complex = [Math.cos(radians), 0];
  const reference: Complex = [front.incident.n[i]!, 0];
  const ns: Complex = [front.substrate.n[i]!, front.substrate.k[i]!];
  const q = reference[0] * sin[0];
  const normal = cmul(ns, snellCosTheta(reference, sin, ns, cos));
  const blocked = ns[1] === 0 && reference[0] > ns[0] && Math.abs(q) >= ns[0];
  const bulk = blocked ? 0 : Math.exp(-4 * Math.PI * normal[1] * thicknessMm * 1e6 / wavelength);
  let inside: number | null = null;
  if (reference[0] === ns[0]) inside = theta;
  else if (Math.abs(q) < ns[0]) inside = Math.asin(q / ns[0]) * 180 / Math.PI;
  else if (bulk === 0) inside = 0;
  return { i, wavelength, reference, sin, cos, inside, bulk, absorbingEntrance: front.incident.k[i] !== 0 };
}

// With a lossy entrance, only the directly reflected wave interferes with the incident wave.
function combine([rf, tf]: Pass, af: number, [rr, tr]: Pass, [rb, tb]: Pass, ray: Ray) {
  const p = ray.bulk;
  const denominator = 1 - rr * rb * p * p;
  if (p === 0 || (tf === 0 && denominator <= 0)) return { R: rf, T: 0, A: af + tf };
  if (denominator <= 0) return { R: NaN, T: NaN, A: NaN };
  const T = tf * p * tb / denominator;
  const returned = tf * tr * p * p * rb / denominator;
  const R = rf + returned;
  const absorbed = ray.absorbingEntrance ? af + (tf - T) - returned : 1 - R - T;
  return { R, T, A: Math.max(0, absorbed) };
}

// An absorbing substrate can carry normal power where no real substrate angle gives this q.
// Use the exterior Snell invariant in each layer matrix (Macleod, 5th ed., Eq. 2.111, p. 42).
function embedded(stack: Stack, ray: Ray, pol: Polarization): Pass {
  const index = (row: Stack["incident"]): Complex => [row.n[ray.i]!, row.k[ray.i]!];
  const cosine = (n: Complex) => snellCosTheta(ray.reference, ray.sin, n, ray.cos);
  const admittance = pol === "s" ? cmul : cdiv;
  const n0 = index(stack.incident), ns = index(stack.substrate), cosExit = cosine(ns);
  const eta = admittance(n0, cosine(n0));
  const criticalP = pol === "p" && cosExit[0] === 0 && cosExit[1] === 0;
  const exit: [Complex, Complex] = criticalP ? [[0, 0], [1, 0]] : [[1, 0], admittance(ns, cosExit)];
  let matrix: Matrix = [[[1, 0], [0, 0]], [[0, 0], [1, 0]]];
  let logScale = 0;
  for (const layer of stack.layers) {
    if (!(layer.d > 0)) continue;
    const n = index(layer), cos = cosine(n);
    matrix = matmul(matrix, layerMatrix(n, layer.d, ray.wavelength, cos, pol));
    logScale += layerLogScale(n, layer.d, ray.wavelength, cos) + rescaleMatrix(matrix);
  }
  const [e, h] = cmatvec(matrix, exit);
  const y = cmul(eta, e), sum = cadd(y, h);
  const r = cdiv(csub(y, h), sum);
  const t = cmul(exit[0], cdiv(cmul([2, 0], eta), sum));
  const flux = criticalP ? 0 : exit[1][0];
  return [cabs2(r), Math.max(0, flux / eta[0] * cabs2(t) * Math.exp(-2 * logScale))];
}

function powers(data: Spectrum, pol: Polarization, i: number): Pass {
  return [data[`R${pol}`][i]!, data[`T${pol}`][i]!];
}

function internal(surface: Surface, ray: Ray, pol: Polarization): Pass {
  return ray.inside === null ? embedded(surface.stack, ray, pol) : powers(surface.spectrum, pol, ray.i);
}

function addRoundTrips(forward: Spectrum, reverse: Surface, back: Surface, rays: Ray[]) {
  for (const ray of rays) {
    const i = ray.i;
    const power = (pol: Polarization) => combine(powers(forward, pol, i), forward[`A${pol}`][i]!,
      internal(reverse, ray, pol), internal(back, ray, pol), ray);
    const s = power("s"), p = power("p");
    for (const key of ["R", "T", "A"] as const) {
      forward[`${key}s`][i] = s[key];
      forward[`${key}p`][i] = p[key];
      forward[key][i] = (s[key] + p[key]) / 2;
    }
  }
  return forward;
}

export function makeTotalEvaluator(
  wasm: Kernel, lambda: number[], front: Stack, back: Stack, substrateThicknessMm: number,
) {
  const reverse = { incident: front.substrate, substrate: front.incident, layers: [...front.layers].reverse() };
  return (theta: number): Spectrum => {
    const rays = lambda.map((w, i) => substrateRay(front, i, w, theta, substrateThicknessMm));
    const angles = rays.map(ray => ray.inside ?? 0);
    const forward = wasm.rtaSpectrum(front, lambda, { angle: theta, pol: "avg" });
    const fromInside = (stack: Stack): Surface => ({
      stack, spectrum: wasm.rtaSpectrum(stack, lambda, { angle: angles, pol: "avg" }),
    });
    return addRoundTrips(forward, fromInside(reverse), fromInside(back), rays);
  };
}
