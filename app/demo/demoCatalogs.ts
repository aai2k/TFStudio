import { getMaterial } from "../src/utils/materials/materialDatabase.js";
import { TABULATED_INTERPOLATION } from "../src/utils/materials/pchip.js";

const pairs = [
  { id: "pair_tio2_sio2", name: "AR/HR pair \u2014 TiO₂ / SiO₂", materials: ["TiO2", "SiO2"] },
  { id: "pair_ta2o5_sio2", name: "AR/HR pair \u2014 Ta₂O₅ / SiO₂", materials: ["Ta2O5", "SiO2"] },
  { id: "pair_nb2o5_sio2", name: "AR/HR pair \u2014 Nb₂O₅ / SiO₂", materials: ["Nb2O5", "SiO2"] },
  { id: "pair_tio2_mgf2", name: "AR pair \u2014 TiO₂ / MgF₂", materials: ["TiO2", "MgF2"] },
];

// Keep the sampling grid used by the original browser demo. It gives the
// starter catalogs the same optical data as existing designs refer to.
const minNm = 250, maxNm = 1100, stepNm = 5;

function sampleMaterial(materialId: string) {
  const { id, name, getNK, description, color, group } = getMaterial(materialId);
  const range = (getNK as typeof getNK & { rangeNm?: [number, number] }).rangeNm || [minNm, maxNm] as const;
  const low = Math.max(minNm, Math.ceil(range[0]));
  const high = Math.min(maxNm, Math.floor(range[1]));
  const tabData: [number, number, number][] = [];
  for (let wavelength = low; wavelength <= high; wavelength += stepNm) {
    const [n, k] = getNK(wavelength);
    tabData.push([wavelength, Math.round(n * 1e5) / 1e5, Math.round((k || 0) * 1e6) / 1e6]);
  }
  return {
    id, name, formulaNum: -1, interp: TABULATED_INTERPOLATION, coefficients: [], tabData,
    lambdaMin: low / 1000, lambdaMax: high / 1000, kTable: [], nd: null, vd: null, density: null,
    comment: description + " (demo, tabulated from built-in)", color, group,
  };
}

export const demoCatalogs = Object.fromEntries(pairs.map(({ id, name, materials }) => [
  id, { id, name, source: "user", materials: Object.fromEntries(materials.map(materialId => [materialId, sampleMaterial(materialId)])) },
]));
