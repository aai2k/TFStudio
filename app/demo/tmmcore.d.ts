declare module "tmmcore/wasm" {
  type IndexGrid = { n: number[]; k: number[] };
  export type Stack = { incident: IndexGrid; substrate: IndexGrid; layers: (IndexGrid & { d: number })[] };
  export type Spectrum = Record<"R" | "T" | "A" | "Rs" | "Ts" | "As" | "Rp" | "Tp" | "Ap", Float64Array>;

  export function instantiateTmmWasm(bytes: ArrayBuffer): Promise<{
    rtaSpectrum(stack: Stack, lambdas: number[], options: { angle: number | number[]; pol: "avg" }): Spectrum;
  }>;
}

declare module "tmmcore" {
  export type Complex = [number, number];
  export type Matrix = [[Complex, Complex], [Complex, Complex]];
  export function cadd(a: Complex, b: Complex): Complex;
  export function csub(a: Complex, b: Complex): Complex;
  export function cmul(a: Complex, b: Complex): Complex;
  export function cdiv(a: Complex, b: Complex): Complex;
  export function cabs2(a: Complex): number;
  export function snellCosTheta(reference: Complex, sine: Complex, index: Complex, cosine: Complex): Complex;
  export function layerMatrix(n: Complex, d: number, lambda: number, cosine: Complex, pol: "s" | "p"): Matrix;
  export function layerLogScale(n: Complex, d: number, lambda: number, cosine: Complex): number;
  export function matmul(left: Matrix, right: Matrix): Matrix;
  export function rescaleMatrix(matrix: Matrix): number;
  export function cmatvec(matrix: Matrix, vector: [Complex, Complex]): [Complex, Complex];
}
