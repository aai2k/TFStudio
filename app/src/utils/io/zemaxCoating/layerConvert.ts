import { sanitizeZemaxName } from './names.js';

/**
 * Convert a parsed COAT layer stack to TFStudio layers (physical nm thickness).
 *
 * @param {object} coat   {type:'layers', name, layers:[…]}
 * @param {object} resolve
 *   @param {(zemaxName:string)=>(string|null)} resolve.materialId  Zemax name → TFStudio material id
 *   @param {(zemaxName:string, lamNm:number)=>number} resolve.realIndex  real n of a Zemax material at λ
 *   @param {number} resolve.refWavelengthUm   λ₀ for relative thicknesses (default 0.55)
 * @returns {{layers:Array<{material:string,thickness:number,locked:boolean}>, warnings:string[]}}
 *   thickness in nm.  Layer order is preserved as written in the file
 *   (Zemax COAT order = incident-medium-side → substrate-side).
 */
export function coatToTfLayers(coat: { name: string; layers: Array<{ material: string; thickness: number; isAbsolute: number }> }, resolve: { materialId: (name: string) => string | null; realIndex: (name: string, lamNm: number) => number; refWavelengthUm?: number }) {
    const refUm = resolve.refWavelengthUm != null && resolve.refWavelengthUm > 0 ? resolve.refWavelengthUm : 0.55;
    const refNm = refUm * 1000;
    const warnings = [];
    const layers = [];

    for (const L of (coat.layers || [])) {
        const id = resolve.materialId(L.material);
        if (!id) {
            warnings.push(`Coating "${coat.name}": material "${L.material}" not found; layer skipped.`);
            continue;
        }
        let dNm;
        if (L.isAbsolute) {
            dNm = L.thickness * 1000;                 // µm → nm
        } else {
            // d = T · λ₀ / n₀   (Help: "The COAT Data Section")
            const n0 = resolve.realIndex(L.material, refNm);
            if (!(n0 > 0)) {
                warnings.push(`Coating "${coat.name}": no real index for "${L.material}" at λ₀; layer skipped.`);
                continue;
            }
            dNm = (L.thickness * refUm / n0) * 1000;
        }
        layers.push({ material: id, thickness: dNm, locked: false });
    }
    return { layers, warnings };
}

/**
 * Build a COAT record from a TFStudio layer stack.
 *
 * @param {string} name       coating name
 * @param {Array<{material:string, thickness:number}>} layers  thickness in nm,
 *        order = incident-side → substrate-side (TFStudio frontLayers order)
 * @param {object} opts
 *   @param {(materialId:string)=>string} opts.zemaxName        TFStudio id → MATE name
 *   @param {'absolute'|'relative'} [opts.mode='absolute']
 *   @param {number} [opts.refWavelengthUm=0.55]                λ₀ for relative mode
 *   @param {(materialId:string, lamNm:number)=>number} [opts.realIndex]  needed for relative mode
 * @returns {{name:string, layers:Array<{material:string,thickness:number,isAbsolute:number}>}}
 */
export function tfLayersToCoat(name: string, layers: Array<{ material: string; thickness: number }>, opts: { zemaxName: (id: string) => string; mode?: 'absolute' | 'relative'; refWavelengthUm?: number; realIndex?: (id: string, lamNm: number) => number }) {
    const mode = opts.mode === 'relative' ? 'relative' : 'absolute';
    const refUm = opts.refWavelengthUm != null && opts.refWavelengthUm > 0 ? opts.refWavelengthUm : 0.55;
    const refNm = refUm * 1000;
    const out = [];
    for (const L of (layers || [])) {
        const mat = opts.zemaxName(L.material);
        const dNm = L.thickness;
        // A material with no index at λ₀ has no optical thickness there, so its
        // layer is written in µm, which the file allows layer by layer.
        const n0 = mode === 'relative' ? opts.realIndex!(L.material, refNm) : NaN;
        if (n0 > 0) {
            // T = n₀ · d / λ₀   (inverse of d = T·λ₀/n₀)
            out.push({ material: mat, thickness: (n0 * (dNm / 1000)) / refUm, isAbsolute: 0 });
        } else {
            out.push({ material: mat, thickness: dNm / 1000, isAbsolute: 1 });   // nm → µm
        }
    }
    return { name: sanitizeZemaxName(name), layers: out };
}
