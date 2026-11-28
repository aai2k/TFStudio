import type { instantiateTmmWasm, Spectrum, Stack } from "tmmcore/wasm";

type Kernel = Awaited<ReturnType<typeof instantiateTmmWasm>>;
type Pass = [reflectance: number, transmittance: number];

// Incoherent round trips through the plate, from TFStudio 7c9762f
// src/utils/physics/thinFilmMath/totalSystem.js (totalSample).
function combine([rf, tf]: Pass, [rr, tr]: Pass, [rb, tb]: Pass, bulk: number) {
  const bulkSquared = bulk * bulk;
  const denominator = 1 - rr * rb * bulkSquared;
  if (denominator <= 1e-15) return { R: 1, T: 0, A: 0 };
  const T = Math.max(0, tf * bulk * tb / denominator);
  const R = Math.max(0, rf + tf * tr * bulkSquared * rb / denominator);
  return { R, T, A: Math.max(0, 1 - R - T) };
}

export function makeTotalEvaluator(
  wasm: Kernel, lambda: number[], front: Stack, back: Stack, substrateThicknessMm: number,
) {
  const substrate = front.substrate;
  const reverse = {
    incident: substrate,
    substrate: front.incident,
    layers: [...front.layers].reverse(),
  };
  return (theta: number): Spectrum => {
    const sinIncident = Math.sin(theta * Math.PI / 180);
    const sinSubstrate = substrate.n.map((n, i) =>
      Math.min(0.999999, front.incident.n[i]! * sinIncident / n));
    const angle = sinSubstrate.map(sin => Math.asin(sin) * 180 / Math.PI);
    const forward = wasm.rtaSpectrum(front, lambda, { angle: theta, pol: "avg" });
    const reflected = wasm.rtaSpectrum(reverse, lambda, { angle, pol: "avg" });
    const rear = wasm.rtaSpectrum(back, lambda, { angle, pol: "avg" });

    // Reuse the forward pass arrays for the whole-plate results.
    for (let i = 0; i < lambda.length; i++) {
      const k = substrate.k[i]!;
      const sin = sinSubstrate[i]!;
      const cos = Math.sqrt(1 - sin * sin);
      // TFStudio's substratePass uses mm for the plate and nm for wavelength.
      const bulk = k > 0 && cos > 0
        ? Math.exp(-4 * Math.PI * k * substrateThicknessMm * 1e6 / (lambda[i]! * cos))
        : 1;
      const s = combine([forward.Rs[i]!, forward.Ts[i]!],
        [reflected.Rs[i]!, reflected.Ts[i]!], [rear.Rs[i]!, rear.Ts[i]!], bulk);
      const p = combine([forward.Rp[i]!, forward.Tp[i]!],
        [reflected.Rp[i]!, reflected.Tp[i]!], [rear.Rp[i]!, rear.Tp[i]!], bulk);
      forward.Rs[i] = s.R;
      forward.Ts[i] = s.T;
      forward.As[i] = s.A;
      forward.Rp[i] = p.R;
      forward.Tp[i] = p.T;
      forward.Ap[i] = p.A;
      forward.R[i] = (s.R + p.R) / 2;
      forward.T[i] = (s.T + p.T) / 2;
      forward.A[i] = (s.A + p.A) / 2;
    }
    return forward;
  };
}
