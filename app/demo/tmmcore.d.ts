declare module "tmmcore/wasm" {
  type IndexGrid = { n: number[]; k: number[] };
  export type Stack = { incident: IndexGrid; substrate: IndexGrid; layers: (IndexGrid & { d: number })[] };
  export type Spectrum = Record<"R" | "T" | "A" | "Rs" | "Ts" | "As" | "Rp" | "Tp" | "Ap", Float64Array>;

  export function instantiateTmmWasm(bytes: ArrayBuffer): Promise<{
    rtaSpectrum(stack: Stack, lambdas: number[], options: { angle: number | number[]; pol: "avg" }): Spectrum;
  }>;
}
