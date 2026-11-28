import { sanitizeZemaxName } from './names.js';
import {
    createLinearInterpolator,
    LINEAR_INTERPOLATION,
} from '../../materials/pchip.js';

/**
 * Build a TFStudio tabular catalog material from a parsed MATE entry.
 * Flips the extinction sign (Zemax imag ≤ 0  →  TFStudio k ≥ 0). The material
 * reads its table by straight lines between the rows, the end rows held
 * outside, as Zemax reads a MATE table (OpticStudio User Manual, "The MATE
 * Data Section"), so between rows it has the index Zemax uses.
 * @returns {object} material object (formulaNum −1, tabData [[λ_nm,n,k],…]).
 */
export function mateToTfMaterial(mate: { name: string; points: Array<[number, number, number]> }, opts: { comment?: string } = {}) {
    const pts = (mate.points || []).slice().sort((a, b) => a[0] - b[0]);
    const tabData: Array<[number, number, number]> = (pts.length ? pts : [[0.55, 1.5, 0]] as Array<[number, number, number]>).map(([lamUm, n, imag]) => [
        lamUm * 1000,                 // µm → nm
        n,
        Math.max(0, -imag),           // Zemax imag is −k; clamp tiny positive noise to 0
    ]);
    const lamMinUm = tabData[0]![0] / 1000;
    const lamMaxUm = tabData[tabData.length - 1]![0] / 1000;
    const name = String(mate.name || 'material').trim();
    return {
        id: sanitizeZemaxName(name).toLowerCase() || 'material',
        name,
        formulaNum: -1,
        interp: LINEAR_INTERPOLATION,
        coefficients: [],
        kTable: [],
        tabData,
        lambdaMin: lamMinUm,
        lambdaMax: lamMaxUm,
        nd: nIndexFromTab(tabData, 587.5618),
        vd: null, density: null,
        comment: opts.comment || `Imported from Zemax COATING.DAT`,
        color: null,
        group: 'Imported',
    };
}

/** n at `lamNm` from a [[λ_nm,n,k], ...] table, read as the material reads it. */
function nIndexFromTab(tab: Array<[number, number, number]>, lamNm: number) {
    const interpolate = createLinearInterpolator((tab || []).map(row => [row[0], row[1]]));
    return interpolate ? interpolate(lamNm) : null;
}

/**
 * Sample a TFStudio material into a MATE record over a wavelength grid. A grid
 * wavelength where the material has no index (a formula at a pole) is left
 * out, so the record holds no n the material does not have.
 * @param {string} name       Zemax material name (already sanitised by caller, or not)
 * @param {(lamNm:number)=>[number,number]} getNK  resolver → [n, k≥0]
 * @param {number[]} gridNm   ascending wavelengths in nm
 * @returns {{name:string, points:Array<[number,number,number]>}}
 */
export function tfMaterialToMate(name: string, getNK: (lamNm: number) => [number, number], gridNm: number[]) {
    const points = gridNm
        .map((lamNm): [number, number, number] => {
            const [n, k] = getNK(lamNm);
            return [lamNm / 1000, n, -Math.abs(k || 0)];   // nm → µm, k → −k (Zemax sign)
        })
        .filter(([, n]) => Number.isFinite(n));
    return { name: sanitizeZemaxName(name), points };
}
