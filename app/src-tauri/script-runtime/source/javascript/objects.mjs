// Generated from TFStudio 7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9. See LICENSE.
// Regenerate with app/scripts/vendor-script-clients.mjs.
var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/api/objects/design.js
import { inspect as inspect18 } from "node:util";

// src/api/index.js
var api_exports = {};
__export(api_exports, {
  addEnvironment: () => addEnvironment,
  addMeasuredCurves: () => addMeasuredCurves,
  batchMeasurementSurface: () => batchMeasurementSurface,
  batchMeasurements: () => batchMeasurements,
  characterizeFilm: () => characterizeFilm,
  admittance: () => admittance,
  applyEdgeFilter: () => applyEdgeFilter,
  bandFeature: () => bandFeature,
  checkSpecification: () => checkSpecification,
  cleanDesign: () => cleanDesign,
  color: () => color,
  colorDifference: () => colorDifference,
  copySide: () => copySide,
  deleteLayer: () => deleteLayer,
  designDifferences: () => designDifferences,
  designFacts: () => designFacts,
  edgeFilter: () => edgeFilter,
  edgeShift: () => edgeShift,
  electricField: () => electricField,
  ellipsometry: () => ellipsometry,
  ellipsometryVsAngle: () => ellipsometryVsAngle,
  environments: () => environments,
  estimateYield: () => estimateYield,
  exportMeasuredCurves: () => exportMeasuredCurves,
  exportProcess: () => exportProcess,
  findMaterials: () => findMaterials,
  fitMeasured: () => fitMeasured,
  fitBatchMeasurements: () => fitBatchMeasurements,
  flipLayers: () => flipLayers,
  groupDelay: () => groupDelay,
  importCodevCoating: () => importCodevCoating,
  importZemaxCoating: () => importZemaxCoating,
  indexProfile: () => indexProfile,
  inhomogeneities: () => inhomogeneities,
  insertLayer: () => insertLayer,
  insertNeedle: () => insertNeedle,
  integrals: () => integrals,
  layerSensitivity: () => layerSensitivity,
  layerThicknesses: () => layerThicknesses,
  materialDispersion: () => materialDispersion,
  materialNK: () => materialNK,
  measuredDifference: () => measuredDifference,
  merit: () => merit,
  monitorWorksheet: () => monitorWorksheet,
  monteCarlo: () => monteCarlo,
  monteCarloTrialDesign: () => monteCarloTrialDesign,
  monteCarloView: () => monteCarloView,
  needleProfile: () => needleProfile,
  newDesign: () => newDesign,
  openDesign: () => openDesign,
  perturb: () => perturb,
  processSteps: () => processSteps,
  pulseAnalysis: () => pulseAnalysis,
  quantize: () => quantize,
  readCodevCoating: () => readCodevCoating,
  readEllipsometryFile: () => readEllipsometryFile,
  readSpectrumFile: () => readSpectrumFile,
  readZemaxCoating: () => readZemaxCoating,
  refine: () => refine,
  removeEnvironment: () => removeEnvironment,
  sampleMonteCarlo: () => sampleMonteCarlo,
  roughness: () => roughness,
  runHooks: () => runHooks,
  saveCodevCoating: () => saveCodevCoating,
  saveDesign: () => saveDesign,
  saveZemaxCoating: () => saveZemaxCoating,
  setBatchMeasurements: () => setBatchMeasurements,
  scaleThicknesses: () => scaleThicknesses,
  setDesignSetup: () => setDesignSetup,
  setEnvironment: () => setEnvironment,
  setLayer: () => setLayer,
  setMerit: () => setMerit,
  setPulseSpectrum: () => setPulseSpectrum,
  setSpecification: () => setSpecification,
  spectrum: () => spectrum,
  stackFromFormula: () => stackFromFormula,
  stress: () => stress,
  summarize: () => summarize,
  synthesize: () => synthesize
});
import { call, job } from "./wire-client.mjs";
function openDesign(...args) {
  return call("openDesign", args);
}
function saveDesign(...args) {
  return call("saveDesign", args);
}
function newDesign(...args) {
  return call("newDesign", args);
}
function setDesignSetup(...args) {
  return call("setDesignSetup", args);
}
function insertLayer(...args) {
  return call("insertLayer", args);
}
function deleteLayer(...args) {
  return call("deleteLayer", args);
}
function setLayer(...args) {
  return call("setLayer", args);
}
function stackFromFormula(...args) {
  return call("stackFromFormula", args);
}
function cleanDesign(...args) {
  return call("cleanDesign", args);
}
function scaleThicknesses(...args) {
  return call("scaleThicknesses", args);
}
function quantize(...args) {
  return call("quantize", args);
}
function perturb(...args) {
  return call("perturb", args);
}
function flipLayers(...args) {
  return call("flipLayers", args);
}
function copySide(...args) {
  return call("copySide", args);
}
function designDifferences(...args) {
  return call("designDifferences", args);
}
function environments(...args) {
  return call("environments", args);
}
function addEnvironment(...args) {
  return call("addEnvironment", args);
}
function setEnvironment(...args) {
  return call("setEnvironment", args);
}
function removeEnvironment(...args) {
  return call("removeEnvironment", args);
}
function edgeFilter(...args) {
  return call("edgeFilter", args);
}
function applyEdgeFilter(...args) {
  return call("applyEdgeFilter", args);
}
function needleProfile(...args) {
  return call("needleProfile", args);
}
function insertNeedle(...args) {
  return call("insertNeedle", args);
}
function findMaterials(...args) {
  return call("findMaterials", args);
}
function materialNK(...args) {
  return call("materialNK", args);
}
function materialDispersion(...args) {
  return call("materialDispersion", args);
}
function spectrum(...args) {
  return call("spectrum", args);
}
function summarize(...args) {
  return call("summarize", args);
}
function bandFeature(...args) {
  return call("bandFeature", args);
}
function edgeShift(...args) {
  return call("edgeShift", args);
}
function readSpectrumFile(...args) {
  return call("readSpectrumFile", args);
}
function measuredDifference(...args) {
  return call("measuredDifference", args);
}
function readEllipsometryFile(...args) {
  return call("readEllipsometryFile", args);
}
function addMeasuredCurves(...args) {
  return call("addMeasuredCurves", args);
}
function batchMeasurements(design) {
  return call("batchMeasurements", [design]);
}
function setBatchMeasurements(design, worksheet) {
  return call("setBatchMeasurements", [design, worksheet]);
}
function characterizeFilm(design, options, hooks) {
  return job("characterizeFilm", [design, options], hooks);
}
function fitBatchMeasurements(design, options, hooks) {
  return job("fitBatchMeasurements", [design, options], hooks);
}
function batchMeasurementSurface(design, options) {
  return call("batchMeasurementSurface", [design, options]);
}
function fitMeasured(...args) {
  return call("fitMeasured", args);
}
function exportMeasuredCurves(...args) {
  return call("exportMeasuredCurves", args);
}
function indexProfile(...args) {
  return call("indexProfile", args);
}
function layerThicknesses(...args) {
  return call("layerThicknesses", args);
}
function designFacts(...args) {
  return call("designFacts", args);
}
function admittance(...args) {
  return call("admittance", args);
}
function electricField(...args) {
  return call("electricField", args);
}
function color(...args) {
  return call("color", args);
}
function colorDifference(...args) {
  return call("colorDifference", args);
}
function integrals(...args) {
  return call("integrals", args);
}
function ellipsometry(...args) {
  return call("ellipsometry", args);
}
function ellipsometryVsAngle(...args) {
  return call("ellipsometryVsAngle", args);
}
function groupDelay(...args) {
  return call("groupDelay", args);
}
function pulseAnalysis(...args) {
  return call("pulseAnalysis", args);
}
function setPulseSpectrum(...args) {
  return call("setPulseSpectrum", args);
}
function processSteps(...args) {
  return call("processSteps", args);
}
function exportProcess(...args) {
  return call("exportProcess", args);
}
function monitorWorksheet(...args) {
  return call("monitorWorksheet", args);
}
function saveZemaxCoating(...args) {
  return call("saveZemaxCoating", args);
}
function readZemaxCoating(...args) {
  return call("readZemaxCoating", args);
}
function importZemaxCoating(...args) {
  return call("importZemaxCoating", args);
}
function saveCodevCoating(...args) {
  return call("saveCodevCoating", args);
}
function readCodevCoating(...args) {
  return call("readCodevCoating", args);
}
function importCodevCoating(...args) {
  return call("importCodevCoating", args);
}
function inhomogeneities(...args) {
  return call("inhomogeneities", args);
}
function roughness(...args) {
  return call("roughness", args);
}
function stress(...args) {
  return call("stress", args);
}
function setMerit(...args) {
  return call("setMerit", args);
}
function merit(...args) {
  return call("merit", args);
}
function setSpecification(...args) {
  return call("setSpecification", args);
}
function checkSpecification(...args) {
  return call("checkSpecification", args);
}
function refine(design, options, hooks) {
  return job("refine", [design, options], hooks);
}
function synthesize(design, options, hooks) {
  return job("synthesize", [design, options], hooks);
}
function runHooks(...args) {
  return call("runHooks", args);
}
function monteCarlo(design, options, hooks) {
  return job("monteCarlo", [design, options], hooks);
}
function sampleMonteCarlo(design, options, hooks) {
  return job("sampleMonteCarlo", [design, options], hooks);
}
function monteCarloView(sampled, view, options, hooks) {
  return job("monteCarloView", [sampled, view, options], hooks);
}
function monteCarloTrialDesign(sampled, number, name) {
  return call("monteCarloTrialDesign", name === void 0 ? [sampled, number] : [sampled, number, name]);
}
function estimateYield(design, options, hooks) {
  return job("estimateYield", [design, options], hooks);
}
function layerSensitivity(...args) {
  return call("layerSensitivity", args);
}

// src/api/check.js
function refusal(code, fields, message) {
  return Object.assign(new Error(message), { code, fields });
}
function checkOptions(call2, options, known) {
  if (options == null) return {};
  if (typeof options !== "object" || Array.isArray(options)) throw new Error(`${call2}: the options are an object of ${known.join(", ")}`);
  const unknown = Object.keys(options).find((key) => !known.includes(key));
  if (unknown) {
    throw refusal("unknownOption", { call: call2, option: unknown, options: known }, `${call2}: unknown option '${unknown}'; the options are ${known.join(", ")}`);
  }
  return options;
}
function requireValue(call2, name, value, ok, takes) {
  if (!ok(value)) throw refusal("badValue", { call: call2, option: name, takes, value }, `${call2}: ${name} is ${takes}, not ${shown(value)}`);
}
var shown = (value) => typeof value === "number" ? String(value) : JSON.stringify(value);

// src/api/objects/eval-mode.js
function isFullSystemEval(surfaceMode, mfEvalMode) {
  if (surfaceMode === "symmetric" || surfaceMode === "both_independent") return true;
  return mfEvalMode === "total";
}
function resolveEvalMode(design) {
  const sm = design?.surfaceMode || "front_only";
  const me = design?.mfEvalMode || "side";
  if (isFullSystemEval(sm, me)) return "total";
  return sm === "back_only" ? "back" : "front";
}
function environmentMode(design, id, baseMode) {
  const mode = id === "base" ? null : design.environments?.find((item) => item.id === id)?.mfEvalMode;
  return mode ? resolveEvalMode({ ...design, mfEvalMode: mode }) : baseMode;
}

// src/api/objects/results.js
import { inspect as inspect2 } from "node:util";

// src/api/objects/spectrum.js
import fs from "node:fs";
import { inspect } from "node:util";

// src/utils/io/spectrumTable/constants.js
var X_UNITS = Object.freeze({
  NM: "nm",
  UM: "um",
  // micrometers
  CM1: "cm-1",
  // wavenumber (IR instruments, e.g. PerkinElmer FT-IR)
  EV: "eV",
  // photon energy (ellipsometry software works in eV)
  UNKNOWN: "unknown"
});
var X_UNIT_KEYS = Object.freeze({
  [X_UNITS.NM]: "nm",
  [X_UNITS.UM]: "um",
  [X_UNITS.CM1]: "cm1",
  [X_UNITS.EV]: "eV"
});
var QUANTITIES = Object.freeze(["T", "R", "A", "PSI", "DEL"]);

// src/utils/io/spectrumTable/csvExport.js
var X_LABEL = {
  [X_UNITS.NM]: "Wavelength (nm)",
  [X_UNITS.UM]: "Wavelength (\xB5m)",
  [X_UNITS.CM1]: "Wavenumber (cm-1)",
  [X_UNITS.EV]: "Photon energy (eV)"
};
function csvRow(fields, delimiter) {
  return fields.map((value) => {
    const text = String(value ?? "");
    if (!text.includes(delimiter) && !/["\r\n]/.test(text)) return text;
    return `"${text.replace(/"/g, '""')}"`;
  }).join(delimiter);
}
function fmt(v) {
  if (!Number.isFinite(v)) return "";
  return Number(v.toFixed(12)).toString();
}
function tableToCsv({ x, columns, xLabel = "Wavelength (nm)" }, opts = {}) {
  const d = opts.delimiter || ",";
  const cols = columns || [];
  const comma = opts.decimalMark === ",";
  const mark = (text) => comma ? text.replace(".", ",") : text;
  const yText = Number.isInteger(opts.decimals) ? (v) => Number.isFinite(v) ? v.toFixed(opts.decimals) : "" : fmt;
  const lines = [...opts.headerLines || []];
  if (opts.columnNames !== false) lines.push(csvRow([xLabel, ...cols.map((c) => c.name)], d));
  for (let i = 0; i < x.length; i++) {
    lines.push(csvRow([mark(fmt(x[i])), ...cols.map((c) => mark(yText(c.values[i])))], d));
  }
  return lines.join("\r\n") + "\r\n";
}
var POLARIZATION_LABEL = { avg: "average", s: "s", p: "p" };
function spectrumConditionLines({ name, aoi, pol, side, run, decimalMark }) {
  const conditions = [];
  if (run) conditions.push(run);
  if (Number.isFinite(aoi)) {
    const angle = String(aoi);
    conditions.push(`AOI ${decimalMark === "," ? angle.replace(".", ",") : angle} deg`);
  }
  if (side) conditions.push(`${side} side`);
  const lines = [`# ${name || "design"}`];
  if (conditions.length) lines.push(`# ${conditions.join(", ")}`);
  lines.push(`# Polarization: ${POLARIZATION_LABEL[pol] || "per column"}`);
  return lines;
}

// src/utils/io/jcampDx/writer.js
var X_UNIT_LABEL = { [X_UNITS.NM]: "NANOMETERS", [X_UNITS.CM1]: "1/CM", [X_UNITS.UM]: "MICROMETERS" };
var Y_UNIT_LABEL = { T: "TRANSMITTANCE", R: "REFLECTANCE", A: "ABSORPTANCE" };
function fmtNum(v) {
  if (!Number.isFinite(v)) return "0";
  return Number(v.toFixed(12)).toString();
}
function isUniform(x) {
  if (x.length < 3) return true;
  const d = x[1] - x[0];
  if (!(Math.abs(d) > 0)) return false;
  const tol = Math.abs(d) * 1e-4;
  for (let i = 2; i < x.length; i++) {
    if (Math.abs(x[i] - x[i - 1] - d) > tol) return false;
  }
  return true;
}
function xydataLines(x, y, n, deltax) {
  const PER_LINE = 6;
  const out = [];
  for (let i = 0; i < n; i += PER_LINE) {
    const row = [fmtNum(x[0] + i * deltax)];
    for (let k = i; k < Math.min(i + PER_LINE, n); k++) row.push(fmtNum(y[k]));
    out.push(row.join(" "));
  }
  return out;
}
function xypointsLines(x, y, n) {
  const PER_LINE = 4;
  const out = [];
  for (let i = 0; i < n; i += PER_LINE) {
    const row = [];
    for (let k = i; k < Math.min(i + PER_LINE, n); k++) row.push(`${fmtNum(x[k])},${fmtNum(y[k])}`);
    out.push(row.join(" "));
  }
  return out;
}
function buildBlock(s, { version = "4.24", dataType = "UV/VIS SPECTRUM" } = {}) {
  const x = s.x, y = s.y, n = x.length;
  const xUnitLabel = X_UNIT_LABEL[s.xUnit || X_UNITS.NM] || "NANOMETERS";
  const baseYUnit = s.isAbsorbance ? "ABSORBANCE" : Y_UNIT_LABEL[s.quantity];
  const yUnitLabel = baseYUnit ? `${s.isPercent && !s.isAbsorbance ? "% " : ""}${baseYUnit}` : "ARBITRARY UNITS";
  const lines = [
    `##TITLE=${s.title || "Spectrum"}`,
    `##JCAMP-DX=${version}`,
    `##DATA TYPE=${dataType}`,
    `##XUNITS=${xUnitLabel}`,
    `##YUNITS=${yUnitLabel}`,
    `##XFACTOR=1.0`,
    `##YFACTOR=1.0`
  ];
  if (n) {
    lines.push(`##FIRSTX=${fmtNum(x[0])}`);
    lines.push(`##LASTX=${fmtNum(x[n - 1])}`);
    lines.push(`##FIRSTY=${fmtNum(y[0])}`);
    lines.push(`##NPOINTS=${n}`);
  }
  if (n && isUniform(x)) {
    const deltax = n > 1 ? (x[n - 1] - x[0]) / (n - 1) : 1;
    lines.push(`##DELTAX=${fmtNum(deltax)}`);
    lines.push(`##XYDATA=(X++(Y..Y))`);
    lines.push(...xydataLines(x, y, n, deltax));
  } else if (n) {
    lines.push(`##XYPOINTS=(XY..XY)`);
    lines.push(...xypointsLines(x, y, n));
  }
  return lines.join("\r\n");
}

// src/utils/io/jcampDx.js
function buildJcampDx(specs, opts = {}) {
  const list = (specs || []).filter((s) => s && s.x && s.x.length);
  if (!list.length) return "";
  const dataType = opts.dataType || "UV/VIS SPECTRUM";
  if (list.length === 1) {
    return buildBlock(list[0], { dataType }) + "\r\n##END=\r\n";
  }
  const out = [];
  out.push(`##TITLE=${opts.title || "TFStudio spectra"}`);
  out.push(`##JCAMP-DX=4.24`);
  out.push(`##DATA TYPE=LINK`);
  out.push(`##BLOCKS=${list.length}`);
  for (const s of list) out.push(buildBlock(s, { dataType }) + "\r\n##END=");
  out.push(`##END=`);
  return out.join("\r\n") + "\r\n";
}

// src/utils/physics/optimizer/evalCore/tmmEval.js
function isFullSystemEval2(surfaceMode, mfEvalMode) {
  if (surfaceMode === "symmetric" || surfaceMode === "both_independent") return true;
  return mfEvalMode === "total";
}
function resolveEvalMode2(design) {
  const sm = design?.surfaceMode || "front_only";
  const me = design?.mfEvalMode || "side";
  if (isFullSystemEval2(sm, me)) return "total";
  return sm === "back_only" ? "back" : "front";
}

// src/utils/io/designSpectrum.js
function formatTheta(t) {
  return Number.isInteger(t) ? String(t) : t.toFixed(1);
}
var POL_KEY = {
  avg: { T: "T", R: "R", A: "A" },
  s: { T: "Ts", R: "Rs" },
  p: { T: "Tp", R: "Rp" }
};
function designSpectrumColumns(spec, opts = {}) {
  const { lambda = [], series = [] } = spec || {};
  const quantities = opts.quantities || ["T", "R", "A"];
  const pols = opts.pols || ["avg"];
  const asPercent = opts.asPercent !== false;
  const multiAoi = series.length > 1;
  const columns = [];
  series.forEach((s) => {
    const suffix = multiAoi ? ` @${formatTheta(s.theta)}\xB0` : "";
    pols.forEach((pol) => {
      quantities.forEach((q) => {
        const key = POL_KEY[pol]?.[q];
        if (!key || !s[key]) return;
        const polLabel = pol === "avg" ? "" : ` ${pol}`;
        const name = `${q}${polLabel}${asPercent ? " %" : ""}${suffix}`;
        columns.push({
          name,
          values: asPercent ? s[key].map((v) => v * 100) : s[key].slice()
        });
      });
    });
  });
  return { x: lambda, columns };
}

// src/utils/physics/optimizer/logReadings.js
var LN10 = Math.log(10);
var LOG_UNITS = {
  dB: { scale: 10, sign: 1, sigma: 10 / LN10 },
  OD: { scale: 1, sign: -1, sigma: 1 / LN10 }
};
var LOG_OPERANDS = {
  TDB: { channel: "T", unit: "dB" },
  TDBMN: { channel: "T", unit: "dB", extremum: "min" },
  TDBMX: { channel: "T", unit: "dB", extremum: "max" },
  RDBMX: { channel: "R", unit: "dB", extremum: "max" },
  ODMN: { channel: "T", unit: "OD", extremum: "min" }
};
var LOG_OPERAND_TYPES = Object.keys(LOG_OPERANDS);
var LOG_MINMAX_OPERAND_TYPES = LOG_OPERAND_TYPES.filter((type) => LOG_OPERANDS[type].extremum);
var LOG_READING_FLOOR = 1e-15;
function logValue(unit, fraction) {
  const { scale, sign } = LOG_UNITS[unit];
  return sign * scale * Math.log10(Math.max(fraction, LOG_READING_FLOOR));
}

// src/components/windows/dataExchange/spectrumExchange/model.js
function evaluatedMeasurementSide(design) {
  return resolveEvalMode2(design) === "back" ? "back" : "front";
}
function jcampDesignSpectra(spec, design, quantities, includeSP) {
  const pols = includeSP ? ["avg", "s", "p"] : ["avg"];
  const polKey = {
    avg: { T: "T", R: "R", A: "A" },
    s: { T: "Ts", R: "Rs" },
    p: { T: "Tp", R: "Rp" }
  };
  const multi = spec.series.length > 1;
  const spectra = [];
  spec.series.forEach((series) => {
    const suffix = multi ? ` @${Number.isInteger(series.theta) ? series.theta : series.theta.toFixed(1)}\xB0` : "";
    pols.forEach((pol) => quantities.forEach((quantity) => {
      const key = polKey[pol]?.[quantity];
      if (!key || !series[key]) return;
      const polLabel = pol === "avg" ? "" : ` ${pol}`;
      spectra.push({
        title: `${design.name || "design"} ${quantity}${polLabel}${suffix}`,
        xUnit: X_UNITS.NM,
        quantity,
        isAbsorbance: false,
        x: spec.lambda,
        y: series[key]
      });
    }));
  });
  return spectra;
}
function designExportDocument({ spec, design, quantities, includeSP, expFormat, base }) {
  if (expFormat === "jcamp") {
    const spectra = jcampDesignSpectra(spec, design, quantities, includeSP);
    return {
      text: buildJcampDx(spectra, { title: `${design.name || "design"} spectrum` }),
      fileName: `${base}_spectrum.dx`
    };
  }
  const columns = designSpectrumColumns(spec, {
    quantities,
    pols: includeSP ? ["avg", "s", "p"] : ["avg"]
  });
  const headerLines = spectrumConditionLines({
    name: design.name,
    aoi: spec.series.length === 1 ? spec.series[0].theta : null,
    pol: includeSP ? null : "avg",
    side: evaluatedMeasurementSide(design)
  });
  return { text: tableToCsv(columns, { headerLines }), fileName: `${base}_spectrum.csv` };
}

// src/api/objects/options.js
var isOptions = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
function optionsOf(call2, options) {
  if (options == null) return {};
  if (!isOptions(options)) throw new Error(`${call2}: the options are an object, such as { maxIter: 100 }`);
  return options;
}
function trailingOptions(call2, args, names) {
  const last = args[args.length - 1];
  const optionsLast = args.length > 0 && (last == null || isOptions(last));
  const [given, options] = optionsLast ? [args.slice(0, -1), last ?? void 0] : [args, void 0];
  if (given.length > names.length) throw new Error(`${call2}: takes ${names.join(" and ")} before its options object, not ${given.length} values`);
  return [given, options];
}
var defined = (values) => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== void 0));

// src/api/objects/refusals.js
var OTHER_SIDE = { front: "back", back: "front" };
var ENTRY_OF = { setMerit: "row", setSpecification: "check" };
var orList = (items) => items.length === 1 ? items[0] : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
function unknownEnv(f) {
  const numbers = f.numbers.length === 1 ? "1" : `1 to ${f.numbers.length}`;
  return `env is 'all' or one of the design's environments by its number, ${numbers}, or its id, ${orList(f.ids)}; not ${shown(f.environment)}`;
}
var WORDS = {
  unknownOption: (f, w) => `unknown option '${f.option}'; the options are ${[...f.options.filter((option) => !w.hidden.includes(option)).map(w.name), ...w.extra].join(", ")}`,
  badValue: (f, w) => `${w.name(f.option)} is ${f.takes}, not ${shown(f.value)}`,
  noMerit: () => "the design has no merit function; add a row with merit.add()",
  noPulseSpectrum: () => "the design holds no pulse spectrum with light in it; set one with setPulseSpectrum(), or take source 'model'",
  // checkSpecification takes a design whose checks are all disabled, and
  // estimateYield does not.
  noSpecification: (f) => f.call === "checkSpecification" ? "the design has no specification check; add one with specification.add()" : "the design has no enabled specification check; add one with specification.add()",
  noLayers: (f) => f.thin ? "the design has no layer thicker than 0 nm" : "the design has no layers; add them with layers.append() or stack()",
  emptySide: (f) => `the ${f.side} has no ${["indexProfile", "electricField", "roughness"].includes(f.call) ? "layer thicker than 0 nm" : "layers"}`,
  noQwot: (f) => `${f.material} ${f.n === null ? "resolves to nothing" : `has n = ${f.n} at ${f.wavelength} nm`}, so the layer has no quarter wave; set its thickness in nm`,
  closedSide: (f) => f.surfaceMode === "symmetric" ? "the back of a symmetric design mirrors its front; edit the front" : `a design coated on the ${OTHER_SIDE[f.side]} alone and scored on that side does not evaluate the ${f.side}; to edit it, set sides to 'both', or scoreOn to 'whole part'`,
  wavelengthRange: () => "start and end are wavelengths in nm, 0 < start < end",
  angleRange: (f) => `start and end are angles of incidence in degrees, 0 <= start < end <= ${f.max}`,
  bandOrder: (f) => `start ${f.start} is above end ${f.end}`,
  fileExists: (f) => `${f.path} exists; pass { overwrite: true } to write over it`,
  formulaMedia: () => "the formula names media; write the layers alone, such as '(HL)^5 H', and set the media with incidentMedium, exitMedium and substrate.material",
  unknownEnvironment: (f) => f.option === "env" ? unknownEnv(f) : `environment ${shown(f.environment)}: the design has ${f.numbers.length} environment${f.numbers.length === 1 ? "" : "s"}, numbered from 1`,
  baseEnvironment: (f, w) => f.option ? `environment 1 is the design itself and takes name and enabled alone, not ${w.name(f.option)}; set the design's own media, substrate, cone, other side and temperature with design.incidentMedium, design.exitMedium, design.substrate, design.cone, design.scoreOn and design.temperature` : "environment 1 is the design itself and cannot be removed",
  oneEnvironment: (f, w) => Object.hasOwn(ENTRY_OF, f.call) ? `the design has one environment, so a ${ENTRY_OF[f.call]} takes no ${w.name(f.option)}; add another with design.environments.add()` : `the design has one environment, which holds no ${w.name(f.option)} until another is added; add one with design.environments.add()`
};
function said(err, w) {
  if (Object.hasOwn(WORDS, err?.code) && err.fields) return WORDS[err.code](err.fields, w);
  const text = String(err?.message);
  return err instanceof Error && text.startsWith(`${w.call}: `) ? text.slice(w.call.length + 2) : null;
}
function reworded(err, w) {
  const text = said(err, w);
  if (text === null) return err;
  const message = w.method ? `${w.method}: ${text}` : text;
  const fresh = new Error(message);
  const frames = String(err.stack).split("\n").filter((line) => /^\s+at /.test(line));
  fresh.stack = [`Error: ${message}`, ...frames].join("\n");
  return fresh;
}
function worded(words, run) {
  const w = { method: "", hidden: [], extra: [], ...words, name: (option) => words.names?.[option] ?? option };
  let out;
  try {
    out = run();
  } catch (err) {
    throw reworded(err, w);
  }
  return out instanceof Promise ? out.catch((err) => {
    throw reworded(err, w);
  }) : out;
}

// src/api/objects/spectrum.js
var QUANTITIES2 = ["R", "T", "A", "Rs", "Rp", "Ts", "Tp", "As", "Ap"];
var TRANSMITTANCES = ["T", "Ts", "Tp"];
function meanOf(values) {
  let total = 0;
  for (const value of values) total += value;
  return total / values.length;
}
function lowestOf(values) {
  let lowest = Infinity;
  for (const value of values) if (value < lowest) lowest = value;
  return lowest;
}
function highestOf(values) {
  let highest = -Infinity;
  for (const value of values) if (value > highest) highest = value;
  return highest;
}
var CurveOverX = class extends Array {
  static get [Symbol.species]() {
    return Array;
  }
  // `reduce` of the values whose x is from `start` to `end`, both included,
  // for the method `what`; a band no x is in is refused.
  _over(reduce, what, start, end) {
    const xs = this._x;
    const values = this.filter((_, i) => (start == null || xs[i] >= start) && (end == null || xs[i] <= end));
    if (!values.length) {
      const [name, unit] = this._axis;
      throw new Error(`${what}: no ${name} of this curve is from ${start ?? xs[0]} to ${end ?? xs[xs.length - 1]} ${unit}`);
    }
    return reduce(values);
  }
};
var Curve = class extends CurveOverX {
  /**
   * The wavelength of each value, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const s = design.spectrum(400, 700, { step: 50 });
   * console.log(s.R.wavelength.join(', '));
   */
  get wavelength() {
    return this._x;
  }
  /**
   * The mean of the values whose wavelength is from `start` to `end`, both
   * included.
   *
   * @param [start] The first wavelength of the band, nm. Without it, the curve's first.
   * @param [end] The last wavelength of the band, nm. Without it, the curve's last.
   * @returns The mean; NaN when a value in the band is NaN.
   * @throws a band no wavelength of the curve is in
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const s = design.spectrum(400, 700);
   * console.log('Mean R from 450 to 650 nm:', s.R.mean(450, 650));
   */
  mean(start, end) {
    return this._over(meanOf, "mean", start, end);
  }
  /**
   * The lowest value whose wavelength is from `start` to `end`, both
   * included, NaN values left out.
   *
   * @param [start] The first wavelength of the band, nm. Without it, the curve's first.
   * @param [end] The last wavelength of the band, nm. Without it, the curve's last.
   * @returns The lowest value; `Infinity` when every value in the band is NaN.
   * @throws a band no wavelength of the curve is in
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const s = design.spectrum(400, 700);
   * console.log('Lowest T from 450 to 650 nm:', s.T.min(450, 650));
   */
  min(start, end) {
    return this._over(lowestOf, "min", start, end);
  }
  /**
   * The highest value whose wavelength is from `start` to `end`, both
   * included, NaN values left out.
   *
   * @param [start] The first wavelength of the band, nm. Without it, the curve's first.
   * @param [end] The last wavelength of the band, nm. Without it, the curve's last.
   * @returns The highest value; `-Infinity` when every value in the band is NaN.
   * @throws a band no wavelength of the curve is in
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const s = design.spectrum(400, 700);
   * console.log('Highest R from 450 to 650 nm:', s.R.max(450, 650));
   */
  max(start, end) {
    return this._over(highestOf, "max", start, end);
  }
  /**
   * The ripple over a band: the highest value whose wavelength is from
   * `start` to `end`, both included, less the lowest, NaN values left out,
   * so `max(start, end) - min(start, end)`; with `unit: 'dB'`, the ratio of
   * the two in decibels, 10·log10(max/min), for a curve of values above 0.
   *
   * @param [start] The first wavelength of the band, nm. Without it, the curve's first.
   * @param [end] The last wavelength of the band, nm. Without it, the curve's last.
   * @param [options]
   * @param [options.unit='fraction'] `'fraction'`, the difference in the curve's own unit, a fraction of 1 for R, T and A; or `'dB'`.
   * @returns The ripple; NaN when every value in the band is NaN.
   * @throws a band no wavelength of the curve is in, or a unit it does not have
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const s = design.spectrum(400, 800);
   * console.log('T ripple from 650 to 750 nm:', s.T.ripple(650, 750), 'or', s.T.ripple(650, 750, { unit: 'dB' }), 'dB');
   */
  ripple(...args) {
    const [[start, end], options] = trailingOptions("ripple", args, ["start", "end"]);
    const { unit = "fraction" } = checkOptions("ripple", options, ["unit"]);
    requireValue("ripple", "unit", unit, (v) => v === "fraction" || v === "dB", "'fraction' or 'dB'");
    const [lowest, highest] = this._over((values) => [lowestOf(values), highestOf(values)], "ripple", start, end);
    if (lowest > highest) return NaN;
    return unit === "dB" ? 10 * Math.log10(highest / lowest) : highest - lowest;
  }
  /**
   * The value at a wavelength, read off the straight line between the two
   * samples either side of it, as the plot draws the curve; at a sample,
   * that sample's value.
   *
   * @param wavelength The wavelength, nm, from the curve's first to its last.
   * @returns The value; NaN when a sample it is read from is NaN.
   * @throws a wavelength outside the curve, or one that is not a number
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const s = design.spectrum(400, 700, { step: 5 });
   * console.log('R at 532.1 nm:', s.R.at(532.1));
   */
  at(wavelength) {
    const xs = this._x;
    const [first, last] = [xs[0], xs[xs.length - 1]];
    if (typeof wavelength !== "number" || !(wavelength >= first && wavelength <= last)) {
      throw new Error(`at: the curve is from ${first} to ${last} nm, not at ${shown(wavelength)}`);
    }
    let low = 0, high = xs.length - 1;
    while (high - low > 1) {
      const middle = low + high >> 1;
      if (xs[middle] <= wavelength) low = middle;
      else high = middle;
    }
    if (xs[low] === wavelength) return this[low];
    if (xs[high] === wavelength) return this[high];
    return this[low] + (this[high] - this[low]) * (wavelength - xs[low]) / (xs[high] - xs[low]);
  }
  /**
   * The optical density at each wavelength, −log10 T, a Curve, as the
   * ODMN merit row reads it: a T below 1e-15 reads as a density of 15. A
   * spectrum's T, Ts and Tp have one; other curves do not.
   *
   * @returns A Curve of densities over the same wavelengths.
   * @throws a curve that is not a spectrum's T, Ts or Tp
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * const s = design.spectrum(400, 700);
   * console.log('Highest optical density from 500 to 600 nm:', s.T.density().max(500, 600));
   */
  density() {
    if (!TRANSMITTANCES.includes(this._quantity)) {
      throw new Error(`density: optical density is read from a spectrum's T, Ts or Tp, not from ${this._quantity ?? "this curve"}`);
    }
    return curveOf(Array.from(this, (value) => logValue("OD", value)), this._x);
  }
  /**
   * Where the curve crosses a level beside the peak of a band, as an
   * EDGE_LAMBDA check of the Specification window finds it: computed on
   * the design the spectrum was computed on, at the curve's angle, so the
   * crossing is exact and not read off the samples. The level is a
   * fraction of the band's peak, so on a band peaking at T = 0.90, `level:
   * 0.5` is crossed where T = 0.45. A spectrum's curves have it; other
   * curves do not.
   *
   * @param [start] The first wavelength of the band, nm, inside the curve. Without it, the curve's first.
   * @param [end] The last wavelength of the band, nm, inside the curve. Without it, the curve's last.
   * @param [options]
   * @param [options.level=0.5] The level crossed, a fraction from 0 to 1; below 0.001 or above 0.999 it is taken as 0.001 or 0.999.
   * @param [options.edgeSide] `'right'` for the crossing above the peak; otherwise the one below it, or the one above where there is none below.
   * @param [options.direction='max'] `'max'`, the level a fraction of the band's highest value, or `'min'`, a fraction of the way from its lowest value up to 1.
   * @param [options.step=1] The step the peak is searched at, nm: 1, 0.1, 0.01 or 0.001. The crossing is bracketed on a scan of the band no coarser than it, of 301 samples at the least.
   * @returns An object: `edge`, the crossing, nm, null when the curve does not cross the level inside the band, and `reason`, then `'edgeNotCrossed'` and otherwise null; `peak`, the wavelength of the band's peak, nm, and `peakValue`, the curve's value there; `level`, the level used, 0.001 to 0.999, and `levelValue`, the curve's value at the crossing; and `feature`, `mode`, `quantity`, `angle`, `direction` and `step`.
   * @throws a curve that is not a spectrum's, a band not inside the curve, or an option it does not take or a value an option cannot take
   * @example
   * const design = tf.newDesign('Long-wave pass');
   * design.stack('(0.5H L 0.5H)^8');
   * const s = design.spectrum(600, 760);
   * const e = s.T.edge(600, 760, { level: 0.5 });
   * console.log('T crosses', e.levelValue.toFixed(3), 'at', e.edge.toFixed(2), 'nm');
   */
  edge(...args) {
    return this._feature("edge", args, ["level", "edgeSide", "direction", "step"]);
  }
  /**
   * The full width of the peak of a band where the curve crosses a level,
   * by default half the peak, as a FWHM check of the Specification window
   * finds it, with the two crossings, their midpoint and the peak: computed
   * on the design the spectrum was computed on, at the curve's angle, so the
   * crossings are exact and not read off the samples. A spectrum's curves
   * have it; other curves do not.
   *
   * @param [start] The first wavelength of the band, nm, inside the curve. Without it, the curve's first.
   * @param [end] The last wavelength of the band, nm, inside the curve. Without it, the curve's last.
   * @param [options]
   * @param [options.level=0.5] The level crossed, a fraction of the peak from 0 to 1; below 0.001 or above 0.999 it is taken as 0.001 or 0.999.
   * @param [options.direction='max'] `'max'`, the width of a peak, or `'min'`, of a dip, crossed a fraction of the way from its lowest value up to 1.
   * @param [options.step=1] The step the peak is searched at, nm: 1, 0.1, 0.01 or 0.001. The crossings are bracketed on a scan of the band no coarser than it, of 301 samples at the least.
   * @returns An object: `width`, `right` − `left`, nm, the value of a FWHM check; `left` and `right`, the crossings below and above the peak, nm; `centre`, their midpoint, nm; each null when a crossing is not inside the band, and `reason`, then `'fwhmNotBracketed'` and otherwise null; `peak`, `peakValue`, `level` and `levelValue`, as edge() gives them; and `feature`, `mode`, `quantity`, `angle`, `direction` and `step`.
   * @throws a curve that is not a spectrum's, a band not inside the curve, or an option it does not take or a value an option cannot take
   * @example
   * const design = tf.newDesign('Bandpass');
   * design.stack('(HL)^4 HH (LH)^4');
   * const s = design.spectrum(500, 600);
   * const band = s.T.fwhm(500, 600);
   * console.log('FWHM', band.width.toFixed(2), 'nm, centred at', band.centre.toFixed(2), 'nm, peak T', band.peakValue.toFixed(4));
   */
  fwhm(...args) {
    return this._feature("fwhm", args, ["level", "direction", "step"]);
  }
  /**
   * The wavelength of the peak of a band, or of its dip, as a Central λ
   * check of the Specification window finds it: searched on the design the
   * spectrum was computed on, at the curve's angle, not read off the
   * samples. A spectrum's curves have it; other curves do not.
   *
   * @param [start] The first wavelength of the band, nm, inside the curve. Without it, the curve's first.
   * @param [end] The last wavelength of the band, nm, inside the curve. Without it, the curve's last.
   * @param [options]
   * @param [options.direction='max'] `'max'`, the highest value, or `'min'`, the lowest.
   * @param [options.step=1] The step the peak is searched at, nm: 1, 0.1, 0.01 or 0.001. The peak of R, and the dip of T or A, is found without a step, so it stays 1.
   * @returns An object: `peak`, the wavelength, nm, and `peakValue`, the curve's value there; and `feature`, `mode`, `quantity`, `angle`, `direction` and `step`.
   * @throws a curve that is not a spectrum's, a band not inside the curve, or an option it does not take or a value an option cannot take
   * @example
   * const design = tf.newDesign('Bandpass');
   * design.stack('(HL)^4 HH (LH)^4');
   * const s = design.spectrum(500, 600);
   * const top = s.T.peak(500, 600, { step: 0.01 });
   * console.log('Peak T', top.peakValue.toFixed(4), 'at', top.peak.toFixed(3), 'nm');
   */
  peak(...args) {
    return this._feature("peak", args, ["direction", "step"]);
  }
  // What bandFeature finds of `feature` over a band of the curve, on the
  // design and at the angle its spectrum was computed on, for the method of
  // that name, which takes the options `known`.
  _feature(feature, args, known) {
    const [[start, end], options] = trailingOptions(feature, args, ["start", "end"]);
    const given = checkOptions(feature, options, known);
    if (!this._source) {
      throw new Error(`${feature}: only a spectrum's curves have ${feature}(), since it is found on the design the spectrum was computed on`);
    }
    const xs = this._x;
    const [first, last] = [xs[0], xs[xs.length - 1]];
    const [from, to] = [start ?? first, end ?? last];
    if (!(from >= first && to <= last)) {
      throw new Error(`${feature}: the curve is from ${first} to ${last} nm, and the band ${shown(from)} to ${shown(to)} nm is not inside it`);
    }
    const words = { method: feature, call: "bandFeature", hidden: ["feature", "from", "to", "quantity", "angle"] };
    return worded(words, () => bandFeature(this._source.design, { ...given, feature, from, to, quantity: this._quantity, angle: this._source.angle, env: this._source.environment }));
  }
};
var AngleCurve = class extends CurveOverX {
  /**
   * The mean of the values whose angle is from `start` to `end`, both
   * included.
   *
   * @param [start] The first angle of the range, degrees. Without it, the curve's first.
   * @param [end] The last angle of the range, degrees. Without it, the curve's last.
   * @returns The mean; NaN when a value in the range is NaN.
   * @throws a range no angle of the curve is in
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const e = design.ellipsometryVsAngle(633, 45, 80);
   * console.log('Mean Psi from 60 to 70 degrees:', e.psi.mean(60, 70));
   */
  mean(start, end) {
    return this._over(meanOf, "mean", start, end);
  }
  /**
   * The lowest value whose angle is from `start` to `end`, both included,
   * NaN values left out.
   *
   * @param [start] The first angle of the range, degrees. Without it, the curve's first.
   * @param [end] The last angle of the range, degrees. Without it, the curve's last.
   * @returns The lowest value; `Infinity` when every value in the range is NaN.
   * @throws a range no angle of the curve is in
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const e = design.ellipsometryVsAngle(633, 45, 80);
   * console.log('Lowest Psi from 60 to 70 degrees:', e.psi.min(60, 70));
   */
  min(start, end) {
    return this._over(lowestOf, "min", start, end);
  }
  /**
   * The highest value whose angle is from `start` to `end`, both included,
   * NaN values left out.
   *
   * @param [start] The first angle of the range, degrees. Without it, the curve's first.
   * @param [end] The last angle of the range, degrees. Without it, the curve's last.
   * @returns The highest value; `-Infinity` when every value in the range is NaN.
   * @throws a range no angle of the curve is in
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const e = design.ellipsometryVsAngle(633, 45, 80);
   * console.log('Highest Delta from 60 to 70 degrees:', e.delta.max(60, 70));
   */
  max(start, end) {
    return this._over(highestOf, "max", start, end);
  }
  /**
   * The angle of incidence of each value, degrees.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const e = design.ellipsometryVsAngle(633, 45, 80, { step: 5 });
   * console.log(e.psi.angle.join(', '));
   */
  get angle() {
    return this._x;
  }
};
function curveOver(Kind, values, xs, axis, quantity) {
  const curve = Kind.from(values);
  Object.defineProperties(curve, { _x: { value: xs }, _axis: { value: axis }, _quantity: { value: quantity } });
  return curve;
}
var curveOf = (values, wavelength, quantity) => curveOver(Curve, values, wavelength, ["wavelength", "nm"], quantity);
var angleCurveOf = (values, angle) => curveOver(AngleCurve, values, angle, ["angle", "degrees"]);
var Spectrum = class _Spectrum {
  constructor(mode, wavelength, angles, series, outOfRange) {
    this._values = { mode, wavelength, angles, outOfRange, name: null, design: null, environment: null };
    this._series = series;
    this._curves = series.map((values) => Object.fromEntries(QUANTITIES2.map((quantity) => [quantity, curveOf(values[quantity], wavelength, quantity)])));
  }
  // The spectrum with the name of the design it was computed on, which its
  // CSV file gives.
  _named(name) {
    this._values.name = name;
    return this;
  }
  // The spectrum with the environment it was computed in, `{ number, id,
  // name }`, or null for one computed without `env`.
  _in(environment) {
    this._values.environment = environment;
    return this;
  }
  // The spectrum with a copy of the design it was computed on, on which its
  // curves find their edges, widths and peaks, each at its own angle; with
  // none, its curves have none.
  _computedOn(design) {
    if (!design) return this;
    this._values.design = design;
    this._curves.forEach((curves, i) => {
      for (const curve of Object.values(curves)) Object.defineProperty(curve, "_source", { value: { design, angle: this.angles[i], environment: this.environment?.id } });
    });
    return this;
  }
  /**
   * What the spectrum was computed on, as the design's `sides` and
   * `scoreOn` say: `'front'` or `'back'`, the coated side alone, or
   * `'total'`, the whole part.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(design.spectrum(400, 700).mode);
   */
  get mode() {
    return this._values.mode;
  }
  /**
   * The wavelengths, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const s = design.spectrum(400, 700, { step: 50 });
   * console.log(s.wavelength.join(', '));
   */
  get wavelength() {
    return this._values.wavelength;
  }
  /**
   * The angles of incidence, degrees in the incident medium, in the order
   * they were asked.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const s = design.spectrum(400, 700, { angles: [0, 45] });
   * for (const a of s.angles) console.log(a, Math.max(...s.angle(a).R));
   */
  get angles() {
    return this._values.angles;
  }
  /**
   * The materials whose data stop inside the range, an array of
   * `{ id, name, rangeNm, heldFlat }`: outside `rangeNm`, `[first, last]` in
   * nm, their n and k are held at the last value (`heldFlat` true) or
   * extrapolated. Empty when every material covers the range.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const s = design.spectrum(200, 2500, { step: 10 });
   * for (const m of s.outOfRange) console.log(m.id, 'has data from', m.rangeNm);
   * console.log(s.outOfRange.length, 'materials stop inside the range');
   */
  get outOfRange() {
    return this._values.outOfRange;
  }
  /**
   * The environment the spectrum was computed in, `{ number, id, name }`,
   * when design.spectrum() was given `env`; null without one, when it was
   * computed in environment 1, the design's own media and substrate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const s of design.spectrum(400, 700, { env: 'all' })) console.log(s.environment.number, s.environment.name, Math.max(...s.R));
   */
  get environment() {
    return this._values.environment;
  }
  /**
   * Reflectance for unpolarized light at the first angle, a Curve of
   * fractions of 1, one per wavelength.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(Math.max(...design.spectrum(400, 700).R));
   */
  get R() {
    return this._curves[0].R;
  }
  /**
   * Transmittance for unpolarized light at the first angle, a Curve of
   * fractions of 1, one per wavelength.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(Math.min(...design.spectrum(400, 700).T));
   */
  get T() {
    return this._curves[0].T;
  }
  /**
   * Absorptance for unpolarized light at the first angle, a Curve of
   * fractions of 1, one per wavelength.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(Math.max(...design.spectrum(400, 700).A));
   */
  get A() {
    return this._curves[0].A;
  }
  /**
   * Reflectance for s-polarized light at the first angle, a Curve of
   * fractions of 1, one per wavelength.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(Math.max(...design.spectrum(400, 700, { angles: [45] }).Rs));
   */
  get Rs() {
    return this._curves[0].Rs;
  }
  /**
   * Reflectance for p-polarized light at the first angle, a Curve of
   * fractions of 1, one per wavelength.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(Math.max(...design.spectrum(400, 700, { angles: [45] }).Rp));
   */
  get Rp() {
    return this._curves[0].Rp;
  }
  /**
   * Transmittance for s-polarized light at the first angle, a Curve of
   * fractions of 1, one per wavelength.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(Math.min(...design.spectrum(400, 700, { angles: [45] }).Ts));
   */
  get Ts() {
    return this._curves[0].Ts;
  }
  /**
   * Transmittance for p-polarized light at the first angle, a Curve of
   * fractions of 1, one per wavelength.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(Math.min(...design.spectrum(400, 700, { angles: [45] }).Tp));
   */
  get Tp() {
    return this._curves[0].Tp;
  }
  /**
   * Absorptance for s-polarized light at the first angle, a Curve of
   * fractions of 1, one per wavelength.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(Math.max(...design.spectrum(400, 700, { angles: [45] }).As));
   */
  get As() {
    return this._curves[0].As;
  }
  /**
   * Absorptance for p-polarized light at the first angle, a Curve of
   * fractions of 1, one per wavelength.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(Math.max(...design.spectrum(400, 700, { angles: [45] }).Ap));
   */
  get Ap() {
    return this._curves[0].Ap;
  }
  /**
   * The spectrum at one of the angles it was computed at.
   *
   * @param angle The angle of incidence, degrees in the incident medium.
   * @returns A Spectrum of that angle alone.
   * @throws an angle the spectrum was not computed at
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const s = design.spectrum(400, 700, { angles: [0, 45] });
   * console.log(Math.min(...s.angle(45).Tp));
   */
  angle(angle) {
    const i = this.angles.indexOf(angle);
    if (i < 0) throw new Error(`angle: the spectrum was computed at [${this.angles.join(", ")}], not at ${angle}`);
    return new _Spectrum(this.mode, this.wavelength, [angle], [this._series[i]], this.outOfRange)._named(this._values.name)._in(this.environment)._computedOn(this._values.design);
  }
  /**
   * Writes the spectrum to a CSV file: the conditions on # lines as
   * Measured Spectra's export writes them, which its import reads back
   * (the design's name; the angle of incidence when the spectrum has one
   * angle, and the side light comes in on, the back for a design scored on
   * its back alone and the front otherwise; and "Polarization: per
   * column"), then a column of wavelengths and R, T, A, Rs, Rp, Ts, Tp, As
   * and Ap at each angle, as fractions of 1, each headed with its quantity
   * and angle. A file that is there is written over.
   *
   * @param path The file to write, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @example
   * const file = require('path').join(require('os').homedir(), `spectrum-${Date.now()}.csv`);
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.spectrum(400, 700, { step: 10, angles: [0, 45] }).saveCsv(file);
   * console.log('Wrote', file);
   */
  saveCsv(path) {
    const conditions = spectrumConditionLines({
      name: this._values.name,
      aoi: this.angles.length === 1 ? this.angles[0] : null,
      side: this.mode === "back" ? "back" : "front"
    });
    const header = ["Wavelength (nm)", ...this.angles.flatMap((angle) => QUANTITIES2.map((name) => `${name} at ${angle} deg`))];
    const rows = this.wavelength.map((wavelength, i) => [wavelength, ...this._curves.flatMap((curves) => QUANTITIES2.map((name) => curves[name][i]))]);
    fs.writeFileSync(path, [...conditions, ...[header, ...rows].map((row) => row.join(","))].map((line) => `${line}\r
`).join(""), "utf8");
  }
  /**
   * Writes the spectrum to a JCAMP-DX file as Measured Spectra's Export tab
   * writes a design spectrum, with T, R and A and "Include s and p"
   * checked: one spectrum each of T, R and A for unpolarized light and of
   * Ts, Rs, Tp and Rp at each angle, as fractions of 1, each titled with the
   * design's name, its quantity and, at more than one angle, its angle.
   * Measured Spectra's import reads each back as a curve. A file that is
   * there is written over.
   *
   * @param path The file to write, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @example
   * const file = require('path').join(require('os').homedir(), `spectrum-${Date.now()}.dx`);
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.spectrum(400, 700, { step: 10, angles: [0, 45] }).saveJcamp(file);
   * console.log('Wrote', file);
   */
  saveJcamp(path) {
    const spec = { lambda: this.wavelength, series: this.angles.map((theta, i) => ({ theta, ...this._series[i] })) };
    const { text } = designExportDocument({ spec, design: { name: this._values.name }, quantities: ["T", "R", "A"], includeSP: true, expFormat: "jcamp" });
    fs.writeFileSync(path, text, "utf8");
  }
  // What console.log prints for a spectrum.
  [inspect.custom]() {
    const { wavelength } = this;
    return `<Spectrum ${wavelength[0]} to ${wavelength[wavelength.length - 1]} nm, ${wavelength.length} points, angles [${this.angles.join(", ")}], ${this.mode}>`;
  }
};

// src/api/objects/results.js
var Progress = class {
  constructor(reported) {
    this._values = reported;
  }
  /**
   * The merit the run reports now: of the layers it is on (refinement), or
   * of the design it goes on from (synthesis).
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * await design.refine({ maxIter: 5, progress: p => console.log(p.merit) });
   */
  get merit() {
    return this._values.mf ?? null;
  }
  /**
   * The best merit so far, where the run reports one.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * await design.refine({ maxIter: 5, progress: p => console.log(p.bestMerit) });
   */
  get bestMerit() {
    return this._values.mfBest ?? null;
  }
  /**
   * The merit without the manufacturing rows MNT, MXT, TT and STR, where
   * the run reports it.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * design.merit.add('MNT', { target: 10 });
   * await design.refine({ maxIter: 5, progress: p => console.log(p.merit, p.opticalMerit) });
   */
  get opticalMerit() {
    return this._values.omf ?? null;
  }
  /**
   * The iteration under way: refinement, and Structural synthesis.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * await design.refine({ maxIter: 5, progress: p => console.log(p.iteration) });
   */
  get iteration() {
    return this._values.iter ?? null;
  }
  /**
   * The last generation the run accepted: Needle, Gradual Evolution and
   * Structural synthesis.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.layers.append('SiO2', 100);
   * design.merit.add('RAV', 420, 680, { target: 0 });
   * await design.synthesize('needle', ['TiO2', 'SiO2'], { maxLayers: 8, progress: p => console.log(p.generation, p.layerCount) });
   */
  get generation() {
    return this._values.genNum ?? null;
  }
  /**
   * The layers of the design the run goes on from: synthesis.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.layers.append('SiO2', 100);
   * design.merit.add('RAV', 420, 680, { target: 0 });
   * await design.synthesize('needle', ['TiO2', 'SiO2'], { maxLayers: 8, progress: p => console.log(p.layerCount) });
   */
  get layerCount() {
    return this._values.layerCount ?? null;
  }
  /**
   * The refinement method under way, such as `'dls'`, for a refinement
   * that tries several.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * await design.refine({ method: ['dls', 'cg'], progress: p => console.log(p.method) });
   */
  get method() {
    return this._values.method ?? null;
  }
  /**
   * The seed the run's random draws start from, once the run has started;
   * null for a run that draws none.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * await design.refine({ method: 'sa', maxIter: 5, progress: p => console.log(p.seed) });
   */
  get seed() {
    return this._values.seed ?? null;
  }
  /**
   * The trials made so far: Monte Carlo.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * await design.monteCarlo(400, 700, { step: 10, runs: 20, progress: p => console.log(p.trial, 'of', p.total) });
   */
  get trial() {
    return this._values.trial ?? null;
  }
  /**
   * The trials the run makes: Monte Carlo.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * await design.monteCarlo(400, 700, { step: 10, runs: 20, progress: p => console.log(p.trial / p.total) });
   */
  get total() {
    return this._values.total ?? null;
  }
  /** Current stage of a recorded delay view, delayGrid or delayTrials. */
  get stage() {
    return this._values.stage ?? null;
  }
  /** Trials completed in the current delay view stage. */
  get stageDone() {
    return this._values.stageDone ?? null;
  }
  /**
   * What a synthesis is doing, an object such as `{ id: 'scanning' }`, or
   * null.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.layers.append('SiO2', 100);
   * design.merit.add('RAV', 420, 680, { target: 0 });
   * await design.synthesize('needle', ['TiO2', 'SiO2'], { maxLayers: 8, progress: p => console.log(p.activity) });
   */
  get activity() {
    return this._values.activity ?? null;
  }
  /**
   * Everything the run has reported so far, by name, such as `design`, the
   * layers the run is on.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * await design.refine({ maxIter: 5, progress: p => console.log(Object.keys(p.reported).sort().join(', ')) });
   */
  get reported() {
    return this._values;
  }
};
var RunResult = class {
  constructor(result, mode) {
    this._result = result;
    this._mode = mode;
  }
  /**
   * `true` when the run ended on its own, `false` when it was stopped or
   * could not run.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * const run = await design.refine({ maxIter: 20 });
   * console.log(run.completed ? 'ended on its own' : `ended: ${run.stopReason}`);
   */
  get completed() {
    return this._result.completed ?? null;
  }
  /**
   * Why the run ended: such as `'target'`, `'maxiter'`, `'stalled'` or
   * `'stopped'` for a refinement, `'maxLayers'` or `'needleOptimal'` for
   * Needle. The API Reference lists them under refine and synthesize.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log((await design.refine({ maxIter: 20 })).stopReason);
   */
  get stopReason() {
    return this._result.stopReason ?? null;
  }
  /**
   * The merit at the end, as the run's window shows it, or null when the
   * run has no answer.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log((await design.refine({ maxIter: 20 })).merit);
   */
  get merit() {
    return this._result.mf ?? null;
  }
  /**
   * The merit at the end without the manufacturing rows MNT, MXT, TT and
   * STR, or null where the run does not report it.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * design.merit.add('MNT', { target: 10 });
   * const run = await design.refine({ maxIter: 20 });
   * console.log(run.merit, run.opticalMerit);
   */
  get opticalMerit() {
    return this._result.omf ?? null;
  }
  /**
   * The merit at the start: refinement; null otherwise.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * const run = await design.refine({ maxIter: 20 });
   * console.log(run.initialMerit, '->', run.merit);
   */
  get initialMerit() {
    return this._result.mfInitial ?? null;
  }
  /**
   * The iterations a refinement took, or the generations a Structural
   * synthesis ran; null for the other runs.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log((await design.refine({ maxIter: 20 })).iterations);
   */
  get iterations() {
    return this._result.iter ?? this._result.iters ?? null;
  }
  /**
   * The seed the run's random draws started from: the same seed, design and
   * settings repeat the run. null for a run that draws none.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * const before = design.copy();
   * const run = await design.refine({ method: 'sa', maxIter: 20 });
   * const again = await before.refine({ method: 'sa', maxIter: 20, seed: run.seed });
   * console.log(run.seed, run.merit === again.merit);
   */
  get seed() {
    return this._result.seed ?? null;
  }
  /**
   * What the run scored: `'front'` or `'back'`, the coated side alone, or
   * `'total'`, the whole part, as the design's `sides` and `scoreOn` said.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * design.scoreOn = 'whole part';
   * console.log((await design.refine({ maxIter: 20 })).mode);
   */
  get mode() {
    return this._mode;
  }
  /**
   * Everything the run answered, by name, such as `geSteps`, the forced
   * steps of a Gradual Evolution run, or `reheats`, the restarts of a
   * Structural deep search.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * const run = await design.refine({ maxIter: 20 });
   * console.log(Object.keys(run.reported).join(', '));
   */
  get reported() {
    return this._result;
  }
  // What console.log prints for a run's result.
  [inspect2.custom]() {
    return `<RunResult ${this.stopReason}: merit ${this.merit}>`;
  }
};
var MONTE_CARLO_CURVES = [
  ["theory", "theory"],
  ["mean", "mean"],
  ["stdev", "stdev"],
  ["lower", "lower"],
  ["upper", "upper"],
  ["lowest", "envLower"],
  ["highest", "envUpper"]
];
var MonteCarlo = class {
  constructor(result, mode, yieldMode, environment = null) {
    const wavelength = Array.from(result.lambda);
    this._curves = Object.fromEntries(MONTE_CARLO_CURVES.map(([name, key]) => [name, curveOf(result[key], wavelength)]));
    this._result = result;
    this._wavelength = wavelength;
    this._mode = mode;
    this._environment = environment;
    this._spec = result.spec ? new Yield({ ...result.spec, seed: result.seed, mode: yieldMode }) : null;
  }
  /**
   * The wavelengths, nm.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * const mc = await design.monteCarlo(400, 700, { step: 50, runs: 5 });
   * console.log(mc.wavelength.join(', '));
   */
  get wavelength() {
    return this._wavelength;
  }
  /**
   * The quantity for the design without errors, a Curve.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * const mc = await design.monteCarlo(400, 700, { step: 10, runs: 5 });
   * console.log(Math.max(...mc.theory));
   */
  get theory() {
    return this._curves.theory;
  }
  /**
   * The mean over the trials, a Curve.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * const mc = await design.monteCarlo(400, 700, { step: 10, runs: 5 });
   * console.log(mc.mean.mean(450, 650));
   */
  get mean() {
    return this._curves.mean;
  }
  /**
   * The standard deviation over the trials, a Curve.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * const mc = await design.monteCarlo(400, 700, { step: 10, runs: 5 });
   * console.log(Math.max(...mc.stdev));
   */
  get stdev() {
    return this._curves.stdev;
  }
  /**
   * The mean less one standard deviation, 0 at the least, a Curve.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * const mc = await design.monteCarlo(400, 700, { step: 10, runs: 5 });
   * console.log(Math.min(...mc.lower));
   */
  get lower() {
    return this._curves.lower;
  }
  /**
   * The mean plus one standard deviation, 1 at the most, a Curve.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * const mc = await design.monteCarlo(400, 700, { step: 10, runs: 5 });
   * console.log(Math.max(...mc.upper));
   */
  get upper() {
    return this._curves.upper;
  }
  /**
   * The lowest value over the trials, a Curve.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * const mc = await design.monteCarlo(400, 700, { step: 10, runs: 5 });
   * console.log(Math.min(...mc.lowest));
   */
  get lowest() {
    return this._curves.lowest;
  }
  /**
   * The highest value over the trials, a Curve.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * const mc = await design.monteCarlo(400, 700, { step: 10, runs: 5 });
   * console.log(Math.max(...mc.highest));
   */
  get highest() {
    return this._curves.highest;
  }
  /**
   * The trials made: as many as asked, or fewer when the run was stopped.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * console.log((await design.monteCarlo(400, 700, { step: 10, runs: 5 })).runs);
   */
  get runs() {
    return this._result.nTrials;
  }
  /**
   * The quantity, `'R'`, `'T'` or `'A'`.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * console.log((await design.monteCarlo(400, 700, { step: 10, runs: 5, quantity: 'T' })).quantity);
   */
  get quantity() {
    return this._result.char;
  }
  /**
   * The seed the draws started from: the same seed and settings repeat the
   * run.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * console.log((await design.monteCarlo(400, 700, { step: 10, runs: 5 })).seed);
   */
  get seed() {
    return this._result.seed;
  }
  /**
   * With the design's specification, the share of the trials that meet it,
   * a Yield, as specification.estimateYield() counts it; null for a design
   * without one.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * const mc = await design.monteCarlo(400, 700, { step: 10, runs: 20, seed: 1 });
   * console.log('yield', mc.spec.value, 'of', mc.spec.runs, 'trials');
   */
  get spec() {
    return this._spec;
  }
  /**
   * What the trials scored: `'front'` or `'back'`, the coated side alone,
   * or `'total'`, the whole part, as the design's `sides` and `scoreOn`
   * said, with the `scoreOn` of the environment computed where it sets one.
   * Its `spec` names the design's, as estimateYield() does.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * console.log((await design.monteCarlo(400, 700, { step: 10, runs: 5 })).mode);
   */
  get mode() {
    return this._mode;
  }
  /**
   * The environment whose spread this is, `{ number, id, name }`, when
   * design.monteCarlo() was given `env`; null without one, when it is
   * environment 1's, the design's own media and substrate.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const mc of await design.monteCarlo(400, 700, { step: 10, runs: 5, seed: 1, env: 'all' })) console.log(mc.environment.number, mc.environment.name, Math.max(...mc.stdev));
   */
  get environment() {
    return this._environment;
  }
  // What console.log prints for a Monte Carlo result.
  [inspect2.custom]() {
    return `<MonteCarlo ${this.runs} trials of ${this.quantity}, seed ${this.seed}>`;
  }
};
var Yield = class {
  constructor(result) {
    this._result = result;
    this._checks = result.perQualifier.map(({ label, failRate }) => ({ label, failRate }));
  }
  /**
   * The yield: the share of the trials checked that met every enabled
   * check, 0 to 1; null when no trial was checked.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * console.log((await design.specification.estimateYield(20, { seed: 1 })).value);
   */
  get value() {
    return this._result.yield ?? null;
  }
  /**
   * How many trials met every enabled check.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * const y = await design.specification.estimateYield(20, { seed: 1 });
   * console.log(y.passCount, 'of', y.evaluated);
   */
  get passCount() {
    return this._result.passCount;
  }
  /**
   * How many trials were checked: those run, less any whose checks could
   * not be evaluated.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * console.log((await design.specification.estimateYield(20, { seed: 1 })).evaluated);
   */
  get evaluated() {
    return this._result.evaluated;
  }
  /**
   * The 95 % interval of the yield, `[low, high]`, 0 to 1; null when no
   * trial was checked.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * const [low, high] = (await design.specification.estimateYield(20, { seed: 1 })).interval;
   * console.log(low, high);
   */
  get interval() {
    return this._result.yieldInterval ?? null;
  }
  /**
   * One object per check of the specification, in its order: `{ label,
   * failRate }`, the check's label, or its kind when it has none, and the
   * share of all the trials run in which it failed. A check left out of the
   * verdict fails in none.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * design.specification.add('R_AT', 550, { cmp: 'ge', target: 0.99 });
   * const y = await design.specification.estimateYield(20, { thicknessRelPct: 2, seed: 1 });
   * for (const check of y.checks) console.log(check.label, check.failRate);
   */
  get checks() {
    return this._checks;
  }
  /**
   * The trials run: as many as asked, or fewer when the run was stopped.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * console.log((await design.specification.estimateYield(20, { seed: 1 })).runs);
   */
  get runs() {
    return this._result.nTrials;
  }
  /**
   * The seed the draws started from: the same seed, design and settings
   * repeat the trials.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * const y = await design.specification.estimateYield(20);
   * const again = await design.specification.estimateYield(20, { seed: y.seed });
   * console.log(y.seed, y.value === again.value);
   */
  get seed() {
    return this._result.seed;
  }
  /**
   * What the trials scored: `'front'` or `'back'`, the coated side alone,
   * or `'total'`, the whole part, as the design's `sides` and `scoreOn`
   * said.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * console.log((await design.specification.estimateYield(20, { seed: 1 })).mode);
   */
  get mode() {
    return this._result.mode;
  }
  /**
   * On a design with more than one environment, each environment that is
   * on, in order, with its own yield, its checks alone: `{ number, id,
   * name, value, passCount, evaluated, interval }`, as the yield's own
   * attributes are named; null on a design with one environment.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const env of (await design.specification.estimateYield(20, { seed: 1 })).environments) console.log(env.number, env.name, env.value);
   */
  get environments() {
    return this._result.environments?.map(({ number, id, name, yield: value, passCount, evaluated, yieldInterval }) => ({ number, id, name, value, passCount, evaluated, interval: yieldInterval })) ?? null;
  }
  // What console.log prints for a yield.
  [inspect2.custom]() {
    return `<Yield ${this.value} (${this.passCount} of ${this.evaluated} checked), seed ${this.seed}>`;
  }
};
var CheckResult = class {
  constructor(row) {
    this._row = row;
  }
  /**
   * The check's kind, such as `'R_AVG'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9 });
   * console.log(design.specification.check().rows[0].kind);
   */
  get kind() {
    return this._row.kind;
  }
  /**
   * The check's label, `''` when it has none.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9, label: 'Stop band' });
   * console.log(design.specification.check().rows[0].label);
   */
  get label() {
    return this._row.label;
  }
  /**
   * The check's value: T, R and A as fractions of 1, wavelengths, widths
   * and thicknesses in nm, PPEF in dB, a layer count as a count; null when
   * there is none, as for a check left out of the verdict.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9 });
   * console.log(design.specification.check().rows[0].value);
   */
  get value() {
    return this._row.value;
  }
  /**
   * The value's unit: `'fraction'`, `'nm'` or `'dB'`, or `''` for a layer
   * count and for a check left out of the verdict.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('THICKNESS_BUDGET', { cmp: 'le', target: 2000 });
   * const row = design.specification.check().rows[0];
   * console.log(row.value, row.unit);
   */
  get unit() {
    return this._row.unit;
  }
  /**
   * Whether the value meets the threshold, as the window marks it: `false`
   * when there is no value, null for a check left out of the verdict.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('LAYER_COUNT', { cmp: 'le', target: 9 });
   * console.log(design.specification.check().rows[0].passed);
   */
  get passed() {
    return this._row.passed;
  }
  /**
   * How far the value is from the nearest bound, in its unit: positive by
   * the room left, negative by how far it is out, so `passed` is `true`
   * exactly when it is 0 or more; null when there is no value. A bound lies
   * half the last digit the window shows past the stated one, so a value the
   * window shows on its bound passes: 0.000005 for a fraction, 0.005 nm,
   * 0.0005 dB, nothing for a layer count.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AT', 550, { cmp: 'between', lo: 0.95, hi: 1 });
   * console.log(design.specification.check().rows[0].margin);
   */
  get margin() {
    return this._row.margin;
  }
  /**
   * The comparison the value is held to, as the check holds it: an object
   * `{ cmp, target, tol, lo, hi }`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AT', 550, { cmp: 'eq', target: 0.98, tol: 0.01 });
   * const { cmp, target, tol } = design.specification.check().rows[0].threshold;
   * console.log(cmp, target, tol);
   */
  get threshold() {
    return this._row.threshold;
  }
  /**
   * Why there is no value, or null: `'disabled'`, a check left out of the
   * verdict; `'notComputable'`, a value that came out as no number;
   * `'noCurve'`, a PPEF check whose curve the design does not hold;
   * `'fwhmNotBracketed'` or `'edgeNotCrossed'`, a width or an edge whose
   * crossing is not inside the band; `'unknownKind'`; `'environmentOff'`,
   * a check of an environment that is off.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9, enabled: false });
   * console.log(design.specification.check().rows[0].reason);
   */
  get reason() {
    return this._row.reason;
  }
  /**
   * On a design with more than one environment, the id of the environment
   * the check is judged in alone; null for a check of every environment
   * that is on, and on a design with one environment.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * design.specification.add('R_AT', 550, { cmp: 'ge', target: 0.95, env: 2 });
   * console.log(design.specification.check().rows[0].env);
   */
  get env() {
    return this._row.env ?? null;
  }
  /**
   * On a design with more than one environment, the check in each
   * environment it is judged in, in order: `{ number, id, value, passed,
   * margin }`, as `value`, `passed` and `margin` are for the check; null on
   * a design with one environment. The check's own `value` and `margin`
   * are the first environment's, and its `passed` whether it passes in
   * each of them.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9 });
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const v of design.specification.check().rows[0].values) console.log(v.number, v.value, v.passed);
   */
  get values() {
    return this._row.values ?? null;
  }
  // What console.log prints for a check's result; a disabled check is not judged.
  [inspect2.custom]() {
    if (this.passed === null) return `<CheckResult ${this.kind}: disabled>`;
    return `<CheckResult ${this.kind}: ${this.value}${this.unit ? ` ${this.unit}` : ""}, ${this.passed ? "passed" : "not passed"}>`;
  }
};
var SpecReport = class {
  constructor(verdict) {
    this._verdict = verdict;
    this._rows = verdict.rows.map((row) => new CheckResult(row));
  }
  /**
   * One CheckResult per check, in the specification's order.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9 });
   * for (const row of design.specification.check().rows) console.log(row.kind, row.passed);
   */
  get rows() {
    return this._rows;
  }
  /**
   * `true` when every enabled check passes and there is one at least.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9 });
   * console.log(design.specification.check().passed);
   */
  get passed() {
    return this._verdict.passed;
  }
  /**
   * How many enabled checks pass.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9 });
   * design.specification.add('LAYER_COUNT', { cmp: 'le', target: 9 });
   * console.log(design.specification.check().passing);
   */
  get passing() {
    return this._verdict.passing;
  }
  /**
   * How many checks are enabled.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9 });
   * design.specification.add('LAYER_COUNT', { cmp: 'le', target: 9, enabled: false });
   * console.log(design.specification.check().total);
   */
  get total() {
    return this._verdict.total;
  }
  /**
   * What the checks were computed on: `'front'` or `'back'`, the coated
   * side alone, or `'total'`, the whole part, as the design's `sides` and
   * `scoreOn` said.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9 });
   * design.scoreOn = 'whole part';
   * console.log(design.specification.check().mode);
   */
  get mode() {
    return this._verdict.mode;
  }
  /**
   * On a design with more than one environment, each environment judged,
   * those that are on (environment 1 when none is), in order: `{ number,
   * id, name, passed, passing, total }`, the verdict of the checks judged
   * there alone; null on a design with one environment.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9 });
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const env of design.specification.check().environments) console.log(env.number, env.name, env.passing, 'of', env.total);
   */
  get environments() {
    return this._verdict.environments ?? null;
  }
  // What console.log prints for a verdict.
  [inspect2.custom]() {
    return `<SpecReport ${this.passing} of ${this.total} checks pass>`;
  }
};
var SensitivityRow = class {
  constructor(row, frontCount) {
    this._row = row;
    this._number = row.side === "front" ? frontCount - row.layerIndex : row.layerIndex + 1;
  }
  /**
   * The layer's side, `'front'` or `'back'`.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log(design.layerSensitivity().rows[0].side);
   */
  get side() {
    return this._row.side;
  }
  /**
   * The layer's number on its side, 1 next to the substrate, as
   * design.layers and design.backLayers number it.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * const row = design.layerSensitivity().rows[0];
   * console.log(row.number, design.layers[row.number].material);
   */
  get number() {
    return this._number;
  }
  /**
   * The layer's material, by id.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log(design.layerSensitivity().rows[0].material);
   */
  get material() {
    return this._row.materialId;
  }
  /**
   * The layer's thickness, nm.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log(design.layerSensitivity().rows[0].thickness);
   */
  get thickness() {
    return this._row.thickness;
  }
  /**
   * The thickness step the layer was made thicker and thinner by, nm.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log(design.layerSensitivity({ step: 'percent', relPct: 2 }).rows[0].step);
   */
  get step() {
    return this._row.deltaNm;
  }
  /**
   * The mean change of the merit over the two steps.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log(design.layerSensitivity().rows[0].meritChange);
   */
  get meritChange() {
    return this._row.deltaMFAbs;
  }
  /**
   * The same change, positive when the thicker layer costs more and
   * negative when the thinner one does.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * const row = design.layerSensitivity().rows[0];
   * console.log(row.signedMeritChange > 0 ? 'thicker costs more' : 'thinner costs more');
   */
  get signedMeritChange() {
    return this._row.deltaMF;
  }
  /**
   * The layer's score as a share of the highest, 0 to 100.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log(design.layerSensitivity().rows[0].sensitivity);
   */
  get sensitivity() {
    return this._row.sensitivity;
  }
  /**
   * `true` for a locked layer.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * design.layers[1].locked = true;
   * for (const row of design.layerSensitivity({ includeLocked: true }).rows) console.log(row.number, row.locked);
   */
  get locked() {
    return this._row.locked;
  }
  // What console.log prints for a row.
  [inspect2.custom]() {
    return `<SensitivityRow ${this.side} ${this.number} ${this.material}: ${this.sensitivity}>`;
  }
};
var LayerSensitivity = class {
  constructor(result, frontCount, mode) {
    this._rows = result.rows.map((row) => new SensitivityRow(row, frontCount));
    this._merit = result.mf0;
    this._mode = mode;
  }
  /**
   * One SensitivityRow per layer scored, the front's first.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * for (const row of design.layerSensitivity().rows) console.log(row.number, row.sensitivity);
   */
  get rows() {
    return this._rows;
  }
  /**
   * The merit of the design as it is, without the MNT and MXT rows.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log(design.layerSensitivity().merit);
   */
  get merit() {
    return this._merit;
  }
  /**
   * What was scored: `'front'` or `'back'`, the coated side alone, or
   * `'total'`, the whole part, as the design's `sides` and `scoreOn` said.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log(design.layerSensitivity().mode);
   */
  get mode() {
    return this._mode;
  }
  // What console.log prints for a ranking.
  [inspect2.custom]() {
    return `<LayerSensitivity of ${this.rows.length} layers>`;
  }
};
var CleanReport = class {
  constructor(cleaned) {
    this._cleaned = cleaned;
  }
  /**
   * How many layers were taken out.
   *
   * @example
   * const design = tf.newDesign('Stack with a thin layer');
   * design.stack('(HL)^2 0.03H L');
   * console.log(design.clean().removed);
   */
  get removed() {
    return this._cleaned.removed;
  }
  /**
   * How many layers were merged into a neighbour.
   *
   * @example
   * const design = tf.newDesign('Stack with a thin layer');
   * design.stack('(HL)^2 0.03H L');
   * console.log(design.clean().merged);
   */
  get merged() {
    return this._cleaned.merged;
  }
  /**
   * One object per operation, in the order they were made, the front's
   * first: `{ side, kind, number, material, thickness, mergedInto }`. kind
   * is `'remove'` or `'merge'`; number the layer's number on its side
   * before the cleanup, 1 next to the substrate, as design.layers and
   * design.backLayers numbered it then; material its material, by id;
   * thickness, nm, for a layer taken out its thickness then, which counts
   * any layer merged into it before and any thickness a layer taken out
   * before it handed to it, and for a merge what it adds to the layer it is
   * merged into; mergedInto, for a merge, the number of that
   * layer, numbered as number is, and null for a layer taken out.
   *
   * @example
   * const design = tf.newDesign('Stack with a thin layer');
   * design.stack('(HL)^2 0.03H L');
   * for (const op of design.clean().operations) console.log(op.kind, op.side, op.number, op.material, op.thickness, op.mergedInto);
   */
  get operations() {
    return this._cleaned.operations;
  }
  // What console.log prints for a cleanup.
  [inspect2.custom]() {
    return `<CleanReport ${this.removed} taken out, ${this.merged} merged>`;
  }
};

// src/api/objects/hooks.js
var isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
function reporting(hooks, progress, failure, fail) {
  const reported = {};
  const report = (hook) => (...args) => {
    if (failure.thrown) return;
    if (hook === "onMethodStart") reported.method = args[0];
    for (const arg of args) if (isRecord(arg)) Object.assign(reported, arg);
    try {
      progress(new Progress({ ...reported }));
    } catch (err) {
      fail(err);
    }
  };
  return Object.fromEntries(hooks.map((hook) => [hook, report(hook)]));
}
function hooksFor(progress, stop, names) {
  if (stop != null && !(stop instanceof AbortSignal)) {
    throw new Error("stop is an AbortSignal, the signal of an AbortController whose abort() ends the run");
  }
  if (progress != null && typeof progress !== "function") throw new Error("progress is a function, called with a Progress as the run reports");
  const own = new AbortController();
  const forward = () => own.abort();
  if (stop?.aborted) forward();
  else stop?.addEventListener("abort", forward);
  const failure = { thrown: false, error: void 0 };
  const fail = (error) => {
    Object.assign(failure, { thrown: true, error });
    own.abort();
  };
  const reports = progress == null ? {} : reporting(names().filter((hook) => hook !== "signal"), progress, failure, fail);
  return { hooks: { ...reports, signal: own.signal }, failure, end: () => stop?.removeEventListener("abort", forward) };
}
async function ended(control, run) {
  try {
    const answer = await run();
    if (!control.failure.thrown) return answer;
  } catch (err) {
    if (!control.failure.thrown) throw err;
  } finally {
    control.end();
  }
  throw control.failure.error;
}

// src/api/objects/layers.js
import { inspect as inspect3 } from "node:util";
var Layer = class {
  constructor(layers, number) {
    this._layers = layers;
    this._number = number;
  }
  /**
   * The layer's number on its side, 1 next to the substrate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * for (const layer of design.layers) console.log(layer.number, layer.material);
   */
  get number() {
    return this._number;
  }
  /**
   * The layer's side, `'front'` or `'back'`.
   *
   * @example
   * const design = tf.newDesign('Two-sided AR');
   * design.sides = 'both';
   * design.backLayers.append('MgF2', 100);
   * console.log(design.backLayers[1].side);
   */
  get side() {
    return this._layers._side;
  }
  /**
   * The layer's material, by id; set it to change the material.
   *
   * @throws a material id that resolves to nothing, or a side the design does not let you edit
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.layers[1].material = 'Ta2O5';
   * console.log(design.layers[1].material);
   */
  get material() {
    return this._stored().material;
  }
  set material(material) {
    this._layers._set(this._number, { material });
  }
  /**
   * The layer's physical thickness, nm; set it to change the thickness.
   *
   * @throws a thickness of 0 or less, or a side the design does not let you edit
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.layers[1].thickness = 12.5;
   * console.log(design.layers[1].thickness, 'nm');
   */
  get thickness() {
    return this._stored().thickness;
  }
  set thickness(thickness) {
    this._layers._set(this._number, { thickness });
  }
  /**
   * The layer's quarter-wave optical thickness, 4 n d / λ0, with n its
   * material's index at the design's reference wavelength λ0, as the
   * Design Editor's QW column shows it; null for a layer whose material
   * resolves to nothing or has n of 0 or less there, which has no quarter
   * wave. Set it to change the thickness, converted to nm as the QW column
   * converts a value typed in it. A locked layer changes too: a lock holds
   * a layer in refinement and synthesis.
   *
   * @throws a value of 0 or less, a layer with no quarter wave, or a side the design does not let you edit
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.layers[1].qwot = 2;
   * console.log(design.layers[1].qwot, 'quarter waves,', design.layers[1].thickness, 'nm');
   */
  get qwot() {
    const side = this._layers._side;
    this._layers._index(this._number);
    return designFacts(this._layers._design._data, { side }).qwot[side][this._number - 1];
  }
  set qwot(qwot) {
    this._layers._set(this._number, { qwot });
  }
  /**
   * `true` for a locked layer, which refinement and synthesis leave as it
   * is; set it to lock or free the layer.
   *
   * @throws a value other than `true` or `false`, or a side the design does not let you edit
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.layers[1].locked = true;
   * console.log(design.layers[1].locked);
   */
  get locked() {
    return !!this._stored().locked;
  }
  set locked(locked) {
    this._layers._set(this._number, { locked });
  }
  _stored() {
    return this._layers._stored()[this._layers._index(this._number)];
  }
  // What console.log prints for a layer.
  [inspect3.custom]() {
    return `<Layer ${this.number} on the ${this.side}: ${this.material} ${this.thickness} nm${this.locked ? ", locked" : ""}>`;
  }
};
var isNumberKey = (key) => typeof key === "string" && String(Number(key)) === key;
var BY_NUMBER = {
  get: (layers, key, proxy) => isNumberKey(key) ? layers._layer(Number(key)) : Reflect.get(layers, key, proxy),
  // Setting layers[n] is refused, since a layer is changed through its attributes.
  set: (layers, key, value, proxy) => {
    if (isNumberKey(key)) throw new Error(`layers[${key}] cannot be set: set its material, thickness or locked, or use insert() and remove()`);
    return Reflect.set(layers, key, value, proxy);
  }
};
var Layers = class {
  constructor(design, side) {
    this._design = design;
    this._side = side;
    return new Proxy(this, BY_NUMBER);
  }
  /**
   * How many layers the side has.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(design.layers.length, 'layers on the front');
   */
  get length() {
    return this._stored().length;
  }
  /**
   * The layers from 1, next to the substrate, outward, each a Layer. The
   * layers are the ones the side has when the loop starts.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * for (const layer of design.layers) console.log(layer.number, layer.material, layer.thickness);
   */
  [Symbol.iterator]() {
    return Array.from({ length: this.length }, (_, i) => new Layer(this, i + 1))[Symbol.iterator]();
  }
  /**
   * Adds a layer outside the others: the new outermost layer.
   *
   * @param material The layer's material, by id.
   * @param thickness The layer's physical thickness, nm.
   * @param [options]
   * @param [options.locked=false] `true` locks the layer, so that refinement and synthesis leave it as it is.
   * @throws a material id that resolves to nothing, a thickness of 0 or less, or a side the design does not let you edit, such as the back of a symmetric design
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.layers.append('MgF2', 95);
   * console.log(design.layers.length, 'layers, the outermost', design.layers[design.layers.length].material);
   */
  append(material, thickness, options) {
    const { locked = false } = checkOptions("append", options, ["locked"]);
    this._insert("append", this.length + 1, material, thickness, locked);
  }
  /**
   * Adds a layer that becomes layer `number`; the layers from that number
   * outward move one out.
   *
   * @param number The new layer's number, from 1, next to the substrate, to one more than the side has, which adds it outermost.
   * @param material The layer's material, by id.
   * @param thickness The layer's physical thickness, nm.
   * @param [options]
   * @param [options.locked=false] `true` locks the layer.
   * @throws a number outside 1 to one more than the side has, a material id that resolves to nothing, a thickness of 0 or less, or a side the design does not let you edit
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.layers.insert(1, 'Al2O3', 20);
   * console.log(design.layers[1].material, 'is now on the substrate');
   */
  insert(number, material, thickness, options) {
    const { locked = false } = checkOptions("insert", options, ["locked"]);
    this._insert("insert", number, material, thickness, locked);
  }
  /**
   * Takes layer `number` out; the layers outside it move one in.
   *
   * @param number The layer's number, 1 next to the substrate.
   * @throws a number the side has no layer of, or a side the design does not let you edit
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.layers.remove(design.layers.length);
   * console.log(design.layers.length, 'layers');
   */
  remove(number) {
    this._change("remove", "deleteLayer", { index: this._index(number) });
  }
  /**
   * Reverses the side's layer order on the substrate, as the Design
   * Editor's Invert button does: layer 1 becomes the outermost. On a
   * symmetric design the back follows the flipped front.
   *
   * @throws a side the design does not let you edit, such as the back of a symmetric design
   * @example
   * const design = tf.newDesign('Graded');
   * design.stack('H 2L M');
   * design.layers.flip();
   * console.log(design.layers[1].material, 'is now on the substrate');
   */
  flip() {
    this._change("flip", "flipLayers", {});
  }
  _layer(number) {
    this._index(number);
    return new Layer(this, number);
  }
  _insert(method, number, material, thickness, locked) {
    this._change(method, "insertLayer", { index: this._index(number, true), material, thickness, locked });
  }
  _set(number, changes) {
    this._change(`layer ${number}`, "setLayer", { index: this._index(number), ...changes });
  }
  // The design changed by the API's call `call` on this side, for the
  // method `method`, whose name its refusals then begin with.
  _change(method, call2, options) {
    const design = this._design;
    design._data = worded({ method, call: call2 }, () => api_exports[call2](design._data, { ...options, side: this._side }));
  }
  _stored() {
    return this._design._data[this._side === "front" ? "frontLayers" : "backLayers"] || [];
  }
  // The API's index of layer `number`: the front stores its layers from the
  // outermost in, the back from the substrate out.
  _index(number, insert = false) {
    const count = this.length;
    const last = insert ? count + 1 : count;
    if (!(Number.isInteger(number) && number >= 1 && number <= last)) {
      throw new Error(`layer ${shown(number)}: the ${this._side} has ${count} layers, numbered from 1 next to the substrate${insert ? `, and a new one can be layer ${last}` : ""}`);
    }
    return this._side === "back" ? number - 1 : last - number;
  }
  // What console.log prints for a side's layers, from the substrate out.
  [inspect3.custom]() {
    const stored = this._stored();
    const fromSubstrate = this._side === "front" ? [...stored].reverse() : stored;
    const side = this._side[0].toUpperCase() + this._side.slice(1);
    return `<${side} layers: ${fromSubstrate.map((layer) => `${layer.material} ${layer.thickness} nm`).join(", ")}>`;
  }
};

// src/api/objects/environments.js
import { inspect as inspect4 } from "node:util";

// src/api/objects/settingNames.js
var SIDES = { front: "front_only", back: "back_only", both: "both_independent", symmetric: "symmetric" };
var SCORE_ON = { side: "side", "whole part": "total" };
var nameOf = (mapping, value) => Object.keys(mapping).find((name) => mapping[name] === value);
function named(mapping, what, value) {
  if (!Object.hasOwn(mapping, value)) {
    const names = Object.keys(mapping).map((name) => `'${name}'`);
    throw new Error(`${what} is ${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}, not ${JSON.stringify(value)}`);
  }
  return mapping[value];
}

// src/api/objects/environments.js
var ATTRIBUTE_NAMES = {
  substrate: "substrate.material",
  substrateThicknessMm: "substrate.thickness",
  mfEvalMode: "scoreOn",
  temperatureC: "temperature"
};
var isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var replacing = (held, given) => isMap(given) ? { ...Object.fromEntries(Object.keys(held).map((id) => [id, null])), ...given } : given;
var counted = (count) => `${count} environment${count === 1 ? "" : "s"}`;
var EnvironmentSubstrate = class {
  constructor(environment) {
    this._environment = environment;
  }
  /**
   * The substrate's material in this environment, by id: its own, or
   * environment 1's. Set it to null to follow environment 1's again.
   *
   * @throws a material id that resolves to nothing, or any value on environment 1, whose substrate is the design's
   * @example
   * const design = tf.newDesign('Window AR');
   * const sapphire = design.environments.add({ name: 'Sapphire' });
   * sapphire.substrate.material = 'Al2O3';
   * console.log(sapphire.substrate.material, 'in place of', design.substrate.material);
   */
  get material() {
    return this._environment._entry().substrate.material;
  }
  set material(material) {
    this._environment._set({ substrate: material });
  }
  /**
   * The substrate's thickness in this environment, mm: its own, or
   * environment 1's. Set it to null to follow environment 1's again.
   *
   * @throws a thickness of 0 or less, or any value on environment 1, whose substrate is the design's
   * @example
   * const design = tf.newDesign('Window AR');
   * const thick = design.environments.add({ name: 'Thick plate' });
   * thick.substrate.thickness = 6;
   * console.log(thick.substrate.thickness, 'mm in place of', design.substrate.thickness, 'mm');
   */
  get thickness() {
    return this._environment._entry().substrate.thickness;
  }
  set thickness(thickness) {
    this._environment._set({ substrateThicknessMm: thickness });
  }
  // What console.log prints for an environment's substrate.
  [inspect4.custom]() {
    return `<EnvironmentSubstrate of environment ${this._environment.number}: ${this.material} ${this.thickness} mm>`;
  }
};
var Environment = class {
  constructor(environments2, id) {
    this._environments = environments2;
    this._id = id;
    this._generation = environments2._generation(id);
  }
  /**
   * The environment's number, from 1: environment 1 is the design itself.
   *
   * @example
   * const design = tf.newDesign('Window AR');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const env of design.environments) console.log(env.number, env.name);
   */
  get number() {
    return this._entry().number;
  }
  /**
   * The environment's id, which a .tfs file names it by; environment 1's
   * is `'base'`.
   *
   * @example
   * const design = tf.newDesign('Window AR');
   * const water = design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * console.log(design.environments[1].id, water.id);
   */
  get id() {
    return this._entry().id;
  }
  /**
   * The environment's name, or null; set it to name the environment, or to
   * null for none.
   *
   * @throws a name that is not text, or is empty, or environment 1 of a design with one environment, which holds no name until another is added
   * @example
   * const design = tf.newDesign('Window AR');
   * const water = design.environments.add();
   * design.environments[1].name = 'In air';
   * water.name = 'Under water';
   * console.log(design.environments[1].name, water.name);
   */
  get name() {
    return this._entry().name;
  }
  set name(name) {
    this._set({ name });
  }
  /**
   * `false` for an environment switched off; set it to switch the
   * environment off or on.
   *
   * @throws a value other than `true` or `false`, or environment 1 of a design with one environment, which holds no switch until another is added
   * @example
   * const design = tf.newDesign('Window AR');
   * const water = design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * water.enabled = false;
   * console.log(water.name, water.enabled);
   */
  get enabled() {
    return this._entry().enabled;
  }
  set enabled(enabled) {
    this._set({ enabled });
  }
  /**
   * The medium the light comes from in this environment, by material id:
   * its own, or environment 1's. Set it to null to follow environment 1's
   * again.
   *
   * @throws a material id that resolves to nothing, or any value on environment 1, whose media are the design's
   * @example
   * const design = tf.newDesign('Window AR');
   * const water = design.environments.add({ name: 'Under water' });
   * water.incidentMedium = 'H2O';
   * console.log(water.incidentMedium, 'in place of', design.incidentMedium);
   */
  get incidentMedium() {
    return this._entry().incidentMedium;
  }
  set incidentMedium(material) {
    this._set({ incidentMedium: material });
  }
  /**
   * The medium behind the substrate in this environment, by material id:
   * its own, or environment 1's. Set it to null to follow environment 1's
   * again.
   *
   * @throws a material id that resolves to nothing, or any value on environment 1, whose media are the design's
   * @example
   * const design = tf.newDesign('Window AR');
   * const cemented = design.environments.add({ name: 'Cemented' });
   * cemented.exitMedium = 'BK7';
   * console.log(cemented.exitMedium, 'in place of', design.exitMedium);
   */
  get exitMedium() {
    return this._entry().exitMedium;
  }
  set exitMedium(material) {
    this._set({ exitMedium: material });
  }
  /**
   * The environment's substrate, an EnvironmentSubstrate: its material and
   * thickness, its own or environment 1's.
   *
   * @example
   * const design = tf.newDesign('Window AR');
   * const sapphire = design.environments.add({ name: 'Sapphire', substrate: 'Al2O3' });
   * console.log(sapphire.substrate);
   */
  get substrate() {
    return new EnvironmentSubstrate(this);
  }
  /**
   * The environment's thickness factors, a map of material id to factor:
   * each layer of that material is that many times as thick in this
   * environment, as at a chamber position where the films grow thinner.
   * Reading it gives a copy; setting it replaces every factor with those
   * given, `{}` or null leaving none.
   *
   * @throws a map whose factor is not a number above 0, a material id that resolves to nothing, or any value on environment 1, whose layers are the design's
   * @example
   * const design = tf.newDesign('Window AR');
   * design.stack('(HL)^2');
   * const edge = design.environments.add({ name: 'Dome edge' });
   * edge.thicknessFactors = { TiO2: 0.95, SiO2: 0.97 };
   * console.log(edge.thicknessFactors);
   */
  get thicknessFactors() {
    return this._entry().thicknessFactors;
  }
  set thicknessFactors(factors) {
    this._set({ thicknessFactors: replacing(this._entry().thicknessFactors, factors) });
  }
  /**
   * The environment's material swaps, a map of material id to material id:
   * each layer of the first is made of the second in this environment.
   * Reading it gives a copy; setting it replaces every swap with those
   * given, `{}` or null leaving none.
   *
   * @throws a map whose value is not a material id, a material id that resolves to nothing, or any value on environment 1, whose layers are the design's
   * @example
   * const design = tf.newDesign('Window AR');
   * design.stack('(HL)^2');
   * const tantala = design.environments.add({ name: 'Tantala' });
   * tantala.materialSwaps = { TiO2: 'Ta2O5' };
   * console.log(tantala.materialSwaps);
   */
  get materialSwaps() {
    return this._entry().materialSwaps;
  }
  set materialSwaps(swaps) {
    this._set({ materialSwaps: replacing(this._entry().materialSwaps, swaps) });
  }
  /**
   * The cone of incidence this environment computes with, `{ enabled,
   * halfAngleDeg, distribution, gridPoints, userTable }` with the parts
   * set, or null when neither it nor environment 1 has one: each part its
   * own, or environment 1's. Setting it sets the parts given, a part given
   * null following environment 1's again, and null makes the whole cone
   * follow environment 1's.
   *
   * @throws a part it does not have, a value the part cannot take, or any value on environment 1, whose cone is the design's
   * @example
   * const design = tf.newDesign('Window AR');
   * design.stack('(HL)^2');
   * const lens = design.environments.add({ name: 'Behind a lens' });
   * lens.cone = { enabled: true, halfAngleDeg: 12 };
   * console.log(lens.cone.halfAngleDeg, 'in place of', design.cone);
   */
  get cone() {
    return this._entry().cone;
  }
  set cone(cone) {
    this._set({ cone });
  }
  /**
   * How this environment scores a design coated on one side: `'side'`,
   * its coated side alone, or `'whole part'`, the substrate's other surface
   * included, as design.scoreOn names them; its own, or environment 1's.
   * Set it to null to follow environment 1's again.
   *
   * @throws any other value, or any value on environment 1, whose scoreOn is the design's
   * @example
   * const design = tf.newDesign('Window AR');
   * design.stack('(HL)^2');
   * const plate = design.environments.add({ name: 'Thin plate' });
   * plate.scoreOn = 'whole part';
   * console.log(plate.scoreOn, 'in place of', design.scoreOn);
   */
  get scoreOn() {
    return nameOf(SCORE_ON, this._entry().mfEvalMode);
  }
  set scoreOn(scoreOn) {
    this._set({ mfEvalMode: scoreOn === null ? null : named(SCORE_ON, "scoreOn", scoreOn) });
  }
  /**
   * The temperature this environment is at, °C: its own, or environment
   * 1's, the design's temperature. At a temperature other than environment
   * 1's, its layers and substrate change as the Environments page of the
   * docs says. Set it to null to follow environment 1's again.
   *
   * @throws a temperature of -273.15 °C or less, or any value on environment 1, whose temperature is the design's
   * @example
   * const design = tf.newDesign('Bandpass');
   * design.stack('(HL)^3 HH (LH)^3');
   * const hot = design.environments.add({ name: 'Hot' });
   * hot.temperature = 80;
   * console.log(hot.temperature, '°C against', design.temperature, '°C');
   */
  get temperature() {
    return this._entry().temperatureC;
  }
  set temperature(temperature) {
    this._set({ temperatureC: temperature });
  }
  /**
   * At a temperature other than environment 1's, the materials the
   * Environments window names under the temperature: each film of the
   * coatings this environment evaluates, or its substrate, that lacks a
   * constant of the temperature model, `{ material, name, fields }`: fields
   * the constants it lacks by their names on the material's mechanical
   * record. Each material is listed once, under the id the films name it by
   * first. A film lacking its expansion or its Poisson's ratio, or on a
   * substrate lacking its expansion, is taken as unstrained; another
   * constant missing counts as 0. Empty for environment 1 and at
   * environment 1's temperature.
   *
   * @example
   * const design = tf.newDesign('Bandpass');
   * design.stack('(HL)^3 HH (LH)^3');
   * const hot = design.environments.add({ name: 'Hot' });
   * hot.temperature = 80;
   * for (const m of hot.constantsMissing) console.log(m.material, m.fields.join(', '));
   */
  get constantsMissing() {
    return this._entry().constantsMissing;
  }
  /**
   * What the environment takes from environment 1, by the names
   * environments.add() takes: any of `'incidentMedium'`, `'exitMedium'`,
   * `'substrate'`, `'substrateThicknessMm'`, `'cone'`, `'mfEvalMode'` and
   * `'temperatureC'`. Environment 1 follows none.
   *
   * @example
   * const design = tf.newDesign('Window AR');
   * const water = design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * console.log(water.follows);
   */
  get follows() {
    return this._entry().follows;
  }
  /**
   * Takes the environment out of the design, with the merit rows scored in
   * it alone, the rows that read them and the specification checks judged
   * in it alone. The environments after it move one number down.
   *
   * @throws environment 1, the design itself
   * @example
   * const design = tf.newDesign('Window AR');
   * const water = design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * water.remove();
   * console.log(design.environments.length, 'environment');
   */
  remove() {
    this._entry();
    this._environments._remove("remove", this._id);
  }
  // A removed environment's id can be given to one added later; that one is
  // another environment, which this object does not reach.
  _entry() {
    if (this._environments._generation(this._id) !== this._generation) throw this._environments._missing(this._id);
    return this._environments._entry(this._id);
  }
  _set(options) {
    this._entry();
    this._environments._set(this._id, options);
  }
  // What console.log prints for an environment.
  [inspect4.custom]() {
    const env = this._entry();
    const map = (held, join) => Object.entries(held).map(([id, value]) => `${id} ${join}${value}`).join(", ");
    return [
      `<Environment ${env.number}${env.name ? ` '${env.name}'` : ""}: incident ${env.incidentMedium}, substrate ${env.substrate.material} ${env.substrate.thickness} mm, exit ${env.exitMedium}`,
      ...Object.keys(env.thicknessFactors).length ? [`, factors ${map(env.thicknessFactors, "x")}`] : [],
      ...Object.keys(env.materialSwaps).length ? [`, swaps ${map(env.materialSwaps, "to ")}`] : [],
      env.enabled ? ">" : ", switched off>"
    ].join("");
  }
};
var BY_NUMBER2 = {
  get: (environments2, key, proxy) => isNumberKey(key) ? environments2._environment(Number(key)) : Reflect.get(environments2, key, proxy),
  // Setting environments[n] is refused, since an environment is changed through its attributes.
  set: (environments2, key, value, proxy) => {
    if (isNumberKey(key)) throw new Error(`environments[${key}] cannot be set: set its attributes, or use add() and remove()`);
    return Reflect.set(environments2, key, value, proxy);
  }
};
var Environments = class {
  constructor(design) {
    this._design = design;
    return new Proxy(this, BY_NUMBER2);
  }
  /**
   * How many environments the design has, environment 1 among them.
   *
   * @example
   * const design = tf.newDesign('Window AR');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * console.log(design.environments.length, 'environments');
   */
  get length() {
    return this._listed().length;
  }
  /**
   * The environments from 1, each an Environment. The environments are the
   * ones the design has when the loop starts.
   *
   * @example
   * const design = tf.newDesign('Window AR');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * design.environments.add({ name: 'Sapphire', substrate: 'Al2O3' });
   * for (const env of design.environments) console.log(env.number, env.name, env.incidentMedium, env.substrate.material);
   */
  [Symbol.iterator]() {
    return this._listed().map((env) => new Environment(this, env.id))[Symbol.iterator]();
  }
  /**
   * Adds an environment after the others. A medium, substrate, thickness,
   * cone, other side or temperature left out, or given as null, follows
   * environment 1. A factor or a swap is keyed by the material the layers
   * name, under either form of a built-in id (`'TiO2'` or `'builtin:TiO2'`).
   *
   * @param [options]
   * @param [options.name] The environment's name.
   * @param [options.enabled=true] `false` switches the environment off.
   * @param [options.incidentMedium] The medium the light comes from, by material id.
   * @param [options.exitMedium] The medium behind the substrate, by material id.
   * @param [options.substrate] The substrate material, by id.
   * @param [options.substrateThicknessMm] The substrate thickness, mm, above 0.
   * @param [options.thicknessFactors] A map of material id to factor: each layer of that material is that many times as thick, the factor above 0.
   * @param [options.materialSwaps] A map of material id to material id: each layer of the first is made of the second.
   * @param [options.cone] The cone of incidence, any of `{ enabled, halfAngleDeg, distribution, gridPoints, userTable }`, each part given over environment 1's cone.
   * @param [options.mfEvalMode] How a one-sided design is scored here: `'side'` or `'total'`, the whole part.
   * @param [options.temperatureC] The temperature, °C, above -273.15.
   * @returns The new Environment.
   * @throws an option it does not take, a value the option cannot take, or a material id that resolves to nothing
   * @example
   * const design = tf.newDesign('Window AR');
   * design.stack('(HL)^2');
   * const edge = design.environments.add({ name: 'Dome edge', thicknessFactors: { TiO2: 0.95 } });
   * console.log(edge.number, edge.name, edge.thicknessFactors);
   */
  add(options) {
    const design = this._design;
    design._data = worded({ method: "add", call: "addEnvironment" }, () => addEnvironment(design._data, options));
    const listed = this._listed();
    const { id } = listed[listed.length - 1];
    const added = design._environmentAdds ?? (design._environmentAdds = /* @__PURE__ */ new Map());
    added.set(id, (added.get(id) ?? 0) + 1);
    return new Environment(this, id);
  }
  /**
   * Takes environment `number` out, with the merit rows scored in it alone,
   * the rows that read them and the specification checks judged in it
   * alone; the environments after it move one number down.
   *
   * @param number The environment's number, 2 or more: environment 1 is the design itself.
   * @throws a number the design has no environment of, or 1
   * @example
   * const design = tf.newDesign('Window AR');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * design.environments.add({ name: 'Sapphire', substrate: 'Al2O3' });
   * design.environments.remove(2);
   * console.log(design.environments[2].name);
   */
  remove(number) {
    this._remove("remove", this._listed()[this._index(number)].id);
  }
  _environment(number) {
    return new Environment(this, this._listed()[this._index(number)].id);
  }
  // The place of environment `number` in the list.
  _index(number) {
    if (!(Number.isInteger(number) && number >= 1 && number <= this.length)) throw this._missing(number);
    return number - 1;
  }
  // The refusal of an environment the design does not have, by its number
  // or, for an Environment whose environment was removed, its id.
  _missing(environment) {
    return new Error(`environment ${shown(environment)}: the design has ${counted(this.length)}, numbered from 1`);
  }
  // How many times this design object has added an environment under `id`:
  // an Environment made before the last of them reaches another environment.
  _generation(id) {
    return this._design._environmentAdds?.get(id) ?? 0;
  }
  _entry(id) {
    const entry = this._listed().find((env) => env.id === id);
    if (!entry) throw this._missing(id);
    return entry;
  }
  _set(id, options) {
    const design = this._design;
    design._data = worded({ call: "setEnvironment", names: ATTRIBUTE_NAMES }, () => setEnvironment(design._data, id, options));
  }
  _remove(method, id) {
    const design = this._design;
    design._data = worded({ method, call: "removeEnvironment" }, () => removeEnvironment(design._data, id));
  }
  _listed() {
    return environments(this._design._data);
  }
  // What console.log prints for a design's environments.
  [inspect4.custom]() {
    return `<Environments: ${this._listed().map((env) => env.name ? `${env.number} '${env.name}'` : String(env.number)).join(", ")}>`;
  }
};

// src/api/objects/merit.js
import { inspect as inspect5 } from "node:util";
var ADD_WORDS = { method: "add", call: "setMerit: row 0", names: { lambdaStart: "start", lambdaEnd: "end" }, hidden: ["type", "lambdaStart", "lambdaEnd"] };
function refuseArgumentOptions(options) {
  const argument = Object.keys(options ?? {}).find((name) => ["type", "lambdaStart", "lambdaEnd"].includes(name));
  if (argument) throw new Error(`add: unknown option '${argument}'; a row's type, start and end are add()'s arguments`);
}
var MeritRow = class {
  constructor(row) {
    this._row = row;
  }
  /**
   * The operand, such as `'RAV'` or `'MNT'`.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log(design.merit.rows[0].type);
   */
  get type() {
    return this._row.type;
  }
  /**
   * The row's wavelength, or the first wavelength of its band, nm; the
   * first layer for MNT and MXT.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log(design.merit.rows[0].start);
   */
  get start() {
    return this._row.lambdaStart ?? null;
  }
  /**
   * The last wavelength of the row's band, nm; the last layer for MNT and
   * MXT.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log(design.merit.rows[0].end);
   */
  get end() {
    return this._row.lambdaEnd ?? null;
  }
  /**
   * The angle of incidence, degrees in the incident medium.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0, aoi: 45 });
   * console.log(design.merit.rows[0].aoi);
   */
  get aoi() {
    return this._row.aoi ?? null;
  }
  /**
   * The polarization the row is scored in, `'avg'`, `'s'` or `'p'`; null
   * on a row scored on both, such as PSI.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0, aoi: 45, pol: 's' });
   * console.log(design.merit.rows[0].pol);
   */
  get pol() {
    return this._row.pol ?? null;
  }
  /**
   * For TT and STR, the comparison: `'eq'`, `'le'` or `'ge'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.merit.add('TT', { target: 2000, cmp: 'le' });
   * console.log(design.merit.rows[0].cmp);
   */
  get cmp() {
    return this._row.cmp ?? null;
  }
  /**
   * For RCOL and TCOL, the colour quantity the row scores, as the
   * editor's Color list names it, such as `'x'`, `'L*'` or `'dominant'`.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RCOL', { color: 'b*', target: -5 });
   * console.log(design.merit.rows[0].color, design.merit.rows[0].value);
   */
  get color() {
    return this._row.color ?? null;
  }
  /**
   * For RCOL and TCOL, the CIE illuminant the colour is read under.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RCOL', { color: 'x', target: 0.3, illuminant: 'D50' });
   * console.log(design.merit.rows[0].illuminant);
   */
  get illuminant() {
    return this._row.illuminant ?? null;
  }
  /**
   * For RCOL and TCOL, the CIE standard observer, by its field in
   * degrees: 2 or 10.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RCOL', { color: 'x', target: 0.3, observer: 10 });
   * console.log(design.merit.rows[0].observer);
   */
  get observer() {
    return this._row.observer ?? null;
  }
  /**
   * The value the row drives toward, or its bound: R, T and A as fractions
   * of 1, a thickness in nm for MNT and MXT.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.merit.add('RAV', 520, 580, { target: 0.99 });
   * console.log(design.merit.rows[0].target);
   */
  get target() {
    return this._row.target ?? null;
  }
  /**
   * How much the row counts.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0, weight: 2 });
   * console.log(design.merit.rows[0].weight);
   */
  get weight() {
    return this._row.weight ?? null;
  }
  /**
   * `false` for a row left out of the merit.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0, enabled: false });
   * console.log(design.merit.rows[0].enabled);
   */
  get enabled() {
    return this._row.enabled ?? null;
  }
  /**
   * The row's value for the design; NaN for a row that cannot be evaluated.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * const row = design.merit.rows[0];
   * console.log(row.value - row.target);
   */
  get value() {
    return this._row.value ?? null;
  }
  /**
   * Why the row cannot be evaluated, or null.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * for (const row of design.merit.rows) console.log(row.type, row.error ?? 'evaluated');
   */
  get error() {
    return this._row.error ?? null;
  }
  /**
   * The id of the environment the row is scored in alone, or null for a row
   * of every environment.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * design.merit.add('R', 550, { target: 0, env: 2 });
   * console.log(design.merit.rows[0].env);
   */
  get env() {
    return this._row.env ?? null;
  }
  /**
   * On a design with more than one environment, the row's value in each
   * environment it is scored in, in order, each `{ number, id, value, error }`;
   * null on a design with one environment.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * for (const v of design.merit.rows[0].values) console.log('environment', v.number, v.value);
   */
  get values() {
    return this._row.values ?? null;
  }
  // What console.log prints for a row: a colour row's quantity in place of
  // the band it does not have.
  [inspect5.custom]() {
    const scope = this.color === null ? `${this.start}..${this.end}` : this.color;
    return `<MeritRow ${this.type} ${scope}: ${this.value} for ${this.target}>`;
  }
};
var Merit = class {
  constructor(design) {
    this._design = design;
  }
  /**
   * Adds a row at the end of the merit function, made as the Merit
   * Function Editor makes one: a field left out takes the value a row added
   * there starts with. `start` and `end` may be left out.
   *
   * @param type The operand, such as `'RAV'`, `'TAV'` or `'MNT'`; the Operand Reference says what each computes and which fields it reads.
   * @param [start] The wavelength, or the first wavelength of the band, nm; for MNT and MXT the first layer, numbered from the substrate.
   * @param [end] The last wavelength of the band, nm; for MNT and MXT the last layer. MNT and MXT cover layers 1 to 1000 when both are left out, so layers a synthesis adds are covered too.
   * @param [options]
   * @param [options.target] The value the row drives toward, or its bound: R, T and A as fractions of 1 (the editor shows percent), a thickness in nm for MNT and MXT. Without it, the editor's for the operand.
   * @param [options.weight=1] How much the row counts, 0 or more.
   * @param [options.aoi=0] The angle of incidence, degrees in the incident medium.
   * @param [options.pol='avg'] `'avg'`, `'s'` or `'p'`.
   * @param [options.targetEnd] The target at `end` of a target that slopes from `target` at `start`; null for a flat one.
   * @param [options.cmp] For TT and STR, the comparison: `'eq'`, `'le'` or `'ge'`.
   * @param [options.color='Y'] For RCOL and TCOL, the colour quantity the row scores, as the editor's Color list names it: `'X'`, `'Y'`, `'Z'`, `'x'`, `'y'`, `"u'"`, `"v'"`, `'u'`, `'v'`, `'L*'`, `'a*'`, `'b*'`, `'C*ab'`, `'hab'`, `'u*'`, `'v*'`, `'C*uv'`, `'huv'`, `'suv'`, `'Hunter L'`, `'Hunter a'`, `'Hunter b'`, `'dominant'`, `'complementary'`, `'purity'`, `'CCT'` or `'Duv'`. Its target is in the quantity's own unit: Y in %, a hue in degrees, a wavelength in nm, CCT in K, purity as a fraction of 1. The row is integrated over 380-780 nm and takes no `start` or `end`.
   * @param [options.illuminant='D65'] For RCOL and TCOL, the CIE illuminant: `'D65'`, `'D50'`, `'A'` or `'E'`.
   * @param [options.observer=2] For RCOL and TCOL, the CIE standard observer, by its field in degrees: `2` or `10`.
   * @param [options.flag] The editor's Flag column, the row's Step; the Operand Reference says what it does on each row.
   * @param [options.enabled=true] `false` leaves the row out of the merit.
   * @param [options.comment] The text of a BLNK row.
   * @param [options.id] A name for the row, which a math row names in `refId`, `refId1` or `refId2` to read it. Without it, a fresh id, as a row added in the editor gets.
   * @param [options.refId] For a math row that reads one row, that row's id.
   * @param [options.refId1] For a math row that reads two rows, the first one's id.
   * @param [options.refId2] For a math row that reads two rows, the second one's id.
   * @param [options.env] On a design with more than one environment, the environment the row is scored in alone, by its number from 1 or its id. Without it, the row is scored in every environment.
   * @throws a type this version does not evaluate, a field no row has, a value a field cannot take, or `start` above `end` on a row that reads a band or a layer range
   * @throws more than `start` and `end` before the options, or the row's type, `start` or `end` among the options
   * @throws an env on a design with one environment, or one the design does not have
   * @throws an id that a row of the merit function already has
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * design.merit.add('TAV', 800, 900, { target: 0.95, weight: 2, aoi: 45, pol: 'p' });
   * design.merit.add('MNT', { target: 10 });
   * design.merit.add('RCOL', { color: 'a*', target: 0, aoi: 30 });
   * console.log(design.merit.length, 'rows, merit', design.merit.value);
   */
  add(type, ...args) {
    const [[start, end], options] = trailingOptions("add", args, ["start", "end"]);
    refuseArgumentOptions(options);
    const row = defined({ ...options, lambdaStart: start, lambdaEnd: end, type });
    const design = this._design;
    const [made] = worded(ADD_WORDS, () => setMerit(design._data, [row])).meritOperands;
    const rows = design._data.meritOperands || [];
    if (made.id != null && rows.some((own) => own.id === made.id)) {
      throw new Error(`add: id '${made.id}' is already the id of a row of the merit function; a row's id names it for the math rows that read it, so each is given once`);
    }
    design._data = { ...design._data, meritOperands: [...rows, made] };
  }
  /**
   * Takes every row out of the merit function.
   *
   * @example
   * const design = tf.newDesign('Bare BK7');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * design.merit.clear();
   * console.log(design.merit.length, 'rows');
   */
  clear() {
    const design = this._design;
    design._data = setMerit(design._data, []);
  }
  /**
   * The rows, each a MeritRow with its value for the design as it is now.
   *
   * @throws a design that names a material that resolves to nothing
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * design.merit.add('MNT', { target: 10 });
   * for (const row of design.merit.rows) console.log(row.type, row.value);
   */
  get rows() {
    return this._evaluated().rows.map((row) => new MeritRow(row));
  }
  /**
   * The merit of the design as it is now, as the Merit Function Editor
   * shows it; null while a row cannot be evaluated.
   *
   * @throws a design that names a material that resolves to nothing
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log(design.merit.value);
   */
  get value() {
    return this._evaluated().total;
  }
  /**
   * The merit without the manufacturing rows MNT, MXT, TT and STR; null
   * while a row cannot be evaluated.
   *
   * @throws a design that names a material that resolves to nothing
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * design.merit.add('MNT', { target: 100 });
   * console.log(design.merit.value, design.merit.opticalValue);
   */
  get opticalValue() {
    return this._evaluated().optical;
  }
  /**
   * The environments the merit counts, in order, each `{ number, id, name,
   * value, opticalValue }` with its own merit: on a design with more than
   * one environment, those that are on and hold a row of a weight above 0,
   * whose merits `value` is the root mean square of; on a design with one,
   * environment 1 with the design's merit.
   *
   * @throws a design that names a material that resolves to nothing
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * for (const env of design.merit.environments) console.log(env.number, env.name, env.value);
   * console.log('total', design.merit.value);
   */
  get environments() {
    return this._evaluated().environments.map(({ total, optical, ...env }) => ({ ...env, value: total, opticalValue: optical }));
  }
  /**
   * How many rows the merit function has.
   *
   * @example
   * const design = tf.newDesign('Bare BK7');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * console.log(design.merit.length, 'row');
   */
  get length() {
    return (this._design._data.meritOperands || []).length;
  }
  _evaluated() {
    return merit(this._design._data);
  }
  // What console.log prints for a merit function.
  [inspect5.custom]() {
    return `<Merit of ${this.length} rows>`;
  }
};

// src/api/objects/admittance.js
import fs2 from "node:fs";
import { inspect as inspect6 } from "node:util";

// src/constants/locales/en.js
var en_default = {
  menu: {
    layoutFilterDesign: "Layout: Filter Design",
    layoutFullAnalysis: "Layout: Full Analysis",
    layoutSynthesis: "Layout: Synthesis",
    saveLayout: "Save Layout",
    restoreLayout: "Restore Saved Layout",
    reload: "Reload",
    toggleDevTools: "Toggle DevTools",
    optimizerBenchmark: "Optimizer Benchmark\u2026",
    deepSynthesis: "Deep Synthesis (experimental)\u2026",
    toggleFullscreen: "Toggle Fullscreen",
    games: "Games"
  },
  toolbar: {
    tabs: {
      setup: "Setup",
      analysis: "Analysis",
      optimization: "Optimization",
      production: "Production",
      help: "Help"
    },
    groups: {
      project: "Project",
      edit: "Edit",
      design: "Design",
      environments: "Environment",
      general: "General",
      phase: "Phase",
      tolerance: "Tolerance",
      refinement: "Refinement",
      synthesis: "Synthesis",
      cleanup: "Cleanup",
      scripts: "Scripts",
      monitoring: "Monitoring",
      measured: "Measured data",
      exchange: "Exchange",
      guides: "Guides",
      about: "About"
    },
    searchPlaceholder: "Search tools\u2026",
    clearSearch: "Clear search",
    collapseRibbon: "Collapse the ribbon",
    expandRibbon: "Expand the ribbon",
    // The Environment group's caption on a design with more than one environment.
    environmentCaption: (number, count) => `Environment ${number}/${count}`,
    buttons: {
      "new-design": "New",
      "open-project": "Open",
      "import-designs": "Import",
      "save": "Save",
      "save-as": "Save As",
      "undo": "Undo",
      "redo": "Redo",
      "design-editor": "Design",
      "material-editor": "Materials",
      "nk-characterization": "n,k",
      "specification": "Spec",
      "coating-library": "Coatings",
      "stack-formula": "Formula",
      "edge-filter": "Edge",
      "environments": "Environments",
      "environment-previous": "Previous",
      "environment-next": "Next",
      "optical-eval": "T/R/A",
      "wavelength-angle-map": "\u03BB vs Angle",
      "color-eval": "Color",
      "admittance": "Admittance",
      "efield": "E-Field",
      "ellipsometry": "Ellipsom.",
      "gd-gdd": "GD/GDD",
      "pulse-analysis": "Pulse",
      "material-dispersion": "Mat. Disp.",
      "ri-profiler": "n(z)",
      "layer-thicknesses": "Thicknesses",
      "sensitivity": "Sensitivity",
      "error-analysis": "Monte Carlo",
      "integral-values": "Integrals",
      "systematic-dev": "Systematic Deviations",
      "inhomogeneities": "Inhomogeneities",
      "roughness": "Scatter",
      "stress": "Stress",
      "tolerance": "Tolerance",
      "plot-engine": "Plot",
      "merit-function": "MF Editor",
      "refinement": "Refinement",
      "needle-group": "Needle",
      "needle": "Needle Auto",
      "needle-manual": "Needle Manual",
      "gradual": "Gradual",
      "structural": "Structural",
      "design-cleaner": "Cleaner",
      "filter-design": "Filter Design",
      "script-console": "Script Console",
      "interactive": "Interactive",
      "bbm-simulator": "BBM",
      "mono-simulator": "Mono",
      "monitor-worksheet": "Worksheet",
      "process-sim": "Process Export",
      "zemax-coatings": "Zemax",
      "codev-coatings": "CODE V",
      "spectrum-exchange": "Spectra",
      "measured-ellipsometry": "\u03A8/\u0394",
      "history": "History",
      "variator": "Variator",
      "report-gen": "Report",
      "help-docs": "Help",
      "preferences": "Preferences",
      "welcome": "Welcome",
      "tutorials": "Tutorials",
      "about": "About",
      "check-updates": "Updates"
    },
    tooltips: {
      "new-design": "New Design (Ctrl+N)",
      "open-project": "Open a .tfs design file",
      "import-designs": "Import designs from TFCalc, Essential Macleod or OptiLayer files",
      "save": "Save Design (Ctrl+S)",
      "save-as": "Save the active design under a new name",
      "undo": "Undo (Ctrl+Z, F3)",
      "redo": "Redo (Ctrl+Y, Ctrl+F3)",
      "design-editor": "Design Editor",
      "material-editor": "Material Editor",
      "nk-characterization": "n,k Characterization: derive the n, k and thickness of a film from a measured R/T spectrum or a measured \u03A8/\u0394 pair",
      "specification": "Specification: design requirements (PASS/FAIL qualifiers)",
      "coating-library": "Coating Library: reusable coating stacks, yours and the built-in starting designs",
      "stack-formula": "Stack Formula: generate a layer stack from a symbolic formula",
      "edge-filter": "Edge Filter: an edge filter whose s and p edges meet at oblique incidence",
      "environments": "Environments: the other conditions this design is scored in, such as another substrate or another medium, one column each",
      "environment-previous": "Previous environment",
      "environment-next": "Next environment",
      "optical-eval": "Optical Evaluation",
      "wavelength-angle-map": "Wavelength vs Angle: T, R or A mapped over wavelength and angle of incidence",
      "color-eval": "Color Evaluation",
      "admittance": "Admittance Diagram",
      "efield": "Electric Field Profile",
      "ellipsometry": "Ellipsometry",
      "gd-gdd": "Group Delay / GDD",
      "pulse-analysis": "Pulse Analysis: an ultrashort pulse off or through the coating, against its Fourier-limited shape",
      "material-dispersion": "Bulk Material Dispersion",
      "ri-profiler": "Refractive Index Profile",
      "layer-thicknesses": "Layer Thicknesses: a bar per layer in nm, OT, QWOT or FWOT, in material colors",
      "sensitivity": "Layer Sensitivity",
      "error-analysis": "Monte Carlo: manufacturing-error yield (Monte Carlo simulation)",
      "integral-values": "Integral Values & Characteristics",
      "systematic-dev": "Systematic Deviations: global d-scale, \u0394n, \u0394k",
      "inhomogeneities": "Inhomogeneities & Interlayers: graded interfaces",
      "roughness": "Interface Roughness & Scattering",
      "stress": "Film Stress: per-film stress, substrate bow, cracking and delamination",
      "tolerance": "Tolerance & Sensitivity: error, sensitivity, inhomogeneities, systematic deviations, scattering",
      "plot-engine": "Plot Engine: custom XY plot builder",
      "merit-function": "Merit Function Editor",
      "refinement": "Refinement: Sequential QP / CG / DLS / DLS multi-start / DE / Simulated Annealing, or Try-all (F5)",
      "needle-group": "Needle synthesis: automatic loop or manual insertion",
      "needle": "Needle Automatic: automatic scan \u2192 insert \u2192 refine loop",
      "needle-manual": "Needle Manual: pick insertion position + material by hand",
      "gradual": "Gradual Evolution",
      "structural": "Structural Optimizer: random add / remove / split / merge layer mutations with simulated-annealing accept (escapes structural local minima)",
      "design-cleaner": "Design Cleaner",
      "filter-design": "Filter Design Wizard",
      "script-console": "Script Console: run a JavaScript or Python script with the TFStudio API on the open design",
      "interactive": "Interactive: let a Python program or an AI agent work on the open design. TFStudio listens until you click Terminate, and the rest of the app waits meanwhile.",
      "bbm-simulator": "Broadband Monitoring Simulator",
      "mono-simulator": "Monochromatic Monitoring Simulator",
      "monitor-worksheet": "Monitor Worksheet: can each layer be terminated on a witness chip, and on what",
      "process-sim": "Process Exporter: scrub through deposition and export .res files for in-chamber monitoring",
      "zemax-coatings": "Zemax Coatings: import / export Zemax OpticStudio COATING.DAT (materials + coatings)",
      "codev-coatings": "CODE V Coatings: import / export CODE V MUL coatings (.seq command file, .mul file)",
      "spectrum-exchange": "Measured Spectra: import measured R/T/A spectra (CSV / TXT / ASCII / JCAMP-DX) as overlays; export design or measured spectra to CSV / JCAMP-DX",
      "measured-ellipsometry": "Measured Ellipsometry: import a measured \u03A8/\u0394 pair from a spectroscopic ellipsometer; export measured or calculated \u03A8/\u0394 to CSV",
      "history": "Design History",
      "variator": "Variator: live sliders",
      "report-gen": "Report: a document built from blocks over one or several designs, saved as PDF or HTML",
      "help-docs": "Open documentation in browser (F1)",
      "preferences": "Preferences: theme, language and folders (Ctrl+,)",
      "welcome": "Welcome screen and the guided tour of the workspace",
      "tutorials": "Worked exercises, from a first AR coating to multipassband synthesis",
      "about": "Version, licence and credits",
      "check-updates": "Check GitHub for a newer release"
    }
  },
  settings: {
    title: "Preferences",
    quickAccessTools: "Buttons in the title bar",
    quickAccessHint: "The tools reached from the title bar, in the order they appear there. Kept in the preferences folder, so a reinstall does not take the list with it.",
    quickAccessAdd: "Add",
    quickAccessAddPrompt: "Pick a tool to add\u2026",
    quickAccessRemove: "Remove from the title bar",
    quickAccessMoveUp: "Move earlier",
    quickAccessMoveDown: "Move later",
    quickAccessReset: "Reset",
    quickAccessEmpty: "No buttons. The title bar shows none until you add some.",
    colorTheme: "Color Theme",
    themeBuiltIn: "Built-in",
    themeImported: "Imported",
    importVscodeTheme: "Import VS Code theme\u2026",
    removeTheme: "Remove",
    themeImportHint: "Import a Visual Studio Code colour theme (.json). Its palette is mapped onto the app, which approximates the theme rather than matching it exactly.",
    themeImportError: "Could not import theme",
    themeImportOk: (name) => `Imported theme \u201C${name}\u201D.`,
    ribbonStyle: "Ribbon Style",
    ribbonColorful: "Colorful (color-coded icons)",
    ribbonMinimalist: "Minimalist (monochrome)",
    ribbonStyleHint: "Colorful tints each ribbon icon and docking-tab icon by its group (File, Design, Analysis\u2026). Minimalist keeps them monochrome.",
    language: "Language",
    updateCheck: "Check for updates on startup",
    updateCheckHint: "Ask GitHub once at startup whether a newer release exists and show a notice if so. Nothing is downloaded or installed automatically.",
    updateCheckNow: "Check now",
    updateChecking: "Checking\u2026",
    liveBridge: "Start listening when TFStudio starts",
    liveBridgeHint: "TFStudio then listens for programs from the moment it starts, without Interactive on the Optimization tab, and asks before a program connects for the first time. A program you allow can read the designs in the project explorer and change the open one, and the rest of TFStudio waits until you click Terminate. Leave it off unless you need it.",
    liveBridgeOn: "Listening. TFStudio asks before a new program connects.",
    liveBridgeFailed: (reason) => `Could not start listening: ${reason}`,
    pythonPath: "Python for scripts",
    pythonPathHint: "The Python that runs Python scripts in the Script Console, 3.8 or newer: the path of its python.exe. Left empty, TFStudio uses the py launcher, then python3 or python on PATH.",
    pythonPathPlaceholder: "From PATH",
    pythonBrowseTip: "Choose the Python executable",
    synthesisEngine: "Synthesis refiner",
    synthEngineCG: "Conjugate Gradient",
    synthEngineDLS: "Damped Least Squares",
    synthEngineNewton: "Newton",
    synthEngineNewtonCG: "Newton-CG",
    synthEngineSQP: "Sequential QP",
    synthEngineTrustRegion: "Trust-region Newton",
    synthCandSearch: "Candidate search",
    synthCandSearchHint: "How many needle candidates to refine per synthesis step. Each step the scanner ranks all improving needle positions; we refine them in pool-sized batches until one improves the design. Fewer batches = much faster at high layer counts (insert the best few and move on); more = exhaustive but slow. Balanced is recommended.",
    synthCandFast: "Fast: 1 batch (best few)",
    synthCandBalanced: "Balanced: 2 batches (recommended)",
    synthCandThorough: "Thorough: all candidates (slow)",
    needleSens: "Needle sensitivity",
    needleSensOff: "Off: keep all improving needles",
    needleSensLight: "Light: drop weaker than 1% of best",
    needleSensMedium: "Medium: drop weaker than 5%",
    needleSensAggressive: "Aggressive: drop weaker than 15%",
    threads: "Threads",
    threadsHint: "How many CPU threads the run uses. Each generation refines as many candidates as there are threads, so the result depends on this number. The default comes from this computer's cores; a run repeats on another computer only with the same number. Takes effect on the next run.",
    threadsRecommended: "recommended",
    threadsAll: "all cores",
    synthSeedMode: "Thick-seed handling",
    synthSeedRefine: "Refine seed",
    synthSeedPreserveBulk: "Preserve bulk + gentle refine (default)",
    close: "Close",
    categories: {
      appearance: "Appearance",
      quickAccess: "Quick Access",
      language: "Language",
      performance: "Updates",
      analysis: "Analysis",
      folders: "Data folder",
      automation: "Automation"
    },
    analysis: {
      polarizations: { avg: "avg" },
      sides: { front: "Front", back: "Back" },
      hint: "Used the next time TFStudio starts. A window you have already changed something in this session keeps what you set there.",
      curveColors: "Curve colors",
      palette: "Palette",
      environmentPalette: "Environment palette",
      paletteHint: "Handed out in this order, one colour per curve, material or environment, cycling once the list runs out.",
      paletteSlot: (n) => `Color ${n}`,
      ranges: "Ranges",
      resetWindow: "Reset this window",
      resetAll: "Reset all analysis windows",
      modified: "Changed from the default",
      rangeFrom: (unit) => `From (${unit})`,
      rangeTo: (unit) => `To (${unit})`,
      rangeStep: (unit) => `Step (${unit})`,
      storedInNm: (from, to) => `Stored as ${from}\u2013${to} nm. The engine always computes in vacuum wavelength; the unit above changes how the range and step are entered and how plot axes are labelled. In cm\u207B\xB9, THz and eV the points are evenly spaced in that unit.`,
      saveUnavailable: "Settings cannot be saved right now. Restart TFStudio and try again.",
      saveFailed: (reason) => `Could not save the setting: ${reason}`,
      windows: {
        opticalEvaluation: "Optical Evaluation",
        wavelengthAngleMap: "Wavelength vs Angle",
        plotEngine: "Plot Engine",
        colorEvaluation: "Color",
        gdGddEvaluation: "GD / GDD",
        pulseAnalysis: "Pulse Analysis",
        materialDispersion: "Material Dispersion",
        ellipsometryEvaluation: "Ellipsometry",
        admittanceDiagram: "Admittance Diagram",
        eFieldEvaluation: "E-field",
        refractiveIndexProfiler: "Refractive Index Profile",
        layerThicknesses: "Layer Thicknesses",
        integralValues: "Integral Values",
        layerSensitivity: "Layer Sensitivity",
        monitorWorksheet: "Monitor Worksheet",
        errorAnalysis: "Monte Carlo",
        inhomogeneities: "Inhomogeneities",
        systematicDeviations: "Systematic Deviations",
        roughnessScattering: "Roughness Scattering",
        stressAnalysis: "Stress",
        report: "Report"
      },
      fields: {
        lambdaStart: "Wavelength from (nm)",
        lambdaEnd: "Wavelength to (nm)",
        lambdaStep: "Step (nm)",
        wavenumberStep: "Step (cm\u207B\xB9)",
        spectralUnit: "Spectral unit",
        yMin: "Y axis minimum",
        yMax: "Y axis maximum",
        yAuto: "Auto-scale Y axis",
        yScale: "Y axis units",
        avg: "Average",
        s: "s-polarization",
        p: "p-polarization",
        n: "n (refractive index)",
        k: "k (extinction)",
        psi: "\u03A8",
        delta: "\u0394",
        phase: "Phase",
        gd: "GD",
        gdd: "GDD",
        tod: "TOD",
        curve: "Curve",
        tis: "Specular loss",
        start: "Start point",
        end: "End point",
        target: "Target",
        whitePoint: "White point",
        coating: "Coating point",
        min: "Minimum marker",
        max: "Maximum marker",
        limits: "Limits",
        fallback: "Default bar color",
        signal: "Deposited signal",
        continuation: "Continuation past the cut",
        cut: "Cut marks",
        poor: "Layer out of budget",
        flp: "Fourier-limited pulse and input spectrum",
        input: "Chirped input and the GDD that undoes it",
        output: "Output pulse and spectrum"
      },
      windowControls: "Window controls",
      windowControlsHint: 'What this window opens with the next time TFStudio starts. The same values can be set in the window itself and written here with "Save as default" in its settings panel; "Restore defaults" there puts the window back to the shipped values straight away.',
      // Labels for the window controls listed under "Saved from the window".
      // A key not named here falls back to `fields`, then to the key itself.
      savedFields: {
        paper: "Paper",
        lang: "Document language",
        showCurves: "Curves shown",
        showTable: "Results table open",
        showEditor: "Editor panel open",
        showChart: "Chart panel open",
        showWhole: "Whole-part table open",
        showTargets: "Targets shown",
        showRef: "Reference line shown",
        showBaseline: "Baseline shown",
        showPsi: "\u03A8 shown",
        showDelta: "\u0394 shown",
        showEnvelope: "Min/max envelope shown",
        target: "Channel",
        channel: "Channel",
        char: "Channel",
        characteristic: "Channel",
        sweepChannel: "Swept channel",
        quantity: "Quantity",
        component: "Component",
        xUnit: "Depth axis",
        axisRefFromDesign: "Depth axis \u03BB\u2080 from the design",
        pol: "Polarization",
        polarization: "Polarization",
        theta: "Angle of incidence (\xB0)",
        thetaDeg: "Angle of incidence (\xB0)",
        aoi: "Angle of incidence (\xB0)",
        thetas: "Angles of incidence (\xB0)",
        side: "Side",
        view: "Plane",
        mode: "Mode",
        scale: "Scale",
        units: "Units",
        render: "Render",
        colorscale: "Colorscale",
        lamStart: "Wavelength from (nm)",
        lamEnd: "Wavelength to (nm)",
        start: "Wavelength from (nm)",
        end: "Wavelength to (nm)",
        step: "Wavelength step (nm)",
        angleStart: "Angle from (\xB0)",
        angleEnd: "Angle to (\xB0)",
        angleStep: "Angle step (\xB0)",
        angleMode: "Angles entered as",
        deltaConvention: "\u0394 convention",
        materialId: "Material",
        thicknessMm: "Thickness",
        thicknessUnit: "Thickness unit",
        relPct: "Relative perturbation \u0394d / d (%)",
        absDeltaNm: "Absolute perturbation \u0394d (nm)",
        includeLocked: "Include locked layers",
        observer: "Observer",
        illuminant: "Illuminant",
        exposure: "Exposure",
        showWavelengths: "Wavelengths on the locus shown",
        showWhite: "White point shown",
        showPlanckian: "Planckian locus shown",
        showSrgb: "sRGB primaries shown",
        params: "Evaluation parameters",
        selKey: "Selected integral",
        sweep: "Sweep",
        nTrials: "Trials",
        corridorSigma: "Corridor width (k\xB7\u03C3)",
        rmsAbsNm: "\u03C3 absolute thickness (nm)",
        rmsRelPct: "\u03C3 relative thickness (%)",
        rmsReN: "\u03C3 Re(n)",
        rmsImN: "\u03C3 Im(n)",
        distribution: "Distribution",
        perMaterial: "One index draw per material",
        keepOPT: "Keep n\xB7d constant",
        layersPerChip: "Layers per witness chip",
        witnessRatio: "Witness / part thickness ratio",
        signalErrorPct: "Monitor signal error (%)",
        absSignalErrorPct: "Monitor absolute noise (% of full scale)",
        maxTerminationErrPct: "Termination error allowed (% of layer)",
        layersInView: "Layers shown in the chart at once",
        centerWavelength: "Centre wavelength (nm)",
        duration: "Pulse duration (fs)",
        bandwidth: "Spectral FWHM (nm)",
        shape: "Pulse shape",
        domain: "Time or spectrum",
        timeAxis: "Time axis"
      }
    },
    folders: {
      title: "Data folder",
      hint: "Where TFStudio keeps your files. Choose a new location to move all data there.",
      projects: "Designs",
      materials: "Materials",
      meritFunctions: "Merit functions",
      qualifiers: "Qualifiers",
      integrals: "Integral presets",
      reportPresets: "Report presets",
      coatings: "Coatings",
      branding: "Branding",
      preferences: "Preferences",
      browse: "Browse\u2026",
      reset: "Reset",
      open: "Open",
      openFailed: "Could not open the folder",
      defaultLabel: "Default location",
      changeFailed: (reason) => `Could not use that folder: ${reason}`,
      unsavedSavedFirst: (confirm, count) => count === 1 ? `${confirm} The design with unsaved changes is saved first.` : `${confirm} The ${count} designs with unsaved changes are saved first.`,
      notSaved: (names) => `The data folder was not moved: ${names} could not be saved.`,
      rejected: (configured, reason) => `The configured folder ${configured} could not be used${reason ? ` (${reason})` : ""}, so the default is in effect.`,
      // Why a data folder cannot be used; any other reason shows the system's error code.
      reasons: {
        notFound: "not found",
        accessDenied: "access denied",
        readOnly: "read-only",
        notFolder: "not a folder"
      },
      subfolders: "Subfolders",
      notCreated: "not yet created",
      moving: "Moving data to the new location\u2026",
      confirmMove: (path) => `Move all your data to ${path}? This will relocate all files.`,
      confirmReset: (defaultRoot) => `Reset to the default location (${defaultRoot})?`,
      criticalError: (location) => `Critical: data is at ${location} but settings could not be saved.`,
      oldStillThere: "The previous data folder could not be removed. You can delete it manually later."
    }
  },
  titleBar: {
    refreshAll: "Refresh all: read the project and material folders again and recompute every open window"
  },
  update: {
    availableTitle: "A new version is available",
    versions: (current, latest) => `You have ${current}. The latest release is ${latest}.`,
    openReleases: "View release",
    later: "Later",
    ignoreVersion: "Ignore this version",
    close: "Close",
    failedTitle: "Could not check for updates",
    failedReason: (reason) => `${reason} An update may still be available.`,
    retry: "Try again",
    upToDateTitle: "TFStudio is up to date",
    upToDateBody: (current) => `You are running the latest release (${current}).`,
    reasons: {
      offline: "No connection to GitHub.",
      timeout: "The request timed out.",
      "rate-limited": "GitHub is rate-limiting requests from this network.",
      "http-error": "GitHub returned an unexpected response.",
      "bad-response": "The release information could not be read."
    },
    badge: {
      checking: "Checking for updates\u2026",
      failed: "The last update check did not complete. Click to try again."
    },
    badgeAvailable: (latest) => `Version ${latest} is available`
  },
  dialogs: {
    persistenceFailed: "The project change could not be saved. Please try again.",
    openDesignFailed: (msg) => `The design could not be opened: ${msg}`,
    savedElsewhere: (names) => `${names}: the file was saved after your unsaved edits here, so the file is loaded. Ctrl+Z brings back the unsaved version.`,
    unreadDesignFiles: (files) => `These design files could not be read and are not shown: ${files}. Nothing will be written over them.`,
    dataFolderNotFound: (folder, active) => `Data folder ${folder} was not found. Using ${active} for now. Put the folder back and restart TFStudio to use it again.`,
    dataFolderUnusable: (folder, reason, active) => `Data folder ${folder} cannot be used: ${reason}. Using ${active} for now.`,
    dataFolderCreatedEmpty: (folder) => `${folder} was not found and was created empty. If you renamed or moved it, put it back and restart TFStudio.`,
    defaultFolderUnusable: (folder, reason) => `Data folder ${folder} cannot be used: ${reason}.`,
    documentsMoved: (documents, folder) => `Documents now points to ${documents}. TFStudio keeps using its data folder ${folder}.`,
    changedOnDisk: {
      title: "File changed on disk",
      message: (name) => `"${name}" was saved by another program, or another copy of TFStudio, since it was opened here. Overwrite that file with this version? To keep both, cancel and use Save As.`,
      overwrite: "Overwrite"
    },
    sessionFull: "The space for unsaved edits is full, so new edits will not be there after a restart. Save your designs (Ctrl+S) to keep them.",
    kernelNotRead: (error) => `The WebAssembly transfer-matrix kernel could not be read, so TFStudio cannot calculate anything: ${error}`,
    kernelNotStarted: "The WebAssembly transfer-matrix kernel was read but could not start, so TFStudio cannot calculate anything.",
    agentChanged: (name) => `A connected program changed \u201C${name}\u201D. Ctrl+Z undoes the change.`,
    agentAdded: (name) => `A connected program added \u201C${name}\u201D.`,
    agentDeleted: (name) => `A connected program deleted \u201C${name}\u201D. Its file is in the Recycle Bin.`,
    contextMenu: {
      renameFolder: "Rename Folder"
    },
    folder: {
      folderNameEmpty: "Folder name cannot be empty",
      folderExists: "A folder with this name already exists",
      newFolderTitle: "New Project Folder",
      newSubfolderTitle: (parent) => `New Folder in "${parent}"`,
      newFolderName: "New Project",
      pathTooLong: "That folder path is too long for this system. Use shorter names or fewer levels.",
      nameNotAllowed: "Windows cannot use a folder name that ends in a dot or a space, or a device name such as CON, NUL or COM1."
    },
    input: {
      ok: "OK",
      cancel: "Cancel"
    },
    saveAs: {
      title: "Save Design As",
      empty: "Name cannot be empty",
      exists: "A design with this name already exists",
      unusable: "Windows cannot use this name for a file. Choose another.",
      saveFailed: "The design could not be saved. Rename it and try again."
    },
    about: {
      version: "Version",
      build: "Build",
      author: "Author",
      website: "Website",
      contact: "Contact",
      close: "Close",
      copyright: "\xA9 2026 Andrey Achapovsky",
      license: "Released under the MIT License.",
      gamesFound: "Games found. They are in the menu behind the application icon.",
      trademarks: "OptiLayer is a trademark of OptiLayer GmbH. Zemax and OpticStudio are trademarks of ANSYS, Inc. or its subsidiaries. TFStudio is not affiliated with, endorsed by, or sponsored by these companies, and reads and writes their file formats for interoperability only. All other trademarks are the property of their respective owners."
    },
    deleteProject: {
      title: "Delete Project",
      message: (name) => `Delete project "${name}" and all its designs?`,
      messageWithFolders: (name) => `Delete project "${name}", its subfolders and all their designs?`,
      confirm: "Delete"
    },
    deleteDesign: {
      title: "Delete Design",
      message: (name) => `Delete "${name}"?`,
      confirm: "Delete"
    },
    deleteDesigns: {
      title: "Delete Designs",
      message: (n) => `Delete ${n} selected designs?`,
      confirm: "Delete"
    },
    // Asked when the Recycle Bin refuses a delete (a network drive, a USB stick,
    // a drive with the bin turned off); nothing has been deleted yet.
    noBin: {
      one: (name) => `"${name}" cannot go to the Recycle Bin. Delete it for good?`,
      several: (n) => `${n} items cannot go to the Recycle Bin. Delete them for good?`
    }
  },
  // First-run welcome screen
  welcome: {
    title: "Welcome to TFStudio",
    subtitle: "Professional optical thin-film design. Let\u2019s get you started.",
    newTitle: "New design",
    newDesc: "Start from a bare substrate and build your stack layer by layer.",
    tutorialsTitle: "Tutorials",
    tutorialsDesc: "Hands-on worked examples, from your first AR coating to multipassband synthesis.",
    tourTitle: "Guided tour",
    tourDesc: "A quick walkthrough of the workspace, ribbon and key tools.",
    docsTitle: "Documentation",
    docsDesc: "Open the full help, operand reference and worked examples.",
    samplesHeading: "Or start from a sample",
    samples: {
      singleAR: {
        name: "Single-layer AR (MgF\u2082 on BK7)",
        desc: "Classic quarter-wave MgF\u2082 antireflection layer on BK7."
      },
      qwStack: {
        name: "QW high reflector (TiO\u2082/SiO\u2082)",
        desc: "Eleven-layer quarter-wave dielectric mirror centred at 550 nm."
      }
    },
    close: "Close"
  },
  // Guided tour
  tour: {
    skip: "Skip",
    back: "Back",
    next: "Next",
    done: "Done",
    steps: {
      explorer: {
        title: "Project explorer",
        body: "Your designs live here. Create, rename, duplicate and organise them into project folders. Click a design to make it active."
      },
      design: {
        title: "Design tools",
        body: "Build and edit the layer stack, pick materials, set the specification, or generate a stack from a formula."
      },
      analysis: {
        title: "Analysis tools",
        body: "Evaluate spectra (R/T/A), colour, admittance, the electric field, group delay and more for the active design."
      },
      optimization: {
        title: "Optimization & synthesis",
        body: "Define a merit function, then refine the design or synthesise one from scratch with needle and gradual-evolution methods."
      },
      workspace: {
        title: "Workspace",
        body: "Tool windows open here. Drag tabs to split, dock and rearrange panels, then save the layout from the TFStudio menu."
      },
      help: {
        title: "Help",
        body: "Open the documentation (F1 anytime), replay a tutorial, or start this tour again from this menu."
      }
    }
  },
  // Interactive tutorials / worked exercises
  tutorials: {
    title: "Tutorials & Exercises",
    // The Explorer folder the lessons put their designs in.
    folderName: "Tutorials",
    subtitle: "Hands-on, step-by-step worked examples. Each one drives the real tools, so follow along in the app.",
    close: "Close",
    stepsCount: (n) => `${n} steps`,
    minutes: (n) => `~${n} min`,
    levels: {
      beginner: "Beginner",
      intermediate: "Intermediate",
      advanced: "Advanced"
    },
    player: {
      stepOf: (cur, total) => `Step ${cur} of ${total}`,
      tip: "Try",
      exit: "Exit",
      back: "Back",
      next: "Next",
      finish: "Finish",
      nextLesson: "Next lesson",
      upNext: (title) => `Next: ${title}`,
      gateRun: "Run the optimizer in the highlighted window to continue.",
      gateLayers: (min, cur) => `Keep running the optimizer to carve more layers (currently ${cur}).`
    },
    lessons: {
      firstDesign: {
        title: "Your first design",
        summary: "Create a design, add a layer, and see its spectrum.",
        designName: "My first design",
        steps: [
          { title: "Welcome", body: "This short lesson walks the core loop of TFStudio: build a layer stack, then evaluate its optical performance. Press Next to begin." },
          { title: "A fresh design", body: "We created a new design and opened the working layout: the Design Editor on the left, Optical Evaluation on the right. The design starts as a bare BK7 substrate in air.", tip: "Designs live in the Explorer on the left. Click any one to make it active." },
          { title: "The Design Editor (left)", body: "On the LEFT is the Design Editor, where you build the layer stack: add layers, choose materials and set thicknesses." },
          { title: "Add a layer", body: "In the Design Editor (left), click \u201C+ Layer\u201D. Set its material to TiO\u2082 and its thickness to 55 nm. The spectrum on the right follows every edit.", tip: "Thickness is the physical layer thickness in nanometres." },
          { title: "See the spectrum (right)", body: "On the RIGHT, Optical Evaluation plots transmittance T (blue) and reflectance R (red). Bare glass reflects about 4 %. Your TiO\u2082 layer raises R to about 38 % near 550 nm: its index is far above the glass, so the two reflections it makes add up.", tip: "Hover the plot to read T and R at any wavelength." },
          { title: "That\u2019s the loop", body: "Edit the stack (left) \u2192 watch the spectrum (right) \u2192 repeat. Every analysis tool works the same way on the active design. The next lesson uses a layer with an index below the glass to lower reflection instead." }
        ]
      },
      singleAR: {
        title: "Single-layer AR coating",
        summary: "Load a quarter-wave AR and understand why it works.",
        designName: "Single-layer AR (MgF\u2082)",
        steps: [
          { title: "Antireflection basics", body: "A single layer with an index below the glass lowers reflection around one wavelength. We\u2019ll load a ready example and see how." },
          { title: "Loaded: MgF\u2082 on BK7", body: "A single MgF\u2082 layer on a BK7 substrate, shown in the Design Editor on the left. Its thickness, 99.75 nm, is a quarter-wave optical thickness (QWOT) at 550 nm." },
          { title: "Why a quarter wave?", body: "At QWOT, d = \u03BB\u2080 / (4\xB7n). The reflections from the front and back of the layer are half a wavelength apart and interfere destructively, so they cancel.", tip: "They cancel fully only when n = \u221A(n of the glass) \u2248 1.23. No durable material is that low; MgF\u2082 (n \u2248 1.38) is the closest." },
          { title: "Zoom in on R (right)", body: "Reflectance stays between 1 % and 4 % here, a thin line at the bottom of a 0 to 100 % plot. In Optical Evaluation (right), open Settings and set Y to 0 \u2013 5." },
          { title: "See the minimum (right)", body: "Now R has a clear minimum near 550 nm, about 1.25 %, against 4.2 % for bare BK7. Away from 550 nm the layer is no longer a quarter wave, and R climbs back toward the bare-glass value." },
          { title: "Experiment", body: "In the Design Editor (left), set the thickness to 120 nm: the minimum moves to about 660 nm. Then try 299 nm, three quarter waves: the minimum is back at 550 nm, but narrower.", tip: "Hover the plot to read R at any wavelength." },
          { title: "Done", body: "You\u2019ve seen the simplest interference coating. One layer cannot reach zero; the next lessons stack several. Set Y back to 0 \u2013 100 in Settings before you go on." }
        ]
      },
      bothSides: {
        title: "Both sides of a part",
        summary: "See what the back surface does to a coated window, then coat both faces.",
        designName: "AR window (MgF\u2082 front)",
        steps: [
          { title: "A design is a whole part", body: "In TFStudio a design is the whole part: the front coating, the substrate and the back coating. The lessons so far looked at the front alone, but light that gets through it still meets the back of the glass." },
          { title: "Loaded: AR on the front", body: "Loaded (Design Editor, left): the MgF\u2082 quarter wave from the single-layer lesson, on the front of a 1 mm BK7 window, with nothing on the back. \u201CIgnore other side\u201D is ticked, so Optical Evaluation (right) shows the front surface alone: R about 1.25 % at 550 nm." },
          { title: "Include the back (left)", body: "In the Design Editor (left), untick \u201CIgnore other side\u201D. The Eval badge at the bottom of Optical Evaluation changes from FRONT to TOTAL: the plot now shows the whole window." },
          { title: "The bare back reflects (right)", body: "R at 550 nm rises to about 5.4 %: 1.25 % from the coated front plus about 4 % from the bare back. T falls to about 94.6 %.", tip: "Set Y to 0 \u2013 10 in Settings to see R clearly." },
          { title: "Coat the back too (left)", body: "In the Design Editor (left), click \u201CCopy to back\u201D. The back gets the same MgF\u2082 layer: R falls to about 2.5 % and T rises to about 97.5 %. The Back coating tab shows it." },
          { title: "Done", body: "Keep \u201CIgnore other side\u201D ticked while you design one coating; untick it to see what the whole part does. With Surface set to Both, the optimizers move both coatings against the whole part. If you changed Y, set it back to 0 \u2013 100 in Settings before you go on." }
        ]
      },
      vCoat: {
        title: "Two-layer V-coat",
        summary: "Two layers bring reflectance to zero at one wavelength, where one layer cannot.",
        designName: "V-coat 550 nm (SiO\u2082 / ZrO\u2082)",
        steps: [
          { title: "Two thicknesses", body: "One MgF\u2082 layer stops at about 1.25 %, because no durable material has the ideal index. Two layers give two thicknesses to set, which is enough to bring R to zero at one wavelength." },
          { title: "Loaded: two quarter waves", body: "Loaded (Design Editor, left): two quarter-wave layers at 550 nm on BK7, SiO\u2082 on the air side and ZrO\u2082 on the glass. R at 550 nm is about 3.2 %, worse than one MgF\u2082 layer." },
          { title: "Why quarter waves fail", body: "Two quarter waves fix both phases and leave nothing free. They cancel only when n(ZrO\u2082) / n(SiO\u2082) = \u221An(BK7), and here that is 1.48 against 1.23. Moving both thicknesses away from a quarter wave makes the real and the imaginary part of the reflected amplitude zero together." },
          { title: "Set the thicknesses (left)", body: "In the Design Editor (left), set layer 1 (ZrO\u2082, on the glass) to 21.33 nm and layer 2 (SiO\u2082) to 121.97 nm. These are the thicknesses that give zero reflectance at 550 nm with these two materials.", tip: "Double-click a thickness to edit it." },
          { title: "See the V (right)", body: "R now falls to zero at 550 nm and climbs on both sides: the V that gives the coating its name. Set Y to 0 \u2013 5 in Settings to see its shape." },
          { title: "Done", body: "Two layers give zero at one wavelength, not across a band. For a band, the Refinement lesson lets the optimizer set four thicknesses at once. Set Y back to 0 \u2013 100 in Settings before you go on.", tip: "66.40 nm of SiO\u2082 over 106.29 nm of ZrO\u2082 also gives zero at 550 nm. Try it and compare the width of the V." }
        ]
      },
      mirror: {
        title: "Quarter-wave mirror",
        summary: "Build a TiO\u2082 / SiO\u2082 mirror with Stack Formula and see what the pair count and \u03BB\u2080 do.",
        designName: "Quarter-wave mirror 550 nm",
        steps: [
          { title: "High, low, high, low", body: "A dielectric mirror alternates high-index (H) and low-index (L) layers, each a quarter wave thick at \u03BB\u2080. At \u03BB\u2080 the reflections from all the interfaces come back in phase and add up." },
          { title: "Loaded: bare BK7", body: "Loaded (Design Editor, left): a bare BK7 substrate with reference \u03BB\u2080 550 nm. Stack Formula will fill it." },
          { title: "Build it with Stack Formula", body: "On the Setup tab, click Formula. It opens with (H L)^4 H, H = TiO\u2082 and L = SiO\u2082, each H or L one quarter wave. Change the formula to (H L)^8 and press Replace: 16 layers, read from the substrate outward.", wait: "Press Replace in Stack Formula to continue." },
          { title: "The high-reflectance band (right)", body: "R reaches 99.9 % at 550 nm and stays above 99 % from about 485 to 628 nm. Outside the band the reflections stop adding in phase and R falls into fringes." },
          { title: "Fewer pairs", body: "Open Formula again, change the formula to (H L)^4 and press Replace. With 8 layers the peak falls to about 93 % and the band edges slope.", tip: "The width of the band is set by the index contrast of H and L, not by the number of pairs.", wait: "Press Replace in Stack Formula to continue." },
          { title: "Move the band (left)", body: "In the Design Editor (left), set Reference \u03BB\u2080 to 700 nm. Every layer stays a quarter wave at the new \u03BB\u2080, so the physical thicknesses grow and the band moves to 700 nm." },
          { title: "Done", body: "More pairs raise the peak, the H / L contrast sets the width, and \u03BB\u2080 sets where the band sits. That is the basic dielectric mirror." }
        ]
      },
      refine: {
        title: "Refine a coating with the optimizer",
        summary: "Set a target, then let Refinement tune the layer thicknesses.",
        designName: "Four-layer AR (refine)",
        steps: [
          { title: "What refinement does", body: "Refinement nudges the thicknesses of EXISTING layers to better meet a target. It does not add or remove layers; that is synthesis, in a later lesson." },
          { title: "A rough starter", body: "Loaded (Design Editor, left): four layers on BK7, MgF\u2082 on the air side, then HfO\u2082, SiO\u2082 and HfO\u2082. It is a reasonable start, but it still reflects too much at the blue end of 450\u2013650 nm." },
          { title: "The merit function", body: "The Merit Function Editor opened on the left (Optimization tab). RGT asks for R = 0 and TGT for T = 1 across 450\u2013650 nm. MNT and MXT keep every layer between 30 and 250 nm, so the result can be deposited. The merit function sums all of this into one number; lower is better.", tip: "You can add more operands for other goals." },
          { title: "Run Refinement", body: "Refinement opened on the left (Optimization tab). Keep the default method, Sequential QP, and press Run. It holds the 30 and 250 nm limits exactly and finishes here in under a second.", tip: "Differential Evolution ends on the same design here, several times slower. It pays off on a poor start, where the local methods stop early. A single Ctrl+Z undoes the whole run." },
          { title: "Compare (right)", body: "Look at Optical Evaluation on the RIGHT: reflectance is now close to zero across the shaded 450\u2013650 nm band.", tip: "Set Y to 0 \u2013 5 in Settings to see how flat it is." },
          { title: "Done", body: "Refinement moved four thicknesses. It did not change the materials, their order or the layer count. To let the program choose those, you need synthesis, which is next. If you changed Y, set it back to 0 \u2013 100 in Settings before you go on." }
        ]
      },
      anglePolarization: {
        title: "Angle and polarization",
        summary: "Tilt a normal-incidence AR and watch its band move, rise and split into s and p.",
        designName: "Four-layer AR at angles",
        steps: [
          { title: "Coatings get tilted", body: "A coating designed at normal incidence is rarely used there. Lenses send converging beams through it, beamsplitters sit at 45\xB0, and windows are tilted to keep reflections out of the source." },
          { title: "Loaded: the refined AR", body: "Loaded (Design Editor, left): the four-layer AR from the Refinement lesson, as refined. At 0\xB0 its R stays below 0.31 % across 450\u2013650 nm." },
          { title: "Add angles (right)", body: "In Optical Evaluation (right), open Settings and press + on the AOI row to add 30\xB0, 45\xB0 and 60\xB0, one at a time. Set Y to 0 \u2013 10 to see the curves.", tip: "Click an angle to change it, or its \xD7 to remove it." },
          { title: "The band moves and rises (right)", body: "As the angle grows, the curve slides to shorter wavelengths and lifts. Inside a tilted layer light travels at an angle, its phase thickness shrinks by cos \u03B8, and the layer acts thinner. The worst R in the band is about 0.8 % at 30\xB0, 2.3 % at 45\xB0 and 6.8 % at 60\xB0." },
          { title: "s against p (right)", body: "Next to R, turn off avg and turn on s and p. Away from 0\xB0 the two polarizations see different admittances: s reflects more and degrades faster. At 60\xB0, s reaches about 10.5 % at 650 nm and p about 3.2 %." },
          { title: "Done", body: "A few degrees cost little; 45\xB0 and more do not. Design at the angle the part is used: put that angle, and the polarization if the light is polarized, in the merit function. Before you go on, remove the three angles and set Y back to 0 \u2013 100 in Settings, and next to R turn avg back on and s and p off.", tip: "Bare BK7 reflects only about 0.15 % of p light at 60\xB0, close to its Brewster angle; there this AR coating is worse than no coating." }
        ]
      },
      admittance: {
        title: "Reading the admittance diagram",
        summary: "See how a layer moves the admittance, and why its end point is the reflectance.",
        designName: "Admittance: MgF\u2082 quarter wave",
        steps: [
          { title: "How, not what", body: "A reflectance curve says what a coating does. The admittance diagram shows how it gets there: the admittance of the stack, layer by layer from the substrate out, at one wavelength." },
          { title: "Loaded: one MgF\u2082 layer", body: "Loaded (Design Editor, left): the MgF\u2082 quarter wave at 550 nm on BK7 from the single-layer lesson." },
          { title: "The three markers", body: "The Admittance Diagram opened on the left (Analysis tab), at 550 nm. The yellow \u03B7_s is the substrate, 1.519. The red \u03B7\u2080 is air, 1. The green diamond Y\u2080 is where the coating ends. The path starts at \u03B7_s and each layer adds one arc." },
          { title: "A quarter wave is half a circle", body: "A dielectric layer draws a circle, clockwise. A quarter wave is exactly half of it: the MgF\u2082 arc leaves the real axis at 1.519 and returns at n\xB2 / \u03B7_s = 1.251. How far Y\u2080 sits from \u03B7\u2080 is the reflectance, here 1.25 %.", tip: "The two real-axis crossings of a layer circle multiply to n\xB2 of that layer: 1.519 \xD7 1.251 = 1.900 = 1.3785\xB2." },
          { title: "Make it a half wave", body: "In the Design Editor (left), set the MgF\u2082 thickness to 199.49 nm, two quarter waves. Then press Next to go back to the diagram." },
          { title: "A full circle", body: "The arc is now a full circle that ends back on \u03B7_s, and R returns to 4.24 %, the value of bare glass. A half-wave layer is absent at its own wavelength." },
          { title: "Done", body: "An antireflection coating has to bring Y\u2080 onto \u03B7\u2080. One MgF\u2082 layer stops at 1.251; in the V-coat the outer SiO\u2082 circle passes through \u03B7\u2080 itself. Open this window on the V-coat lesson's design to see it." }
        ]
      },
      color: {
        title: "Colour of coated glass",
        summary: "Turn a reflectance spectrum into the colour the eye sees, and see why a good AR looks violet.",
        designName: "Four-layer AR colour",
        steps: [
          { title: "The spectrum is the colour", body: "A coated lens held up to a window shows a faint purple, blue or green. That is not another coating: it is the reflectance spectrum, weighted by the eye." },
          { title: "Loaded: the refined AR", body: "Loaded (Design Editor, left): the refined four-layer AR. Its reflectance stays below 0.31 % across 450\u2013650 nm but climbs to about 6.4 % at 400 nm." },
          { title: "Color Evaluation (left)", body: "Color Evaluation opened on the left (Analysis tab): daylight D65 and the 2\xB0 observer, reflection from the coated front. Y, the brightness the eye sees, is about 0.08 %. The dominant wavelength is about 437 nm at a purity of about 74 %: a vivid violet.", tip: "The eye barely sees deep blue, so the 6.4 % at 400 nm adds almost nothing to Y but sets the hue." },
          { title: "Too dark to see", body: "The swatch shows the violet because Exposure is at Fit hue, which brightens the colour until its hue shows. Open Settings and set Exposure to As is: the swatch goes black, as the reflection looks in a dark room. The violet appears when the lens reflects a bright window or lamp." },
          { title: "Done", body: "A strong AR gives a dim but saturated reflection. Bare glass is the opposite: Y about 4.2 % and almost no purity, a neutral grey. Change the illuminant or the observer and the numbers move with them.", tip: "Set Exposure back to Fit hue to see hues again." }
        ]
      },
      drawTarget: {
        title: "Draw a target and refine",
        summary: "Draw a 50 % beamsplitter target straight on the plot, then refine the stack onto it.",
        designName: "Beamsplitter 50 % (drawn target)",
        steps: [
          { title: "Draw the spec", body: "A target does not have to be typed into a table. You can draw it on the spectrum, where you read the result, and the line becomes merit-function rows." },
          { title: "Loaded: eight quarter waves", body: "Loaded (Design Editor, left): eight quarter-wave layers at 450 nm on BK7, SiO\u2082 on the air side and TiO\u2082 in turn. It is a start, not a beamsplitter: T swings far from 50 % across the visible." },
          { title: "Draw T = 50 % (right)", body: "In Optical Evaluation (right), click Edit, choose Cont and T, then drag a line across the plot from 450 to 650 nm at 50 %. Click Edit again to finish. The line is now a TGT row: T = 50 % at every wavelength of the band.", tip: "Avg draws a band-average target instead of a line. Drag a drawn target to move it." },
          { title: "Refine onto it", body: "Refinement opened on the left (Optimization tab). Keep Sequential QP and press Run." },
          { title: "On the line (right)", body: "Look at Optical Evaluation on the RIGHT: T now lies on the 50 % line across 450\u2013650 nm, and R mirrors it. Eight thicknesses were enough for this band." },
          { title: "Done", body: "Draw a target where you read the spectrum, then refine. The drawn rows sit in the Merit Function Editor like typed ones, so you can edit their weights and bands there." }
        ]
      },
      thicknessErrors: {
        title: "Thickness errors",
        summary: "Repeat the spectrum with random thickness errors and see how far a real run can land from the design.",
        designName: "Narrowband filter with errors",
        steps: [
          { title: "No coater is exact", body: "Every layer comes out a little thicker or thinner than designed. The Monte Carlo window repeats the spectrum many times with random thickness errors, so you see the spread a real run will have before you make it." },
          { title: "Loaded: a narrowband filter", body: "Loaded (Design Editor, left): nine layers, two TiO2/SiO2 quarter-wave mirrors around a half-wave TiO2 spacer. The spacer works as a cavity: Optical Evaluation (right) shows a wide reflection band with one narrow T peak at 550 nm in its middle." },
          { title: "Run it (left)", body: "Monte Carlo opened on the left (Analysis tab). Press T, then Run. The defaults give every layer a random error with \u03C3 rel = 1 % of its thickness, Gaussian, over 200 trials." },
          { title: "Read the corridor (left)", body: "The shaded corridor is the mean \xB1 1\u03C3 of T across the trials. It is widest on the steep sides of the peak: each error moves the peak a few nanometres left or right, and on a steep side that is a large change in T. The mean T at 550 nm falls from 96 % to about 88 %.", tip: "Turn on min/max to see the extreme trials." },
          { title: "Twice the error", body: "Set \u03C3 rel to 2 % and press Run again. The peak wanders twice as far, and the mean T at 550 nm drops to about 75 %." },
          { title: "Done", body: "The narrower the peak, the less error it tolerates. Run the same check on the AR from the earlier lessons and its corridor stays a hairline. When a design cannot take your process errors, Sensitivity (Analysis tab) shows which layers matter most." }
        ]
      },
      processExport: {
        title: "Watch the coating grow",
        summary: "Play a run back layer by layer, see what the monitor will see, and write the target spectrum of every layer for the coater.",
        designName: "Narrowband filter, layer by layer",
        steps: [
          { title: "Layer by layer", body: "In the chamber a coating grows one layer at a time, and the optical monitor sees the spectrum change as it grows. The Process Exporter plays that back and writes the spectrum at the end of every layer for the coater's monitoring software." },
          { title: "Loaded: a narrowband filter", body: "Loaded (Design Editor, left): the nine-layer narrowband filter from the thickness-errors lesson. Its T peak at 550 nm is there only once the last layer is down." },
          { title: "Play it (left)", body: "The Process Exporter opened on the left (Production tab). Speed is set to 10\xD7, its fastest, so the nine layers play in about 70 s at the default 1 nm/s; 1\xD7 is real time. Press Play and watch the bold curve.", tip: "The \u26A0 badge says the range runs past TiO2's measured data, which end at 827 nm; its Set range button keeps the plot on the data. The rates in the sidebar set how long each material takes, to match your coater." },
          { title: "What the curves do", body: "The dotted curve is the bare glass, read through the whole part: 91.8 % at 550 nm. At 550 nm every quarter-wave layer swings T: 60.7 % after layer 1, 86.1 % after layer 2, 27.3 % after layer 3. The half-wave spacer, layer 5, leaves it unchanged. The second mirror then retraces the same values upward, to 91.5 % after layer 9: at 550 nm it undoes the first mirror, so the stack is as if absent there, while on either side the two mirrors reflect.", tip: "Show all layers draws the finished curve of every layer at once." },
          { title: "Hold a layer", body: "Click a layer in Deposition sequence: the timeline holds at the end of that layer, and the chart shows what the monitor reads then. The up and down arrow keys walk the stack; click the layer again to let it go." },
          { title: "The files for the coater", body: "Save .res Files\u2026 writes one file per layer into a folder you pick, 01.res to 09.res, each with the spectrum at the end of that layer. Monitoring software compares the live measurement against them. Settings sets the export step to your spectrophotometer's grid and offers CSV or text instead." },
          { title: "Done", body: "The Process Exporter shows the run as designed, with no errors. To see a run with thickness and monitoring errors, the BBM and Mono simulators (Production tab) deposit it with noise." }
        ]
      },
      monitoring: {
        title: "Can it be monitored?",
        summary: "Check before a run whether an optical monitor can stop every layer, and pick the wavelength and witness chips that let it.",
        designName: "Narrowband filter to monitor",
        steps: [
          { title: "Before the run", body: "An optical monitor shines light through a witness chip in the chamber and stops each layer when the signal reaches a set level. Where the signal hardly moves, a small reading error becomes a large thickness error. The Monitor Worksheet works this out for every layer before you coat anything." },
          { title: "Loaded: a narrowband filter", body: "Loaded (Design Editor, left): the nine-layer narrowband filter from the thickness-errors lesson, quarter waves around a half-wave spacer, all at 550 nm." },
          { title: "Monitored at 550 nm (left)", body: "Monitor Worksheet opened on the left (Production tab): three layers per chip, all at 550 nm. At its own quarter-wave wavelength every layer ends exactly on a turning point, Cutoff ratio 0, where the signal is flat. With the default 0.3 % signal error \u0394d comes out at 3 to 6 nm, more than the 1 % of the layer allowed, so every \u03BB cell is red. The two SiO2 layers on chip 2 reach 32 nm: one sits on the bare chip, the other on the half-wave spacer, which at 550 nm is as if absent.", tip: "The chart under the table marks each cut with its layer number." },
          { title: "Press Auto \u03BB", body: "Auto \u03BB picks the wavelength for each chip at which its worst layer stops most precisely: 426 nm on chips 1 and 3, 385 nm on chip 2. There the layers are no longer quarter waves, most cuts fall on a slope, and \u0394d drops below 1 nm. One cell stays red: layer 4, SiO2 straight onto the bare chip. SiO2 on a glass of nearly the same index barely moves the signal." },
          { title: "One chip for the run", body: "Set Layers per chip to 9 and press Auto \u03BB again. Every SiO2 layer now lands on TiO2, all nine stop within 1 nm at 426 nm, and no cell is red." },
          { title: "Done", body: "Whether a layer can be monitored depends on where its cut falls on the signal, which the wavelength sets, and on what it is deposited onto, which the chip plan sets. To watch a whole run with errors, Mono Simulator (Production tab) deposits the design layer by layer." }
        ]
      },
      zemax: {
        title: "Your coating in Zemax",
        summary: "Write the design as a Zemax coating file and put it on a lens surface in OpticStudio.",
        designName: "Four-layer AR for Zemax",
        steps: [
          { title: "Coatings by name", body: "OpticStudio puts a coating on a lens surface by name. The names come from a coating file: MATE records hold n and k of each material against wavelength, and COAT records hold the layers. The Zemax Coatings window writes that file from your design." },
          { title: "Loaded: the refined AR", body: "Loaded (Design Editor, left): the refined four-layer AR from the Refinement lesson." },
          { title: "Generate it (left)", body: "Zemax Coatings opened on the left (Production tab). Open its Export tab, type AR4 in Coating name, and press Generate preview." },
          { title: "Read the preview (left)", body: "One MATE record for each material the design uses, air and glass among them, with n and k from 400 to 800 nm every 25 nm. Then COAT AR4 lists the four layers in \xB5m, air side first. The COAT record holds only the films: in OpticStudio the substrate is the lens glass in the Material column.", tip: "Set the sampling grid to cover your lens wavelengths: outside the table OpticStudio holds n and k at the end values. It takes at most 120 points per material." },
          { title: "Save it under a new name", body: "Press Save COATING.DAT\u2026 and save it into OpticStudio's Coatings folder as AR4.DAT. Leave the COATING.DAT that came with OpticStudio as it is: the coatings of its stock lenses live there." },
          { title: "Done: in OpticStudio", body: "Choose AR4.DAT in System Explorer \u25B8 Files \u25B8 Coating File, then type AR4 in the Coating column at the right of the Lens Data Editor. After you change the design here, save the file again and press Reload under System Explorer \u25B8 Files." }
        ]
      },
      synthesize: {
        title: "Synthesize a design from scratch",
        summary: "Grow a broadband AR from a bare substrate with Gradual Evolution.",
        designName: "Broadband AR (synthesis)",
        steps: [
          { title: "From nothing", body: "Synthesis builds a design for you, inserting new layers where they help most. We\u2019ll grow a broadband AR starting from bare glass." },
          { title: "Bare substrate + target", body: "Loaded (Design Editor, left): a bare BK7 substrate with a broadband antireflection target (R\u21920, 400\u2013700 nm). No layers yet." },
          { title: "Confirm the target", body: "The Merit Function Editor opened on the left (Optimization tab). RAV asks for low average reflectance across 400\u2013700 nm. MNT keeps every layer at least 15 nm thick, so the result can be deposited." },
          { title: "Run Gradual Evolution", body: "Gradual Evolution opened on the left (Optimization tab). We set its material pool to TiO\u2082 and SiO\u2082 from the Built-in catalog, and Min thickness follows the MNT row. Press Run. It alternates needle insertions with refinement, growing the stack while the merit function falls.", tip: "Gradual Evolution supplies thickness incrementally, which is ideal when you start from (almost) nothing." },
          { title: "Inspect the result", body: "The Design Editor (left) now shows the result: about ten layers of TiO\u2082 and SiO\u2082, none thinner than 15 nm. Synthesis chose the layer count, their order and the thicknesses for you." },
          { title: "Done", body: "You synthesised a coating from scratch. For a thick-seed, carve-it-down approach, see the multipassband exercise." }
        ]
      },
      multipassband: {
        title: "Multipassband filter: Needle + Cleaner",
        summary: "Carve a 4-line filter from a thick seed, then tidy it.",
        designName: "Multipassband 4-line (high-index seed)",
        steps: [
          { title: "The showcase", body: "This advanced exercise synthesises a 4-line multipassband transmission filter with the Needle method, then cleans up the result for manufacturing." },
          { title: "Thick high-index seed", body: "Loaded (Design Editor, left): a single 2500 nm TiO\u2082 layer (a \u201Chigh-index seed\u201D) plus a 4-line transmission target. Needle works by CARVING layers out of this bulk: it adds no thickness of its own, so it needs a thick starting layer.", tip: "This thick-seed start is why Needle can reach a deep multipassband design." },
          { title: "The 4-line target", body: "The Merit Function Editor opened on the left (Optimization tab). Four passbands ask for transmission T\u21921; the stopbands between them ask for T\u21920. Together they define the multipassband filter." },
          { title: "Just a slab so far", body: "Look at Optical Evaluation on the RIGHT. Right now it\u2019s a plain thick TiO\u2082 slab: thin-film fringes, but no passband structure yet." },
          { title: "Run Needle", body: "Needle opened on the left. We\u2019ve already set everything up for you: the Multipassband (TiO\u2082/SiO\u2082) material pool and the best engine and iteration count. Press Run. It stops by itself at 60 layers, which gives a good multipassband filter.", tip: "Watch the layers appear as the merit function drops: the thick seed is being sliced into a multilayer stack." },
          { title: "Lots of layers", body: "The Design Editor (left) now shows the carved stack: dozens of layers, but some are very thin and barely affect the spectrum." },
          { title: "Clean it up", body: "The Design Cleaner opened on the left (Optimization tab). It removes negligible ultra-thin layers and merges adjacent same-material layers. Re-optimize is on, so Apply also refines the cleaned stack to win back the spectrum. Press Apply.", tip: "MF after in the preview is the merit before re-optimising, so it can look much worse. Read the merit the cleaner reports once Apply is done." },
          { title: "Compare (right)", body: "Look at Optical Evaluation on the RIGHT: about a third fewer layers, and the same multipassband response: a filter that can be made." },
          { title: "Done", body: "You carved a multipassband filter from a thick seed and tidied it. Try a low-index (SiO\u2082) seed, or Gradual Evolution, to compare results." }
        ]
      }
    }
  },
  explorer: {
    duplicateName: (name) => `${name} (copy)`,
    title: "Explorer",
    newDesignFile: "New Design File",
    newProjectFolder: "New Project Folder",
    newSubfolder: "New Subfolder",
    topLevel: "Top level",
    collapseAll: "Collapse All",
    renameF2: "Rename (F2)",
    renameFolderF2: "Rename Folder (F2)",
    deleteFolder: "Delete Folder",
    delete: "Delete",
    deleteSelected: (n) => `Delete ${n} Designs`,
    open: "Open",
    duplicate: "Duplicate",
    moveTo: "Move to",
    moveSelectedTo: (n) => `Move ${n} designs to`,
    openInExplorer: "Open in File Explorer",
    openInFileManager: "Open in File Manager",
    openInFileManagerFailed: (name) => `Could not open "${name}" in the file manager.`,
    moveNameTaken: (name, folder) => `Cannot move "${name}": "${folder}" already has a design with that name.`,
    moveFailed: (name) => `"${name}" could not be moved.`,
    movedPartly: (moved, failed) => `Moved ${moved}, but ${failed} could not be moved.`,
    notThisDesign: (name) => `"${name}" was left as it is: its file on disk now holds a different design. The design is still open here; keep it with Save As before you restart TFStudio to read the folder again.`,
    fileGone: (name) => `"${name}" is no longer in its folder on disk. Save it (Ctrl+S) to write it there again.`,
    folderFilesLeft: (name, count) => `The designs in "${name}" were deleted. The folder also holds other files (${count}), so it was left on disk with them.`,
    unsavedChanges: "Unsaved changes",
    emptyState: "No design files yet.",
    emptyStateLink: "New design file",
    sortBy: "Sort",
    sortNameAsc: "Name (A\u2013Z)",
    sortNameDesc: "Name (Z\u2013A)",
    sortDateNew: "Date (newest)",
    sortDateOld: "Date (oldest)",
    search: "Search projects and designs",
    searchPlaceholder: "Search",
    clearSearch: "Clear search",
    noSearchResults: "No matching projects or designs.",
    hidePanel: "Hide Explorer",
    showPanel: "Show Explorer"
  },
  docking: {
    allTabs: "All windows",
    close: "Close",
    minimize: "Minimize",
    maximize: "Maximize",
    dock: "Dock back into the layout",
    dragToDock: "Drag onto the main window to dock",
    dragToMove: "Drag to move. The Dock button puts it back in the layout",
    dropHere: "Drop to dock",
    empty: {
      hint: "Create a design to begin, or pick an existing one from the Explorer on the left.",
      createProject: "New design"
    }
  },
  // Window tab titles, keyed by toolId (windowRegistry.js). Resolved live in
  // TabGroup so persisted layouts re-localize on language switch.
  // Spectral x-axis titles. Chart axes use the parenthetical form; the report
  // uses its own comma form in report.spectralAxis.
  // Unit symbols written beside a number, in the language's own script.
  units: {
    nm: "nm",
    um: "\xB5m",
    mm: "mm",
    m: "m",
    fs: "fs",
    fs2: "fs\xB2",
    fs3: "fs\xB3",
    fsPerNm: "fs/nm",
    newtonPerM: "N/m",
    cm1: "cm\u207B\xB9",
    THz: "THz",
    eV: "eV",
    MPa: "MPa",
    GPa: "GPa",
    ppmPerK: "ppm/K",
    celsius: "\xB0C",
    jPerM2: "J/m\xB2",
    gPerCm3: "g/cm\xB3",
    K: "K"
  },
  spectralAxis: {
    lambdaShort: "\u03BB (nm)",
    nm: "Wavelength (nm)",
    um: "Wavelength (\xB5m)",
    cm1: "Wavenumber (cm\u207B\xB9)",
    THz: "Frequency (THz)",
    eV: "Photon energy (eV)"
  },
  // Tooltips on the window frame itself: the docked tab strip and a torn-off
  // window's title bar.
  // Light sources and detectors. A standard designation (D65, AM1.5G, CIE 1931)
  // is a name, not words, and stays in the code; only the description beside it
  // is translated here.
  illuminants: {
    d65: "daylight 6504 K",
    d50: "daylight 5003 K",
    incandescent: "incandescent 2856 K",
    equalEnergy: "equal energy",
    blackbody: "Blackbody (T_K user)",
    customTable: "Custom (user table)",
    photopic: "Photopic V(\u03BB), CIE 1924",
    flat: "Flat (no detector / unity)"
  },
  windowChrome: {
    help: "Help for this window (F1)",
    close: "Close",
    // Drawn in place of a window that works on a design while none is open.
    noDesign: "No design selected. Open or create a design first."
  },
  windowError: {
    paneTitle: (window) => `${window} stopped with an error`,
    paneBody: "The rest of the app kept running. Reopening the window builds it again from the current design.",
    reopen: "Reopen window",
    appTitle: "TFStudio stopped with an error",
    appBody: "Reloading brings the projects back as they were, including edits that were never saved. The last change before the error may not survive.",
    reload: "Reload TFStudio"
  },
  windowTitles: {
    "design-editor": "Design Editor",
    "material-editor": "Material Editor",
    "coating-library": "Coating Library",
    "nk-characterization": "n,k Characterization",
    "specification": "Specification",
    "environments": "Environments",
    "merit-function": "Merit Function Editor",
    "variator": "Variator",
    "history": "History",
    "optical-eval": "Optical Evaluation",
    "wavelength-angle-map": "Wavelength vs Angle",
    "color-eval": "Color Evaluation",
    "admittance": "Admittance Diagram",
    "efield": "Electric Field",
    "ellipsometry": "Ellipsometry",
    "gd-gdd": "Group Delay / GDD",
    "pulse-analysis": "Pulse Analysis",
    "material-dispersion": "Material Dispersion",
    "ri-profiler": "Refractive Index Profile",
    "layer-thicknesses": "Layer Thicknesses",
    "sensitivity": "Layer Sensitivity",
    "error-analysis": "Monte Carlo",
    "integral-values": "Integral Values",
    "systematic-dev": "Systematic Deviations",
    "inhomogeneities": "Inhomogeneities & Interlayers",
    "roughness": "Roughness / Scattering",
    "stress": "Stress",
    "plot-engine": "Plot Engine",
    "refinement": "Refinement",
    "needle": "Needle Automatic",
    "needle-manual": "Needle Manual",
    "gradual": "Gradual Evolution",
    "structural": "Structural Optimizer",
    "deep-synthesis": "Deep Synthesis",
    "design-cleaner": "Design Cleaner",
    "script-console": "Script Console",
    "mono-simulator": "Mono Simulator",
    "monitor-worksheet": "Monitor Worksheet",
    "process-sim": "Process Exporter",
    "zemax-coatings": "Zemax Coatings",
    "codev-coatings": "CODE V Coatings",
    "spectrum-exchange": "Measured Spectra",
    "measured-ellipsometry": "Measured Ellipsometry",
    "report-gen": "Report",
    "games": "Games"
  },
  monitorWorksheet: {
    noLayers: "No layers in design.",
    noIndex: (material, lambda) => `${material} has no refractive index at ${lambda} nm, and the worksheet needs one there.`,
    layersPerChip: "Layers per chip",
    layersPerChipTip: "How many layers go on one witness chip. Two to four is the usual range for indirect monitoring; set it to the whole run for direct monitoring on a single chip.",
    autoLambda: "Auto \u03BB",
    autoLambdaTip: "Pick one monitoring wavelength per chip: the one whose worst layer on that chip terminates most precisely.",
    bulkLambda: "\u03BB",
    setAllLambda: "Set all",
    setAllLambdaTip: "Put this monitoring wavelength on every layer of the run.",
    layersInView: "Chart window",
    layersInViewTip: "How many layers the chart opens on. Drag the scrollbar under it to move along the run.",
    resetPlan: "Reset plan",
    resetPlanTip: "Drop the chip numbers and wavelengths entered by hand and go back to the chip size.",
    measured: "Measured",
    polarization: "Polarization",
    aoi: "Angle",
    chipGlass: "Chip glass",
    chipGlassTip: "The witness chip the monitor watches. It follows the design substrate; pick another material when the witness is a different glass than the part.",
    chipGlassReset: "Substrate",
    chipGlassResetTip: "Go back to following the design substrate.",
    witnessRatio: "Witness ratio",
    witnessRatioTip: "Thickness the witness chip receives, as a multiple of the thickness the part receives.",
    signalError: "Signal error",
    signalErrorTip: "How far the monitor reading can be from the truth, as a percentage of the reading. The termination error is what that costs in thickness.",
    absSignalError: "Absolute noise",
    absSignalErrorTip: "The monitor\u2019s noise floor, in percent of full scale. It does not shrink with the reading, so a wavelength where the signal has died is scored as unusable.",
    maxTermination: "Max \u0394d",
    maxTerminationTip: "A layer is flagged when terminating it costs more thickness than this, as a percentage of the layer.",
    colChip: "Chip",
    colMaterial: "Material",
    colLambda: "\u03BB (nm)",
    colSignal: "Signal (%)",
    colTurningPoints: "Turning points",
    colAmplitude: "Amplitude (%)",
    colSwingIn: "Swing in (%)",
    colSwingOut: "Swing out (%)",
    colCutoff: "Cutoff ratio",
    colTermination: "\u0394d (nm)",
    colCrystal: "Crystal (k\xC5)",
    colInitial: "Initial level (%)",
    colLayerThickness: "Thickness in layer (nm)",
    copyTable: "Copy table",
    saveTable: "Save table",
    saveCurves: "Save signal curves",
    saveChart: "Save chart picture",
    chartNotShown: "The chart is not drawn, so there is no picture to save.",
    filesPerChip: "One per chip",
    headerNames: "Column names",
    headerConditionsTip: "Design, chip, monitor and chip glass on # lines above the column names.",
    onTime: "on time",
    chipLabel: (n) => `Chip ${n}`,
    tipLayer: (n) => `Layer ${n}`,
    tipPastCut: (n) => `Layer ${n} past cut`,
    axisThickness: "Cumulative optical thickness (QWOT at \u03BB\u2080)",
    axisSignal: "Monitor signal (%)",
    poorLabel: "Monitoring:",
    poorCount: (n) => `${n} layer${n === 1 ? "" : "s"} out of budget`,
    poorDetail: "Terminating these layers costs more thickness than allowed. Try another monitoring wavelength, or fewer layers on the chip."
  },
  measuredEllipsometry: {
    tabImport: "Import",
    tabExport: "Export",
    importTitle: "Import measured \u03A8/\u0394",
    import: "Open file\u2026",
    importing: "Opening\u2026",
    importHint: "Load a \u03A8 and \u0394 pair written by a spectroscopic ellipsometer (CSV / TXT / ASCII).",
    aoiLabel: "Angle of incidence",
    aoiRequired: "At normal incidence \u03A8 and \u0394 are the same for every film. Enter the angle the ellipsometer used.",
    deltaConventionLabel: "\u0394 convention",
    deltaAzzam: "Azzam\u2013Bashara",
    deltaAzzamTip: "The sign an ellipsometer writes. Match this to your measurement files.",
    deltaReversed: "360\xB0 \u2212 \u0394",
    deltaReversedTip: "\u0394 with the opposite sign, for data written in the other time convention. \u03A8 is the same either way.",
    sideLabel: "Incidence side",
    sideFront: "Front",
    sideBack: "Back",
    configure: "Configure column",
    detected: (rows, columns) => `${rows} rows, ${columns} columns`,
    unitLabel: "X unit",
    columnLabel: "Column",
    quantityLabel: "Quantity",
    pickQuantity: "Say whether this column is \u03A8 or \u0394 before adding it.",
    nameLabel: "Name",
    addColumn: "Add this column",
    addAll: "Add all typed columns",
    importedTitle: "On this design",
    noCurves: "No measured \u03A8/\u0394 on this design yet.",
    visibleLabel: "Visible",
    colorLabel: "Curve color",
    remove: "Remove",
    points: (n, from, to) => `${n} points, ${from}\u2013${to} nm`,
    noPoints: "No points in range",
    previewEmpty: "Import a file or pick a curve to see it here.",
    exportWhat: "What to export",
    sourceMeasured: "Measured",
    sourceCalculated: "Calculated from the design",
    exportMeasured: "Export measured\u2026",
    exportCalculated: "Export calculated\u2026",
    exportCalculatedDesc: "Write the design\u2019s own \u03A8 and \u0394, so it can be compared against a measurement in the instrument\u2019s software.",
    rangeLabel: "\u03BB range",
    stepLabel: "Step",
    nothingToExport: "Nothing selected to export.",
    loaded: (file, rows, aoi) => `${file}: ${rows} rows, angle of incidence ${aoi}\xB0 read from the file.`,
    loadedNoAoi: (file, rows) => `${file}: ${rows} rows. The file states no angle of incidence, so set it before adding the curves.`,
    added: (name) => `Added ${name}.`,
    addedCurves: (n) => `Added ${n} curves.`,
    exported: (path) => `Exported to ${path}.`,
    errLoad: (msg) => `Could not read the file. ${msg}`,
    errParse: "That file holds no readable table of numbers.",
    cosDeltaWarning: (name) => `"${name}" never leaves -1 to 1 and goes negative, so it is cos \u0394 rather than degrees. Convert it before fitting.`,
    errExport: (msg) => `Could not write the file. ${msg}`,
    errMaterials: (ids) => `The design uses materials with no definition: ${ids}.`,
    fit: "Fit\u2026",
    fitTip: "Turn this curve into a merit-function target, so Refinement can fit the design\u2019s thicknesses to it. \u03A8 and \u0394 are fitted one curve at a time.",
    fitTitle: "Fit to a measured \u03A8 or \u0394",
    fitSamples: (n) => `${n} wavelengths, one row in the merit function.`,
    fitAdded: (name, n) => `Added ${name} as a fit target, ${n} points.`,
    fitErrors: {
      aoi: "At normal incidence \u03A8 and \u0394 say nothing about the film. Set the angle the ellipsometer used.",
      backSide: "A curve measured on the back side cannot be fitted yet: only the front side is evaluated.",
      side: "\u03A8 and \u0394 are fitted against the front side, and this design evaluates its back side."
    },
    orphanFits: (n) => `${n} fit target${n === 1 ? "" : "s"} in the merit function came from a \u03A8/\u0394 curve this design does not have.`,
    restoreFitCurves: "Restore curves from fit targets",
    fitCurvesRestored: (n) => `Restored ${n} curve(s) from the fit targets`
  },
  spectrumExchange: {
    tabImport: "Import",
    tabExport: "Export",
    importTitle: "Import measured spectrum",
    importHint: "Load a measured R/T/A spectrum (CSV / TXT / ASCII / JCAMP-DX) to overlay on Optical Evaluation.",
    measurementAoiLabel: "Angle of incidence",
    polarizationLabel: "Polarization",
    polAverage: "Average",
    sourceScaleLabel: "Source scale",
    typedIn: (unit) => `Typed in ${unit}`,
    trimLabel: "Trim range",
    visibleLabel: "Visible",
    colorLabel: "Curve color",
    noPoints: "No points in the selected range",
    previewEmpty: "Import a spectrum or select an existing curve to preview it against the design.",
    previewErrors: {
      empty: "The selected trim range contains no points.",
      materials: "The design curve cannot be previewed until missing materials are replaced.",
      evaluation: "The design curve could not be evaluated for this preview."
    },
    fitTitle: "Fit to measured curve",
    fitOpen: "Fit\u2026",
    fitCurve: (name) => `Target: ${name}`,
    fitGridLabel: "Grid",
    fitRangeLabel: "Fit range",
    fitMeasured: "Measured",
    fitMeasuredTip: "Use every measured point without interpolation.",
    fitThinned: "Thinned",
    fitThinnedTip: "Keep measured points only, taking every Nth point plus the endpoint.",
    fitUniform: "Uniform",
    fitUniformTip: "PCHIP-resample onto a uniform grid. This corrects uneven sampling; it does not add information.",
    fitEveryLabel: "Keep every",
    fitScaleLabel: "Fit in",
    fitScaleLinearTip: "Fit the transmittance itself, where a 1 % miss counts the same at every level.",
    fitScaleDbTip: "Fit the transmittance in dB, where a 0.1 dB miss counts the same at \u221220 dB as at 0 dB. For a curve specified in dB, such as a gain-flattening target.",
    fitDbDropped: (n) => `${n} point${n === 1 ? "" : "s"} at or below 0 % ${n === 1 ? "has" : "have"} no value in dB and ${n === 1 ? "is" : "are"} left out.`,
    fitWeightLabel: "Weight",
    fitOutputLabel: "Merit function",
    fitAppend: "Append",
    fitAppendTip: "Keep the existing merit function and append this measured target.",
    fitReplace: "Replace",
    fitReplaceTip: "Replace the complete existing merit function with this generated block.",
    fitAddConstraints: "Add thickness constraints",
    fitConstraintsTip: "Generate minimum- and maximum-layer-thickness operands with the measured target.",
    fitMinThickness: "Minimum thickness",
    fitMaxThickness: "Maximum thickness",
    fitConstraintWeight: "Constraint weight",
    fitConstraintError: "Maximum thickness must be at least the positive minimum thickness, and weight cannot be negative.",
    fitSamples: (n) => `${n} residual point(s) will be stored in one MF row.`,
    fitCreate: "Create MF target",
    fitCreateTip: "Create an immutable measured-curve snapshot using these settings.",
    fitCreateBlocked: "Resolve the highlighted settings before creating the merit target.",
    fitCancel: "Cancel",
    fitAdded: (name, n) => `Added measured target "${name}" with ${n} points.`,
    fitClipped: (from, to) => `Fit range clipped to shared material coverage: ${from.toFixed(1)}\u2013${to.toFixed(1)} nm.`,
    fitStepFine: (spacing) => `The resample step is finer than the measured spacing (${spacing.toFixed(3)} nm).`,
    fitClipToCoverage: "Clip to material data range",
    fitClipToCoverageTip: "Drop residual points where a design material has no optical data, instead of fitting against an extrapolated n and k.",
    fitExtrapolated: (from, to) => `Fit range reaches past the shared material data (${from.toFixed(1)}\u2013${to.toFixed(1)} nm). Points outside it are fitted against an extrapolated n and k.`,
    fitErrors: {
      empty: "Select an imported curve before creating a measured target.",
      range: "No measured points remain inside the requested and material-safe ranges.",
      step: "Enter a wavelength step greater than zero.",
      dbEmpty: "No measured point in the range is above 0 %, so none has a value in dB."
    },
    importedTitle: "Imported curves",
    orphanFits: (n) => `${n} fit target${n === 1 ? "" : "s"} in the merit function came from a curve this design does not have.`,
    restoreFitCurves: "Restore curves from fit targets",
    fitCurvesRestored: (n) => `Restored ${n} curve(s) from the fit targets`,
    loadedJcamp: (file, n) => `Loaded ${file}; added ${n} JCAMP-DX spectrum(s) as overlays`,
    formatLabel: "Format",
    exportWhat: "What to export",
    sourceDesign: "Design spectrum",
    sourceMeasured: "Measured curves",
    exportDesignDesc: "The design's computed T/R/A spectrum. Choose the \u03BB grid and quantities.",
    exportMeasuredDesc: "Choose the measured curves, wavelength unit, and value scale to write.",
    exportMeasured: "Export measured spectra\u2026",
    exportUnitLabel: "X unit",
    exportScaleLabel: "Y scale",
    selectAll: "Select all",
    selectNone: "Select none",
    selectedCount: (selected, total) => `${selected} of ${total} selected`,
    measuredCount: (n) => `${n} curve(s)`,
    import: "Import Spectrum\u2026",
    importing: "Importing\u2026",
    exportCsv: "Export CSV\u2026",
    configure: "Import settings",
    detected: (delim, n) => `Detected ${delim} delimiter, ${n} points`,
    loaded: (file, n, cols) => `Loaded ${file}: ${n} points, ${cols} data column(s)`,
    skippedRows: (n) => `${n} row(s) in the data block held no value and were left out`,
    unitLabel: "X unit",
    columnLabel: "Data column",
    quantityLabel: "Quantity",
    yscaleLabel: "Y scale",
    percent: "Percent",
    fraction: "Fraction",
    absorbance: "Absorbance",
    absHint: "converted to T = 10\u207B\u1D2C",
    nameLabel: "Name",
    addOverlay: "Add to design",
    addCurves: "Add all curves",
    preview: "Preview",
    overlaysTitle: "Measured overlays",
    noOverlays: "No measured curves yet. Import one above.",
    points: (n, a, b) => `${n} pts, ${a}\u2013${b} nm`,
    show: "Show",
    hide: "Hide",
    remove: "Remove",
    added: (name) => `Added "${name}"; see Optical Evaluation`,
    addedCurves: (n) => `Added ${n} curves; see Optical Evaluation`,
    nothingToExport: "No measured curves to export.",
    exported: (path) => `Saved ${path}`,
    errLoad: (e) => `Could not read file: ${e}`,
    errParse: "No numeric spectrum found in this file.",
    errExport: (e) => `Export failed: ${e}`,
    // Export design's computed spectrum
    exportDesignTitle: "Export design spectrum",
    rangeLabel: "\u03BB range (nm)",
    stepLabel: "Step",
    aoiLabel: "AOI (\xB0)",
    quantitiesLabel: "Quantities",
    includeSP: "Include s & p",
    exportDesign: "Export design CSV\u2026",
    exportDesignHint: (mode) => `computed for the ${mode} surface mode`,
    designExportBlocked: (ids) => `Design-spectrum export is blocked until these materials are replaced: ${ids}`,
    pickQuantity: "Select at least one quantity (T/R/A).",
    delimComma: "comma",
    delimSemicolon: "semicolon",
    delimTab: "tab",
    delimWhitespace: "whitespace",
    delimSpace: "space"
  },
  // The curve editor: a curve's points in a table beside a plot of them, opened
  // from Measured Spectra, Measured Ellipsometry and Integral Values. Symbols and
  // units (T, R, A, Ψ, Δ, %, dB, OD) are written as they are in every language.
  curveEditor: {
    newCurve: "New curve",
    newCurveTip: "Type or paste a curve into a table, or read one from a file, and edit it before it is added.",
    edit: "Edit",
    editTip: "Edit the points of this curve in a table.",
    titleNew: "New curve",
    titleEdit: (name) => `Edit ${name}`,
    titleWeight: (label) => `${label}: weight against wavelength`,
    titleGain: (name) => `${name}: amplifier gain in dB`,
    titlePulse: "Pulse spectrum: intensity and phase",
    importFile: "Read file\u2026",
    importFileTip: "Read a table from a file into the editor, the way Import reads one.",
    undo: "Undo",
    redo: "Redo",
    insertRows: "Insert rows",
    insertRowsTip: "Insert as many empty rows as are selected, above them (Insert).",
    deleteRows: "Delete rows",
    deleteRowsTip: "Delete the rows of the selected cells (Delete). Backspace empties the cells instead.",
    dragPoints: "Drag points",
    dragPointsTip: "Drag a point on the plot up or down to change its value. Its wavelength stays as typed.",
    yAuto: "Auto",
    yRangeTip: "Range of the plot's Y axis. Auto fits it to the values. On a plot with two Y axes it sets the left one.",
    fill: "Fill\u2026",
    change: "Change\u2026",
    smooth: "Smooth\u2026",
    smoothTip: "Savitzky-Golay smoothing of the selected values: each is replaced by a polynomial fitted to it and its neighbours. One selected cell smooths its whole column.",
    resample: "Resample\u2026",
    resampleTip: "Interpolate every column onto an even step with shape-preserving PCHIP, as Fit does. The grid falls on whole steps.",
    // The panels under Fill…, Change…, Smooth… and Resample…. A `rows` or
    // `sentence` entry is the text around the number fields of one line, one
    // piece more than there are fields; its spaces sit beside the fields.
    panels: {
      selectFirst: "Select cells in the table first.",
      fill: {
        title: (count, columns) => count === 1 ? `Fill the selected cell of ${columns}` : `Fill the ${count} selected cells of ${columns}`,
        rows: {
          constant: ["all with ", ""],
          step: ["from ", " in steps of ", ""],
          log: ["from ", " to ", ", even in log"],
          wavenumber: ["from ", " to ", ", even in wavenumber"]
        },
        run: (count) => count === 1 ? "Fill 1 cell" : `Fill ${count} cells`
      },
      change: {
        title: (count, columns) => count === 1 ? `Change the selected value of ${columns}` : `Change the ${count} selected values of ${columns}`,
        rows: {
          percent: ["by ", " %"],
          linear: ["to a\xB7V + b with a = ", " and b = ", ""]
        },
        preview: (from, to) => `${from} becomes ${to}`,
        run: (count) => count === 1 ? "Change 1 value" : `Change ${count} values`,
        noValues: "The selected cells hold no numbers."
      },
      smooth: {
        title: (columns, first, last) => first === last ? `Smooth ${columns}, row ${first}` : `Smooth ${columns}, rows ${first}-${last}`,
        whole: (column) => `Smooth the whole ${column} column`,
        sentence: ["Each value is replaced by a polynomial of order ", " fitted to it and the ", " points on each side (Savitzky-Golay)."],
        wavelength: "The wavelength column is not smoothed. Select values in another column.",
        tooFew: (points) => `Select at least ${points} values in a column, or one cell to smooth its whole column.`,
        run: "Smooth"
      },
      resample: {
        sentence: (unit) => ["Put every column on a new wavelength grid every ", ` ${unit}`],
        plan: (first, last, unit, rows) => `${first} to ${last} ${unit}: ${rows === 1 ? "1 row" : `${rows} rows`}`,
        run: (rows) => rows === 1 ? "Resample to 1 row" : `Resample to ${rows} rows`,
        idle: "Resample"
      }
    },
    wavelengthUnit: "Unit of the wavelength column",
    quantity: "Quantity",
    unitTip: "What the typed numbers are. Changing it does not rescale them.",
    columnName: "Name of the curve this column becomes",
    addColumn: "Column",
    addColumnTip: "Add a value column. Each column becomes a curve of its own.",
    removeColumn: "Remove this column",
    weight: "Weight",
    relative: "relative",
    lossUnit: "dB loss",
    gain: "Gain",
    designCurve: "design",
    hint: "Click, Shift-click or drag to select, Ctrl-click to add cells. Type to edit. Ctrl+C, Ctrl+V and Ctrl+Z copy, paste and undo.",
    fillHandleTip: "Drag to continue the selected values down or up. One number is copied; hold Ctrl to count up or down by 1 instead.",
    cancel: "Cancel",
    apply: "Apply",
    rebuild: (n) => n === 1 ? "Rebuild the merit-function target made from this curve" : `Rebuild the ${n} merit-function targets made from this curve`,
    rebuildTip: "Each target keeps its grid, range, weight and scale, and takes its points again from the edited curve.",
    notNumber: (text) => `"${text}" is not a number.`,
    pasteEmpty: "The clipboard holds no numbers.",
    parseError: "That file holds no readable table of numbers.",
    loadError: (message) => `Could not read the file. ${message}`,
    loaded: (file, rows) => `${file}: ${rows} rows read.`,
    fillProblems: {
      positive: "A log or wavenumber step needs a first and a last value above zero.",
      number: "Enter the numbers to fill with."
    },
    changeProblem: "Enter the numbers to change by.",
    resampleProblems: {
      step: "Enter a step greater than zero.",
      points: "Resampling needs a column with at least two points.",
      rows: (max) => `That step makes more than ${max} rows.`
    },
    smoothProblems: {
      window: "Points on each side must be a whole number, 1 or more.",
      order: "The order must be at most twice the points on each side.",
      points: "A column with fewer selected values than the points of one fit was left as it was."
    },
    noPoints: "No row has both a wavelength and a value.",
    needTwoRows: "A weighting needs at least two rows with a wavelength and a value.",
    needTwoSpectrumRows: "A spectrum needs at least two rows with a wavelength above zero and an intensity not below zero.",
    noSpectrumLight: "Give at least one row an intensity above zero.",
    phaseGaps: "Give every row with an intensity a phase, or leave the phase column empty.",
    outOfRange: (n) => n === 1 ? "1 value lies outside the physical range, marked in red." : `${n} values lie outside the physical range, marked in red.`,
    cellProblems: {
      above: "Above 100 %",
      below: "Below 0",
      psi: "\u03A8 lies between 0\xB0 and 90\xB0",
      x: "No light at zero or below"
    },
    aoiOnCard: "At normal incidence \u03A8 and \u0394 are the same for every film. Set the angle the ellipsometer used on the curve's card after Apply.",
    added: (n) => n === 1 ? "Added 1 curve." : `Added ${n} curves.`,
    updated: (name) => `Updated ${name}.`,
    rebuilt: (n) => n === 1 ? "Rebuilt 1 merit-function target." : `Rebuilt ${n} merit-function targets.`,
    notRebuilt: (n) => n === 1 ? "1 merit-function target could not be rebuilt from the edited curve and keeps its old points." : `${n} merit-function targets could not be rebuilt from the edited curve and keep their old points.`
  },
  liveUpdate: {
    label: "Auto-update",
    hint: "Follow the design while the optimizer runs. Off, open windows hold the design as it was when the run started and update once it stops. Edits always show immediately."
  },
  // Shared frame of the analysis windows: the control row, its Setup panel and
  // its notice badge.
  analysisChrome: {
    settings: "Settings",
    settingsTip: "Ranges, geometry and axis settings for this plot",
    notices: "Conditions attached to this result",
    saveDefaults: "Save as default",
    saveDefaultsTip: "Open this window with what it is set to now, in every session. Written to the preferences file in the Preferences folder, so it survives a reinstall.",
    restoreDefaults: "Restore defaults",
    restoreDefaultsTip: "Go back to the values TFStudio ships with.",
    defaultsUnavailable: "Defaults cannot be saved right now. Restart TFStudio and try again.",
    defaultsFailed: (reason) => `Could not save the defaults: ${reason}`,
    noLayers: "No layers in design.",
    noFrontLayers: "This design has no front layers.",
    noBackLayers: "This design has no back layers.",
    response: "Response",
    reflection: "Reflection",
    transmission: "Transmission",
    // The Environment droplist under a window's plot, drawn only on a design
    // with environments; All only in a window that can draw several at once.
    environmentCurrent: (n) => `Current (${n})`,
    environmentAll: "All",
    environmentTip: "The environment this window computes. Current follows the one the Design Editor and the ribbon show."
  },
  dataTable: {
    data: "Data",
    rows: "rows",
    copyCsv: "Copy CSV",
    copied: "Copied",
    results: "Results",
    rowCount: (count) => `${count} ${count === 1 ? "row" : "rows"}`,
    export: "Export",
    saveCsv: "Save CSV",
    csvCopied: "\u2713 Copied",
    csvSaved: "\u2713 Saved",
    saveFailed: "\u2717 Not saved"
  },
  // The Environments window, and the current environment in the Design
  // Editor's Settings.
  environments: {
    environment: "Environment",
    previous: "Previous environment",
    next: "Next environment",
    currentTip: "The current environment: the Settings show and edit its media, substrate, temperature, cone and other side, and the merit tables show each row's value in it",
    own: (n) => `env ${n}`,
    ownTip: (n) => `Set for environment ${n} only. Click to follow environment 1 again.`,
    follows: "= env 1",
    followsTip: "Follows environment 1. Change it here and it is set for this environment only.",
    add: "Add",
    addTip: "Add an environment. It follows environment 1 until you set what differs.",
    duplicate: "Duplicate",
    duplicateTip: (n) => `Add a copy of environment ${n}, the current one`,
    delete: "Delete",
    deleteTip: (n) => `Delete environment ${n}, the current one, with the merit rows scored in it alone`,
    hint: "Dim values follow environment 1. Click one to set it for that environment; the cross beside a value gives it back.",
    hintOne: "This design is scored in one environment, its own. Add another to score it on another substrate, in another medium or at another chamber position as well.",
    makeCurrent: (n) => `Make environment ${n} the current one`,
    on: "On",
    onTip: "Scored in the merit and in runs",
    namePlaceholder: "Name",
    nameOf: (n) => `Name of environment ${n}`,
    media: "Media",
    layers: "Layers",
    merit: "Merit",
    substrateThickness: "Substrate thickness",
    factorOf: (name) => `Thickness factor, ${name}`,
    swapOf: (name) => `Material in place of ${name}`,
    baseHasNoLayerFields: "Environment 1 is the design: its layers are the layer list as it stands",
    followsCellTip: "Follows environment 1. Click to set a value for this environment.",
    resetTip: "Follow environment 1 again",
    rowsScored: "Rows scored here",
    meritOf: "MF of this environment",
    partOf: "Share of MF\xB2",
    off: "off",
    totalTip: "The merit over every environment that is on, which a run minimizes",
    conditions: "Cone, other side, temperature",
    cone: "Cone of incidence",
    noCone: "collimated",
    backSide: "Other side",
    backSideIgnored: "Ignored",
    backSideCounted: "Counted",
    temperature: "Temperature",
    temperatureTip: "The temperature this environment is at. Environment 1's is the one the layer thicknesses and the materials' n and k are given at; at another temperature the films and the substrate change from them.",
    constantsMissing: "Constants missing",
    constantsMissingTip: "Materials this environment computes with at its temperature that lack a constant of the temperature model. A film lacking its linear expansion or Poisson's ratio, or on a substrate lacking its linear expansion, is taken as unstrained; any other missing constant counts as 0.",
    constantsMissingFor: (names) => `Temperature constants missing: ${names}`
  },
  designEditor: {
    frontCoating: "Front coating",
    backCoating: "Back coating",
    copyToBack: "Copy to back",
    copyToFront: "Copy to front",
    addLayer: "Layer",
    removeLayer: "\u2212 Remove",
    moveUp: "\u2191 Up",
    moveDown: "\u2193 Down",
    invertOrder: "\u21C5 Invert",
    invertOrderTip: "Reverse the layer order of this stack (flip the coating on the substrate)",
    noLayers: 'No layers. Click "+ Layer" to add one',
    stackGeometry: "Stack Geometry",
    incidentMedium: "Incident medium",
    substrate: "Substrate",
    exitMedium: "Exit medium",
    refLambda: "Reference \u03BB\u2080 (nm)",
    colNum: "#",
    colMaterial: "Material",
    lock: "Lock",
    unlock: "Unlock",
    lockAll: "Lock all",
    unlockAll: "Unlock all",
    lockAllTip: "Lock the thickness of every layer on this side",
    unlockAllTip: "Unlock the thickness of every layer on this side",
    stackFormula: "\u0192 Formula",
    stackFormulaTip: "Generate a layer stack from a symbolic formula (e.g. Air | (HL)^4 H | BK7)",
    moveUpRow: "Move up",
    moveDownRow: "Move down",
    thicknessStepUp: "Increase thickness (Shift \xD710, Ctrl \xD70.1). The mouse wheel steps the outlined cell.",
    thicknessStepDown: "Decrease thickness (Shift \xD710, Ctrl \xD70.1). The mouse wheel steps the outlined cell.",
    duplicate: "Duplicate",
    remove: "Remove",
    dragLayer: "Drag to reorder layers",
    layerContextMenu: {
      label: "Layer actions",
      insert: "Insert layer",
      insertAbove: "Insert above",
      insertBelow: "Insert below",
      copy: "Copy",
      paste: "Paste",
      pasteAbove: (count) => `Paste ${count} layer${count === 1 ? "" : "s"} above`,
      pasteBelow: (count) => `Paste ${count} layer${count === 1 ? "" : "s"} below`,
      pasteCount: (count) => `Paste ${count} layer${count === 1 ? "" : "s"}`,
      delete: "Delete",
      copySelected: (count) => `Copy ${count} layers`,
      deleteSelected: (count) => `Delete ${count} layers`
    },
    incidentLabel: (medium) => `\u25B2 Incident: ${medium}`,
    incidentBottomLabel: (medium) => `\u25BC Incident: ${medium}`,
    substrateTopLabel: (mat) => `\u25B2 Substrate: ${mat}`,
    substrateBottomLabel: (mat) => `\u25BC Substrate: ${mat}`,
    exitLabel: (medium) => `\u25BC Exit: ${medium}`,
    frontSummary: (count, nm) => `Front: ${count} layers, ${nm} nm`,
    backSummary: (count, nm) => `Back: ${count} layers, ${nm} nm`,
    elidedLayers: (count) => `+${count}`,
    elidedTooltip: (count, materials) => `${count} layers not drawn: ${materials}`,
    lightFromIncident: "Light enters from the incident medium; the front coating is evaluated on a semi-infinite substrate",
    lightFromExit: "Light enters from the exit medium; the back coating is evaluated on a semi-infinite substrate",
    lightThroughStack: "Light enters from the incident medium; the full system is evaluated (front, substrate, back)",
    substrateThick: "Sub. thickness",
    substrateThickTip: "Substrate physical thickness",
    substrateNoK: "No k data, so substrate absorption is not modelled (affects total T)",
    settingsSection: "Settings",
    settingsToggleTip: "Show/hide media, reference \u03BB\u2080 and cone-angle settings (the stack diagram stays visible)",
    refLambdaTip: "Reference wavelength \u03BB\u2080 used for QWOT / FWOT thickness display",
    refLambdaShort: "Reference \u03BB\u2080",
    cone: {
      title: "Cone angle (convergent beam)",
      badge: "Cone",
      enable: "Average over illumination cone",
      enableTip: "Average R/T/A over a cone of incidence angles around each operand's AOI (convergent/divergent beam), instead of a single collimated ray. Applies to the Optical Evaluation plot, the merit function, and refinement.",
      halfAngle: "Half-angle \u0398",
      halfAngleTip: "Cone HALF-angle (degrees) measured from the cone axis. Optical drawings often quote the FULL aperture 2\u0398, so enter half of it here.",
      fullAngle: (deg) => `Full angle 2\u0398 = ${deg}\xB0`,
      distribution: "Distribution",
      uniform: "Uniform",
      lambertian: "Lambertian",
      user: "User-defined",
      gridPoints: "Grid points",
      gridPointsTip: "Number of angles the average starts from. TFStudio doubles it, never past 480, until two doublings in a row each change the average by less than 0.01 %, and uses the count before the last doubling. A higher value starts finer and costs more.",
      pastGrazing: (limitDeg) => `Merit function rows at more than ${limitDeg}\xB0 incidence put part of this cone past 90\xB0. Those rays never reach the coating and are left out of the average.`,
      na: "NA",
      fnum: "f/#",
      theta: "\u03B8 (\xB0)",
      intensity: "Intensity",
      addRow: "Row",
      normalize: "Normalize",
      normalizeTip: "Scale the table so its peak intensity is 100%"
    },
    tools: {
      label: "Tools\u2026",
      tip: "Design-wide editing tools",
      replaceMaterial: "Replace material\u2026",
      quantize: "Round / quantize thicknesses\u2026",
      perturb: "Perturb thicknesses\u2026",
      copyTable: "Copy stack as table",
      herpinCollapse: "Collapse selection to Herpin layer\u2026",
      herpinExpand: "Expand Herpin layer",
      saveToLibrary: "Save coating to library\u2026"
    },
    replaceMaterials: {
      title: "Replace materials",
      desc: "Substitute any material used by the media, substrate or layers. Layer thicknesses and order are preserved.",
      from: "In design",
      to: "Replace with",
      usage: (n) => `${n}\xD7`,
      usageTip: "Number of references to this material in the design",
      none: "This design has no materials to replace.",
      keepOpticalThickness: "Keep optical thickness (n\xB7d)",
      keepOpticalThicknessTip: "Adjust each changed layer thickness at \u03BB\u2080 so its real-index optical thickness n\xB7d is preserved.",
      atReference: (lambda) => `@ \u03BB\u2080 = ${lambda} nm`,
      apply: "Apply",
      applyN: (n) => `Replace ${n}`,
      cancel: "Cancel"
    },
    layerTools: {
      copiedTable: (n) => `${n} layer${n === 1 ? "" : "s"} copied as a tab-separated table.`,
      tableMaterial: "Material",
      tableThickness: "Thickness (nm)",
      clipboardBlocked: "Clipboard access was blocked.",
      appliedUndo: "Tool applied. Use Undo to restore the previous stack.",
      selectHerpin: "Select one Herpin equivalent layer to expand.",
      quantizeTitle: "Round / quantize thicknesses",
      unlockedSide: (side) => `Applies to every unlocked layer on the ${side} coating. Locked layers stay unchanged.`,
      frontSide: "front",
      backSide: "back",
      method: "Method",
      decimalPlaces: "Decimal places",
      controllerStep: "Controller step (nm)",
      qwotIncrement: "QWOT increment",
      atReference: (lambda) => `at \u03BB\u2080 = ${lambda} nm`,
      nm: "nm",
      meritUnavailable: "MF preview unavailable (the design has no evaluable merit operands).",
      mfBefore: "MF before",
      mfAfter: "MF after",
      cancel: "Cancel",
      apply: "Apply",
      perturbTitle: "Perturb thicknesses",
      perturbDescription: (side) => `Applies one independent random kick to every unlocked layer on the ${side} coating. The preview sample is held stable until you reshuffle.`,
      maximumKick: "Maximum kick (\xB1%)",
      reshuffle: "Reshuffle",
      applyKick: "Apply kick",
      herpinTitle: "Herpin equivalent layer",
      herpinDescription: "Collapse a contiguous symmetric, lossless layer group to its single characteristic-matrix equivalent at the design reference wavelength. The original group is embedded in the layer so Expand restores it exactly.",
      selectedLayers: "Selected layers",
      referenceLambda: "Reference \u03BB\u2080",
      herpinIndex: "Herpin index E",
      equivalentThickness: "Equivalent thickness",
      herpinLimit: "Equivalence is exact at \u03BB\u2080 and normal incidence; it is not a physical replacement over wavelength or angle.",
      collapseGroup: "Collapse group",
      errors: {
        HERPIN_MIN_SELECTION: "Select at least two layers.",
        HERPIN_CONTIGUOUS: "The selected layers must be contiguous.",
        HERPIN_SYMMETRIC: "The selected material/thickness sequence is not symmetric.",
        HERPIN_REFERENCE: "Reference wavelength must be positive.",
        HERPIN_INDEX: (material) => `Invalid refractive index for ${material}.`,
        HERPIN_LOSSY: "A real single Herpin layer requires lossless materials at the reference wavelength.",
        HERPIN_MATRIX: "The selected group does not have M11 = M22 at the reference wavelength.",
        HERPIN_STOPBAND: "This group is in a stopband at the reference wavelength; its Herpin index is not real.",
        HERPIN_SINGULAR: "The equivalent admittance is singular or imaginary at the reference wavelength.",
        HERPIN_CONSTRUCT: "Could not construct a real equivalent layer.",
        HERPIN_SELECT_ONE: "Select one Herpin equivalent layer."
      }
    }
  },
  statusMonitors: {
    polAvg: "avg",
    groups: {
      spectral: "Spectral",
      phase: "Phase and dispersion",
      field: "Field and ellipsometry",
      featureWavelength: "Feature wavelength",
      designFacts: "Design facts"
    },
    types: {
      point: "Value at wavelength",
      avg: "Band average",
      min: "Band minimum",
      max: "Band maximum",
      integral: "Weighted integral",
      fwhm: "FWHM",
      edgeLeft: "Left band edge",
      edgeRight: "Right band edge",
      PR: "Reflection phase",
      PT: "Transmission phase",
      GD: "GD (reflection)",
      GDT: "GD (transmission)",
      GDD: "GDD (reflection)",
      GDDT: "GDD (transmission)",
      TOD: "TOD (reflection)",
      TODT: "TOD (transmission)",
      GDFLAT: "GD flatness (R)",
      GDTFLAT: "GD flatness (T)",
      GDDFLAT: "GDD flatness (R)",
      GDDTFLAT: "GDD flatness (T)",
      TODFLAT: "TOD flatness (R)",
      TODTFLAT: "TOD flatness (T)",
      EFMX: "Peak normalized |E|\xB2",
      PSI: "Ellipsometric \u03A8",
      DEL: "Ellipsometric \u0394",
      MXWT: "\u03BB of max T",
      MXWR: "\u03BB of max R",
      MXWA: "\u03BB of max A",
      MNWT: "\u03BB of min T",
      MNWR: "\u03BB of min R",
      MNWA: "\u03BB of min A",
      TT: "Total active layer thickness",
      STR: "Film stress force",
      MNT: "Minimum layer thickness",
      MXT: "Maximum layer thickness",
      "fact:layerCount": "Layer count",
      "fact:totalThickness": "Total physical thickness",
      "fact:materialCount": "Distinct materials",
      "fact:minThickness": "Thinnest layer",
      "fact:maxThickness": "Thickest layer"
    },
    layerRange: "Layers:",
    title: "MONITORS",
    type: "Type:",
    quantity: "Qty:",
    level: "Level:",
    crossing: "Crossing:",
    preset: "Preset:",
    angle: "AOI:",
    polarization: "Pol:",
    peak: "peak",
    notch: "notch",
    integralQuantityTip: "Integral preset determines T/R/A",
    pickPreset: "(pick\u2026)",
    pickPresetTip: "Pick a saved integral preset",
    needPreset: "Pick an integral preset first",
    save: "\u2713 Save",
    add: "\u2713 Add",
    cancel: "Cancel",
    editTip: "Drag to reorder \xB7 Click to edit",
    remove: "Remove",
    empty: "no monitors; click + to add",
    maximum: (n) => `Maximum ${n} monitors`,
    addMonitor: "Add monitor",
    evalFront: "Front",
    evalBack: "Back",
    evalTotal: "Total",
    scopeFront: "FRONT",
    scopeBack: "BACK",
    scopeSideTip: (side) => `Computed on the ${side} coating`,
    rangeEnd: "end",
    about: "about",
    minSuffix: "min",
    maxSuffix: "max",
    units: { none: "", percent: "%", deg: "\xB0" }
  },
  analysisEvaluation: {
    computing: "Computing cone response\u2026",
    failed: "Cone-response calculation failed."
  },
  materialResolution: {
    banner: (n) => `${n} unavailable material${n === 1 ? "" : "s"}, so calculations are blocked`,
    blockedTitle: "Calculation blocked",
    blockedBody: "This design references material data that is not available. TFStudio will not substitute Air or show a result for a different coating.",
    missingList: "Unavailable:",
    replace: "Replace materials\u2026",
    close: "Close",
    rowMissing: (id) => `Material "${id}" is unavailable. Replace it before calculating.`,
    chipGlassMissing: (id) => `Chip glass "${id}" is unavailable, so the chips are computed on the design substrate.`,
    pickedMissing: (id) => `Material "${id}" is unavailable. Pick another material.`,
    monitorsBlocked: "Unavailable materials, monitors paused"
  },
  materialRange: {
    banner: (n, from, to) => `${from}\u2013${to} nm reaches outside the data range of ${n} material${n === 1 ? "" : "s"}; values there are held flat or extrapolated`,
    targets: (n, from, to) => `Targets at ${from}\u2013${to} nm reach outside the data range of ${n} material${n === 1 ? "" : "s"}; the merit function is scored on values held flat or extrapolated there`,
    materialLine: (name, from, to) => `${name}: ${from}\u2013${to} nm`,
    materialLineHeld: (name, from, to) => `${name}: ${from}\u2013${to} nm, held flat outside, so it adds no dispersion there`,
    bandLabel: (names) => `no data: ${names}`,
    outsideColumn: "Outside data",
    fixAction: (from, to) => `Set range to ${from}\u2013${to} nm`,
    fixLambda: (value) => `Set \u03BB to ${value} nm`
  },
  opticalEval: {
    lambdaRange: "\u03BB range (nm)",
    stepIn: (unit) => `Step (${unit})`,
    aoiDeg: "AOI (\xB0)",
    aoi: "AOI",
    frontSummary: (count, nm) => `${count} front layers, ${nm} nm`,
    backSummary: (count, nm) => `${count} back layers, ${nm} nm`,
    totalSummary: (f, sub, b) => `${f}F + ${sub} mm sub + ${b}B`,
    csvButton: "\u2B07 CSV",
    csvCopied: "\u2713 Copied",
    csvSave: "\u2B07 Save CSV",
    csvSaved: "\u2713 Saved",
    noFrontLayers: "Add front coating layers in Design Editor",
    tableToggle: "Table",
    results: "Results",
    rowCount: (count) => `${count} ${count === 1 ? "row" : "rows"}`,
    export: "Export",
    copyCsv: "Copy CSV",
    saveCsv: "Save CSV",
    spectralColumn: (symbol, unit) => `${symbol} (${unit})`,
    step: "step",
    axisUnit: "Axis",
    curves: "Curves",
    curveLabels: {
      T: "T avg",
      R: "R avg",
      A: "A avg",
      Ts: "T (s)",
      Rs: "R (s)",
      As: "A (s)",
      Tp: "T (p)",
      Rp: "R (p)",
      Ap: "A (p)"
    },
    polAvg: "avg",
    polSShort: "s",
    polPShort: "p",
    unitTransmittanceOnly: "Optical density is defined for transmittance only",
    targets: "Targets",
    targetsTooltipOn: "Show merit function targets",
    targetsTooltipOff: "No merit function targets defined",
    addAoiPlaceholder: "+",
    addAoiTooltip: (max, top) => `Add AOI angle (0\u2013${top}\xB0), up to ${max} angles`,
    editAoiTooltip: "Click to edit this angle",
    removeAoi: (angle) => `Remove ${angle}\xB0`,
    aoiAtLeastOne: "At least one AOI angle is required",
    editTargets: "Edit",
    editTargetsTooltipOn: "Exit target editing",
    editTargetsTooltipOff: "Draw & drag targets directly on the plot",
    editAs: "Add as:",
    editAsTooltip: "Family (R/T/A) of targets you draw",
    editPolTooltip: "Polarization of targets you draw",
    editTargetAoiTooltip: "Angle of incidence of targets you draw",
    editKindAvg: "Avg",
    editKindCont: "Cont",
    editKindTooltip: "Avg = band-average target (TAV/RAV/AAV). Cont = continuous per-\u03BB target / ramp (TGT/RGT/AGT).",
    editToolDraw: "Draw",
    editToolDelete: "Delete",
    editToolDrawTip: "Draw new targets by dragging on the plot",
    editToolDeleteTip: "Click a target\u2019s \xD7 marker to remove it",
    snap: "Snap",
    snapTip: "Snap drawn/dragged points to the grid and to existing target ends (CAD-style). Set the wavelength and level steps, or uncheck for free placement.",
    snapNmUnit: "nm",
    snapPctUnit: "%",
    editHintDraw: "Drag to add a target. Avg \u2192 one band-average level; Cont \u2192 per-\u03BB target (tilt = ramp). With Snap on, points lock to the grid and to existing target ends, so you can draw connected pieces to build ramp+flat shapes, or draw a flat line to snap a level (e.g. 50%). Drag a target line to adjust; edits sync with the Merit Function table.",
    editHintDelete: "Click a target\u2019s \xD7 marker to remove it. You can still drag a target line to adjust its band or level.",
    yAxis: "Y (%)",
    yAuto: "Auto"
  },
  riiDatabase: {
    title: "RefractiveIndex.info Material Browser",
    searchPlaceholder: "Search by material name\u2026",
    searchHint: "Type to search the database",
    loading: "Loading catalog\u2026",
    loadError: "Failed to load catalog",
    loadingMaterial: "Loading material data\u2026",
    noResults: "No results",
    selectMaterial: "Select a material from the list",
    book: "Material",
    page: "Author / Source",
    type: "Data type",
    wavelengthRange: "\u03BB range",
    addToCatalog: "Add to Catalog\u2026",
    addButton: "Add",
    cancel: "Cancel",
    catalogLabel: "Target catalog:",
    newCatalogOption: "(create new: RefractiveIndex.info)",
    addSuccess: (name) => `Added "${name}"`,
    addError: (msg) => `Error: ${msg}`,
    alreadyInCatalog: (name, cat) => `"${name}" is already in "${cat}"`,
    addConflict: (name) => `The catalog already holds "${name}", which differs from this page. Replace it, or keep both?`,
    replace: "Replace",
    keepBoth: "Keep both",
    noNkData: "the page has no n,k data",
    cannotPlot: (msg) => `This page cannot be plotted: ${msg}`,
    plotTab: "Plot",
    typeTabulatedNk: "Tabulated n,k",
    typeTabulatedN: "Tabulated n",
    typeFormula: (num, name) => name ? `Formula ${num}, ${name}` : `Formula ${num}`,
    typeFormulaTabulatedK: (num, name) => name ? `Formula ${num}, ${name}, tabulated k` : `Formula ${num}, tabulated k`,
    formulaUnits: "\u03BB in \xB5m",
    leftOut: (ranges) => `The formula gives no real n at ${ranges}; a design using this material gets no result there.`,
    noRealN: (num, from, to) => `formula ${num} gives no real n anywhere from ${from} to ${to} nm.`,
    unknownFormula: (num) => `formula ${num} is not one of the database's formulas 1 to 9.`,
    // Offline mirror / update
    dbUpdated: (date, count) => `Offline database: ${count} materials \xB7 updated ${date}`,
    dbOffline: "Offline database available",
    dbOnlineOnly: "No offline database, online only",
    updateButton: "Update database",
    updating: "Updating\u2026",
    updateUnavailable: "Update not available in this build",
    updateDownloading: "Downloading\u2026",
    updateExtracting: "Extracting\u2026",
    updateError: (msg) => `Update failed: ${msg}`
  },
  materialEditor: {
    title: "Material Editor",
    importDialogTitle: "Import materials",
    importDialogSummary: (ok, bad) => `${ok} material(s) read` + (bad ? `, ${bad} file(s) could not be read` : ""),
    importColMaterial: "Material",
    importColProgram: "Program",
    importColType: "Type",
    importColGroup: "Group",
    importProgramName: { tfcalc: "TFCalc", macleod: "Essential Macleod", optilayer: "OptiLayer" },
    importTypeTable: (n) => `Table, ${n} point(s)`,
    importTypeSampled: (n, from) => `Table, ${n} points (sampled from ${from})`,
    importTypeTerms: (name, n) => `${name}, ${n} term(s)`,
    importTypeK: (k) => `k: ${k}`,
    importUnitTfcalc: "TFCalc wavelengths",
    importUnitMacleod: "Essential Macleod wavelengths",
    importUnitAuto: "from database",
    importInternalTransmittance: "Internal transmittance table not imported",
    importNegativeK: (n) => `${n} point(s) with k below zero. Calculations read k = 0 there; the table is imported as written.`,
    importPreviewEmpty: "Select a material to preview it",
    importSelectAll: "All",
    importSelectNone: "None",
    importFailedFiles: "Files that could not be read",
    importInto: "Into catalog",
    importButton: (n) => `Import ${n}`,
    importCancel: "Cancel",
    importSourceFile: "File",
    importedCatalogDefault: "Imported materials",
    importAddFiles: "Add files\u2026",
    importNewCatalogName: "New catalog name",
    nkAtLabel: "n, k at \u03BB (nm)",
    nkAtOutOfRange: "outside the stated range",
    negativeKCell: "k below zero: calculations read k = 0 here",
    negativeKRows: (n) => `${n} row(s) with k below zero. Calculations and the chart read k = 0 there; the rows stay as typed.`,
    addTerm: "Add term",
    importUnsupportedFile: "Unsupported file type",
    unknownError: "Unknown error",
    importSuccess: (name, n) => `Imported catalog "${name}" (${n} materials)`,
    agfRejected: (list) => `Not imported, the dispersion formula is not one TFStudio evaluates: ${list}`,
    importFilesSuccess: (n, name) => `Imported ${n} material(s) into "${name}"`,
    importTargetNew: "\uFF0B New catalog",
    nkTable: "n, k data",
    nkTableSampled: "n, k data (sampled)",
    importError: (msg) => `Import error: ${msg}`,
    removeCatalog: "Delete catalog",
    searchPlaceholder: "Search materials\u2026",
    allCatalogs: "All catalogs",
    noMaterials: "No materials found",
    selectMaterial: "Select a material to view details",
    colorLabel: "Color",
    colorAuto: "Auto",
    colorAutoTip: "Automatic: color derived from the refractive index",
    colorTip: "Click to change color",
    formula: "Dispersion formula",
    coefficients: "Coefficients",
    lambdaRange: "\u03BB range",
    nd: "n_d",
    vd: "V_d",
    density: "Density",
    comment: "Comment",
    chartTitle: "Refractive index vs wavelength",
    fitResidual: "Fit residual",
    chartN: "n(\u03BB)",
    chartK: "k(\u03BB)",
    wavelengthNm: "Wavelength (nm)",
    status: (s) => ["Standard", "Preferred", "Obsolete", "Special", "Melt"][s] || "Unknown",
    newCatalog: "New catalog",
    newCatalogPrompt: "Name for the new catalog:",
    newCatalogDefault: "My catalog",
    catalogExists: "A catalog with this name already exists",
    renameCatalog: "Rename catalog",
    renameCatalogPrompt: (name) => `Rename "${name}" to:`,
    renameSuccess: (name) => `Renamed to "${name}"`,
    catalogLabel: "Catalog",
    catalogMenuTip: "Catalog actions",
    menuRenameCatalog: "Rename\u2026",
    menuDuplicateCatalog: "Duplicate\u2026",
    menuDeleteCatalog: "Delete",
    menuNewEmptyCatalog: "New empty catalog\u2026",
    menuNewAgfCatalog: "New catalog from Zemax AGF\u2026",
    materialCount: (n) => `${n} material${n === 1 ? "" : "s"}`,
    addMaterials: "Add",
    addMaterialsTip: "Add materials",
    addBlankMaterial: "Blank material",
    addFromRii: "From refractiveindex.info\u2026",
    addFromFiles: "From TFCalc, Macleod or OptiLayer files\u2026",
    newMaterialPickTitle: "New material in\u2026",
    copyToCatalog: "Copy to my catalog\u2026",
    copyToCatalogNoTarget: "Create a user catalog first",
    designCatalog: "This design",
    designMaterialAbsent: "No catalog on this computer holds this material, so the design is computed with the copy it carries. Copy to my catalog makes an editable material of it under a new ID; the design keeps this copy until you pick the new material for its layers.",
    designMaterialConflict: (catalog) => `The catalog "${catalog}" on this computer holds another material under this ID, so the design is computed with the copy it carries, and that catalog's material is not offered for its layers. Copy to my catalog makes an editable material of this copy under a new ID; to use the catalog's material instead, copy that one and pick the copy.`,
    saveMaterial: "Save material",
    revert: "Revert",
    unsavedChanges: "Unsaved changes",
    deleteMaterial: "Delete",
    materialName: "Name",
    materialId: "ID",
    materialIdTip: "Made from the name when the material is first saved. Designs refer to a material by its ID, so it stays the same after that.",
    lambdaMinLabel: "\u03BB min (nm)",
    lambdaMaxLabel: "\u03BB max (nm)",
    typeTabular: "Tabular",
    typeFormula: "Formula",
    addRow: "Add row",
    sortRows: "Sort",
    noRows: "No data. Add rows to build a tabular material.",
    formulaLabel: "Formula",
    formulaSources: { zemax: "Zemax", general: "General series and OptiLayer", rii: "refractiveindex.info" },
    kTableLabel: "k table (optional)",
    dispersionFit: "Smooth dispersion fit",
    fit: "Fit",
    refit: "Refit",
    removeFit: "Remove fit",
    fitRangeMin: "Fit from (nm)",
    fitRangeMax: "Fit to (nm)",
    fitHint: "The fit belongs to this material and covers the range above, which is not the validity range at the top of the form. Outside it the table is read as it stands. Residuals remain visible.",
    fitFromMeasurement: (source) => `Fitted to ${source} rather than to a table of n and k, so it has no residual against one. Its residual is against the measurement, in the window that produced it.`,
    fitWideBand: (decades) => `This range covers ${decades} decades of photon energy. No single model holds free-electron behaviour, an interband edge and the transparent region at once, so a fit over all of it is poor everywhere.`,
    fitTryRange: (low, high) => `Try ${low}-${high} nm`,
    fitSuggestion: (low, high, residual) => `${low}-${high} nm, the range the design is evaluated over, fits to n RMS ${residual}.`,
    fitUseRange: "Use this range",
    fitPinnedParameters: (labels) => `Left on a bound, so the fit wanted to go further and could not: ${labels}. A value on a bound is the limit, not the material.`,
    fitFlatOscillators: (numbers) => `Oscillator ${numbers} changes n across this range by less than the residual, so the data cannot tell it from \u03B5\u221E.`,
    fitEdgeSteps: (steps) => `Where the fit hands over to the table, n and k step by the fit minus the table: ${steps}.`,
    saveSuccess: (name) => `Saved "${name}"`,
    deleteConfirm: (name) => `Delete material "${name}"?`,
    deleteCatalogConfirm: (name) => `Delete catalog "${name}" and all its materials?`,
    catalogSaveFailed: (name, error) => `Catalog "${name}" was not saved: ${error}. The next edit of this catalog tries again; until a save works, its changes are lost when TFStudio closes.`,
    catalogDeleteFailed: (name, error) => `Catalog "${name}" could not be deleted: ${error}. It comes back at the next start.`,
    catalogFilesUnreadable: (files) => `These catalog files could not be read and were left out: ${files}`,
    materialChangedElsewhere: (name) => `${name} was changed in another copy of TFStudio after this one loaded the catalog. Replace it with the version here?`,
    replaceChangedMaterial: "Replace",
    discardDraftConfirm: (name) => `Discard the unsaved changes to "${name}"?`,
    discardDraft: "Discard",
    usedByDesigns: (count) => count === 1 ? "1 design uses it and keeps its own copy." : `${count} designs use it, and each keeps its own copy.`,
    validationNoName: "Name is required",
    validationBadId: "ID must contain only letters, numbers, hyphens and underscores",
    validationDuplicateId: (id) => `ID "${id}" already exists in this catalog`,
    duplicateCatalog: "Duplicate catalog",
    duplicateCatalogPrompt: (name) => `Duplicate "${name}". Name for the new catalog:`,
    duplicateCatalogName: (name) => `${name} copy`,
    duplicateSuccess: (name, n) => `Created "${name}" (${n} materials)`,
    duplicateError: "Could not duplicate catalog",
    copyMaterial: "Copy",
    copyMaterialTip: "Copy this material into another catalog",
    copyToCatalogTitle: (name) => `Copy "${name}" to\u2026`,
    copyMaterialDone: (name, cat) => `Copied "${name}" \u2192 ${cat}`,
    dataTypeLabel: "Data type",
    dataTypeHintTabular: "Stores a \u03BB / n / k table only",
    dataTypeHintFormula: "Stores a dispersion formula (n) + optional \u03BB / k table (absorption)",
    interpLabel: "Between the table points",
    interpPchip: "Shape-preserving cubic",
    interpLinear: "Linear",
    interpHint: "Sets the curve between the points and every derivative taken from it: spectra, phase, GD and GDD, the optimizer. Essential Macleod and TFCalc read a table linearly; a material imported from them keeps that.",
    nkTab: "n & k",
    mechanicalTab: "Mechanical",
    mechanicalHint: "Thermo-mechanical constants of the material. Blank means unknown, and the stress calculations leave out what needs it: a film with no intrinsic stress carries none in the film force, and a missing reference temperature reads as the deposition temperature. Stress is tensile positive.",
    mechanicalNone: "No mechanical constants stored for this material.",
    mechanicalFields: {
      youngsModulusGPa: "Young's modulus",
      poissonsRatio: "Poisson's ratio",
      linearExpansionPerK: "Linear expansion",
      dnDtPerK: "dn/dT",
      intrinsicStressMPa: "Intrinsic stress",
      referenceTemperatureC: "Reference temperature",
      surfaceEnergyJm2: "Surface energy"
    },
    mechanicalBounds: {
      positive: "must be above zero",
      poisson: "must be between -1 and 0.5",
      nonNegative: "cannot be negative"
    },
    validationMechanicalNumber: (field) => `${field} is not a number`,
    validationMechanicalBound: (field, rule) => `${field} ${rule}`
  },
  // A smooth dispersion fit as the Material Editor and n,k Characterization
  // name it. Symbols such as A1 or ωp stay as they are.
  dispersionFit: {
    models: { cauchy: "Cauchy", sellmeier: "Sellmeier", drude: "Drude", "drude-lorentz": "Drude-Lorentz" },
    terms: (model, count) => `${count}-term ${model}`,
    drudeLorentz: (count) => `Drude-Lorentz (${count} ${count === 1 ? "oscillator" : "oscillators"})`,
    urbachExtinction: "Urbach k",
    noExtinction: "k = 0",
    name: (index, extinction, from, to, unit) => `${index}; ${extinction}, ${from}-${to} ${unit}`,
    metalName: (model, from, to, unit) => `${model}, ${from}-${to} ${unit}`,
    lambdaIn: (unit) => `\u03BB in ${unit}`,
    residual: (quantity, rms, max) => `${quantity} residual: RMS ${rms}, max ${max}`,
    errors: {
      tooFewRows: "At least four tabulated rows are required for a fit.",
      tooFewInRange: "The selected fit range contains fewer than four rows.",
      cauchySingular: "Cauchy fit is singular for the selected data range.",
      urbachSingular: "Urbach fit is singular for the selected data range."
    }
  },
  nkCharacterization: {
    noCurves: "Import a measurement first: R and T in Measured Spectra, \u03A8 and \u0394 in Measured Ellipsometry.",
    noPhotometry: "This design holds no measured R or T. Import a spectrum in Measured Spectra, or switch back to \u03A8 / \u0394.",
    noEllipsometry: "This design holds no measured \u03A8 or \u0394. Import a pair in Measured Ellipsometry, or switch back to T / R.",
    noCurve: "none",
    searchCurves: "Search measured curves\u2026",
    noMatchingCurves: "No matching curves",
    run: "Extract",
    running: "Working\u2026",
    runHint: "Derive n, k and thickness from the selected curves.",
    stop: "Stop",
    stopHint: "Stop the extraction. It runs off the interface, so the window stays usable while it works.",
    progress: {
      held: "Fitting at the entered thickness\u2026",
      scan: "Scanning trial thicknesses\u2026",
      ranking: (done, total) => `Comparing trial thicknesses, ${done} of ${total}\u2026`,
      final: "Refining the best fit\u2026",
      points: "Solving the points beside the model\u2026"
    },
    elapsed: (seconds) => `${seconds} s`,
    notRunYet: "Choose the measured curves, then press Extract.",
    stale: "A setting changed after this result was produced. Extract again.",
    results: "Results",
    viewConstants: "n and k",
    viewFit: "Fit",
    viewResidual: "Residual",
    photometry: "T / R",
    ellipsometry: "\u03A8 / \u0394",
    measured: "measured",
    calculated: "calculated",
    pointwiseIndex: "n per wavelength",
    pointwiseExtinction: "k per wavelength",
    residualAxis: "calculated \u2212 measured (%)",
    residualAxisDegrees: "calculated \u2212 measured (\xB0)",
    indexModel: "Index model",
    substrate: "Substrate",
    substrateThickness: "Substrate d",
    deltaConvention: "\u0394 convention",
    deltaAzzam: "Azzam\u2013Bashara",
    deltaReversed: "360\xB0 \u2212 \u0394",
    range: "\u03BB range",
    thickness: "Film",
    thicknessSolve: "Solve",
    thicknessHold: "Hold",
    thicknessSolveHint: "Find the film thickness from the measurement.",
    thicknessHoldHint: "Keep the thickness below and fit only the optical constants.",
    thicknessHint: "Approximate film thickness. Needed when the measurement holds no interference fringes to read one from.",
    thicknessSolveNote: "The thickness is searched between half and one and a half times the value above, so it has to be the right film to within about a third. A transmittance with interference fringes reads the thickness off them instead and ignores it.",
    thicknessHoldNote: "The value above is held exactly and only n and k are fitted.",
    thicknessHeld: "held",
    thicknessAssumed: "assumed; thickness not determined",
    thicknessUncertaintyUnavailable: "uncertainty unavailable",
    models: {
      cauchy: "Cauchy",
      sellmeier: "Sellmeier",
      "drude-lorentz": "Drude-Lorentz (metal)"
    },
    columnQuantity: "Quantity",
    columnValue: "Value",
    rowThickness: "Film thickness",
    rowModel: "Model",
    rowResidual: (quantity) => `Residual in ${quantity}`,
    rowIndexRange: "n across the range",
    rowExtinctionRange: "k across the range",
    rowResolvableExtinction: "Smallest k this measurement resolves",
    rowSolvedPoints: "Wavelengths solved",
    rowEnvelopeThickness: "Thickness from the fringes",
    rowCorrelation: "Strongest parameter correlation",
    modelParameter: "Parameter",
    rms: "RMS",
    max: "max",
    fringes: "fringes",
    save: "Save as material",
    saveTitle: "Save characterized material",
    saveHint: "Store the extracted n and k as a user material.",
    saveAndOpen: "Save and open design",
    openDesign: "Open as design",
    openDesignHint: "Create a design holding this film on the substrate and evaluation mode it was characterized on, with the measured curves it was fitted to.",
    openDesignNoFolder: "Select a project folder to create the design in.",
    previewTitle: "Material preview",
    previewSampled: (from, to, points) => `${from}-${to} nm, ${points} points`,
    previewLambda: "\u03BB (nm)",
    materialName: "Material name",
    catalog: "Catalog",
    newCatalog: "Create new catalog\u2026",
    catalogName: "New catalog name",
    cancel: "Cancel",
    saveError: "Could not save the material.",
    saved: (name, catalog) => `Saved ${name} \u2192 ${catalog}`,
    resampled: (list) => `${list} was resampled onto the other curve's wavelengths.`,
    materialMissing: (names) => `Material data for ${names} is not available, so the film cannot be fitted. Pick another substrate in Settings, or replace the material in the design.`,
    warnings: {
      risingExtinction: "The extracted k rises toward longer wavelengths. A film absorbs at its band edge, so k should fall. A rising k usually means the film is inhomogeneous or the measurement carries a scale error, and the calculated spectrum will match the data either way.",
      anomalousDispersion: "The fitted n rises toward longer wavelengths. This film absorbs nowhere in the range, so its index should fall across all of it. The turn is normally at an end of the range, where the fringes run out and the measurement stops fixing the index: narrow the \u03BB range to the part the fringes cover, or check that the range does not run past the data of the materials the measurement came from.",
      indexOutOfRange: "The fitted index leaves the range a real film can have somewhere inside the fit range.",
      extinctionOutOfRange: "The fitted k leaves the values a real film can have. The absorption model has run away rather than the film being unusual, so do not save this material. Read the residual to see how far the model is from the measurement.",
      energyExcess: "The measured reflectance and transmittance add to more than one, which is a calibration fault rather than a film.",
      modelMismatch: "The smooth dispersion model does not reproduce the selected wavelength range within measurement accuracy. Narrow the \u03BB range or choose another model before saving this material.",
      thicknessUnresolved: "The calculated spectrum is insensitive to thickness near the entered value. That value was kept as an assumption while fitting n and k; thickness was not measured. Use an independent thickness measurement.",
      extinctionFromReflectanceOnly: "k was fitted from a reflectance alone. Reflectance barely responds to absorption, so this value is not measured."
    },
    errors: {
      noCurves: "Select at least one measured curve.",
      ellipsometryPair: "Select both \u03A8 and \u0394 from the same measurement.",
      ellipsometryNormalIncidence: "\u03A8 and \u0394 carry nothing about the film at normal incidence. Set the angle of incidence on both curves in Measured Ellipsometry to the angle the ellipsometer used.",
      noOverlap: "The chosen curves share no wavelength range.",
      tooFewPoints: "Fewer than eight measured points in the range.",
      thicknessUndetermined: "The measurement holds no interference fringes, so the thickness cannot be read from it. Enter an approximate film thickness in the settings.",
      noThickness: "Enter the film thickness to hold.",
      notInvertible: "The optical constants could not be solved at any wavelength.",
      singleSurfaceSpectrum: "These curves are of the coated surface alone, with no rear face. A witness has one, and it is worth about four percentage points of reflectance on glass, so the two do not invert to the same film. If the curves came from an Optical Evaluation export, export the design again with the whole-slab evaluation rather than FRONT or BACK.",
      noModel: "No dispersion model could be fitted to the extracted constants.",
      failed: "The extraction failed."
    }
  },
  materialPicker: {
    searchPlaceholder: "Search\u2026",
    allCatalogs: "All",
    designCatalog: "This design"
  },
  meritFunctionEditor: {
    noOperandsFound: "No operands found",
    title: "Merit Function Editor",
    mfLabel: "MF:",
    omfLabel: "OMF:",
    omfTip: "Optical merit, excluding thickness constraints (MNT/MXT/TT/STR)",
    noOperands: 'No operands. Use the wizard above, or "+ Add" below.',
    // What a DMFS header row with no text of its own reads.
    defaultDmfs: "Default merit function",
    evaluationError: "Error",
    envAll: "All",
    envTip: "The environment this row is scored in: All, or one of them",
    envGone: "(no such environment)",
    envGoneTip: "This row names an environment the design does not have, so it is scored nowhere",
    currentIn: (n) => `Current (${n})`,
    currentInTip: (n, name) => name ? `Value in environment ${n}, ${name}, the current one` : `Value in environment ${n}, the current one`,
    notScoredIn: (n) => `This row is not scored in environment ${n}`,
    residualSlack: "Slack",
    residualRms: "RMS deviation",
    residualDifference: "Current \u2212 target",
    measuredPairOff: (missing) => `${missing} of this measurement is switched off. \u03A8 or \u0394 alone leaves the thicknesses under-determined.`,
    measuredPairGone: (missing) => `${missing} of this measurement is no longer in the table. \u03A8 or \u0394 alone leaves the thicknesses under-determined.`,
    measuredLevelFree: "level free: scores the shape, not the level",
    measuredPoints: (n) => `${n} points`,
    refDeleted: "(deleted)",
    refDeletedTip: "Referenced operand was deleted",
    refPick: "(pick\u2026)",
    refPickTip: "Pick an operand to reference",
    customIntegralTip: (desc) => `Custom integral (${desc}). Pick a saved preset to replace it.`,
    commentPlaceholder: "Comment\u2026",
    curveRefPick: "(pick a curve\u2026)",
    curveRefGone: "(curve deleted)",
    curveRefTip: "The curve block this row is measured against",
    totalPhaseScope: (side) => `Total merit mode: R/T operands score the whole element. Phase, GD, GDD, and TOD operands score the ${side} coating only.`,
    addComment: "Comment",
    addOperand: "Add",
    deleteOperand: "Delete",
    moveUp: "\u2191",
    moveDown: "\u2193",
    clearTable: "Clear",
    clearTableTip: "Remove all operands from the table",
    clearConfirm: "Clear all operands from the merit function table?",
    evaluating: "Computing cone response\u2026",
    evaluationFailed: "Cone-response calculation failed.",
    provisionalTip: "Read at the default steps for now; the value at the rows' own Steps follows when it is worked out, or when the optimizer run stops.",
    // .tfsm preset persistence
    loadMf: "Load MF",
    saveMf: "Save MF\u2026",
    appendToTable: "Append to the table instead of replacing it",
    presetRows: (count) => `${count} rows`,
    contextMenu: {
      title: "Operand menu",
      copyCell: "Copy cell",
      pasteCell: "Paste cell",
      copyCells: "Copy cells",
      pasteCells: "Paste into cells",
      cutOperand: (count) => count > 1 ? `Cut ${count} operands` : "Cut operand",
      copyOperand: (count) => count > 1 ? `Copy ${count} operands` : "Copy operand",
      pasteOperand: "Paste operand",
      insertOperand: "Insert operand",
      insertOperandAfter: "Insert operand after",
      duplicateOperand: (count) => count > 1 ? `Duplicate ${count} operands` : "Duplicate operand",
      deleteOperand: (count) => count > 1 ? `Delete ${count} operands` : "Delete operand"
    },
    diskTip: "User-saved merit functions from Documents\\TFStudio\\MeritFunctions\\",
    diskEmpty: "(no saved merit functions)",
    load: "Load",
    deleteTip: "Delete the selected saved merit function",
    saveTip: "Save the current MF table as a reusable preset",
    savePresetPrompt: "Save merit function as:",
    savedAs: "Saved as",
    saveError: "Save failed",
    loaded: "Loaded",
    loadError: "Load failed",
    deleted: "Deleted",
    confirmDelete: "Delete preset",
    confirmReplace: (name) => `A merit function named "${name}" already exists. Replace it?`,
    noOpsToSave: "Add at least one operand first.",
    operandTypes: {
      // ── Optical, single λ ────────────────────────────────────────────────
      T: { label: "T: Transmission", group: "optical" },
      TS: { label: "TS: Transmission, s-pol", group: "optical" },
      TP: { label: "TP: Transmission, p-pol", group: "optical" },
      R: { label: "R: Reflection", group: "optical" },
      RS: { label: "RS: Reflection, s-pol", group: "optical" },
      RP: { label: "RP: Reflection, p-pol", group: "optical" },
      A: { label: "A: Absorption", group: "optical" },
      AS: { label: "AS: Absorption, s-pol", group: "optical" },
      AP: { label: "AP: Absorption, p-pol", group: "optical" },
      // ── Range-average ────────────────────────────────────────────────────
      TAV: { label: "TAV: Avg Transmission over band (single target)", group: "range" },
      RAV: { label: "RAV: Avg Reflection over band (single target)", group: "range" },
      AAV: { label: "AAV: Avg Absorption over band (single target)", group: "range" },
      // ── Continuous per-λ target (flat or linear ramp, start→end) ─────────
      TGT: { label: "TGT: T spectral target over band (flat or ramp)", group: "rangetarget" },
      RGT: { label: "RGT: R spectral target over band (flat or ramp)", group: "rangetarget" },
      AGT: { label: "AGT: A spectral target over band (flat or ramp)", group: "rangetarget" },
      MCURVE: { label: "MCURVE: Measured curve snapshot", group: "misc" },
      // ── Weighted-integral (source × detector) ────────────────────────────
      TIW: { label: "TIW: Weighted Integral T (source \xD7 detector)", group: "integral" },
      RIW: { label: "RIW: Weighted Integral R (source \xD7 detector)", group: "integral" },
      AIW: { label: "AIW: Weighted Integral A (source \xD7 detector)", group: "integral" },
      RCOL: { label: "RCOL: Reflected color", group: "color" },
      TCOL: { label: "TCOL: Transmitted color", group: "color" },
      // ── Worst-case (min/max over band) ───────────────────────────────────
      TMN: { label: "TMN: Worst-case Min T over band (T \u2265 target)", group: "worst" },
      RMN: { label: "RMN: Worst-case Min R over band", group: "worst" },
      AMN: { label: "AMN: Worst-case Min A over band", group: "worst" },
      TMX: { label: "TMX: Worst-case Max T over band", group: "worst" },
      RMX: { label: "RMX: Worst-case Max R over band (R \u2264 target)", group: "worst" },
      AMX: { label: "AMX: Worst-case Max A over band (A \u2264 target)", group: "worst" },
      // ── In dB or optical density ─────────────────────────────────────────
      TDB: { label: "TDB: T at \u03BB in dB", group: "log" },
      TDBMN: { label: "TDBMN: Min T over band in dB (T \u2265 target, insertion loss)", group: "log" },
      TDBMX: { label: "TDBMX: Max T over band in dB (T \u2264 target, isolation)", group: "log" },
      RDBMX: { label: "RDBMX: Max R over band in dB (R \u2264 target, return loss)", group: "log" },
      ODMN: { label: "ODMN: Min optical density over band (OD \u2265 target, blocking)", group: "log" },
      PPEF: { label: "PPEF: Peak-to-peak error against a curve block, dB (\u2264 target)", group: "log" },
      // ── Phase / field (degrees, fs, fs², |E|²) ───────────────────────────
      PSI: { label: "PSI: Ellipsometric \u03A8 at \u03BB (deg)", group: "phase" },
      DEL: { label: "DEL: Ellipsometric \u0394 at \u03BB (deg)", group: "phase" },
      TANPSI: { label: "TANPSI: tan \u03A8 at \u03BB (ellipsometer-native)", group: "phase" },
      COSDEL: { label: "COSDEL: cos \u0394 at \u03BB (ellipsometer-native)", group: "phase" },
      PR: { label: "PR: Reflection phase shift at \u03BB (deg)", group: "phase" },
      PT: { label: "PT: Transmission phase shift at \u03BB (deg)", group: "phase" },
      DPR: { label: "DPR: Reflection differential phase p\u2212s (deg)", group: "phase" },
      DPT: { label: "DPT: Transmission differential phase p\u2212s (deg)", group: "phase" },
      GD: { label: "GD: Reflection group delay at \u03BB (fs)", group: "phase" },
      GDT: { label: "GDT: Transmission group delay at \u03BB (fs)", group: "phase" },
      GDD: { label: "GDD: Group-delay dispersion at \u03BB (fs\xB2)", group: "phase" },
      GDDT: { label: "GDDT: Transmission GDD at \u03BB (fs\xB2)", group: "phase" },
      TOD: { label: "TOD: Reflection third-order dispersion (fs\xB3)", group: "phase" },
      TODT: { label: "TODT: Transmission third-order dispersion (fs\xB3)", group: "phase" },
      GDFLAT: { label: "GDFLAT: Flat GD target over band (RMS, fs)", group: "phase" },
      GDTFLAT: { label: "GDTFLAT: Flat transmission GD (RMS, fs)", group: "phase" },
      GDDFLAT: { label: "GDDFLAT: Flat GDD target over band (RMS, fs\xB2)", group: "phase" },
      GDDTFLAT: { label: "GDDTFLAT: Flat transmission GDD (RMS, fs\xB2)", group: "phase" },
      TODFLAT: { label: "TODFLAT: Flat reflection TOD (RMS, fs\xB3)", group: "phase" },
      TODTFLAT: { label: "TODTFLAT: Flat transmission TOD (RMS, fs\xB3)", group: "phase" },
      EFMX: { label: "EFMX: Peak |E|\xB2 in coating (minimize)", group: "phase" },
      // ── Zemax math operands (reference another row by stable id) ──────────
      OPGT: { label: "OPGT: Operand \u2265 target (one-sided, refs another row)", group: "math" },
      OPLT: { label: "OPLT: Operand \u2264 target (one-sided, refs another row)", group: "math" },
      OPVA: { label: "OPVA: Operand equals target (two-sided equality)", group: "math" },
      ABSO: { label: "ABSO: |operand| equals target", group: "math" },
      ABGT: { label: "ABGT: |operand| \u2265 target (one-sided)", group: "math" },
      ABLT: { label: "ABLT: |operand| \u2264 target (one-sided)", group: "math" },
      DIFF: { label: "DIFF: operand1 \u2212 operand2 equals target", group: "math" },
      SUMM: { label: "SUMM: operand1 + operand2 equals target", group: "math" },
      PROD: { label: "PROD: operand1 \xD7 operand2 equals target", group: "math" },
      CONS: { label: "CONS: constant for math rows, value equals target", group: "math" },
      // ── Argmax/argmin-wavelength (returns λ at extremum, in nm) ──────────
      MXWT: { label: "MXWT: \u03BB of max T over band (Pol via column)", group: "argwave" },
      MXWR: { label: "MXWR: \u03BB of max R over band (Pol via column)", group: "argwave" },
      MXWA: { label: "MXWA: \u03BB of max A over band (Pol via column)", group: "argwave" },
      MNWT: { label: "MNWT: \u03BB of min T over band (Pol via column)", group: "argwave" },
      MNWR: { label: "MNWR: \u03BB of min R over band (Pol via column)", group: "argwave" },
      MNWA: { label: "MNWA: \u03BB of min A over band (Pol via column)", group: "argwave" },
      // ── Thickness and stress ─────────────────────────────────────────────
      TT: { label: "TT: Total physical thickness of all layers (nm)", group: "thick" },
      STR: { label: "STR: Film stress force \u03A3\u03C3d (N/m)", group: "thick" },
      MNT: { label: "MNT: Min Thickness constraint (\u2265 nm)", group: "thick" },
      MXT: { label: "MXT: Max Thickness constraint (\u2264 nm)", group: "thick" },
      // ── Comment ──────────────────────────────────────────────────────────
      BLNK: { label: "BLNK: Blank/comment row (no effect on MF)", group: "misc" }
    },
    cols: {
      type: "Type",
      env: "Env",
      lambdaLayer: "\u03BB / Layer",
      endDefault: "End *",
      aoi: "AOI (\xB0)",
      pol: "Pol",
      target: "Target",
      weight: "Weight",
      current: "Current",
      contribution: "% of MF\xB2",
      lamStart: "\u03BB Start",
      lamEnd: "\u03BB End",
      comment: "Comment",
      cmp: "Cmp",
      layer1: "Layer 1",
      layer2: "Layer 2",
      integral: "Integral",
      color: "Color",
      illObs: "ILL-OBS",
      refOp: "Ref Op#",
      refOp1: "Ref Op#1",
      refOp2: "Ref Op#2",
      curveRef: "Curve",
      flag: "Flag",
      step: "Step"
    },
    selectedRows: (n) => `${n} selected`,
    stepFlagTip: "Search step of a row that looks for a peak, or the grid step of a band row: 1 = 1 nm, 2 = 0.1 nm, 3 = 0.01 nm, 4 = 0.001 nm, and a negative number is a step in nm, -0.25 for 0.25 nm. Peaks closer than about two steps can read as one. A band row at 0 takes its grid from the design's fringes, no more than 2 nm apart, which can step over a narrow pass band; a step coarser than the fringes is faster, but lets a run move fringes between samples. Steps 3 and 4 over a wide band slow the table and runs.",
    illObsTip: "Illuminant and observer",
    colorLuminous: "Y (luminous, %)",
    colorPurity: "Purity",
    operandGroups: {
      optical: "Optical, single \u03BB",
      range: "Band average (single target)",
      rangetarget: "Spectral target (continuous, start\u2192end)",
      integral: "Weighted integral",
      color: "Color",
      worst: "Worst-case (band)",
      log: "In dB or optical density",
      phase: "Phase / field (\u03A8, \u0394, GD, |E|\xB2)",
      math: "Math (refs other rows)",
      argwave: "Argmax/min wavelength (nm)",
      thick: "Thickness and stress",
      misc: "Comment"
    },
    comparisonTitles: {
      TT: { le: "Total thickness \u2264 target (max)", ge: "Total thickness \u2265 target (min)", eq: "Total thickness = target" },
      STR: { le: "Film force \u2264 target", ge: "Film force \u2265 target", eq: "Film force = target" }
    },
    stressSymmetric: "Symmetric coating: the two sides pull equally and the film force is zero whatever the layers do, so the STR row steers nothing",
    stressMissing: (n) => `${n} material${n === 1 ? "" : "s"} on this coating state${n === 1 ? "s" : ""} no intrinsic stress and add${n === 1 ? "s" : ""} nothing to the STR row; enter one on the Mechanical tab of the Material Editor`,
    wizard: {
      title: "Merit function wizard",
      env: "Env",
      envTip: "The environment the generated rows are scored in. The header and the thickness limits are scored in every environment.",
      collapse: "Collapse the wizard",
      expand: "Expand the wizard",
      presetLabel: "Preset",
      presetBox: "Preset",
      angleBox: "Angle and target",
      limitsBox: "Thickness limits",
      layersLabel: "Layers",
      totalLabel: "Total",
      preview: (count, types) => `${count} rows: ${types}`,
      colorBox: "Target",
      illuminant: "Illuminant",
      observer: "Observer",
      colors: "Colors",
      pick: "Pick\u2026",
      // The colour rows a Color preset block writes: their type, the quantities
      // they score and how many targets they hold, as RCOL x, y and Y for 2 targets.
      colorRows: (type, quantities, n) => `${type} ${quantities.length > 1 ? `${quantities.slice(0, -1).join(", ")} and ${quantities.at(-1)}` : quantities.join("")} for ${n} target${n === 1 ? "" : "s"}`,
      pairs: {
        lam: "\u03BB range (nm)",
        stop: "Stop (nm)",
        pass: "Pass (nm)",
        lowStop: "Low stop (nm)",
        highStop: "High stop (nm)",
        lowPass: "Low pass (nm)",
        highPass: "High pass (nm)",
        rsRp: "Rs / Rp (%)",
        tRange: "T start / end",
        statement: "Target"
      },
      typeLabel: "Type",
      advanced: "Advanced (AOI, pol, constraints)",
      aoiRange: "AOI (\xB0)",
      aoiSteps: "AOI steps",
      pol: "Pol",
      generate: "Generate",
      startRow: "Start at row",
      startRowTip: "Row (1-based) where the generated block begins. Rows before it are kept; everything from this row down is replaced by the new block. Defaults to the end so successive generations stack into separate DMFS blocks.",
      willReplace: 'Keeps rows before "Start at row" and replaces everything from that row down with the generated block',
      minLabel: "Min (nm)",
      maxLabel: "Max (nm)",
      maxTotalLabel: "Max (nm)",
      targetMode: "Target",
      targetContinuous: "Continuous",
      targetDiscrete: "Discrete points",
      stepNm: "Step (nm)",
      // The words of the DMFS header row a generated block starts with. λ, nm,
      // the channel symbols and the polarization code stay as written.
      header: {
        pass: "pass",
        stop: "stop",
        aoi: "AOI",
        steps: (n) => `${n} steps`,
        pol: (pol) => `${pol} pol`,
        continuous: "continuous target",
        discrete: (step) => `discrete @${step} nm`,
        colorTargets: (n) => `${n} target${n === 1 ? "" : "s"}`
      },
      polAvg: "avg",
      // The Color preset's target editor. The coordinates' symbols (x, y, Y,
      // L*, a*, b*, u′, v′) are the same in every language.
      colorEditor: {
        title: "Color targets",
        color: "Color",
        name: "Name",
        aoi: "AOI (\xB0)",
        pol: "Pol",
        add: "Add",
        delete: "Delete",
        space: "Space",
        spaces: { xyY: "x, y, Y", Lab: "L*, a*, b*", uvY: "u\u2032, v\u2032, Y" },
        targetName: (n) => `Target ${n}`,
        hint: {
          xyY: "Click the diagram to set x and y; type Y.",
          Lab: "Click the diagram to set a* and b*; type L*.",
          uvY: "Click the diagram to set u\u2032 and v\u2032; type Y."
        },
        rings: (angles) => `The rings are the coating at ${angles.length > 1 ? `${angles.slice(0, -1).join(", ")} and ${angles.at(-1)}` : angles.join("")}.`
      },
      fieldOptions: {
        input: { gain: "Amplifier gain (dB)", target: "Target loss curve" }
      },
      pickCurve: "(pick a curve\u2026)",
      gainNone: "none loaded",
      gainImport: "Import\u2026",
      gainType: "Type\u2026",
      gainTyped: "Typed gain",
      gainImportFailed: "No table found in that file",
      openMeasuredSpectra: "Open Measured Spectra",
      curveConditions: "The rows take the curve's own angle and polarization.",
      flatteningName: (name) => `${name} flattening target`,
      curveErrors: {
        noCurve: "Pick a curve",
        noCurves: "This design has no curve for this type. Import one, or make one with New curve, in Measured Spectra",
        noGain: "Import a gain from a file, or type one with Type\u2026",
        range: "No point of the curve lies where every material has data",
        dbEmpty: "No point of the curve is above 0 %, so none has a value in dB"
      },
      categories: {
        AR: "Anti-reflection",
        HR: "Mirror / HR",
        BS: "Beamsplitter",
        EDGE: "Edge filter",
        BAND: "Bandpass / Notch",
        GRAD: "Gradient",
        INTEGRAL: "Integral / Worst-case",
        CUSTOM: "Custom target",
        CURVE: "Curve target",
        COLOR: "Color"
      },
      types: {
        BBAR: { label: "Broadband AR", tip: "Minimize R, maximize T over a band (paired R+T penalizes absorption)" },
        V_COAT: { label: "V-coat", tip: "Single-wavelength AR (R\u21920, T\u21921)" },
        DUAL_AR: { label: "Dual-wave AR", tip: "AR at two discrete wavelengths" },
        TRIPLE_AR: { label: "Triple-wave AR", tip: "AR at three discrete wavelengths" },
        BB_HR: { label: "Broadband HR", tip: "High reflector over a band (R\u21921 weighted high, T\u21920 softer)" },
        SINGLE_HR: { label: "Single-wave HR", tip: "High reflector at one wavelength" },
        DUAL_HR: { label: "Dual-wave HR", tip: "High reflector at two wavelengths" },
        TRIPLE_HR: { label: "Triple-wave HR", tip: "High reflector at three wavelengths" },
        NEUTRAL_BS: { label: "Neutral / single R", tip: "Beamsplitter: one R% target (default 50/50) on the chosen pol, paired T = complement" },
        CUSTOM_BS: { label: "Polarizing (Rs/Rp)", tip: "Beamsplitter with independent s/p reflectance (e.g. Rs=30, Rp=70), paired T targets" },
        LONGPASS: { label: "Longpass", tip: "Block short wavelengths, transmit long" },
        SHORTPASS: { label: "Shortpass", tip: "Transmit short wavelengths, block long" },
        BANDPASS: { label: "Bandpass", tip: "Transmit middle band, block low and high stops" },
        NOTCH: { label: "Notch", tip: "Transmit flanks, block a center stop band" },
        LINEAR_RAMP: { label: "Linear T ramp", tip: "Linear T target start\u2192end (continuous range-target operand, or discrete points)" },
        VIS_AR: { label: "Visible AR (photopic)", tip: "TIW with D65 \xD7 V(\u03BB): minimize photopic R, maximize photopic T" },
        SOLAR_BLOCK: { label: "Solar block", tip: "AM1.5G-weighted: minimize Tsol over the solar band (T_w \u2264 target)" },
        SOLAR_PASS: { label: "Solar pass", tip: "AM1.5G-weighted: maximize Tsol over the solar band" },
        WORST_T_MIN: { label: "T \u2265 target (worst-case)", tip: "T at every point of the band stays at or above the target" },
        WORST_R_MAX: { label: "R \u2264 target (worst-case)", tip: "R at every point of the band stays at or below the target" },
        CUSTOM_TARGET: { label: "Custom target", tip: "One channel (T/R/A) = / \u2264 / \u2265 a value across a band, at the chosen pol & AOI" },
        CURVE_TARGET: { label: "Curve", tip: "Fit a measured curve on the design, as Fit\u2026 does: one curve block, in % or in dB" },
        GAIN_FLATTENING: { label: "Gain flattening", tip: "Flatten an amplifier gain, or match a target loss curve: the shape in dB with the level free, the peak-to-peak error, and the insertion loss at the target peak" },
        COLOR_R: { label: "Reflected color", tip: "The color of R at each target's angle and polarization, picked with Pick: one RCOL row per coordinate of each target" },
        COLOR_T: { label: "Transmitted color", tip: "The color of T at each target's angle and polarization, picked with Pick: one TCOL row per coordinate of each target" }
      },
      fields: {
        channel: "Channel",
        cmp: "Compare",
        valuePct: "Value (%)",
        curveId: "Curve",
        scale: "Fit in",
        lamStart: "\u03BB start",
        lamEnd: "\u03BB end",
        lam0: "\u03BB\u2080",
        lam1: "\u03BB\u2081",
        lam2: "\u03BB\u2082",
        lam3: "\u03BB\u2083",
        rPct: "R (%)",
        rsPct: "Rs (%)",
        rpPct: "Rp (%)",
        tStart: "T start",
        tEnd: "T end",
        points: "Points",
        passStart: "Pass start",
        passEnd: "Pass end",
        stopStart: "Stop start",
        stopEnd: "Stop end",
        lowStopStart: "Low stop start",
        lowStopEnd: "Low stop end",
        highStopStart: "High stop start",
        highStopEnd: "High stop end",
        lowPassStart: "Low pass start",
        lowPassEnd: "Low pass end",
        highPassStart: "High pass start",
        highPassEnd: "High pass end",
        input: "Input",
        gain: "Gain",
        curveAoi: "AOI",
        curvePol: "Pol",
        insertionLossDb: "Insertion loss",
        ppefDb: "Peak-to-peak error"
      },
      fieldTips: {
        curveAoi: "The angle of incidence the target made from the gain is put on the design at. The rows are computed at this angle.",
        curvePol: "The polarization the target made from the gain is put on the design at. The rows are computed in it.",
        insertionLossDb: "Peak insertion loss: the most the filter may lose where the target lets the most light through. 0 asks for the least loss the coating can reach.",
        ppefDb: "Peak-to-peak error (PPEF): the highest less the lowest difference between the filter and the target curve, in dB, so a constant offset does not count. It is the number a gain flattening filter is sold on. 0 asks for the closest match the coating can reach."
      }
    }
  },
  refinement: {
    run: "Run (F5)",
    stop: "Stop",
    reset: "Reset",
    best: "Best",
    mfLabel: "MF:",
    omfLabel: "OMF:",
    omfTip: "Optical merit, excluding thickness constraints (MNT/MXT/TT/STR)",
    iterLabel: "Iter:",
    noOperands: "No operands. Open Merit Function Editor to set up targets.",
    multiStart: "Multi-start",
    multiStartTip: "Run DLS from N perturbed starting points and keep best result",
    nRestarts: "Restarts",
    maxIter: "Max iter:",
    perturbPct: "Perturb \xB1%",
    restartLabel: (i) => `Restart ${i}`,
    method: "Method:",
    tryingMethod: "method",
    stalled: "no further improvement",
    targetReached: "target reached",
    maxIterReached: "max iter",
    workerFailed: "A worker failed; the design is unchanged.",
    presampleFailed: "Could not prepare the materials for the workers.",
    iterAxis: "Iteration",
    methods: {
      cg: "Conjugate Gradient",
      dls: "Damped Least Squares",
      newton: "Newton",
      "newton-cg": "Newton-CG",
      "trust-region": "Trust-region Newton",
      sqp: "Sequential QP",
      "dls-multi": "DLS multi-start",
      de: "Differential Evolution",
      sa: "Simulated Annealing",
      all: "Try all \u2014 keep best"
    },
    methodNotes: {
      cg: "Conjugate Gradient \u2014 local, gradient-only; great for polishing a decent design / large stacks.",
      dls: "Damped Least Squares (Levenberg\u2013Marquardt) \u2014 the classic local refiner.",
      newton: 'Newton \u2014 second-order local refiner. Uses the exact analytic Hessian (J\u1D40J + curvature) when scoring a single side (Front or Back with "ignore the other side" on); uses a Gauss-Newton Hessian (J\u1D40J) for full-filter evaluation (Both / symmetric, or a single side with "ignore the other side" off). Quadratic endgame, fewest iterations.',
      "newton-cg": "Truncated Newton (Newton-CG) \u2014 matrix-free second-order; solves the Newton step by inner CG using Hessian-vector products. Scales to large stacks; works in all surface modes.",
      "trust-region": "Trust-region Newton: second-order local refiner with the same Hessian as Newton. Each step minimizes a quadratic model of the merit function within \xB1 a trust radius (nm) of the current thicknesses, and can bring several layers down to the minimum thickness in one step. The radius grows after a step the model predicted well and shrinks after a poor one. Stops once the merit function gains less than 0.01% over 6 iterations. Needle refines with it by default.",
      sqp: "Sequential QP (bounded) \u2014 Newton step with the layer thickness bounds [MNT/MXT]\u2229[Dmin,Dmax] as HARD constraints (exact bound satisfaction, no penalty tuning). Works in all surface modes.",
      "dls-multi": "DLS from N perturbed starts, keep best \u2014 escapes shallow local minima.",
      de: "Differential Evolution \u2014 global, gradient-free; for poor starts / multimodal targets (parallel).",
      sa: "Simulated Annealing \u2014 global, gradient-free; accepts uphill moves then cools.",
      all: "Run every method from the same start and keep the best result (DLS multi-start last)."
    },
    maxIterTip: "Maximum optimizer iterations (the run still stops early at convergence). Defaults to the selected method\u2019s natural budget.",
    stalledTip: "No improvement for many iterations \u2014 at a (local) minimum for this method.",
    seed: "Seed:",
    seedRandom: "random",
    seedTip: "Differential Evolution, Simulated Annealing and the multi-start perturbations draw their random numbers from this seed, so the same seed, design and settings give the same run. Leave it empty and the next run draws a new seed.",
    bestLabel: "best:",
    initLabel: "init:",
    history: {
      layers: (n) => `${n} layers`,
      seed: (n) => `seed ${n}`,
      title: "Design History",
      empty: "No history yet. Run the optimizer to record designs.",
      plot: "Plot",
      restore: "Restore",
      initial: "Initial",
      run: (n) => `Run #${n}`,
      tryAll: "Try all"
    }
  },
  globalRefinement: {
    run: "Run (F5)",
    stop: "Stop",
    reset: "Reset",
    best: "Best",
    method: "Method:",
    maxIter: "Max iter:",
    mfLabel: "MF:",
    iterLabel: "Iter:",
    noDesign: "No design selected. Open or create a design first.",
    noOperands: "No operands. Open Merit Function Editor to set up targets.",
    scopeNote: "Optimizes layer thicknesses only; it does not add or remove layers (use Needle / Gradual Evolution for that).",
    history: "Run History",
    historyEmpty: "No runs yet. Run a global method to record designs.",
    restore: "Restore",
    stalled: "no further improvement",
    targetReached: "target reached",
    maxIterReached: "max iter"
  },
  pool: {
    warn: (n) => `${n} materials selected, so scans may be slow.`,
    tooMany: (n, max) => `Too many materials (${n}) for the manual profile. Narrow the pool to ${max} or fewer.`,
    designCatalog: "This design",
    builtinCatalog: "Built-in"
  },
  // The frame the Needle, Gradual Evolution and Structural windows share.
  synthesisShell: {
    resetFront: "\u21BA Front",
    resetBack: "\u21BA Back",
    sideCol: "Side",
    sideFront: "F",
    sideBack: "B",
    layers: (n) => `${n} lyr`,
    ppefNote: "The peak-to-peak (PPEF) row is left to Refinement: the search follows the curve's shape."
  },
  needle: {
    run: "Run",
    stop: "Stop",
    reset: "Reset",
    clearHistory: "Clear history",
    runSeparator: (n) => `Run ${n}`,
    rescueRow: "Thicker start",
    best: "Best",
    smartSeed: "Smart starting design",
    smartSeedHelp: "Before optimizing, generate the canonical antireflection starting designs from the material pool, refine them all on the worker pool (off the UI thread, in parallel), and begin from the best. Your current design is always one of the candidates, so this can only match or improve the starting point, and it never blocks the interface.",
    smartSeeding: (n) => `Smart seed: refining ${n} starting designs\u2026`,
    rescueTrying: (n) => `Needle-optimal, but the design is thin: refining ${n} thicker starts\u2026`,
    rescueApplied: (f, tot) => `Restarted from a ${f}\xD7 thicker design (${tot} nm)`,
    genLabel: "Gen:",
    layersLabel: "Layers:",
    mfLabel: "MF:",
    omfLabel: "OMF:",
    omfTip: "Optical merit, excluding thickness constraints (MNT/MXT/TT/STR)",
    bestLabel: "Best:",
    noOperands: "No operands. Open Merit Function Editor to set up targets.",
    noMaterials: "No materials selected in pool.",
    noGens: "Run needle variation to see generations.",
    noScanYet: "Run to see needle scan chart.",
    materialPool: "Material Pool",
    poolAll: "All",
    poolClear: "Clear",
    advanced: "Advanced",
    settings: "Settings",
    maxLayers: "Max layers",
    targetMF: "Target MF",
    deltaNm: "Needle \u03B4 (nm)",
    dMin: "Min thickness (nm)",
    mntHint: (mnt) => `\u2260 MNT ${mnt} nm, so sub-constraint layers are possible`,
    dlsIter: "Refine iter / gen",
    mfTrend: "MF Trend",
    noTrendYet: "Run to see the merit-function trend.",
    genAxis: "Generation",
    scanPlot: "Needle Scan: \u0394MF per position",
    generations: "Accepted Improvements",
    topDesigns: "Top Designs (Pareto: fewest layers & best MF)",
    genCol: "Gen",
    layersCol: "Layers",
    mfCol: "MF",
    omfCol: "OMF",
    totCol: "TOT, nm",
    timeCol: "Time",
    dMFCol: "\u0394MF",
    matCol: "Material",
    restore: "Restore",
    status: {
      scanning: "Scanning needle positions\u2026",
      refining: (gen) => `Refining generation ${gen}\u2026`,
      noImprove: "No needle improves MF. Converged.",
      maxLayers: (n) => `Max layer count (${n}) reached.`,
      targetMet: (mf) => `Target MF reached: MF ${mf.toFixed(6)}.`,
      refiningCandidates: (n) => `Refining ${n} candidate${n > 1 ? "s" : ""} in parallel\u2026`,
      workerFailed: "A worker failed; the design is unchanged.",
      presampleFailed: "Could not prepare the materials for the workers.",
      sideReset: (side) => side === "back" ? "Back side reset." : "Front side reset."
    }
  },
  structural: {
    run: "Run",
    stop: "Stop",
    reset: "Reset",
    clearHistory: "Clear history",
    runSeparator: (n) => `Run ${n}`,
    runSeparatorSeed: (n, seed) => `Run ${n} \xB7 seed ${seed}`,
    best: "Best",
    smartSeed: "Smart starting design",
    smartSeedHelp: "Before optimizing, generate the canonical antireflection starting designs from the material pool, refine them all on the worker pool (off the UI thread, in parallel), and begin from the best. Your current design is always one of the candidates, so this can only match or improve the starting point, and it never blocks the interface. It suits antireflection targets; on other targets it can hold the search in the basin of an antireflection design, so it is off by default.",
    smartSeeding: (n) => `Smart seed: refining ${n} starting designs\u2026`,
    seed: "Random seed",
    seedRandom: "random",
    seedTip: "The mutations, the accept rolls and the reheat kicks draw their random numbers from this seed, so the same seed, design, settings and thread count give the same run. Leave it empty and the next run draws a new seed.",
    deepMode: "Deep search",
    deepModeHelp: "Open-ended exhaustive search: drop the iteration cap and the stagnation early-stop, and on stagnation REHEAT and kick the design out of its current basin (iterated local search / basin hopping) instead of finishing. Runs until you press Stop, or the time budget below, always keeping and showing the best found. Use it to grind the hard cases (e.g. constrained min-thickness) for minutes or overnight; the fast single-shot search is usually enough otherwise.",
    deepMaxMin: "Time budget (min)",
    deepMaxMinHelp: "Deep-search wallclock limit in minutes (0 = run until Stop). The search finalizes on the best design found when the budget is reached.",
    reheatLabel: "Reheat:",
    iterLabel: "Iter:",
    tempLabel: "T:",
    acceptLabel: "Acc:",
    layersLabel: "Layers:",
    mfLabel: "MF:",
    omfLabel: "OMF:",
    omfTip: "Optical merit, excluding thickness constraints (MNT/MXT/TT/STR)",
    bestLabel: "Best:",
    noOperands: "No operands. Open Merit Function Editor to set up targets.",
    noMaterials: "No materials selected in pool (needed for add / split mutations).",
    materialPool: "Material Pool",
    poolAll: "All",
    poolClear: "Clear",
    settings: "Settings",
    advanced: "Advanced",
    mutations: "Mutations",
    maxIter: "Max iterations",
    maxIterHelp: "Number of mutation\u2192refine\u2192accept iterations per run.",
    targetMF: "Target MF",
    temp0: "Start temp T\u2080",
    temp0Help: "Initial annealing temperature (dimensionless, relative to MF). Higher = more uphill moves accepted early. Cools geometrically to ~0.5% of T\u2080.",
    jitterPct: "Jitter (%)",
    jitterHelp: 'Thickness perturbation magnitude for the "perturb" mutation (\xB1 fraction of each layer).',
    refineIter: "Refine iter / step",
    dMin: "Min thickness (nm)",
    mntHintAbove: (mnt) => `Above the MNT row (${mnt} nm): no layer goes thinner than this`,
    mntHintBelow: (mnt) => `Below the MNT row: Run uses ${mnt} nm`,
    addMaxNm: "Max added (nm)",
    addMaxHelp: "Largest thickness of a newly added or inserted layer.",
    maxLayers: "Max layers",
    batchK: "Parallel proposals",
    batchKHelp: "How many mutations are proposed + refined in parallel each iteration (best is kept). One worker per proposal.",
    kindLabel: { add: "Add", remove: "Remove", split: "Split", merge: "Merge", perturb: "Perturb", seed: "Seed", baseline: "Start" },
    kindHelp: {
      add: "Insert a new random-material layer at a random position (+1 layer).",
      remove: "Remove a random unlocked layer, biased toward thin ones (\u22121 layer).",
      split: "Split a layer in two and insert a contrasting layer between (+2 layers).",
      merge: "Merge two adjacent unlocked layers into one (\u22121 layer).",
      perturb: "Jitter all unlocked thicknesses by \xB1jitter % (layer count unchanged)."
    },
    trendTitle: "MF Trend",
    noTrendYet: "Run to see the merit-function trend.",
    iterAxis: "Iteration",
    curMF: "current",
    bestMF: "best",
    generations: "Accepted Improvements",
    topDesigns: "Top Designs (Pareto: fewest layers & best MF)",
    genCol: "#",
    opCol: "Op",
    layersCol: "Layers",
    mfCol: "MF",
    omfCol: "OMF",
    totCol: "TOT, nm",
    timeCol: "Time",
    dMFCol: "\u0394MF",
    matCol: "Material",
    restore: "Restore",
    statusBaseline: "Refining baseline\u2026",
    statusRefining: (n) => `Refining ${n} proposal${n > 1 ? "s" : ""} (parallel)\u2026`,
    statusDone: "Done.",
    statusStopped: "Stopped, best design kept.",
    statusStalled: (n) => `No improvement for ${n} iterations, stopped (best kept).`,
    statusReheat: (n) => `Stagnated, reheat #${n} (basin hop)\u2026`,
    statusTimeUp: "Time budget reached, best design kept.",
    statusMaxIter: "Max iterations reached.",
    statusConverged: (mf) => `Converged MF=${mf.toFixed(6)}`,
    statusCap: "Max layers reached.",
    statusNoMut: "No applicable mutation. Adjust the enabled mutations or the pool.",
    statusRefineFailed: "Refining baseline failed.",
    statusPresampleFailed: "Could not prepare the materials for the workers.",
    statusWorkerFailed: "The optimizer workers could not start."
  },
  deepSynthesis: {
    run: "Run",
    stop: "Stop",
    reset: "Reset",
    best: "Best",
    clearHistory: "Clear history",
    runSeparator: (n) => `Run ${n}`,
    runSeparatorSeed: (n, seed) => `Run ${n} \xB7 seed ${seed}`,
    materialPool: "Material Pool",
    poolAll: "All",
    poolClear: "Clear",
    settings: "Settings",
    dMin: "Thickness floor (nm)",
    dMinHelp: "No layer goes thinner than this. Above zero the method also inserts floor-thick pairs and deletes layers held at the floor; at zero those moves are off.",
    mntHintAbove: (mnt) => `Above the MNT row (${mnt} nm): no layer goes thinner than this`,
    mntHintBelow: (mnt) => `Below the MNT row: Run uses ${mnt} nm`,
    maxLayers: "Layer cap",
    maxLayersHelp: "The most layers the synthesized side may have. The run keeps the best design within this cap.",
    phaseLabel: "Phase:",
    stepLabel: "Step:",
    roundLabel: "Round:",
    layersLabel: "Layers:",
    mfLabel: "MF:",
    bestLabel: "Best:",
    phase: { comb: "Comb", ge: "Gradual evolution", refine: "Refine", trim: "Trim", search: "Search" },
    phaseStatus: {
      comb: "Comb: refining and growing the cavity seeds\u2026",
      ge: "Gradual evolution\u2026",
      refine: "Refining the starting design\u2026",
      trim: "Trimming the start to the layer cap\u2026",
      search: "Searching the layer structure\u2026"
    },
    part: {
      newton: "Newton refine",
      gaussNewton: "Gauss-Newton refine",
      halfWave: "half-wave moves",
      comb: "comb",
      pairs: "floor pairs"
    },
    partWhy: (part, why) => `${part} (${why})`,
    partOff: (part, why) => why ? `${part} off (${why})` : `${part} off`,
    why: {
      environments: "several environments",
      surface: "merit not on one surface",
      cone: "cone",
      operands: "operand without exact curvature",
      noPassPoints: "no pass points",
      notPassStop: "targets not all pass or stop",
      passRuns: "fewer than two pass bands",
      noPeriod: "no comb period fits",
      noFloor: "no floor"
    },
    blocked: {
      locked: "A layer on the synthesized side is locked. Unlock it to run.",
      noPool: "No materials selected in the pool.",
      noOperands: "No operands. Open Merit Function Editor to set up targets."
    },
    reason: {
      target: "target reached",
      maxLayers: "layer cap reached",
      noStep: "no forced step left",
      undone: "every step undone",
      stalled: "no new best",
      enough: "little gain left",
      cycle: "back at an earlier design",
      kept: "no better design within the cap",
      stopped: "stopped",
      optimal: "needle-optimal",
      noGain: "no gain"
    },
    startKind: { ge: "gradual evolution", combGe: "comb, then gradual evolution", refined: "current design refined" },
    startNote: (kind, reason) => reason ? `start: ${kind} (${reason})` : `start: ${kind}`,
    kind: { comb: "Comb", ge: "GE", refine: "Refine", trim: "Trim", search: "Search" },
    move: {
      melt: "Melt",
      drop: "Drop",
      floor: "Floor",
      half: "Half",
      copy: "Copy",
      carve: "Carve",
      pair: "Pair",
      refine: "Refine"
    },
    trendTitle: "MF Trend",
    noTrendYet: "Run to see the merit-function trend.",
    stepAxis: "GE step, then search round",
    curMF: "current",
    bestMF: "best",
    rowsTitle: "New Best Designs",
    topDesigns: "Top Designs (Pareto: fewest layers & best MF)",
    noRows: "No designs yet. Press Run.",
    genCol: "#",
    moveCol: "Move",
    layersCol: "Layers",
    mfCol: "MF",
    totCol: "TOT, nm",
    timeCol: "Time",
    dMFCol: "\u0394MF",
    matCol: "Material",
    restore: "Restore",
    statusStopping: "Stopping, keeping the best design\u2026",
    statusStopped: "Stopped, best design kept.",
    statusStoppedEmpty: "Stopped before any design within the layer cap; the design is unchanged.",
    statusDone: (mf, n) => `Done: MF ${mf.toFixed(6)} with ${n} layers.`,
    statusNoDesign: "No design within the layer cap.",
    statusWorkerError: "A worker failed; the best design so far is kept.",
    statusPresampleFailed: "Could not prepare the materials for the workers.",
    statusNoWorker: "Could not start the worker the run needs; the design is unchanged.",
    statusFailed: (message) => `The run failed: ${message}`
  },
  needleManual: {
    noOperands: "No operands. Open Merit Function Editor to set up targets.",
    noMaterials: "No materials selected in pool.",
    materialPool: "Material Pool",
    poolAll: "All",
    poolClear: "Clear",
    settings: "Settings",
    side: "Side:",
    front: "Front",
    back: "Back",
    sideLabel: "Optimizing side:",
    deltaNm: "Probe \u03B4 (nm)",
    dMin: "Min thickness (nm)",
    profileRes: "Profile pts / layer",
    refineAfter: "Refine after insert",
    dlsIter: "Refine iterations",
    compute: "Compute P-function",
    scanningBtn: "Computing\u2026",
    scanning: "Computing P-function profile\u2026",
    picking: "Finding the starting thickness\u2026",
    scanError: "P-function scan failed (see console).",
    designChanged: "The design changed before the answer came. Compute the P-function again.",
    alreadyOptimal: "No improving needle; the design is needle-optimal.",
    scanDone: (total, improving) => `${total} candidates \xB7 ${improving} improving (\u2202MF/\u2202d < 0).`,
    profileTitle: "P-function \u2202MF/\u2202d vs depth. Click a point to pick position + material",
    depthAxis: "Stack depth",
    pAxisNote: "< 0 improves",
    previewTitle: "Insertion Preview",
    noProfile: 'Click "Compute P-function" to scan candidate materials along the stack depth.',
    clickHint: "Click a point on a curve (below the zero line = improving) to preview an insertion.",
    dNew: "d_new",
    mf0: "MF now:",
    mfPred: "MF after:",
    omf0: "OMF now:",
    omfPred: "OMF after:",
    dOMF: "\u0394OMF:",
    omfTip: "Optical merit, excluding thickness constraints (MNT/MXT/TT/STR)",
    apply: "Apply insertion",
    refining: "Refining\u2026",
    refiningStep: (step, iters, mf) => `Refining: step ${step} / ${iters}, MF ${mf.toFixed(6)}`,
    stop: "Stop",
    inserted: (m) => `Inserted ${m}.`,
    insertedRefined: (m, mf) => `Inserted ${m} + refined \u2192 MF ${mf}.`,
    geomGap: (mat, z, label) => `Insert ${mat} at z = ${z} nm, ${label}.`,
    geomIntra: (mat, k, host, d1, dn, d2) => `Insert ${mat} inside layer #${k} (${host}): split ${host} \u2192 ${d1} nm + ${mat} ${dn} nm + ${host} ${d2} nm.`,
    gapIncident: (k, name) => `at the incident interface, next to layer #${k} (${name})`,
    gapExit: (k, name) => `at the exit interface, next to layer #${k} (${name})`,
    gapSubstrate: (k, name) => `at the substrate interface, next to layer #${k} (${name})`,
    gapBare: "on the bare substrate",
    gapBetween: (a, ma, b, mb) => `between layer #${a} (${ma}) and layer #${b} (${mb})`
  },
  admittance: {
    noLayers: "No layers in active design.",
    noBackLayers: "No back-side layers in active design.",
    calcError: (message) => `Calculation error: ${message}`,
    side: "Side",
    front: "Front",
    back: "Back",
    plane: "Plane",
    planeY: "Admittance Y",
    planeGamma: "Reflection \u0393",
    wavelength: "Wavelength (nm)",
    aoi: "AOI (\xB0)",
    polarization: "Polarization",
    polAvg: "s+p",
    polS: "s",
    polP: "p",
    colLayer: "Layer",
    colMaterial: "Material"
  },
  eField: {
    noLayers: "No layers in design. Add layers to see the field profile.",
    wavelength: "Wavelength (nm)",
    aoi: "AOI (\xB0)",
    pol: "Pol",
    polS: "s",
    polP: "p",
    polAvg: "avg",
    side: "Side",
    front: "Front",
    back: "Back",
    polSuffixS: "s-pol",
    polSuffixP: "p-pol",
    polSuffixAvg: "avg",
    xAxisTitle: "Depth (nm)",
    chartTitle: "Electric Field Profile",
    quantity: "Quantity",
    // Kept short enough to sit on one line in the dropdown; the axis carries
    // the unit, and the manual spells out the 1 W/m² reference.
    quantities: {
      amplitude: "Amplitude for 1 W/m\xB2",
      fractionSquared: "Squared, % of incident",
      absoluteSquared: "Squared, absolute"
    },
    component: "Component",
    components: {
      total: "Total field",
      tangential: "Along the layers",
      normal: "Normal to the layers"
    },
    xAxis: "Depth axis",
    // Shown in the dropdown and carried into the axis title, so they name the
    // quantity rather than just its unit.
    xUnits: {
      nm: "Physical depth",
      OT: "Optical distance (nm)",
      QWOT: "Optical distance (QWOT)",
      FWOT: "Optical distance (FWOT)"
    },
    // Column headings for the same four units, kept short enough for a cell.
    xColumns: {
      nm: "z (nm)",
      OT: "n\xB7d (nm)",
      QWOT: "QWOT",
      FWOT: "FWOT"
    },
    xAxisOptical: (what, lambda0) => `${what}, \u03BB\u2080 = ${lambda0} nm`,
    axisRef: "\u03BB\u2080 (nm)",
    axisRefFromDesign: "From design",
    axisRefFromDesignTip: "Measure optical distance at the design's reference wavelength, so the axis and the layer table carry the same numbers. Clear it to type another \u03BB\u2080."
  },
  ellipsometry: {
    noLayers: "No layers in design. Add layers to see \u03A8 and \u0394.",
    mode: "Mode",
    spectral: "Spectral",
    angular: "Angular",
    side: "Side",
    modeFront: "Front",
    modeBack: "Back",
    lamStart: "\u03BB min (nm)",
    lamEnd: "\u03BB max (nm)",
    lamStep: "\u03BB step (nm)",
    wavelength: "\u03BB (nm)",
    aoi: "AOI (\xB0)",
    aoiAxis: "Angle of incidence (\xB0)",
    aoiStart: "AOI min (\xB0)",
    aoiEnd: "AOI max (\xB0)",
    aoiStep: "AOI step (\xB0)",
    totalThk: "Total thickness",
    layersLabel: "Layers",
    deltaConv: "\u0394 convention",
    deltaAzzam: "Azzam\u2013Bashara",
    deltaAzzamTip: "The sign an ellipsometer writes. Match this to your measurement files.",
    deltaReversed: "360\xB0 \u2212 \u0394",
    deltaReversedTip: "\u0394 with the opposite sign, for data or a paper written in the other time convention. \u03A8 is the same either way."
  },
  gdgdd: {
    samplingNote: (added) => added ? `analytic Taylor jets, +${added} adaptive points` : "analytic Taylor jets",
    noLayers: "No layers in design. Add layers to see GD / GDD.",
    side: "Side",
    front: "Front",
    back: "Back",
    quantity: "Quantity",
    phase: "Phase \u03C6",
    pol: "Pol",
    lamStart: "\u03BB min (nm)",
    lamEnd: "\u03BB max (nm)",
    aoi: "AOI (\xB0)",
    refLam: "Ref \u03BB (nm)",
    slabThickness: "Thickness",
    phaseAxis: "Phase \u03C6 (\xB0)",
    gdAxis: "Group Delay (fs)",
    gddAxis: "GDD (fs\xB2)",
    phaseTip: "Spectral phase of the reflected or transmitted amplitude, shifted to zero at the reference wavelength",
    gdTip: "Group delay: how long a pulse is held by the coating, the first derivative of phase against angular frequency",
    gddTip: "Group delay dispersion: how that delay changes across the spectrum, which is what spreads a short pulse",
    todTip: "Third order dispersion: the asymmetry GDD leaves behind, which puts structure on one side of a pulse",
    cdcAxis: "CDC (fs/nm)",
    cdcTip: "Chromatic dispersion coefficient: the same pulse spreading as GDD, per nm of wavelength instead of per rad/fs",
    todAxis: "TOD (fs\xB3)",
    quantityShort: { gd: "GD", gdd: "GDD", cdc: "CDC", tod: "TOD" },
    totalThk: "Total thickness",
    layersLabel: "Layers",
    models: "Models",
    avg: "avg",
    targets: "Targets",
    targetsTip: "Show merit-function targets for this curve",
    noTargetsTip: "No matching merit-function targets",
    editTargets: "Edit",
    editTargetsTooltipOn: "Exit target editing",
    editTargetsTooltipOff: "Draw and drag targets directly on the plot",
    editPhaseTip: "Phase targets are not drawn here. Choose GD, GDD or TOD to edit targets",
    editCdcTip: "The merit function has no CDC operand. Write the same requirement as a GDD target",
    editSideTip: (side) => `Merit targets belong to the ${side} side. Switch Side to edit them`,
    editToolDraw: "Draw",
    editToolDelete: "Delete",
    editToolDrawTip: "Click to add a target at one wavelength; drag across a band to add a flatness target",
    editToolDeleteTip: "Click a target line to remove it",
    snap: "Snap",
    snapTip: "Snap to a wavelength grid, to a level grid taken from the visible range, and to existing target ends. Uncheck for free placement.",
    snapNmUnit: "nm",
    snapLevelTip: "Level step, taken from the visible range",
    editHintDraw: "Click to add a target at one wavelength. Drag across a band to add a flatness target at the level you release on. Drag a target line or its ends to adjust; edits sync with the Merit Function table.",
    editHintDelete: "Click a target line to remove it. You can still drag a target line to adjust its band or level.",
    knotColumn: "Knot",
    maskedShort: (count) => `${count} masked`,
    yAuto: "Auto",
    offScale: (count) => `${count} off scale`,
    offScaleHint: "Samples outside the automatic range. They sit at reflection minima, where the dispersion orders grow without describing any real pulse. Clear Auto to set the range yourself.",
    modelLabel: "Model",
    modelUnavailable: "Unavailable",
    modelTable: { pchip: "Table (PCHIP)", linear: "Table (linear)" },
    modelConstant: "Constant",
    modelZero: "Zero",
    modelFormula: (number) => `Formula ${number}`,
    modelFit: (name) => `Fit: ${name}`,
    modelSplit: (n, k) => `n: ${n}; k: ${k}`,
    modelOf: (material, model) => `${material}: ${model}`,
    modelRoles: { incident: "Incident medium", substrate: "Substrate", layer: "Layer", referenceIncident: "Reference incident medium", material: "Material" },
    maskedNoDerivatives: (material) => `${material}: third-order derivatives are unavailable`,
    maskedExtinguished: (material) => `${material}: direct pulse is extinguished at this thickness`,
    maskedOneReason: (count, reason) => `${count} samples masked: ${reason}`,
    maskedReasons: (count, reasons) => `${count} samples masked for ${reasons} reasons`,
    maskedThicknessLimit: (thickness) => `Set thickness to ${thickness} or less for the full range.`,
    thicknessUnit: "Thickness unit"
  },
  pulseAnalysis: {
    noLayers: "No layers on this side. Add layers, or choose Whole part in transmission.",
    domain: "Time or spectrum",
    domains: { time: "Time", spectrum: "Spectrum" },
    pol: "Pol",
    avg: "avg",
    timeAxis: "Time axis",
    timeAxes: { removed: "Delay removed", absolute: "Absolute" },
    timeAxisRemovedTip: "Output moved back by its delay and laid over the input, so the shapes compare directly",
    timeAxisAbsoluteTip: "Output at its real delay after the coating",
    stop: "Stop",
    stopped: "Stopped. Change a setting to run again.",
    computing: "Computing\u2026",
    source: "Spectrum",
    sourceModel: "Model",
    sourceFile: "Table",
    shape: "Shape",
    shapes: { gaussian: "Gaussian", sech2: "sech\xB2", superGaussian: "Super-Gaussian" },
    duration: "Duration (fs)",
    durationTip: "Intensity FWHM of the transform-limited pulse",
    bandwidthEquivalent: (nm) => `\u0394\u03BB ${nm} nm`,
    bandwidth: "FWHM (nm)",
    bandwidthTip: "Intensity FWHM of the spectrum",
    order: "Order",
    orderTip: "2 is a Gaussian; a higher order flattens the top of the spectrum",
    file: "Table",
    loadFile: "Load file\u2026",
    loadFileTip: "Read a text table into the curve editor: wavelength, intensity, and the spectral phase in rad when there is a third column. Check it there, then Apply.",
    noFile: "No spectrum on this design",
    fileRows: (name, rows) => `${name}, ${rows} rows`,
    typedRows: (rows) => `Typed, ${rows} rows`,
    editSpectrum: "Edit\u2026",
    editSpectrumTip: "Open the design's spectrum in the curve editor, or an empty table to type or paste one into",
    fileReadError: (reason) => reason ? `Could not read the file: ${reason}` : "Could not read the file",
    fileParseError: "No wavelength and intensity columns found in the file",
    center: "Centre \u03BB (nm)",
    centerTip: "Carrier wavelength. The typed GDD and TOD are taken about it.",
    centerTipFile: "The spectrum does not move with it. The typed GDD and TOD and the spectrum's own phase are taken about this wavelength; Apply in the editor sets it to the spectrum's centroid.",
    centroid: (nm) => `centroid ${nm}`,
    gdd: "GDD (fs\xB2)",
    tod: "TOD (fs\xB3)",
    fromTarget: "From target",
    fromTargetTip: (gdd, target, bounces) => `Set GDD to ${gdd} fs\xB2: the design's GDD target of ${target} fs\xB2 per bounce, times ${bounces} bounces, with the sign reversed`,
    noTargetTip: "The merit function has no GDD target for this response on this side",
    side: "Side",
    front: "Front",
    back: "Back",
    whole: "Whole part",
    wholeTip: "Front coating, substrate and back coating, in transmission",
    aoi: "AOI (\xB0)",
    bounces: "Bounces",
    bouncesTip: "Number of reflections off the coating, or passes through it",
    legend: {
      flp: "Fourier-limited",
      input: "Chirped input",
      output: "Output",
      inputSpectrum: "Input spectrum",
      outputSpectrum: "Output spectrum",
      coatingGdd: "Coating GDD \xD7 bounces",
      partGdd: "Part GDD \xD7 passes",
      compensatingGdd: "GDD that undoes the input chirp"
    },
    axes: {
      time: "Time (fs)",
      intensity: "Intensity (Fourier-limited peak = 1)",
      wavelength: "Wavelength (nm)",
      spectral: "Spectral intensity",
      gdd: "GDD (fs\xB2)"
    },
    readoutFlp: (value) => `FLP ${value} fs`,
    readoutOut: (value) => `Out ${value} fs`,
    readoutPeak: (value) => `Peak ${value}% of FLP`,
    readoutDelay: (value) => `Delay ${value} fs`,
    readoutGdd: (value) => `Residual GDD ${value} fs\xB2`,
    quantityColumn: "Quantity",
    valueColumn: "Value",
    unitColumn: "Unit",
    rowFlp: "FWHM, Fourier-limited pulse",
    rowInput: "FWHM, chirped input",
    rowOutput: "FWHM, output",
    rowRms: "RMS width, output",
    rowPeak: "Peak, against the Fourier-limited pulse",
    rowTransformLimit: "Peak, against the output's own transform limit",
    rowEnergy: "Energy out",
    rowDelay: "Delay",
    rowGdd: "Residual GDD",
    rowTod: "Residual TOD",
    rowInputBand: "Spectral FWHM, input",
    rowOutputBand: "Spectral FWHM, output",
    rowTbp: "Time-bandwidth product, output",
    unconverged: "Output longer than the time window",
    unconvergedHint: "The time window reached its largest size before the output fitted inside it: part of it may wrap round from one end of the window to the other. The curve and the numbers are not reliable.",
    gddOffScale: (count) => `${count} GDD samples off scale`,
    gddOffScaleHint: "GDD samples outside the automatic range. They sit where the response passes near zero and almost no light is left; the GDD there grows without describing the pulse.",
    wholeEcho: "First pulse only",
    wholeEchoHint: (ps) => `Light reflected inside the substrate leaves ${ps} ps after this pulse and is not drawn.`,
    errors: {
      failed: "The pulse could not be computed.",
      centerWavelength: "Enter a centre wavelength above zero.",
      duration: "Enter a duration above zero.",
      bandwidth: "Enter a spectral FWHM above zero.",
      order: "Enter an order above zero.",
      table: "This design holds no spectrum with light in it. Load a file or type one with Edit\u2026, or set the spectrum back to Model.",
      spectrumReachesZeroFrequency: "The pulse is too short for its centre wavelength: part of its spectrum reaches zero frequency.",
      responseUnavailable: (detail) => `The coating's response is not available: ${detail}`,
      noOutput: "No light comes out: the part absorbs all of it, or at this angle reflects all of it inside."
    }
  },
  riProfile: {
    noLayers: "No layers in design. Add layers to see the index profile.",
    wavelength: "Wavelength (nm)",
    quantity: "Quantity",
    quantities: { n: "n", k: "k", both: "n & k" },
    side: "Side",
    front: "Front",
    back: "Back",
    total: "Total",
    nRange: "n range",
    totalThk: "Total thickness",
    optThk: "Optical thickness",
    layersLabel: "Layers"
  },
  layerThicknesses: {
    noLayers: "No layers in design. Add layers to see the thickness diagram.",
    wavelength: "\u03BB\u2080 (nm)",
    units: "Units",
    unitNmTip: "Physical thickness (nm)",
    unitOtTip: "Optical thickness n\xB7d (nm)",
    unitQwotTip: "Quarter-wave optical thickness  4\xB7n\xB7d/\u03BB\u2080",
    unitFwotTip: "Full-wave optical thickness  n\xB7d/\u03BB\u2080",
    side: "Side",
    front: "Front",
    back: "Back",
    axisLayer: "Layer",
    yPhysical: "Physical thickness (nm)",
    yOptical: "Optical thickness (nm)",
    yQwot: "QWOT thickness",
    yFwot: "FWOT thickness",
    colLayer: "Layer",
    colMaterial: "Material",
    colPhysical: "d (nm)",
    colOptical: "n\xB7d (nm)"
  },
  modeBar: {
    // Editable Surface control (Design Editor only).
    surfaceLabel: "Surface",
    surfaceTip: "Which coating you are designing and the optimizer moves:\nFront: front coating; Back: back coating; Both: optimize both stacks against the full-system merit.",
    surface: { front_only: "Front", back_only: "Back", both: "Both" },
    symmetricLabel: "Symmetric (back = front)",
    symmetricTip: "Back coating is an exact mirror of the front; both sides optimized together as one identical stack.",
    ignoreLabel: "Ignore other side",
    ignoreTip: 'Checked: evaluate this surface alone on a semi-infinite substrate (no back-surface reflection); the merit function, Specification and all analysis windows score this one side.\nUnchecked: evaluate the full system (front + substrate + back).\nDisabled for "Both" (always full system).',
    // Read-only badges (shown everywhere else).
    evalBadgeLabel: "Eval",
    evalBadge: { front: "FRONT", back: "BACK", total: "TOTAL" },
    evalBadgeTip: "What the spectra, Specification and tolerances are scored against (set in the Design Editor: Surface + Ignore other side).",
    optimizeBadgeLabel: "Optimize",
    optimizeBadge: { front_only: "FRONT", back_only: "BACK", both_independent: "BOTH", symmetric: "BOTH (sym)" },
    optimizeBadgeTip: "Which coating the optimizer is moving (set in the Design Editor).",
    // Disabled-tab tooltips (Design Editor).
    tabDisabledIgnored: 'This side is ignored ("Ignore other side" is on). Uncheck it to edit this coating.',
    tabDisabledSymmetric: "Back mirrors the front (Symmetric). Edit the front coating."
  },
  layerSensitivity: {
    noLayers: "No layers in design.",
    noOperands: "No merit function operands. Define targets first (Merit Function Editor).",
    modeRelative: "Relative",
    modeAbsolute: "Absolute",
    modeLabel: "Perturbation",
    relLabel: "\u0394d / d",
    absLabel: "\u0394d",
    includeLocked: "include locked",
    colLayer: "Layer",
    colMaterial: "Material",
    colSens: "Sens. (%)",
    colRank: "Rank",
    specLabel: "Spec @ \xB1\u0394d:",
    axisLayer: "Layer",
    axisSensitivity: "Sensitivity (%)",
    chartTitle: "Chart",
    layers: "layers",
    scaleNormalized: "Normalized %",
    scaleAbsolute: "Absolute |\u0394OMF|",
    scaleNormalizedTip: "Rank-relative: rank-1 layer = 100 %. Useful for comparing layer-to-layer importance.",
    scaleAbsoluteTip: "Raw |\u0394OMF| per layer (log scale). Useful for the actual OMF impact magnitude."
  },
  wavelengthAngleMap: {
    channel: "Quantity",
    polarization: "Polarization",
    polAvg: "avg",
    render: "Render",
    renderHeatmap: "Heatmap",
    renderSurface: "3D",
    lambdaStep: "\u03BB step",
    angle: "Angle",
    angleStep: "Angle step",
    colorscale: "Colors",
    gridSize: (nx, ny, total) => `Grid: ${nx} \xD7 ${ny} = ${total} points`,
    computing: "Computing\u2026",
    computingProgress: (done, total) => `Computing ${done}/${total}`,
    computingFirst: "Computing the map\u2026",
    colLambda: "\u03BB (nm)",
    colAngle: "AOI (\xB0)",
    colValue: "Value"
  },
  plotEngine: {
    noDesign: "No design selected.",
    noLayers: "No layers in design.",
    curves: "Curves",
    curveName: (channel, n) => `${channel} curve ${n}`,
    addCurve: "Add curve",
    visible: "Visible",
    color: "Color",
    delete: "Delete curve",
    sweep: "Sweep",
    aoiShort: "AOI",
    axisX: "X",
    axisY: "Y",
    polAvg: "avg",
    surfaceModes: { front: "Front", back: "Back", total: "Total" },
    dashes: { solid: "solid", dot: "dot", dash: "dash", dashdot: "dash-dot" },
    range: "Range",
    step: "Step",
    fixedAOI: "AOI fixed",
    fixedLambda: "\u03BB fixed",
    polarization: "Polarization",
    surface: "Surface",
    dash: "Dash",
    width: "Width",
    plotType: "Plot type",
    mode2D: "2D",
    modeHeatmap: "Heatmap",
    mode3D: "3D",
    stop: "Stop",
    stopTip: "Stop the computation. Change a setting or press Compute to run it again.",
    stopMapTip: "Stop the computation. Press Compute to run it again.",
    errMfSweep: "MF is one number for the whole design. Sweep a layer thickness to draw it.",
    colCurve: "Curve",
    colX: "x",
    colY: "y",
    colZ: "z",
    quantity: "Quantity (Z)",
    zT: "Transmittance",
    zR: "Reflectance",
    zA: "Absorptance",
    zMF: "Merit Function",
    zOMF: "Optical Merit Function",
    mfHint: "MF is plotted over two layer thicknesses: the optimizer landscape.",
    axes: "Axes",
    xAxisVar: "X axis",
    yAxisVar: "Y axis",
    steps: "steps",
    fixed: "Fixed",
    appearance: "Appearance",
    colorscale: "Colors",
    compute: "Compute",
    computing: "Computing\u2026",
    gridSize: "Grid",
    points: "points",
    surfacePrompt: "Configure the axes and quantity, then press Compute.",
    errCannotCompute: "Cannot compute surface.",
    errNoOperands: "No enabled merit operands. Set up targets in the Merit Function Editor.",
    errNoRowsOn: "No enabled merit row is scored in an environment that is on. Switch one on in the Environments window.",
    errNoRowsHere: "No enabled merit row is scored in this environment.",
    errMfAxes: "MF axes must be layer thicknesses.",
    varWavelength: "Wavelength (nm)",
    varAOI: "AOI (\xB0)",
    // The hover of the Environment field of a curve and of the surface, drawn
    // only on a design with environments, under the name of the choice.
    environmentTip: "The environment this is computed in. Current follows the one the Design Editor and the ribbon show. MF under Current is the merit over every environment that is on, which a run minimizes; under one environment it is that environment's own MF."
  },
  stressAnalysis: {
    noLayers: "No layers in design.",
    noStress: "No material in this coating states an intrinsic stress, so there is nothing to draw. Enter one on the Mechanical tab of the Material Editor.",
    temperature: "T",
    temperatureTip: "The temperature the part is at when the stress is read, in \xB0C.",
    depositionTemperature: "T deposition",
    depositionTemperatureTip: "The substrate temperature while the films grow, in \xB0C. Not the temperature of the evaporant: a film takes the dimension of the substrate it condenses on. Leave both temperatures empty and every film carries its intrinsic stress alone.",
    substrateThickness: "Substrate d",
    substrateThicknessTip: "Substrate thickness in mm, the same value the Design Editor carries. The bow goes as one over its square.",
    substrateDiameter: "Substrate \xD8",
    substrateDiameterTip: "Substrate diameter in mm. Only the centre deflection needs it; leave it empty and that row stays blank.",
    unset: "none",
    environmentHeld: (environment) => `Environment ${environment} computes with this value, from its own temperature or substrate. Set those in the Environments window.`,
    front: "Front",
    back: "Back",
    frontTag: "F",
    backTag: "B",
    axisLayer: "Layer",
    axisStress: "Stress, MPa (tensile +)",
    wholePart: "Whole part",
    wholePartSummary: "bow and energy",
    perFilm: "Per film",
    colQuantity: "Quantity",
    colValue: "Value",
    colUnit: "Unit",
    colSide: "Side",
    colLayer: "Layer",
    colMaterial: "Material",
    colThickness: "d, nm",
    colStress: "Stress, MPa",
    colStrainEnergy: "U, J/m\xB2",
    colDelamination: "Delamination",
    colShear: "Edge shear, MPa",
    filmForce: "Film force",
    radius: "Radius of curvature",
    deflection: "Centre deflection",
    totalStrainEnergy: "Total strain energy",
    crackingParameter: "Cracking parameter",
    noticeNoRun: "No temperatures set, so every film carries its intrinsic stress and nothing thermal",
    noticeMissing: (n) => `${n} material${n === 1 ? "" : "s"} leave${n === 1 ? "s" : ""} constants unstated; the rows that need them are blank, but, as in the STR row, a film whose material states no intrinsic stress counts as carrying none in the film force, radius, deflection and edge shear, and with temperatures set, a film's stress leaves out any thermal term that needs an unstated reference temperature, Young's modulus, Poisson's ratio or linear expansion`,
    noticeNoDiameter: "No substrate diameter, so the centre deflection is blank",
    noticeBalanced: "The two coatings pull equally, so the substrate stays flat: there is no radius. The per-film rows still apply"
  },
  roughnessScattering: {
    computing: "Computing\u2026",
    step: "step",
    clear: "Reset",
    interfaces: "interfaces",
    backModeWarn: "Roughness is modelled on the front-stack interfaces, so the back-only spectrum doesn't reflect it. Switch Analyze to Front or Total above.",
    frontInterfaces: "Front-stack interfaces",
    backInterfaces: "Back-stack interfaces",
    interface: "Interface",
    // Stand-ins for a medium the design leaves unset, in the interface names.
    mediumIncident: "Inc",
    mediumSubstrate: "Sub",
    mediumExit: "Exit",
    editorTitle: "Roughness",
    modeSection: "Roughness model",
    uniform: "Uniform \u03C3",
    perInterface: "Per-interface",
    rangeLabel: "Type",
    rangeShort: "Short range",
    rangeLong: "Long range",
    rangeHelp: "Short range: roughness finer than the wavelength. It becomes a graded layer 2\u03C3 thick that changes R and T but loses no light. Long range: roughness with a correlation length longer than the wavelength. It becomes one absorbing layer 2\u03C3 thick whose absorption stands for the light scattered out of the beam. Either layer takes its thickness from the layer beneath the interface.",
    scopeHelp: "The long-range layer is derived for a single surface at normal incidence between non-absorbing materials, correct to terms in (\u03C3/\u03BB)\xB2. In a multilayer, at an angle, or next to an absorbing material (only the real part of its index is used) it is an estimate.",
    outputSection: "Output",
    aoi: "AOI (\xB0)",
    polarization: "Polarization",
    polAvg: "avg",
    scale: "Loss scale",
    axisSpecular: "R, T specular (%)",
    traceIdeal: "smooth",
    traceSpecular: "rough",
    traceLoss: "Specular loss",
    noticeThinned: (n) => `${n} layer${n === 1 ? " is" : "s are"} thinner than the transition layer taken from ${n === 1 ? "it, so it is" : "them, so they are"} set to zero thickness`,
    noticeOblique: "The long-range layer is derived for normal incidence; at an angle or over a cone of incidence it is an estimate"
  },
  inhomogeneities: {
    backModeUnsupported: "Interlayers apply to the front coating, so they have no effect in Back mode. Switch Analyze to Front or Total above.",
    noBackLayers: "This evaluation includes the back coating, but the design has no back layers. Add a back coating in the Design Editor to grade its interfaces.",
    step: "step",
    clearAll: "Clear all",
    editorTitle: "Interfaces",
    activeInterlayers: "active",
    interfaceListTitle: "Front-stack interfaces",
    frontInterfacesTitle: "Front-stack interfaces",
    backInterfacesTitle: "Back-stack interfaces",
    interface: "Interface",
    thickness: "Thickness",
    profile: "Profile",
    // How the index runs across an interlayer, by profile id.
    profiles: {
      linear: "Linear",
      parabolic: "Parabolic",
      invParabolic: "Inverse parabolic",
      exponential: "Exponential",
      sigmoid: "Sigmoid"
    },
    // An interface's name for a medium the design leaves unset.
    mediumIncident: "Inc",
    mediumSubstrate: "Sub",
    mediumExit: "Exit",
    slices: "Slices",
    removeRow: "Remove",
    helpText: "Each interlayer is sliced into N sub-layers with linearly mixed n,k. Thickness ADDS at the interface; host layers are not shortened.",
    aoi: "AOI (\xB0)",
    polarization: "Polarization",
    polAvg: "avg",
    channel: "Channel",
    traceHomogeneous: "base",
    traceWithInterlayers: "graded",
    colHomogeneous: "homogeneous (%)",
    colGraded: "graded (%)"
  },
  systematicDeviations: {
    noLayers: "No layers in design.",
    offsetNoIndex: (material, lambda) => `${material} has no refractive index at \u03BB\u2080 = ${lambda} nm, so an offset in OT, QW or FW cannot be converted to a thickness for its layers.`,
    noMaterials: "No materials in design.",
    modeSingle: "Single",
    modeSweep: "Sweep",
    globalSection: "Global deviation",
    perMaterialSection: "Per-material",
    sweepSection: "Parameter sweep",
    editorTitle: "Deviations",
    materials: "materials",
    noDeviation: "none set",
    thkScale: "d \xD7 scale",
    thkOffset: "d + offset",
    thkOffsetTip: "Flat thickness offset added to every layer after the scale: d\u2032 = d\xB7scale + offset. Units: nm (physical), OT (optical thickness, nm), QW (quarter-waves) or FW (full-waves) at the design reference \u03BB\u2080. Optical units convert to a physical \u0394d per layer via n(\u03BB\u2080).",
    step: "step",
    baseline: "baseline",
    deviated: "deviated",
    reset: "Reset deviations",
    from: "from",
    to: "to",
    steps: "steps",
    runSweep: "\u25B6 Run sweep",
    running: "Running\u2026",
    runningMsg: "Computing sweep\u2026",
    sweepHint: "Choose a parameter, set range and click Run sweep.",
    sweepNote: "Sweep varies only the parameter above, starting from the unperturbed design. To combine a fixed deviation with a sweep, set it up in Single mode.",
    sweepUnit: "unit",
    sweepUnitTip: "Unit for the swept offset range: nm (physical), OT (optical thickness, nm), QW (quarter-waves) or FW (full-waves) at the design reference \u03BB\u2080.",
    optThkScale: "Global d-scale",
    optThkOffset: "Global d-offset",
    optDeltaN: "Global \u0394n",
    optDeltaK: "Global \u0394k",
    optMatScale: (name) => `${name}: d-scale`,
    optMatOffset: (name) => `${name}: d-offset`,
    // The parts a material plays in the design, beside its name.
    roles: { front: "front", back: "back", substrate: "substrate", incident: "incident", exit: "exit" },
    aoi: "AOI (\xB0)",
    polarization: "Polarization",
    channel: "Channel",
    mode: "Mode",
    parameter: "Parameter",
    colBaseline: "baseline (%)",
    colDeviated: "deviated (%)",
    polAvg: "avg",
    colParam: "Parameter"
  },
  errorAnalysis: {
    polAvg: "avg",
    noLayers: "No layers in design.",
    colNominalSpectrum: "nominal (%)",
    colMean: "mean (%)",
    colMin: "min (%)",
    colMax: "max (%)",
    lambdaRange: "\u03BB",
    step: "step",
    aoi: "AOI",
    pol: "pol",
    nTrials: "#trials",
    seed: "seed",
    seedRandom: "random",
    seedTip: "Trials are drawn from this seed, so the same seed and settings give the same trials and a run can be replayed. Leave it empty and the next run draws a new seed.",
    editorTitle: "Errors",
    noErrors: "no errors set",
    corridor: "corridor",
    run: "\u25B6 Run",
    stop: "\u25A0 Stop",
    thickness: "Thickness errors",
    indices: "Index errors (n, k)",
    rmsAbs: "\u03C3 abs",
    rmsRel: "\u03C3 rel",
    rmsReN: "\u03C3 Re(n)",
    rmsImN: "\u03C3 Im(n)",
    perMaterial: "per-material",
    perMaterialTip: "One \u0394n/\u0394k draw shared by all layers of the same material.",
    keepOPT: "keep n\xB7d",
    keepOPTTip: "Link \u0394d and \u0394n so the optical thickness n\xB7d at the design reference wavelength is preserved (only meaningful when index errors are set).",
    keepOPTDisabledTip: "Only affects index-error trials. Set \u03C3 Re(n) or \u03C3 Im(n) first: with thickness errors alone, keeping n\xB7d constant cancels the perturbation (you would just get the nominal plot).",
    distribution: "distribution",
    distGaussian: "Gaussian (\u03C3)",
    distUniform: "Uniform (\xB1bound)",
    distTruncated: "Truncated (\xB13\u03C3)",
    distributionTip: "How random deviations are drawn. Gaussian (default): the value above is the RMS / standard deviation \u03C3; tails are unbounded, so ~32% of draws exceed it. Uniform: the value is a HARD \xB1bound, every deviation inside the band equally likely (RMS = bound/\u221A3). Truncated: the value is a HARD \xB1bound = 3\u03C3, a bell shape clipped so no draw exceeds it (RMS \u2248 bound/3).",
    sigmaNoteGaussian: "\u03C3 is one standard deviation: about 68% of layer deviations stay within \xB1\u03C3 and ~32% exceed it (Gaussian tails are unbounded). Thickness error per layer = \u03C3 abs + \u03C3 rel\xB7d.",
    sigmaNoteUniform: "The value you enter is taken as the hard \xB1 bound B (the largest possible deviation), NOT as \u03C3: deviations are spread uniformly over [\u2212B, +B], so none exceeds B and the realized RMS (effective \u03C3) = B/\u221A3 \u2248 0.58\xB7B.",
    sigmaNoteTruncated: "The value you enter is taken as the hard \xB1 bound B = 3\u03C3 (so \u03C3 = B/3), NOT as \u03C3 directly: a Gaussian bell clipped so no deviation exceeds \xB1B; realized RMS \u2248 B/3.",
    rmsAbsTip: "Standard deviation of the absolute thickness error (nm). Exact meaning depends on the distribution selector; for Gaussian ~68% of layers stay within \xB1this value.",
    rmsRelTip: "Relative thickness error (% of layer thickness d), added to \u03C3 abs. Exact meaning depends on the distribution selector; for Gaussian ~68% of layers stay within \xB1this value.",
    rmsReNTip: "Error on the real part of the refractive index n. Exact meaning depends on the distribution selector; for Gaussian ~68% of layers stay within \xB1this value.",
    rmsImNTip: "Error on the imaginary part of the refractive index k (extinction). Exact meaning depends on the distribution selector; for Gaussian ~68% of layers stay within \xB1this value. k cannot go below zero, so on a transparent layer (k = 0) this error only adds absorption.",
    envelope: "min/max",
    envelopeTip: "Overlay the realized min/max envelope (the extreme spectra across all trials). For Uniform/Truncated this is the true hard bound; for Gaussian it has no fixed limit and widens with the number of trials.",
    chartMean: "Exp (mean)",
    chartEnvelopeMin: "Envelope min",
    chartEnvelope: "Min/max envelope",
    chartCorridor: (k) => `Corridor (\xB1${k}\u03C3)`,
    chartTheoretical: (char) => `${char} theoretical`,
    corridorTip: "Shaded band = mean \xB1 k\xB7\u03C3 of the spectrum across trials (k below). Display only: changing k re-draws the band without re-running the Monte Carlo, and does not affect the yield. k\u22481 \u2248 68% only for Gaussian.",
    specYield: "Spec yield",
    yieldInterval: "95% interval",
    // On a design with environments, each environment's own yield.
    environmentYield: (label) => `Yield in environment ${label}`,
    environmentYieldTip: "The share of trials in which every requirement judged in this environment passes there",
    yieldIntervalTip: "Range the true yield lies in with 95% confidence for this number of trials (Wilson score interval). Two runs whose ranges overlap may differ only by chance; more trials narrow the range.",
    specYieldTip: "Evaluate the design Specification (qualifiers) on every Monte Carlo trial and report process yield, the % of trials where all requirements pass. Scored on the thickness-perturbed design.",
    specYieldNoneTip: "Add requirements in the Specification window first.",
    specAllPass: "All requirements pass in every trial.",
    viewTrials: "View trials\u2026",
    viewTrialsTip: "Inspect each trial: the per-layer \u0394d / \u0394n / \u0394k applied and whether the spec passed.",
    trialInspector: "Trial inspector",
    trialN: "Trial",
    loadTrial: "Load thicknesses into design",
    loadTrialTip: "Replace the active design's layer thicknesses with this trial's perturbed values (\u0394n/\u0394k are not applied; they are not stored on the design). Undoable with Ctrl+Z.",
    loadedOk: "Loaded. Ctrl+Z to undo",
    worstReqs: "Worst requirements",
    worstLayers: "Worst layers (failure-correlated)",
    worstLayersTip: "Layers whose thickness deviates more in failing trials than in passing ones: the likely culprits.",
    worstLayersRms: "Most-perturbed layers (RMS \u0394d)",
    worstLayersRmsTip: "Layers with the largest RMS thickness deviation across all trials.",
    colLayer: "Layer",
    colMaterial: "Material",
    colNominalThickness: "d\u2080 (nm)",
    colNew: "d (nm)",
    colReq: "Requirement",
    colFailRate: "Fail rate",
    colRmsD: "RMS \u0394d",
    colFailD: "\u0394\u0304 fail",
    colFailDTip: "Mean |\u0394d| in failing trials.",
    colPassD: "\u0394\u0304 pass",
    colPassDTip: "Mean |\u0394d| in passing trials.",
    specAllPassShort: "Spec PASS",
    allReqsPass: "All requirements pass in every trial",
    // Trials modal tabs + Statistics tab
    tabStatistics: "Statistics",
    tabTrials: "Trials",
    close: "Close",
    statsOverview: "Overview",
    statCharacteristic: "Characteristic",
    statCorridor: "Corridor",
    statsSpread: "Spectral spread (Monte Carlo \u03C3)",
    statMeanSigma: "Mean \u03C3",
    statPeakSigma: "Peak \u03C3",
    statCorridorWidth: "Mean corridor width",
    running: "Running\u2026",
    clickRun: "Click Run to perform Monte Carlo error analysis.",
    trialsDone: "trials"
  },
  bbmSim: {
    // Shell
    title: "Broadband Monitoring Simulator",
    pageLabel: (n) => `Page ${n} out of 6`,
    back: "< Back",
    next: "Next >",
    finish: "Finish",
    cancel: "Cancel",
    help: "Help",
    deferredHint: "Not available yet.",
    noDesign: "No design selected.",
    noLayers: "No layers in the active design.",
    layerWord: "Layer",
    wavelengthAxis: "Wavelength, nm",
    // Page titles + subtitles
    p1Title: "Deposition Rates",
    p1Sub: "Configure deposition rate parameters for each material in the design.",
    p2Title: "Parameters Deviation",
    p2Sub: "Set material deviations, shutter delays, and exclude layers from monitoring.",
    p3Title: "Broadband Monitoring System",
    p3Sub: "Configure spectral monitoring parameters for broadband acquisition.",
    p4Title: "Signal Errors",
    p4Sub: "Configure random noise and drift parameters for signal simulation.",
    p5Title: "Deposition Simulation",
    p5Sub: "Run the computational manufacturing experiment layer by layer.",
    p6Title: "Resulting Performance",
    p6Sub: "Compare the manufactured coating against the theoretical design.",
    // Page 1: Deposition Rates
    material: "Material",
    meanRate: "Mean rate, \xC5/s",
    rms: "RMS, \xC5/s",
    corrTime: "Corr. time, s",
    yAxisAt0: "Y axis at 0",
    randomize: "Randomize and update",
    rateAxis: "Deposition Rate, \xC5/s",
    timeAxis: "Time, s",
    // Page 2: Parameters Deviation
    systRandTitle: "Systematic and Random deviations:",
    colNum: "#",
    colMaterial: "Material",
    colReNSyst: "Re(n) Syst. Dev.",
    colReNRand: "Re(n) Random Dev.",
    colSystInh: "Syst. Inh. (%)",
    excludeTitle: "Exclude design layers from monitoring",
    colPhysThk: "Physical Thickness",
    colExclude: "Exclude",
    colRelThkErr: "Relative Thickness Error, %",
    shutterMean: "Mean shutter delay, s =",
    shutterRms: "Shutter delay RMS, s =",
    // Page 3: Monitoring System
    qTavg: "T avg",
    qTs: "T (s-pol)",
    qTp: "T (p-pol)",
    qRavg: "R avg",
    qRs: "R (s-pol)",
    qRp: "R (p-pol)",
    incidence: "Incidence angle, \xB0:",
    scanInterval: "Scan interval, s:",
    chipGlass: "Chip glass",
    chipGlassHint: "The witness chip the monitor watches. It opens on the design substrate; pick another material when the witness is a different glass than the part.",
    band: "Band",
    lamMin: "Wavelength min, nm:",
    lamMax: "Wavelength max, nm",
    points: "Points:",
    update: "Update",
    // Page 4: Signal Errors
    randomErrors: "Random Errors, %:",
    fluctuations: "Fluctuations:",
    drift: "Drift, % per 1000 s",
    yAxisScale: "Y Axis Scale",
    auto: "Auto",
    fixed: "Fixed",
    // Page 5: Deposition Simulation
    layerOf: (i, n) => `Layer: ${i} of ${n}`,
    start: "Start",
    restart: "Restart",
    stop: "Stop",
    computing: "Computing\u2026",
    timeMult: "Time multiplier rate:",
    play: "Play",
    pause: "Pause",
    reset: "Reset",
    pressStart: "Press Start to run the deposition simulation.",
    eatLegend: "E estimated \xB7 A actual \xB7 T theoretical",
    barE: "E",
    barA: "A",
    barT: "T",
    // Page 6: Resulting Performance
    spectralPerf: "Spectral Performance",
    relErrors: "Relative errors",
    absErrors: "Absolute errors",
    thicknesses: "Thicknesses",
    refIndices: "Refractive indices",
    generateReport: "Generate Report",
    load: "Load",
    runFirst: "Run the deposition simulation (page 5) first.",
    deltaPct: "Delta, %",
    deltaNm: "Delta, nm",
    tblLayerNum: "Layer #",
    tblName: "Name",
    tblTheor: "Theoretical, nm",
    tblDep: "Deposited, nm",
    seriesTheory: "theory",
    seriesManufactured: "manufactured",
    tblRelErr: "Relative Error, %",
    tblAbsErr: "Absolute Error, nm",
    riLayer: "Layer",
    riTheor: "RI Theoretical",
    riDep: "RI Deposited",
    riDeltaN: "\u0394N",
    riInh: "Inhomogeneity, %"
  },
  // ── Monochromatic Monitoring Wizard (mono) ──────────────────────────────────
  monoSim: {
    title: "Monochromatic Monitoring Simulator",
    pageLabel: (n) => `Page ${n} of 7`,
    noDesign: "Open or create a design first.",
    noLayers: "The active design has no layers to monitor.",
    noIndex: (material, lambda, layer) => `${material} has no refractive index at ${lambda} nm, so layer ${layer} has no signal to cut on there. Monitor it at another wavelength on page 4, or cut it by time.`,
    help: "Help",
    back: "Back",
    next: "Next",
    finish: "Finish",
    cancel: "Close",
    deferredHint: "Coming soon",
    p1Title: "Deposition Rates",
    p1Sub: "Per-material mean rate, RMS fluctuation and correlation time.",
    p2Title: "Parameters Deviation",
    p2Sub: "Systematic / random index deviations, layers excluded from monitoring, shutter delay.",
    p3Title: "Monitoring System",
    p3Sub: "Measured quantity, incidence, scan timing and the witness chip.",
    p4Title: "Monitoring Wavelengths",
    p4Sub: "Per-layer monitoring wavelength and termination strategy.",
    p5Title: "Signal Errors",
    p5Sub: "Random measurement noise and drift applied to the single-wavelength signal.",
    p6Title: "Deposition Simulation",
    p6Sub: "One computational-manufacturing run, played back layer by layer.",
    p7Title: "Resulting Performance",
    p7Sub: "Manufactured vs theoretical spectrum and per-layer errors.",
    material: "Material",
    meanRate: "Mean rate, \xC5/s",
    rms: "RMS, \xC5/s",
    corrTime: "Corr. time, s",
    yAxisAt0: "Y axis at 0",
    randomize: "Rndm & Update",
    timeAxis: "Time, s",
    rateAxis: "Rate, \xC5/s",
    systRandTitle: "Systematic & random deviations (per material)",
    colNum: "#",
    colMaterial: "Material",
    colReNSyst: "Re(n) syst.",
    colReNRand: "Re(n) rand.",
    colSystInh: "Syst. inh., %",
    excludeTitle: "Exclude layers from monitoring",
    colPhysThk: "Phys. thk, nm",
    colExclude: "Exclude",
    colRelThkErr: "Rel. thk err, %",
    shutterMean: "Mean shutter delay",
    shutterRms: "Shutter delay RMS",
    quantity: "Quantity",
    qTavg: "T (avg)",
    qTs: "Ts",
    qTp: "Tp",
    qRavg: "R (avg)",
    qRs: "Rs",
    qRp: "Rp",
    incidence: "Incidence, \xB0",
    scanInterval: "Scan interval, s",
    confirmScans: "Confirm scans",
    chipGlass: "Chip glass",
    chipGlassHint: "The witness chip the monitor watches. It opens on the design substrate; pick another material when the witness is a different glass than the part.",
    autoLambda: "Auto \u03BB (all)",
    autoLambdaHint: "Pick the wavelength and strategy that terminate each layer most precisely.",
    bulkLambda: "\u03BB, nm",
    setAllLambda: "Set all",
    setAllLambdaHint: "Put this monitoring wavelength on every layer of the run.",
    colLambda: "\u03BB mon, nm",
    colStrategy: "Strategy",
    colOrder: "Order",
    stratTurning: "Turning point",
    stratLevel: "Level",
    stratTime: "By time",
    allStrategy: "Strategy for all\u2026",
    thicknessAxis: "Thickness, nm",
    update: "Update",
    layerWord: "Layer",
    randomErrors: "Random errors, %",
    absNoise: "Absolute noise, %",
    fluctuations: "Fluctuations",
    drift: "Drift, % per 1000 s",
    yAxisScale: "Y axis scale",
    auto: "Auto",
    fixed: "Fixed",
    start: "Start",
    restart: "Restart",
    computing: "Computing\u2026",
    pressStart: "Press Start to run one deposition experiment.",
    eatLegend: "E = estimated \xB7 A = actual \xB7 T = target (nm)",
    barE: "E",
    barA: "A",
    barT: "T",
    layerOf: (i, n) => `Layer ${i} / ${n}`,
    play: "\u25B6 Play",
    pause: "\u23F8 Pause",
    reset: "Reset",
    wavelengthAxis: "Wavelength, nm",
    runFirst: "Run a deposition experiment on page 6 first.",
    spectralPerf: "Spectral performance",
    relErrors: "Relative errors",
    absErrors: "Absolute errors",
    thicknesses: "Thicknesses",
    refIndices: "Refractive indices",
    deltaPct: "\u0394, %",
    deltaNm: "\u0394, nm",
    tblLayerNum: "#",
    tblName: "Material",
    tblTheor: "Theor., nm",
    tblDep: "As-built, nm",
    seriesTheory: "theory",
    seriesManufactured: "manufactured",
    tblRelErr: "Rel err, %",
    tblAbsErr: "Abs err, nm",
    riLayer: "Material",
    riTheor: "n theor.",
    riDep: "n as-built",
    riDeltaN: "\u0394n",
    riInh: "Inh., %"
  },
  mmsSim: {
    noDesign: "No design selected.",
    noLayers: "No layers in design.",
    run: "\u25B6 Run",
    stop: "\u25A0 Stop",
    running: "Running",
    runsDone: "runs",
    clickRun: "Click Run to start monochromatic-monitoring Monte Carlo.",
    commonSection: "Common",
    monTableSection: "Per-layer monitor",
    ratesSection: "Rates",
    signalSection: "Signal",
    devsSection: "Deviations",
    mcSection: "Monte Carlo",
    charLabel: "Characteristic",
    aoi: "AOI",
    pol: "pol",
    scanInt: "scan",
    confirm: "confirm",
    stratHeader: "strategy",
    stratTip: "turning = cut at next signal extremum (QW layers); level = cut when signal reaches theoretical target level (non-QW); time = cut by deposition time only (no signal).",
    lamTip: "Monitor wavelength (nm).",
    sigmaRelTip: "Time-mode only: RMS relative-thickness error (% of d_target).",
    shutterMean: "shutter \u03BC",
    shutterMeanTip: "Mean shutter close delay after cut decision (ms). Adds rate\xB7\u03BC to as-built thickness.",
    shutterRms: "shutter \u03C3",
    shutterRmsTip: "RMS jitter on shutter delay (ms).",
    randomNoise: "random",
    drift: "drift",
    nRuns: "#runs",
    corridor: "corridor",
    yieldTol: "yield tol",
    useWorkers: "Use worker pool",
    tabSignals: "Monitor signals",
    // Rates
    ratesHint: "mean \xB1 \u03C3 rate per material",
    noMaterials: "No materials in the design.",
    rateMeanTip: "Mean deposition rate for this material (nm/s).",
    rateSigmaTip: "Rate RMS jitter per run (nm/s).",
    // Deviations
    sigmaReN: "\u03C3 Re(n)",
    sigmaImN: "\u03C3 Im(n)",
    perMaterial: "per-material",
    perMaterialTip: "One \u0394n/\u0394k draw shared by all layers of the same material.",
    sigmaThkAbs: "\u03C3 thk abs",
    sigmaThkAbsTip: "Extra absolute thickness \u03C3 (nm), independent of monitoring (e.g., shutter jitter).",
    sigmaThkRel: "\u03C3 thk rel",
    sigmaThkRelTip: "Extra relative thickness \u03C3 (% of nominal d), added to monitoring error.",
    // Yield-mode revision
    yieldTolTip: "Multiplier on theoretical OMF (\xD7 OMF\u2080). Raise for designs with near-zero OMF\u2080.",
    yieldAbsTol: "OMF abs",
    yieldAbsTolTip: "Absolute OMF threshold (overrides \xD7 OMF\u2080 when > 0). Useful when OMF\u2080 is near zero.",
    yieldMode: "mode",
    yieldModeMul: "\xD7 OMF\u2080",
    yieldModeAbs: "abs",
    yieldAuto: "auto from runs",
    yieldAutoTip: "Set tol to median(MF) + 2\xB7\u03C3(MF) of the last run distribution.",
    mfTheoryLabel: "MF\u2080",
    mfMedianLabel: "median",
    mfMaxLabel: "max",
    noOperands: "Define merit operands in the Merit Function Editor to compute yield.",
    noPerturbHint: "No deviations enabled, so corridor and yield will collapse to theory. Turn on rate \u03C3, \u03C3 Re(n), or \u03C3 thk to see real spread.",
    // Tabs
    tabSpectral: "Spectral corridor",
    tabThicknesses: "Thicknesses",
    tabYield: "Yield"
  },
  integralValues: {
    customParts: { sourceTable: "srcTbl", detectorTable: "detTbl", flat: "flat", blackbody: (kelvin) => `BB${kelvin}K` },
    customReference: { blackbody: (kelvin) => `Blackbody ${kelvin} K`, sourceTable: "Custom source", detectorTable: "Custom detector", photopic: "Photopic V(\u03BB)", flat: "Flat (unity)", band: (from, to) => `on ${from}\u2013${to} nm` },
    // Names of the built-in weightings. V(λ), D65, AM1.5G, UV and NIR are
    // designations and stay as written; the words around them are translated.
    weightings: {
      photopic: "Photopic (V(\u03BB) \xD7 D65)",
      solar: "Solar (AM1.5G)",
      uv: "UV (300\u2013380 nm flat)",
      nir: "NIR (780\u20132500 nm flat)",
      uvRef: "Flat (uniform) over 300\u2013380 nm",
      nirRef: "Flat (uniform) over 780\u20132500 nm",
      // The weighting of a custom integral, named after the integral.
      custom: (name) => `${name} weight`
    },
    // Legend entry of the weighting curve, which is drawn scaled to a 100 % peak.
    weightingCurve: (name) => `${name} (norm.)`,
    lambdaRange: "\u03BB",
    step: "step",
    aoi: "AOI",
    pol: "pol",
    importCsv: "Import CSV\u2026",
    replaceCsv: "Replace CSV\u2026",
    clearUser: "clear user weighting",
    computing: "Computing\u2026",
    csvErrorRows: 'CSV needs \u2265 2 valid rows of "\u03BB_nm, weight".',
    col_integral: "Integral",
    col_value: "Value",
    col_band: "Band",
    col_min: "Min",
    col_max: "Max",
    polAvg: "avg",
    col_actions: "",
    // A band the evaluated spectrum does not span has no value; the note beside
    // the band says which wavelengths the spectrum does span. A custom band
    // outside its weighting's range has none either, and the note gives that range.
    notAvailable: "n/a",
    spectrumSpan: (from, to) => `spectrum ${from}\u2013${to} nm`,
    weightingSpan: (from, to) => `weighting ${from}\u2013${to} nm`,
    spectrumFailed: "The spectrum could not be computed.",
    // Custom integral dialog
    newCustom: "Custom integral\u2026",
    newCustomTip: "Add a custom integral: its name, channel, source, detector and band",
    newCustomTitle: "New custom integral",
    editCustomTitle: "Edit custom integral",
    name: "Name",
    nameNeeded: "Type a name first",
    source: "Source",
    detector: "Detector",
    channel: "Channel",
    band: "Band",
    bandTo: "\u2013",
    bandNm: "nm",
    addCustom: "Add",
    addCustomTitle: "Add a custom integral with the chosen source \xD7 detector \xD7 band",
    editRow: "edit",
    removeRow: "remove",
    editTable: "Edit table\u2026",
    sourceT: "T",
    sourceT_K: "K",
    builtinHeader: "Built-in integrals",
    customHeader: "Custom integrals"
  },
  filterDesign: {
    targetSeries: "target",
    axisLinear: "Linear",
    axisLog: "Log",
    title: "Filter Design Wizard",
    back: "Back",
    next: "Next",
    finish: "Finish",
    help: "Help",
    stepOf: (cur, total) => `Step ${cur} of ${total}`,
    noFolder: "Select a project folder first",
    generateError: (msg) => `Failed to generate design: ${msg}`,
    step1: {
      polAvg: "avg",
      title: "Material Selection",
      intro: "Choose the two coating materials (H = high index, L = low index). Only lossless materials should be used.",
      matH: "High-index material",
      matL: "Low-index material",
      substrate: "Substrate",
      incident: "Incident medium",
      oblique: "Oblique incidence",
      angle: "Angle",
      pol: "Polarization",
      lossyWarn: "Selected material is absorbing (k > 1e-5) at \u03BB\u2080. Filter design requires lossless materials, so peak transmittance will be degraded."
    },
    step2: {
      title: "Filter Parameters",
      lambda0: "Filter wavelength",
      shapeFactor: "Shape factor",
      passLevel: "Pass level",
      stopLevel: "Stop level",
      previewHint: "Target schematic: green = passband level, red = rejection level",
      noIndex: (material, lambda) => `${material} has no refractive index at \u03BB\u2080 = ${lambda} nm, so the filter's layers have no thickness there. Choose another \u03BB\u2080 here, or another material in step 1.`
    },
    step3: {
      title: "Number of Cavities",
      recommend: (n) => `Recommended number of cavities should be more than: ${n}`,
      cavities: "Number of cavities",
      hint: (sf, q) => `Shape factor SF = ${sf}; Chebyshev estimate q \u2248 ${q}.`
    },
    step4: {
      title: "Prototype Specification",
      tableHeader: "Equivalent prototypes (m, k)",
      spacerMat: "Spacer material",
      extMirror: "Ext. mirror layers (m)",
      spacerOrder: "Spacer order (k)",
      spacerAny: "Any",
      noRows: "No prototype fits this specification. Widen the passband, or choose materials with more index contrast."
    },
    step5: {
      title: "Global Integer Search",
      clearOnStart: "Clear history on start",
      clearHistory: "Clear",
      iteration: "Iteration",
      start: "Start",
      stop: "Stop",
      running: "Searching\u2026",
      found: (n) => `${n} candidates\u2026`,
      done: (n) => `Done: ${n} candidates.`,
      failed: (message) => message ? `The search failed: ${message}` : "The search failed.",
      empty: "Press Start to run the integer optimization.",
      symMirrors: "Symmetrical mirrors",
      symCavities: "Symmetrical cavities",
      restarts: "Restarts",
      holdPassband: "Hold the passband over \xB1\u03B8",
      holdPassbandHint: "0 = off. Every design is scored a second time at this much more tilt than the working angle, so cavities that drift apart with angle lose.",
      seedTag: "seed"
    },
    step6: {
      summary: (layers, medium, aoi) => `N = ${layers}  (final, in ${medium}${aoi > 0 ? `, ${aoi}\xB0` : ""})`,
      title: "Adjust to Incident Medium",
      noSelection: "Go back to step 5 and select a design first.",
      arHeader: "AR Coating",
      arNone: "No AR coating",
      ar1: "1-layer coating",
      arV: '2-layer "V" coating',
      name: "Design name"
    }
  },
  wdmWizard: {
    title: "WDM Filter Design Wizard",
    back: "Back",
    next: "Next",
    generate: "Generate Design",
    generateError: (msg) => `Failed to generate design: ${msg}`,
    step1: {
      title: "Materials",
      intro: "Pick the high-index (H) and low-index (L) coating materials, substrate, and incident medium. By convention, only lossless materials (k \u2192 0): even tiny absorption is amplified by the cavity Q and kills peak transmittance.",
      matH: "High-index material (H)",
      matL: "Low-index material (L)",
      substrate: "Substrate",
      incident: "Incident medium",
      ratioHint: (nH, nL, r) => `n_H = ${nH},  n_L = ${nL},  n_H/n_L = ${r}`,
      lossyWarn: (side, k, thr) => `${side} material has k = ${k} at \u03BB\u2080, over the lossless WDM threshold (${thr}). High-Q cavities amplify absorption; peak T will collapse. Pick a lossless H/L pair (e.g. Nb\u2082O\u2085 + SiO\u2082).`
    },
    step2: {
      title: "Filter Parameters",
      intro: "Specify the filter target as half-widths. The shape factor SF = \u0394\u03BB\u1D63 / \u0394\u03BB\u209A drives the recommended number of cavities at the next step.",
      lambda0: "Filter wavelength \u03BB\u2080",
      passbandHalfWidth: "Half-width of transmission band (\u0394\u03BB\u209A/2)",
      passbandHalfWidthHint: "Half FWHM; the passband extends \u03BB\u2080 \xB1 this",
      rejectionHalfWidth: "Half-width of rejection band (\u0394\u03BB\u1D63/2)",
      rejectionHalfWidthHint: "Outer extent of the rejection band on each side of \u03BB\u2080",
      transition: "Transition gap",
      transitionHint: "Guard between pass edge and stop edge",
      aoi: "Angle of incidence",
      pol: "Polarization",
      shapeFactorHint: (sf, n) => `Shape factor SF = \u0394\u03BB\u1D63/\u0394\u03BB\u209A = ${sf} \u2192 recommended ${n} cavities`
    },
    step3: {
      title: "Cavities & Prototype",
      intro: "Choose the number of cavities (auto-recommended from shape factor) and a (m, k) prototype from the table. Each row matches the target passband FWHM with a different mirror-layer count (m) and spacer order (k). Click a row to select it.",
      cavities: "Number of cavities (N)",
      cavitiesHint: (sugg) => `Recommended: ${sugg} (from shape factor)`,
      spacerKind: "Spacer material",
      spacerL: "Low-index (L)",
      spacerH: "High-index (H)",
      includeAR: "Add a single low-index AR layer on top",
      includeARHint: "Crude seed; run Needle/Refinement after for proper AR",
      tableHeader: "Candidate (m, k) prototypes for the target \u0394\u03BB\u209A",
      colMirrorPairs: "QW pairs",
      colEstFWHM: "Est. FWHM",
      estVsTarget: (est, tgt, pct) => `Selected prototype: estimated FWHM \u2248 ${est} nm (target ${tgt} nm, ${pct > 0 ? "+" : ""}${pct}%). The estimate uses a single-cavity bandwidth approximation \xD7 the multi-cavity narrowing factor.`
    },
    step4: {
      title: "Preview",
      intro: "TMM spectrum of the generated prototype. The green band marks the requested passband; the dotted vertical is \u03BB\u2080.",
      refineNote: "The N-cavity symmetric prototype has N sub-peaks across the passband. This is the textbook Chebyshev ripple of this prototype, not a bug. Run Refinement / Needle after generation to merge them into a flat-top passband."
    },
    step5: {
      title: "Name & Generate",
      intro: "Give the design a name. It will be added as a new file in the currently selected project folder.",
      name: "Design name",
      folderHint: (folder) => `Will be added to folder: ${folder}`,
      noFolderWarn: "No project folder selected. Pick or create one in the Project Explorer first."
    }
  },
  chart: {
    resetZoom: "Reset zoom",
    saveImage: "Save picture"
  },
  numberField: {
    stepUp: "Increase (Shift \xD710, Ctrl \xD70.1). The mouse wheel steps the field you clicked into.",
    stepDown: "Decrease (Shift \xD710, Ctrl \xD70.1). The mouse wheel steps the field you clicked into."
  },
  coatingLibrary: {
    desktopOnly: "only available in the desktop app",
    sourceBuiltin: "Built-in",
    sourceUser: "My coatings",
    searchPlaceholder: "Search name, use, tag or material\u2026",
    allTypes: "All types",
    anySubstrate: "Any substrate",
    tagsLabel: "Tags",
    showTags: "Tags",
    hideTags: "Hide tags",
    clearTags: "Clear tags",
    tagGroups: {
      region: "Spectral region",
      band: "Band structure",
      purpose: "Purpose",
      function: "What it does",
      structure: "How it is built",
      geometry: "Geometry",
      substrate: "Substrate",
      context: "Context"
    },
    lambdaLabel: "\u03BB in band",
    lambdaTip: "Show only coatings whose design band contains this wavelength (nm)",
    maxLayersLabel: "Max layers",
    saveCurrent: "Save current coating\u2026",
    saveCurrentTip: "Save the front or back stack of the active design into My coatings",
    share: {
      button: "Share a coating\u2026",
      buttonTip: "Send a coating for the built-in library: a GitHub post, an email, or a file to attach",
      title: "Share a coating",
      intro: "The built-in library grows from what users send in. A layer table, a .tfs or .tfsc file, or a design from another program is enough, with or without a description. It ships in the next release with a credit to you. Select one of My coatings to send it prefilled.",
      forEntry: (name) => `Ready to send: ${name}`,
      discussion: "Post on GitHub",
      email: (address) => `Email ${address}`,
      pack: "Save file for sending\u2026",
      packTip: "Write the coating with its material data as one file to attach",
      packed: (file) => `Saved ${file}. Attach it to the post or the email.`,
      packFailed: (error) => `Could not save the file: ${error}`,
      fileHint: "The post and the email carry the layer table. Attach the saved file as well when the coating uses materials that are not built in.",
      close: "Close"
    },
    count: (shown2, total) => `${shown2} of ${total}`,
    emptyFiltered: "No coatings match the filter.",
    emptyUser: 'No saved coatings yet. Use "Save current coating\u2026" here, or Tools in the Design Editor.',
    emptyBuiltin: "The built-in library is empty in this build.",
    selectHint: "Select a coating to see its stack, spectrum and properties.",
    layersShort: (n) => `${n} layer${n === 1 ? "" : "s"}`,
    stackHeading: "Stack",
    layerNo: "#",
    material: "Material",
    thicknessNm: "d (nm)",
    substrate: "Substrate",
    incidentMedium: "Incident medium",
    band: "Design band",
    aoi: "AOI",
    polarization: "Polarization",
    referenceWavelength: "\u03BB\u2080",
    useHeading: "Use this when",
    limitationsHeading: "Limitations",
    sourceHeading: "Source",
    propertiesHeading: "Properties in the design band",
    stats: {
      avg: "avg",
      min: "min",
      max: "max",
      center: "centre \u03BB",
      fwhm: "FWHM",
      "notch-center": "notch centre \u03BB (T = 50%)",
      "notch-width": "notch width (T = 50%)",
      edge: "edge \u03BB (T = 50%)",
      extinction: "extinction Tp / Ts"
    },
    layerCount: "Layers",
    totalThickness: "Total thickness",
    specHeading: "Specification",
    noSpec: "No claims recorded for this coating.",
    pass: "pass",
    fail: "fail",
    previewHeading: "Spectrum",
    previewAt: (aoi, pol) => `${aoi}\xB0 incidence, ${pol} polarization`,
    noPreview: "No preview: a material of this coating cannot be resolved.",
    problemsHeading: "Problems",
    applyHeading: "Apply to the active design",
    sideFront: "Front",
    sideBack: "Back",
    modeReplace: "Replace the stack",
    modeAppend: "Add on top of the stack",
    apply: "Apply",
    applyNoDesign: "No design selected. Open or create a design first.",
    applied: (n, side) => `${n} layers put on the ${side} coating. Undo restores the previous stack.`,
    clashes: (ids) => `Kept the design's own definition of ${ids}; the coating may compute differently than shown here.`,
    delete: "Delete",
    confirmDelete: (name) => `Delete "${name}" from My coatings?`,
    confirmReplace: (name) => `A coating named "${name}" already exists. Replace it?`,
    deleted: (name) => `Deleted "${name}".`,
    types: {
      ar: "Antireflection",
      mirror: "Mirror",
      edge: "Edge filter",
      bandpass: "Band-pass",
      notch: "Notch filter",
      beamsplitter: "Beamsplitter",
      dichroic: "Cold and hot mirror",
      polarizer: "Polarizer",
      lowE: "Low-E",
      chirped: "Chirped mirror",
      nd: "Neutral density",
      other: "Other"
    },
    pols: { avg: "average", s: "s", p: "p" },
    saveDialog: {
      title: "Save coating to library",
      side: "Coating",
      front: "Front coating",
      back: "Back coating",
      name: "Name",
      type: "Type",
      use: "Use this when",
      band: "Design band (nm)",
      aoi: "AOI (\xB0)",
      polarization: "Polarization",
      emptyStack: "This side has no layers to save.",
      nameRequired: "Give the coating a name.",
      saved: (name) => `Saved "${name}" to My coatings.`,
      saveFailed: (reason) => `Save failed: ${reason}`,
      cancel: "Cancel",
      save: "Save"
    }
  },
  stackFormula: {
    // Stack-formula parser messages, keyed by the code the parser returns. The
    // quoted characters are formula syntax and are the same in every language.
    errors: {
      empty: "Empty formula",
      twoPipes: 'Set the media in the media fields; write the layers without "|"',
      formulaMedia: 'Set the media in the media fields; write the layers without "|"',
      noLayers: "No layers in formula",
      sideSymbol: "Side must be a material symbol",
      tokenAfterSide: "Unexpected token after side material",
      unmatchedParen: 'Unmatched ")"',
      missingParen: 'Missing ")"',
      caretAfterGroup: 'Expected "^n" after group',
      repeatCount: 'Expected repeat count after "^"',
      repeatPositive: "Repeat count must be a positive integer",
      symbolAfterCoefficient: "Expected a material symbol after the coefficient",
      expectedLayer: 'Expected a layer, "(", or coefficient',
      refLambdaPositive: "Reference wavelength must be > 0",
      invalidNumber: (raw) => `Invalid number "${raw}"`,
      unexpectedChar: (ch) => `Unexpected character "${ch}"`,
      unknownSymbols: (list, n) => `Unknown symbol${n > 1 ? "s" : ""}: ${list}. Assign a material`,
      noIndex: (material, lambda) => `${material} has no refractive index at \u03BB\u2080 = ${lambda} nm, so its quarter wave has no thickness there. Choose another \u03BB\u2080 or material`
    },
    noPreview: "no preview",
    title: "Stack Formula",
    help: "Help for this window",
    intro: "Type the layer sequence (e.g. (H L)^4 H). Coefficients are quarter-wave optical thickness (QWOT) multipliers (1 may be omitted); (\u2026)^n repeats a group; H/L/M are symbols you assign below. Pick the incident medium, substrate and layer direction with the controls below.",
    refLambda: "Reference \u03BB\u2080 (nm)",
    incidentMedium: "Incident medium",
    substrate: "Substrate",
    exitMedium: "Exit medium",
    applyToSide: "Apply to:",
    sideFront: "Front",
    sideBack: "Back",
    sideBoth: "Both",
    symmetricNote: "(symmetric, back mirrors front)",
    startFromSubstrate: "Start from substrate",
    startFromSubstrateTip: "Read the layer sequence from the substrate side instead of the ambient side",
    symbolsHeader: "Symbol \u2192 material",
    symbolsHint: "H/L/M are defaults; reassign them freely or add your own symbols. Multi-letter material names (SiO2, BK7) work directly without a symbol.",
    addSymbol: "Add symbol",
    addSymbolTip: "Define a new symbol and assign it a material",
    removeSymbol: "Remove this symbol",
    symPlaceholder: "sym",
    colMaterial: "Material",
    colThickness: "d (nm)",
    layersCount: (n) => `${n} layer${n === 1 ? "" : "s"}`,
    totalThickness: (nm) => `total ${nm} nm`,
    invalidFormula: "Invalid formula",
    newName: "New design name:",
    defaultName: "Formula Design",
    cancel: "Cancel",
    append: "Append",
    replace: "Replace",
    newDesign: "New design",
    appendTip: {
      front: "Append the generated layers to the active design front stack",
      back: "Append the generated layers to the active design back stack",
      both: "Append the generated layers to both stacks of the active design"
    },
    replaceTip: {
      front: "Replace the active design front stack (and media if specified)",
      back: "Replace the active design back stack (and media if specified)",
      both: "Replace both stacks of the active design (and media if specified)"
    },
    newTip: "Create a new design from this formula in the selected project",
    noActiveDesign: "No active design. Open or create one first",
    noFolder: "No project folder selected. Pick or create one first"
  },
  edgeFilter: {
    title: "Edge Filter",
    help: "Help for this window",
    intro: "Finds a period (aA bB cA bB aA) of two materials whose s and p edges meet at the edge wavelength at this angle of incidence. The edge is where the high-reflectance zone of an endless stack of the period begins.",
    shortPass: "Shortwave pass",
    longPass: "Longwave pass",
    edgeLambda: "Edge \u03BB (nm)",
    angle: "Angle of incidence (\xB0)",
    periods: "Periods",
    incidentMedium: "Incident medium",
    substrate: "Substrate",
    materialA: "Material A",
    materialB: "Material B",
    lower: "a from",
    upper: "a to",
    step: "Step of a",
    search: "Search",
    stop: "Stop",
    searchStarted: "Searching\u2026",
    normalIncidence: "At normal incidence s and p are the same wave, so every period has its edges together. The window gives the plain quarter-wave period, scaled so that its zone starts at the edge.",
    searching: (done, total) => `Searching: ${done} of ${total} values of a`,
    absorbs: (names, lambda) => `Absorbing at ${lambda} nm: ${names}. The search takes n alone there; the preview includes k.`,
    // Why a search cannot run or found nothing, keyed by the code it returns.
    errors: {
      edgeLambda: "The edge wavelength must be above zero.",
      angle: "The angle of incidence must be 0\xB0 or more and below 90\xB0.",
      noIndex: "A material has no refractive index at the edge wavelength.",
      sameIndex: "Materials A and B have the same index at the edge wavelength.",
      evanescent: "A material is past its critical angle at this angle of incidence.",
      lower: "The search for a starts at 0 or above.",
      upper: "The search for a ends above its start and at 2 or below.",
      step: "The step of a is 0.0001 or more.",
      failed: "The search stopped on an error."
    },
    none: "No period of this form has its s and p edges together here. Try the other pass type or a wider range of a.",
    pressSearch: "Press Search to list the periods.",
    found: (n) => `Periods found: ${n}`,
    rule: "Best first: the widest rejection band, which is the narrower of the s and p zones.",
    colOuter: "Outside",
    colZoneS: "s",
    colZoneP: "p",
    colPass: "pass",
    colWidths: "Width (nm)",
    colZoneTip: "Width of the high-reflectance zone from the edge, with the indices at the edge wavelength",
    colPassTip: "From the edge to the next zone of either polarization on the pass side; \u221E when there is none",
    formula: "Formula",
    openInStackFormula: "Open in Stack Formula",
    openInStackFormulaTip: "Close this window and open the formula in Stack Formula",
    noPreview: "no preview",
    defaultName: "Edge Filter"
  },
  designCleaner: {
    noLayers: "No layers in design.",
    side: "Side",
    sides: { front: "Front", back: "Back", both: "Both" },
    sideTips: {
      front: "Clean the front; the back stays as it is",
      back: "Clean the back; the front stays as it is",
      both: "Clean both sides"
    },
    minThickness: "Remove below",
    mergeAdjacent: "Merge same material",
    mergeAdjacentTip: "Merge adjacent layers of one material into one layer",
    reoptimize: "Re-optimize",
    reoptimizeNoOperands: "No merit operands. Define targets to enable re-optimization",
    method: "Method",
    reoptIters: "Max iter",
    apply: "Apply",
    applying: "Applying\u2026",
    nothingToDo: "Nothing to do.",
    layersBefore: "Before",
    layersAfter: "After",
    toRemove: "Remove",
    toMerge: "Merge",
    mfBefore: "MF before",
    mfAfter: "MF after",
    pendingOps: "Pending operations",
    noOps: "No pending operations. Tune the threshold or enable merging.",
    colSide: "side",
    colLayer: "layer",
    colKind: "kind",
    colMaterial: "material",
    colThickness: "thickness",
    colDetail: "detail",
    opRemove: "remove",
    opMerge: "merge",
    thinList: "Thin layers",
    thinListTip: 'Layers currently below threshold (locked layers excluded). The "Pending operations" list applies the cleanup; this is just a diagnostic view.',
    noThin: "No layers below threshold.",
    appliedMsg: (rem, mer) => `Applied: ${rem} removed, ${mer} merged.`,
    mfRefineMsg: (a, b) => `MF refined ${a.toFixed(6)} \u2192 ${b.toFixed(6)}`,
    refining: (step, iters, mf) => `Re-optimizing: step ${step} / ${iters}, MF ${mf.toFixed(6)}`,
    stop: "Stop",
    discarded: "Design switched during re-optimization; nothing applied.",
    failed: (message) => `Cleanup failed: ${message}`
  },
  colorEval: {
    noData: "No design / front layers. Add layers to evaluate color.",
    pol: "Pol",
    polAvg: "avg",
    aoi: "AOI (\xB0)",
    angleModes: { list: "List", range: "Range" },
    angleStep: "step",
    anglesCapped: (total, cap) => `The range holds ${total} angles. The first ${cap} are shown.`,
    observer: "Observer",
    illuminant: "Illuminant",
    step: "\u0394\u03BB (nm)",
    exposure: "Exposure",
    exposures: { fit: "Fit hue", 1: "As is" },
    chartLocus: "Spectrum locus",
    chartWhitePoint: "White point",
    chartCoating: "Coating",
    chartTarget: "Target",
    // The Targets button: the RCOL or TCOL rows drawn as diamonds on the diagram.
    targets: "Targets",
    targetsTip: "Show merit function targets",
    noTargetsTip: "No RCOL or TCOL rows to draw on this diagram",
    // Editing the targets on the diagram: the Edit button, its two tools, and
    // the angle a drawn target is written at.
    editTargets: "Edit",
    editTargetsTooltipOn: "Exit target editing",
    editTargetsTooltipOff: "Add, drag and delete targets directly on the diagram",
    editToolDraw: "Draw",
    editToolDelete: "Delete",
    editToolDrawTip: "Click the diagram to add a target there; drag a target to move it",
    editToolDeleteTip: "Click a target to remove its two rows; drag a target to move it",
    drawAoiNearest: "Nearest",
    drawAoiTip: "The angle a target drawn on the diagram is written at; Nearest takes the angle of the coating point nearest the click",
    chartPlanckian: "Planckian locus",
    chartSrgb: "sRGB primaries",
    diagram: "Diagram",
    // Coordinate symbols, the same in every language.
    diagrams: { xy: "x, y", uv: "u\u2032, v\u2032", ab: "a*, b*", chUv: "C*uv, huv", chAb: "C*ab, hab" },
    diagramTitles: {
      xy: "CIE 1931 chromaticity diagram, x and y",
      uv: "CIE 1976 UCS diagram, u\u2032 and v\u2032",
      ab: "CIELAB a* and b* at the coating's lightness L*",
      chUv: "CIELUV chroma C*uv and hue huv at the coating's lightness L*",
      chAb: "CIELAB chroma C*ab and hue hab at the coating's lightness L*"
    },
    show: "Show",
    display: {
      showWavelengths: "Wavelengths on the locus",
      showWhite: "White point",
      showPlanckian: "Planckian locus",
      showSrgb: "sRGB primaries"
    },
    refWhite: "Reference white",
    xyY: "x y Y (chromaticity)",
    XYZ: "X Y Z (tristimulus)",
    dominant: "Dominant \u03BB",
    complementary: "Complementary \u03BB",
    purityCol: "Purity",
    // What each value in the results is, shown over it, by the value's key.
    // The color targets' fields read the same text.
    valueTips: {
      X: "Tristimulus value X: how strongly the light stirs the observer's x\u0304 color-matching function",
      Y: "Luminous reflectance or transmittance: the share of the light the eye sees reflected or transmitted, in %. Y follows the eye's sense of brightness alone",
      Z: "Tristimulus value Z: how strongly the light stirs the observer's z\u0304 color-matching function",
      x: "Chromaticity x = X / (X + Y + Z): where the color sits on the x, y diagram with its brightness taken out",
      y: "Chromaticity y = Y / (X + Y + Z): where the color sits on the x, y diagram with its brightness taken out",
      L: "Lightness L*, from 0 for black to 100 for white",
      a: "a*: where the color sits around the white, from green below 0 to red above. 0, 0 is neutral",
      b: "b*: where the color sits around the white, from blue below 0 to yellow above. 0, 0 is neutral",
      Cab: "Chroma C*ab: a*, b* as a distance from the white, how strong the tint is",
      hab: "Hue angle hab: a*, b* as an angle, which hue it is: 0\xB0 red, 90\xB0 yellow, 180\xB0 green, 270\xB0 blue",
      us: "u*: the CIE L*u*v* counterpart of a*, from green below 0 to red above. L*u*v* is built on u\u2032, v\u2032",
      vs: "v*: the CIE L*u*v* counterpart of b*, from blue below 0 to yellow above. L*u*v* is built on u\u2032, v\u2032",
      Cuv: "Chroma C*uv: the CIE L*u*v* counterpart of C*ab, how strong the tint is",
      huv: "Hue angle huv: the CIE L*u*v* counterpart of hab, which hue it is",
      suv: "Saturation suv: the chroma C*uv for each unit of lightness L*",
      up: "Chromaticity u\u2032 = 4X / (X + 15Y + 3Z), on the CIE 1976 UCS diagram, stretched so that equal distances are closer to equal steps the eye sees",
      vp: "Chromaticity v\u2032 = 9Y / (X + 15Y + 3Z), on the CIE 1976 UCS diagram, stretched so that equal distances are closer to equal steps the eye sees",
      u60: "Chromaticity u, the older CIE 1960 chromaticity, on which the correlated color temperature is measured",
      v60: "Chromaticity v, the older CIE 1960 chromaticity, on which the correlated color temperature is measured",
      hL: "Hunter L: lightness on an older scale, still named in some specifications",
      ha: "Hunter a: green against red on an older scale, still named in some specifications",
      hb: "Hunter b: blue against yellow on an older scale, still named in some specifications",
      dominant: "Dominant wavelength \u03BBd: the spectral color that, mixed with the illuminant's white, matches the coating's color. It names the hue. A purple has none and has a complementary wavelength instead",
      complementary: "Complementary wavelength \u03BBc, for a purple, which no single wavelength matches: the spectral color on the far side of the white. Any other color has a dominant wavelength instead",
      purity: "Purity: how far the color sits from the white toward its spectral color, from 0 % at the white to 100 % on the spectral locus",
      cct: "Correlated color temperature: the temperature, in K, of the blackbody whose color is nearest. Only colors near the Planckian locus have one",
      duv: "Duv: how far the color sits from the Planckian locus on the u, v diagram: positive above it, negative below",
      dL: "\u0394L*: how far this color's L* is from that of the color it is measured against",
      da: "\u0394a*: how far this color's a* is from that of the color it is measured against",
      db: "\u0394b*: how far this color's b* is from that of the color it is measured against",
      dEab: "\u0394E*ab: the straight distance between the two colors in L*a*b*. About 1 is often taken as the smallest difference seen side by side",
      dE00: "\u0394E00: the difference between the two colors by the CIEDE2000 formula, which follows the eye more closely. About 1 is often taken as the smallest difference seen side by side"
    },
    views: { table: "Table", differences: "Differences", patch: "Color Patch" },
    tableSpaceTitle: "Color space the table shows",
    againstFirst: (angle) => `Against ${angle}\xB0, the first angle`,
    againstEnvironment: (env) => `Against environment ${env} at the same angle`,
    refNote: "CIE 15:2004 standard data. Y = luminance factor (%). Swatch is Bradford-adapted to a D65 display."
  },
  specification: {
    polAvg: "avg",
    // Qualifier preset names for the Specification toolbar. BBAR, AR, HR, NIR,
    // DWDM, FWHM, V-coat and the channel letters are designations and read the
    // same everywhere; the words around them do not.
    presets: {
      bbarVis: "BBAR visible (400\u2013700 nm)",
      bbarVisDesc: "Broadband AR: Tavg \u2265 99 %, Rmax \u2264 1 % across the visible band.",
      photopicAr: "Photopic AR (Tvis \u2265 99 %)",
      photopicArDesc: "Visual-weighted Tvis \u2265 99 % under D65 \xD7 CIE 2\xB0 photopic.",
      coldMirror: "Cold mirror (vis HR + NIR pass)",
      coldMirrorDesc: "Reflects visible (R \u2265 95 % on 400\u2013700), transmits NIR (T \u2265 90 % on 800\u20131100).",
      hotMirror: "Hot mirror (vis pass + NIR HR)",
      hotMirrorDesc: "Transmits visible (T \u2265 90 % on 400\u2013700), reflects NIR (R \u2265 90 % on 800\u20131100).",
      dwdm: "DWDM C-band 100 GHz (\u22481550 nm)",
      dwdmDesc: "Bandpass filter: peak at 1550 \xB1 0.1 nm, FWHM \u2264 0.4 nm, Tpeak \u2265 95 %.",
      longPass: "Long-pass filter @ 600 nm",
      longPassDesc: "Edge at 600 nm: T \u2264 1 % below 580 nm, T \u2265 90 % above 620 nm.",
      vCoat: "V-coat AR @ 550 nm",
      vCoatDesc: "Single-wavelength AR: R(550) \u2264 0.2 %, T(550) \u2265 99 %."
    },
    add: "Add",
    addKindLabel: "Add:",
    remove: "Remove",
    enabledLabel: "on",
    labelPlaceholder: "optional label",
    generateMF: "Generate MF",
    specPassBadge: "Spec PASS",
    failSuffix: "fail",
    specLabel: "Spec:",
    generateMFTip: "Convert qualifiers into MF operands (OPGT/OPLT) and overwrite design.meritOperands.",
    allPass: "All requirements pass",
    someFail: "Some requirements failing",
    noActive: "No active qualifiers",
    passingSuffix: "passing",
    noMFRow: (names) => `Generate MF writes no merit row for ${names.join(", ")}.`,
    emptyTitle: "No design requirements yet.",
    emptyHint: "Add specifications your design must satisfy (T/R/A levels, central wavelength, FWHM, integral targets, etc.).",
    channel: "Ch",
    pol: "pol",
    direction: "dir",
    dirMax: "max",
    dirMin: "min",
    level: "level",
    levelTip: "Crossing level as a fraction of peak (e.g. 0.5 = half-max).",
    levelUsedAs: (level) => `read as ${level}: the level is a fraction between 0 and 1`,
    edge: "edge",
    left: "left",
    right: "right",
    side: "side",
    sideFront: "front",
    sideBack: "back",
    sideBoth: "both",
    sideTip: "Which coating the check adds up: the front, the back (on a symmetric design, the front mirrored) or both. Generate MF writes a TT row for a thickness check only when this is the coating the optimizer works on.",
    step: "step",
    stepAuto: "auto",
    provisionalTip: "Read at the default step for now; the value at this requirement's own Step follows when it is worked out, or when the optimizer run stops.",
    stepTips: {
      peak: "Step the band is searched for a peak at. Peaks closer than about two steps can read as one. Generate MF writes the same step on the merit row; a fine step over a wide band slows runs and Monte Carlo.",
      scan: "Step the band is scanned at, with never fewer than 301 samples across the band; on a peak it is also the step the peak is searched at, while a dip is found on the design's fringe grid. Each crossing of the level is found exactly between samples; the step decides which peak is found and whether a narrow feature between it and its crossing is seen. A fine step over a wide band slows Monte Carlo.",
      band: "Step of the band's grid. Auto takes the grid from the design's fringes, no more than 2 nm apart, which can step over a narrow pass band; a set step is the grid exactly. Generate MF writes the same step on the merit row; a fine step over a wide band slows runs and Monte Carlo."
    },
    integralPreset: "preset",
    pickPreset: "Pick a saved integral preset",
    customPreset: "(custom)",
    curve: "curve",
    pickCurve: "(pick a measured T, R or A curve\u2026)",
    cmp: "cmp",
    target: "target",
    tol: "tol",
    lo: "lo",
    hi: "hi",
    presetLabel: "Preset:",
    presetPicker: "(pick a built-in spec\u2026)",
    presetTip: "Canned spec sheets for common coating types",
    apply: "Apply",
    modeReplace: "replace",
    lamStart: "\u03BB start",
    lamEnd: "\u03BB end",
    aoi: "AOI",
    modeAppend: "append",
    modeTip: "Replace = overwrite current list; Append = add to it",
    savedLabel: "Saved:",
    diskPicker: "(pick a saved spec\u2026)",
    diskEmpty: "(no saved presets)",
    diskTip: "User-saved spec presets from Documents\\TFStudio\\Qualifiers\\",
    load: "Load",
    loaded: "Loaded",
    loadError: "Load failed",
    savePreset: "Save\u2026",
    saveTip: "Save current spec list as a reusable preset",
    savePresetPrompt: "Save spec preset as:",
    savedAs: "Saved as",
    saveError: "Save failed",
    noQualifiersToSave: "Add at least one qualifier first.",
    confirmDelete: "Delete preset",
    confirmReplace: (name) => `A spec preset named "${name}" already exists. Replace it?`,
    deleteTip: "Delete the selected saved preset",
    deleted: "Deleted",
    // A design with environments: each requirement's Env field, the
    // environment its value and mark are read in, and where failing ones fail.
    env: "Env",
    envTip: "The environment this requirement is judged in: All, or one of them",
    envAll: "All",
    envGone: "(no such environment)",
    notJudgedIn: (n) => `This requirement is not judged in environment ${n}`,
    valuesIn: (label) => `Values in environment ${label}`,
    valuesInTip: "Each requirement shows its value and mark in the current environment, as the merit tables do, and none where it is not judged there. The count covers every environment that is on.",
    failingIn: (labels) => labels.length === 1 ? `Failing in environment ${labels[0]}` : `Failing in environments ${labels.join(", ")}`,
    summaries: {
      notComputable: "value not computable",
      disabled: "disabled",
      unknownKind: (kind) => `Unknown qualifier kind: ${kind}`,
      fwhmNotBracketed: (pct, lamStart, lamEnd) => `FWHM @ ${pct}% not bracketed in [${lamStart},${lamEnd}] nm`,
      edgeNotCrossed: (pct) => `Edge level ${pct}% not crossed in band`,
      noCurve: "the measured curve is not on this design",
      environmentOff: "its environment is off"
    },
    kinds: {
      T_AT: "T at \u03BB",
      R_AT: "R at \u03BB",
      A_AT: "A at \u03BB",
      T_AVG: "Avg T over band",
      R_AVG: "Avg R over band",
      A_AVG: "Avg A over band",
      MIN_MAX: "Min / Max T/R/A in range",
      INTEGRAL: "Weighted integral (Tvis / Tsol / \u2026)",
      CENTRAL_LAMBDA: "Central \u03BB (peak / notch)",
      FWHM: "FWHM (full width at level\xB7peak)",
      EDGE_LAMBDA: "Edge \u03BB (LP / SP crossing)",
      THICKNESS_BUDGET: "Total thickness \u2264 budget",
      LAYER_COUNT: "Layer count",
      PPEF: "Peak-to-peak error vs curve (dB)"
    }
  },
  historyWin: {
    empty: "No history yet. Edit the design or run the optimizer.",
    title: "Design History",
    summary: (total, pos) => `${total} states \xB7 current #${pos}`,
    state: "State",
    layers: "Layers",
    mf: "MF",
    omf: "OMF",
    oldest: "Oldest recorded",
    current: "Current",
    undoState: "Undo to here",
    redoState: "Redo to here",
    jumpTip: "Click to jump the design to this state"
  },
  variator: {
    baselineCurve: (quantity) => `${quantity} (baseline)`,
    title: "Variator",
    varied: "modified",
    atBaseline: "baseline",
    revert: "Revert",
    revertTip: "Reset all sliders to baseline and restore the design.",
    resetRow: "Reset to baseline",
    frontLayers: "Front layers",
    backLayers: "Back layers",
    substrate: "Substrate",
    materials: "Material n/k offsets",
    matNote: "\u0394n, \u0394k applied as constant offsets to dispersive n(\u03BB), k(\u03BB). Local to the Variator preview; other windows show the unperturbed materials.",
    preview: "Preview",
    showBaseline: "Show baseline overlay",
    targets: "Targets",
    targetsOn: "Show merit function targets",
    targetsNone: "No merit function targets defined",
    modifiedTip: "Live preview. Ctrl+Z reverts to baseline",
    calcError: (message) => `Calculation error: ${message}`
  },
  gradualEvolution: {
    run: "Run",
    stop: "Stop",
    reset: "Reset",
    clearHistory: "Clear history",
    runSeparator: (n) => `Run ${n}`,
    best: "Best",
    genLabel: "Gen:",
    layersLabel: "Layers:",
    mfLabel: "MF:",
    omfLabel: "OMF:",
    omfTip: "Optical merit, excluding thickness constraints (MNT/MXT/TT/STR)",
    bestLabel: "Best:",
    genAxis: "Generation",
    geStepSeries: "GE step",
    geStepLabel: "GE steps:",
    noOperands: "No operands. Open Merit Function Editor to set up targets.",
    noMaterials: "No materials selected in pool.",
    noGens: "Run Gradual Evolution to see cycles.",
    smartSeed: "Smart starting design",
    smartSeedHelp: "Before optimizing, generate the canonical antireflection starting designs from the material pool, refine them all on the worker pool (off the UI thread, in parallel), and begin from the best. Your current design is always one of the candidates, so this can only match or improve the starting point, and it never blocks the interface.",
    smartSeedRefineOnly: (setting, option) => `Applies only with ${setting} set to ${option}.`,
    smartSeeding: (n) => `Smart seed: refining ${n} starting designs\u2026`,
    deepSearch: "Deep search",
    deepSearchHelp: "When nothing is left to try, start again from the best design with its thicknesses perturbed instead of ending the run. The run then goes on until you press Stop or it reaches the Target MF; Max GE cycles does not apply. The best design found is kept.",
    materialPool: "Material Pool",
    poolAll: "All",
    poolClear: "Clear",
    advanced: "Advanced",
    settings: "Settings",
    maxLayers: "Max layers",
    maxGeCycles: "Max GE cycles",
    targetMF: "Target MF",
    dlsIter: "Refine iter / gen",
    dMin: "Min thickness (nm)",
    mntHint: (mnt) => `\u2260 MNT ${mnt} nm, so sub-constraint layers are possible`,
    preemptiveN: "Preemptive N",
    preemptiveRel: "Preemptive \u0394rel",
    mfTrend: "MF Trend",
    noTrendYet: "Run to see the merit-function trend.",
    cycles: "Accepted Improvements",
    genCol: "Gen",
    typeCol: "Type",
    layersCol: "Layers",
    mfCol: "MF",
    omfCol: "OMF",
    totCol: "TOT, nm",
    timeCol: "Time",
    dMFCol: "\u0394MF",
    matCol: "Material",
    restore: "Restore",
    topDesigns: "Top Designs (Pareto: fewest layers & best MF)",
    typeNeedle: "Needle",
    typeGE: "GE",
    typeClean: "Clean",
    typeSeed: "Seed",
    typeBaseline: "Start",
    typeRefine: "Refine",
    typePerturb: "Perturb",
    consolidate: "Consolidate on finish",
    consolidateOn: "On",
    consolidateOff: "Off",
    consolidateTol: "Consolidate tol, %",
    status: {
      scanning: "Scanning needle positions\u2026",
      refining: (gen) => `Refining (needle gen ${gen})\u2026`,
      geScanning: "Scanning GE insertion positions\u2026",
      geRefining: (n) => `DLS after GE step ${n}\u2026`,
      noImprove: "Needle stalled, running GE step\u2026",
      preemptive: "Preemptive GE trigger, running GE step\u2026",
      targetMet: (mf) => `Target MF reached: MF ${mf.toFixed(6)}.`,
      maxLayers: (n) => `Max layers (${n}) reached.`,
      maxGeCycles: (n) => `Max GE cycles (${n}) reached.`,
      done: "Gradual Evolution complete.",
      freeing: "Freeing a layer\u2026",
      perturbing: "Deep search: perturbing the best design\u2026",
      stuck: "Nothing left to try. Deep search keeps a run going.",
      seedRefining: "Refining the starting design\u2026",
      seedKeptBulk: "Starting design, bulk kept\u2026",
      scanningSide: (side) => side === "back" ? "Scanning needle positions, back side\u2026" : "Scanning needle positions, front side\u2026",
      refiningCandidates: (n, side) => `Refining ${n} candidate${n > 1 ? "s" : ""}${side === "back" ? ", back side" : side === "front" ? ", front side" : ""}\u2026`,
      consolidating: "Consolidating layers\u2026",
      workerFailed: "A worker failed; the design is unchanged.",
      presampleFailed: "Could not prepare the materials for the workers.",
      sideReset: (side) => side === "back" ? "Back side reset." : "Front side reset."
    }
  },
  processSim: {
    title: "Process Deposition Simulator",
    subtitle: "Scrubs through layer-by-layer deposition and exports .res files for in-chamber spectrophotometric monitoring. Layer 1 = first deposited (touches substrate).",
    sectionSetup: "Setup",
    sectionRates: "Deposition Rates (optional)",
    sectionTimeline: "Timeline",
    sectionSequence: "Deposition sequence",
    activeSide: "Active side",
    front: "Front",
    back: "Back",
    depositOn: "Deposit on",
    modePart: "Part",
    modeChips: "Witness chips",
    layersPerChip: "Layers per chip",
    chipGlass: "Chip glass",
    chipGlassHint: "The witness chip the monitor watches. It follows the design substrate; pick another material when the witness is a different glass than the part.",
    chipGlassReset: "Reset",
    witnessRatio: "Witness ratio",
    witnessRatioHint: "Thickness the witness chip receives, as a multiple of the thickness the part receives.",
    layerChip: "Chip",
    chipPlanHint: "Each chip carries only the layers assigned to it, starts from bare glass and is read in air. Chip numbers, chip glass and witness ratio are shared with the Monitor Worksheet.",
    secondSurface: "Opposite side",
    bare: "Bare",
    coated: "Coated",
    aoi: "AOI (\xB0)",
    polarization: "Polarization",
    polAvg: "avg",
    spectralRange: "Spectral range",
    from: "from",
    to: "to",
    step: "Step (nm)",
    pointsHint: (n) => `${n} points`,
    invalidRange: "Invalid wavelength range",
    hintNoOtherLayers: "Opposite side has no layers, so bare and coated will look the same.",
    play: "\u25B6 Play",
    pause: "\u275A\u275A Pause",
    reset: "\u27F2 Reset",
    speed: "Speed",
    speedX: (x) => `${x}\xD7`,
    progress: "Progress",
    currentStep: (k, n) => `Step ${k} / ${n}`,
    currentTime: (t, tot) => `${t.toFixed(1)} s / ${tot.toFixed(1)} s`,
    showAllLayers: "Show all layers",
    showAllHint: "Draws the finished curve for every layer. With it off only the layer the timeline is on is drawn, which is the one you are reading during a run.",
    exportStep: "Export step (nm)",
    exportStepHint: "Wavelength step written into the exported files. Set it to your spectrophotometer\u2019s grid; it does not affect the chart.",
    fileFormat: "File format",
    filesLabel: "Files",
    filesPerStep: "One per step",
    filesTable: "One table",
    filesTableHint: "One file with a column per step. On witness chips, one file per chip.",
    headerLabel: "Header",
    headerLayers: "Layer table",
    headerLayersHint: "The .res header: report, design, layer table and target-file blocks.",
    headerConditions: "Conditions",
    headerConditionsHint: "Design, step, angle, side and polarization on # lines. Measured Spectra reads the angle and polarization back on import.",
    headerNone: "None",
    headerNoneHint: "Numbers only, without column names.",
    delimiterLabel: "Delimiter",
    decimalsLabel: "Decimal places",
    decimalMarkLabel: "Decimal mark",
    jumpToLayer: "Click to move to this layer and hold it",
    releaseLayer: "Click to release this layer",
    layerNum: "#",
    layerMat: "Material",
    layerThk: "Thickness (nm)",
    rateNmS: "Rate (nm/s)",
    layerTime: "Time (s)",
    perLayer: "Per-layer time",
    totalTime: "Total time",
    noLayers: "Active coating is empty. Add layers in the Design Editor.",
    saveBtn: (ext) => `Save ${ext} Files\u2026`,
    saving: "Saving\u2026",
    savingStep: (i, n) => `Saving ${i} / ${n}\u2026`,
    errNoLayers: "Active coating has no layers with non-zero thickness.",
    errSave: (err) => `Failed to write files: ${err}`,
    successMsg: (n, ext, dir) => `Saved ${n} ${ext} file${n === 1 ? "" : "s"} to ${dir}`,
    successMsgChips: (n, ext, chips, dir) => `Saved ${n} ${ext} files for ${chips} chip${chips === 1 ? "" : "s"} to ${dir}`,
    legendBaseline: "Baseline (uncoated)",
    legendStep: (k) => `After step ${k}`,
    legendLive: "Current",
    rateHint: "Rates are used only to scale the timeline. Default 1 nm/s."
  },
  // ── Zemax Coatings ──────────────────────────────────────────────────────────
  zemaxCoatings: {
    fileTitle: "COATING.DAT file",
    fileHint: "Reads the material (MATE) tables and coating (COAT) layer stacks of a Zemax OpticStudio COATING.DAT. A relative (wave) thickness converts as d = T\xB7\u03BB\u2080/n\u2080.",
    tabCoatings: "Coatings",
    tabMaterials: "Materials",
    tabExport: "Export",
    loadBtn: "Load COATING.DAT\u2026",
    loading: "Loading\u2026",
    loadedFile: (name) => `Loaded: ${name}`,
    noFile: "No file loaded. Click \u201CLoad COATING.DAT\u2026\u201D to import a Zemax coating file.",
    refWavelength: "Reference \u03BB\u2080 (nm)",
    refWaveHint: "Converts relative (wave) thicknesses to nm. Zemax uses the lens primary wavelength; default 550 nm.",
    warningsN: (n) => `${n} warning${n === 1 ? "" : "s"}`,
    colName: "Name",
    colType: "Type",
    colLayers: "Layers",
    typeStack: "Layer stack",
    typeIdeal: "Ideal",
    typeTable: "Table (R/T)",
    typeEncrypted: "Encrypted",
    noCoatings: "No coatings in this file.",
    selectCoating: "Select a layer-stack coating on the left to preview and import it.",
    layersHeader: "Layers (incident side \u2192 substrate)",
    colMaterial: "Material",
    colThickness: "Thickness",
    colMode: "Mode",
    modeAbs: "\xB5m",
    modeRel: "wave",
    importToFront: "Import \u2192 front coating",
    importToBack: "Import \u2192 back coating",
    importNoDesign: "No design selected. Open or create a design first.",
    importFrontIgnored: 'The front coating is ignored ("Ignore other side" is on in the Design Editor). Uncheck it to import to the front coating.',
    importNotStack: "Only layer-stack (COAT) coatings import to a design. Ideal/Table/Encrypted are informational.",
    notImportable: "Not importable: no layer data (encrypted / ideal / table). Cannot be converted to a design.",
    importedCoating: (name, n, cat) => `Imported \u201C${name}\u201D \u2192 ${n} layer${n === 1 ? "" : "s"} (front). Materials added to catalog \u201C${cat}\u201D.`,
    saveToLibrary: "Save to Coating Library\u2026",
    saveToLibraryTip: "Save this coating into My coatings, between the incident medium and the substrate of the active design",
    librarySource: (name, file) => `Zemax COAT \u201C${name}\u201D from ${file}`,
    repeatedNames: (n) => `${n} material name${n === 1 ? " is" : "s are"} defined more than once`,
    repeatedNamesDetail: (names) => `${names}. Each record imports on its own, a later one with (2), (3) after its name. A coating layer that names one is built with the last record of that name.`,
    repeatedRow: (index, count) => `${index} of ${count}`,
    repeatedRowTip: (name) => `This name is defined more than once in the file. This record imports as ${name}.`,
    colPoints: "Points",
    colRange: "\u03BB range (\xB5m)",
    noMaterials: "No materials in this file.",
    importSelected: "Import selected \u2192",
    importAll: "Import all \u2192",
    selectAll: "All",
    clearSel: "Clear",
    catalogName: "Catalog",
    importedMaterials: (n, cat) => `Imported ${n} material${n === 1 ? "" : "s"} into catalog \u201C${cat}\u201D.`,
    noSelection: "No materials selected.",
    exportTitle: "Generate COATING.DAT from the current design",
    frontLayerCount: (n) => `${n} front-coating layer${n === 1 ? "" : "s"}`,
    thicknessMode: "Layer thickness",
    thicknessAbs: "Absolute (\xB5m)",
    thicknessRel: "Relative (waves)",
    thicknessAbsHint: "Lossless: physical thickness in micrometres (is_absolute = 1).",
    thicknessRelHint: "Optical thickness in waves of \u03BB\u2080 (Zemax-native, portable across wavelengths).",
    sampleGrid: "Material sampling grid (nm)",
    step: "step",
    coatingName: "Coating name",
    materialScope: "Include materials",
    scopeUsed: "Used by design",
    scopeAll: "All catalog materials",
    generate: "Generate preview",
    preview: "Preview",
    generated: (materials, layers) => `${materials} MATE record${materials === 1 ? "" : "s"} and ${layers} layer${layers === 1 ? "" : "s"} written.`,
    saveBtn: "Save COATING.DAT\u2026",
    saving: "Saving\u2026",
    nothingToExport: "The current design has no front-coating layers to export.",
    exportBlocked: (ids) => `COATING.DAT export is blocked until these materials are replaced: ${ids}`,
    exportUnresolved: (id) => `Not exported: material ${id} has no n,k on this computer.`,
    replaceTitle: "Replace changed materials?",
    replaceChanged: (cat, names) => `These materials in catalog \u201C${cat}\u201D differ from the file: ${names}. Replace them with the data in the file?`,
    replaceButton: "Replace",
    savedFile: (path) => `Saved ${path}`,
    errSave: (err) => `Save failed: ${err}`,
    errLoad: (err) => `Load failed: ${err}`,
    errParse: "Could not read this file as a Zemax COATING.DAT.",
    layersN: (n) => `${n}`
  },
  // ── CODE V Coatings ─────────────────────────────────────────────────────────
  codevCoatings: {
    fileTitle: "CODE V file",
    fileHint: "Reads a CODE V MULTILAYER (MUL) coating: the .seq command file that enters a stack, or the .mul file CODE V saves from it. Thicknesses are shown physical, in nm.",
    tabImport: "Import",
    tabExport: "Export",
    openBtn: "Open .seq or .mul\u2026",
    loading: "Loading\u2026",
    noFile: "No file loaded. Open a CODE V .seq command file or a .mul file saved by CODE V.",
    loadedFile: (name, n) => `Read ${name}: ${n} layer${n === 1 ? "" : "s"}.`,
    summaryIncident: "Incident medium in the file",
    summarySubstrate: "Substrate in the file",
    summaryWavelengths: "Wavelengths",
    wavelengthsValue: (n, min, max) => `${n}, ${min} to ${max} nm`,
    summaryAngles: "Angles of incidence",
    summaryRef: "Reference wavelength",
    layersHeader: (n) => `${n} layer${n === 1 ? "" : "s"}, incident side first`,
    colMaterial: "Material",
    colThickness: "Thickness (nm)",
    colLocked: "Locked",
    importToFront: "Import \u2192 front coating",
    importToBack: "Import \u2192 back coating",
    importBackSymmetric: "The back coating mirrors the front (Symmetric). Import to the front coating.",
    importFrontIgnored: 'The front coating is ignored ("Ignore other side" is on in the Design Editor). Uncheck it to import to the front coating.',
    importBackIgnored: 'The back coating is ignored ("Ignore other side" is on in the Design Editor). Uncheck it to import to the back coating.',
    importNoDesign: "No design selected. Open or create a design first.",
    saveToLibrary: "Save to Coating Library\u2026",
    saveToLibraryTip: "Save this coating into My coatings, between the incident medium and the substrate the file gives",
    librarySource: (file) => `CODE V MUL coating from ${file}`,
    importedFront: (n, cat) => `Imported ${n} layer${n === 1 ? "" : "s"} to the front coating. Materials are in catalog \u201C${cat}\u201D.`,
    importedBack: (n, cat) => `Imported ${n} layer${n === 1 ? "" : "s"} to the back coating. Materials are in catalog \u201C${cat}\u201D.`,
    warnUnknownCommand: (command, line) => `Line ${line}: ${command} is not a command TFStudio reads, so it was skipped.`,
    warnExtraValues: (command, line, count, limit) => `Line ${line}: CODE V reads the first ${limit} values of one ${command} command and ignores the other ${count}, so they were left out here too.`,
    warnExtraMicValues: (label, line, count, limit) => `Line ${line}: CODE V reads the first ${limit} values of MIC entry '${label}' and ignores the other ${count}, so they were left out here too.`,
    warnDecimalComma: (line) => `Line ${line} is the first with a decimal comma. TFStudio reads a comma between two digits as a decimal point, but CODE V does not read such a number, so this file does not run in CODE V as it is.`,
    warnResampled: (material, from, to) => `${material}: ${from} wavelengths cut to ${to} for its MIC entry, as CODE V takes at most 21. Points were added where CODE V's interpolation missed the material most, until it matched every wavelength to the 6 decimals written or 21 were kept.`,
    warnIncidentAbsorbs: (material) => `${material} absorbs, but CODE V takes no k for the incident medium. Only its n is written.`,
    warnSubstrateAbsorbs: (material) => `${material} absorbs, but CODE V takes no k for the substrate. Only its n is written.`,
    warnRefOutsideTable: (label) => `REF is outside the MWL range of '${label}', so thicknesses in waves were converted with its n at REF extrapolated from the table, the way CODE V extrapolates it.`,
    warnCoupledLayers: (count) => `${count} layer${count === 1 ? " is" : "s are"} coupled to others in CODE V (code 1 to 99). TFStudio has no coupled layers, so ${count === 1 ? "it comes" : "they come"} in free.`,
    warnOther: (kind) => `Note from the reader: ${kind}`,
    errNoStack: "No coating in this file: it has no MDA stack with a COA layer.",
    errMissingCommand: (command) => `The file has no ${command}, which CODE V needs to define the stack.`,
    errMicMismatch: (label, line) => `Line ${line}: MIC entry '${label}' does not have one value for each MWL wavelength.`,
    errUnknownGroup: (label) => `COA calls group '${label}', which no GRO before it defines.`,
    errUnknownMaterial: (label) => `'${label}' is not in the file's MIC catalog.`,
    errBadNumber: (line, text) => `Line ${line}: "${text}" is not a number.`,
    errNotMul: "This is not a .mul file saved by CODE V.",
    errParse: (kind) => `Could not read this file (${kind}).`,
    errLoad: (err) => `Load failed: ${err}`,
    exportTitle: "Write a CODE V .seq file from the current design",
    exportHint: (n) => `${n} layer${n === 1 ? "" : "s"} on this side, written from the incident medium to the substrate with physical thicknesses in nm. The file ends with SAV, so running it in CODE V writes the .mul.`,
    side: "Side",
    sideFront: "Front",
    sideBack: "Back",
    titleField: "Title (TIT)",
    saveName: "File name (SAV)",
    refWavelength: "REF (nm)",
    wavelengths: "Analysis wavelengths, WL (nm)",
    step: "step",
    wavelengthCount: (n) => `${n} wavelength${n === 1 ? "" : "s"}`,
    angles: "Angles of incidence, ANG (\xB0)",
    addAngle: "Add an angle",
    removeAngle: "Remove this angle",
    anglesFull: (limit) => `CODE V takes up to ${limit} angles`,
    generate: "Generate preview",
    preview: "Preview",
    saveBtn: "Save .seq\u2026",
    generated: (n, warnings) => `${n} layer${n === 1 ? "" : "s"} written${warnings ? `, ${warnings} warning${warnings === 1 ? "" : "s"}` : ""}.`,
    nothingToExportFront: "The front of the current design has no layers to export.",
    nothingToExportBack: "The back of the current design has no layers to export.",
    exportBlocked: (ids) => `CODE V export is blocked until these materials are replaced: ${ids}`,
    exportUnresolved: (id) => `Not exported: material ${id} has no n,k on this computer.`,
    errTooManyLayers: (count, limit) => `${count} layers: CODE V takes up to ${limit}.`,
    errTooManyWavelengths: (count, limit) => `${count} wavelengths: CODE V takes up to ${limit}. Use a larger step or a shorter range.`,
    errNoWavelengths: "No analysis wavelengths: CODE V needs at least one.",
    errTooManyAngles: (count, limit) => `${count} angles: CODE V takes up to ${limit}.`,
    errNoIndex: (material) => `${material} has no index at any of the analysis wavelengths.`,
    errExport: (kind) => `Could not write the file (${kind}).`,
    savedFile: (path) => `Saved ${path}`,
    errSave: (err) => `Save failed: ${err}`
  },
  // ── Script Console ──────────────────────────────────────────────────────────
  scriptConsole: {
    run: "Run",
    stop: "Stop",
    runTip: "Run the script (Ctrl+Enter)",
    openBtn: "Open\u2026",
    openTip: "Open a .js or .py script. Opening only reads it; it runs when you press Run.",
    saveBtn: "Save\u2026",
    saveTip: "Save the script as a .js or .py file, by its language",
    unsavedTitle: "Unsaved changes",
    discardConfirm: "Discard the unsaved changes to the script in the editor?",
    discardBtn: "Discard",
    languageLabel: "Language",
    languages: { javascript: "JavaScript", python: "Python" },
    editorLabel: "Script",
    editorPlaceholder: {
      javascript: "A script in JavaScript. tf holds the TFStudio API, tf.design the open design.\n\nconsole.log(tf.design.name);",
      python: "A script in Python. tf holds the TFStudio API, tf.design the open design.\n\nprint(tf.design.name)"
    },
    // The editor's own words, CodeMirror's phrases, by their English text.
    editorPhrases: {
      "Find": "Find",
      "Replace": "Replace",
      "next": "next",
      "previous": "previous",
      "all": "all",
      "match case": "match case",
      "regexp": "regexp",
      "by word": "by word",
      "replace": "replace",
      "replace all": "replace all",
      "close": "close",
      "current match": "current match",
      "replaced $ matches": "replaced $ matches",
      "replaced match on line $": "replaced match on line $",
      "on line": "on line",
      "Go to line": "Go to line",
      "go": "go",
      "Control character": "Control character",
      "Selection deleted": "Selection deleted"
    },
    python: {
      found: (version, path) => `Python ${version}: ${path}`,
      none: "No Python 3.8 or newer was found. Install Python, or set the path of python.exe in Preferences > Automation.",
      old: (version, path) => `Python ${version} (${path}) is too old: scripts need Python 3.8 or newer. Set the path of a newer one in Preferences > Automation.`,
      setPath: (path) => `The Python set in Preferences > Automation does not run: ${path}. Set the path of python.exe there, or clear it to use the Python on PATH.`
    },
    outputLabel: "Output",
    outputPlaceholder: "What the script prints shows here.",
    running: (s) => `Running, ${s} s`,
    doneIn: (s) => `Done in ${s} s`,
    stoppedAfter: (s) => `Stopped after ${s} s`,
    failedAfter: (s) => `Failed after ${s} s`,
    applied: "The design in tf.design was applied to the open design. Undo (Ctrl+Z) reverts it.",
    notApplied: {
      noDesign: "Not applied: no design was open when the script started.",
      switched: "Not applied: the design the script started on is no longer the open one.",
      optimizing: "Not applied: an optimization run in another window is changing the design.",
      edited: "Not applied: the design changed while the script ran, and applying would overwrite that change."
    },
    notADesign: (reason) => `Not applied: tf.design does not hold a design. ${reason}`,
    stoppedNote: "Stopped. Nothing was applied.",
    stoppedClosed: "Stopped because the console was closed, hidden or moved. Nothing was applied.",
    outputHidden: (n) => `${n} earlier ${n === 1 ? "line is" : "lines are"} not shown.`,
    lineCut: (n) => ` \u2026 (${n} more characters not shown)`,
    noAnswer: "The script ended without an answer, and nothing was applied.",
    refused: "Not run: a script runs only from the TFStudio window.",
    folderGone: (folder) => `Not run: the script's folder ${folder} is not there, and a Python script runs in its folder. Save the script to a folder that exists, then run it.`,
    desktopOnly: "Scripts run in the desktop app only.",
    opened: (name) => `Opened ${name}`,
    saved: (path) => `Saved ${path}`,
    errOpen: (err) => `Open failed: ${err}`,
    errSave: (err) => `Save failed: ${err}`
  },
  // ── Interactive: a program working on the open design ─────────────────────
  live: {
    title: "Interactive",
    waiting: "Waiting for a program to connect.",
    connected: (names) => `Connected: ${names}`,
    unnamed: "a program that gave no name",
    holdHint: "A Python program started with tfstudio.TFStudio(live=True), or an AI agent started with TFStudio --mcp --live, can now work on the open design. Each change it makes is one step Ctrl+Z undoes. The rest of TFStudio waits until you click Terminate.",
    terminate: "Terminate",
    asks: (program) => program ? `${program} wants to work on the open design` : "A program that gave no name wants to work on the open design",
    askHint: "Once allowed, it can read the designs in the project explorer and change the open one, and the rest of TFStudio waits until you click Terminate. Until you close TFStudio, a program you deny or let go with Terminate gets back in only through Interactive.",
    allow: "Allow",
    deny: "Deny",
    failed: (reason) => `Could not start listening: ${reason}`,
    desktopOnly: "Interactive works in the desktop app only."
  },
  // ── Design import (TFCalc .tfd, Essential Macleod .dds) ────────────────────
  designImport: {
    title: "Import designs",
    summary: (n, failed) => `${n} design${n === 1 ? "" : "s"}${failed ? `, ${failed} file${failed === 1 ? "" : "s"} could not be read` : ""}`,
    addFiles: "Add files\u2026",
    pickMacleodDatabase: "Essential Macleod materials\u2026",
    pickMacleodDatabaseTip: "Point the Essential Macleod designs at the program's materials database folder",
    selectAll: "All",
    selectNone: "None",
    colDesign: "Design",
    colProgram: "Program",
    colLayers: "Layers",
    colMaterials: "Materials",
    programName: { tfcalc: "TFCalc", macleod: "Essential Macleod", optilayer: "OptiLayer" },
    materialsOk: "all found",
    materialsMissing: (n) => `${n} to assign`,
    failedFiles: "Files that could not be read",
    unsupportedFile: "Unsupported file type.",
    previewEmpty: "Select a design on the left to preview it.",
    sourceFile: "File",
    refWavelength: "Reference wavelength",
    angle: "Incident angle in the file",
    incident: "Incident medium",
    substrate: "Substrate",
    exit: "Exit medium",
    exitIsSubstrate: "same as the substrate (semi-infinite)",
    stackFront: "Front coating, incident side first",
    stackBack: "Back coating, substrate side first",
    colLayer: "#",
    colMaterial: "Material",
    colThickness: "Thickness (nm)",
    colSource: "In the file",
    sourceQwot: (v) => `${v} QWOT`,
    sourceFwot: (v) => `${v} FWOT`,
    locked: "locked",
    materialsTitle: "Materials",
    colName: "Name in the file",
    colUses: "Designs",
    colAssigned: "TFStudio material",
    colMatch: "Match",
    statusNameMatch: "matched by name",
    statusFolderFile: "from the design's folder",
    statusProgramDatabase: "from the program's material database",
    statusConstant: (n) => `constant n = ${n}`,
    statusMissing: "not found, choose one",
    indexPair: (fileN, chosenN) => `n in the file ${fileN} \xB7 chosen ${chosenN}`,
    missingHint: "Names are matched against your catalogs. Import the program's material files first (Material Editor, Add \u2192 From TFCalc, Macleod or OptiLayer files\u2026) so they are found by name.",
    nameMatchHint: "A catalog material with the same name is not necessarily the same material.",
    noSourceIndexHint: (program) => `${program} design files carry no optical constants, so a name match cannot be checked against the file.`,
    thicknessFollowsMaterialHint: "Layers stored as an optical thickness convert with the index of the material you pick, so a different material changes the thicknesses above.",
    spectrumFront: "Front side, normal incidence",
    spectrumBack: "Back side, normal incidence",
    spectrumTotal: "Both sides, normal incidence",
    spectrumUnresolved: "Assign the missing materials to see the spectrum.",
    spectrumFailed: "The spectrum could not be computed.",
    unitTfcalc: "TFCalc wavelengths",
    unitAuto: "from the file",
    unitName: { nm: "nanometres", um: "micrometres" },
    matchAngle: "Match angle in the file",
    matchAngleValue: (deg, n) => `${deg}\xB0 in a medium of index ${n}`,
    exitBothSurfaces: (name) => `${name}; both surfaces of the substrate are evaluated, as in the file`,
    exitSemiInfinite: (name) => `${name}; the substrate is semi-infinite, as in the file`,
    useFileDefinition: "Use the file's definition",
    sideFront: "front",
    sideBack: "back",
    warnNoIndex: (side, i, material, lam) => `${side} layer ${i}: no index for ${material} at ${lam} nm, thickness set to 0.`,
    warnObliqueNotApplied: (side, i, material) => `${side} layer ${i}: the match angle cannot be applied to ${material}, whose index is too low for the wave to propagate in it; converted at normal incidence.`,
    noteImportedFrom: (file, program) => `Imported from ${file} (${program}).`,
    noteFormula: (formula) => `Stack formula: ${formula}`,
    noteSymbols: (symbols) => `Symbols: ${symbols}`,
    noteAngle: (deg) => `Incident angle in the file: ${deg}\xB0.`,
    noteTargets: (n) => `${n} target${n === 1 ? "" : "s"} in the file not imported.`,
    noteEnvironments: (n) => `${n} environments in the file; the first one was used.`,
    noteUnitDetected: "Wavelengths read as micrometres: the layers' quarter waves and thicknesses say so.",
    noteUnitMismatch: (chosen, detected) => `Wavelengths read as ${chosen}, as chosen; the layers' quarter waves and thicknesses fit ${detected}.`,
    noteUnitAssumed: "The file names no wavelength unit; nanometres assumed.",
    noteLinkedLayers: (n) => `Linked layers (${n} link group${n === 1 ? "" : "s"}) imported as independent layers.`,
    noteMatchAngle: (deg, n) => `Quarter-wave thicknesses in the file are defined at ${deg}\xB0 in a medium of index ${n}.`,
    noteObliqueNotApplied: (n) => `${n} layer${n === 1 ? "" : "s"} converted at normal incidence: the index is too low for the wave to propagate at the match angle.`,
    noteUnindexed: (n) => `${n} layer${n === 1 ? " stores" : "s store"} no index; the thickness follows the material assigned.`,
    noteNoMedium: (which, assumed) => `The project names no ${which} medium; ${assumed} assumed.`,
    mediumIncident: "incident",
    mediumExit: "exit",
    noteSubstrateFromFolder: (name) => `The project names no substrate; ${name}, the folder's only substrate file, was taken.`,
    noteNoSubstrate: "The project names no substrate; choose one.",
    noteMaterialsFromDatabase: (count, dir) => `${count} material definition${count === 1 ? "" : "s"} taken from the Essential Macleod database at ${dir}.`,
    noteNoDatabase: 'The Essential Macleod materials database was not found on this computer; the names were matched against your catalogs. Use "Essential Macleod materials\u2026" to point at the database folder.',
    noteDatabaseUnused: (dir) => `The Essential Macleod database at ${dir} holds none of this design's materials, or is in a unit that cannot be read; the names were matched against your catalogs.`,
    noMaterialFiles: (dir) => `No .tfx material files in ${dir}.`,
    into: "Into folder",
    cancel: "Cancel",
    importButton: (n) => `Import ${n} design${n === 1 ? "" : "s"}`,
    imported: (n) => `${n} design${n === 1 ? "" : "s"} imported.`,
    importedPartly: (added, failed) => `${added} design${added === 1 ? "" : "s"} imported; ${failed} could not be saved.`,
    error: (msg) => `Import failed: ${msg}`,
    unknownError: "Unknown error",
    noFolder: "Create a project folder first.",
    notes: "Notes"
  },
  // Names of measured curves and merit targets on the spectrum and Ψ/Δ plots
  // and in the merit table.
  legendNames: {
    measured: (name, quantity) => `${name} (${quantity} meas)`,
    measuredAt: (name, quantity, aoi) => `${name} (${quantity} meas @ ${aoi}\xB0)`,
    fitTarget: (name) => `${name} (fit target)`,
    fitTargetAt: (name, quantity, aoi) => `${name} (${quantity} fit target @ ${aoi}\xB0)`,
    fitTargetUnnamed: "Measured fit target",
    unnamedCurve: "Measured curve",
    target: (type) => `${type} target`
  },
  // ── Report Generator ───────────────────────────────────────────────────────
  // `report.*` strings drive BOTH the wizard UI and the generated document.
  // The flat keys (property/value/…) are consumed by utils/report/sections.js.
  report: {
    polAvg: "avg",
    windowTitle: "Report",
    defaultTitle: "Optical coating report",
    generatedBy: "Generated by",
    // Block headings in the output document
    sectionTitles: {
      facts: "Design",
      layers: "Layer table",
      materials: "Materials",
      spectrum: "Spectrum",
      color: "Color",
      integrals: "Integral values",
      qualifiers: "Specification",
      merit: "Merit function operands",
      riProfile: "Refractive index profile",
      efield: "Electric field",
      ellipsometry: "Ellipsometry",
      notes: "Notes",
      signatures: "Signatures",
      designs: "Designs",
      gdGdd: "Group delay",
      monteCarlo: "Monte Carlo",
      worksheet: "Monitoring worksheet"
    },
    // Document fields and page furniture
    docNo: "Doc no.",
    revision: "Rev",
    date: "Date",
    customer: "Customer",
    designer: "Designer",
    pageOf: (n, m) => `Page ${n} of ${m}`,
    design: "Design",
    designsCount: (n) => `${n} designs`,
    // Group delay
    phase: "Phase",
    sides: { front: "front", back: "back" },
    dispersionAxes: { gd: "GD, fs", gdd: "GDD, fs\xB2", cdc: "CDC, fs/nm", tod: "TOD, fs\xB3" },
    invalidPoints: (n) => `${n} points could not be evaluated`,
    // Monte Carlo
    mcNoRun: "No Monte Carlo run for this design yet. Run it in the Monte Carlo window; the block prints the last run.",
    mcTrials: (n) => `${n} trials`,
    mcNominal: "design",
    mcMean: "mean",
    mcMin: "min",
    mcMax: "max",
    mcThickness: (rel, abs) => `thickness \u03C3 ${rel} % + ${abs} nm`,
    mcIndex: (re, im) => `index \u03C3 ${re} (n), ${im} (k)`,
    mcDistribution: { gaussian: "Gaussian", uniform: "uniform", truncated: "truncated Gaussian" },
    mcYield: (pass, n, pct) => `Specification met in ${pass} of ${n} trials (${pct} %)`,
    mcFailRate: "Fail rate",
    mcYieldInterval: (low, high) => `95 % interval ${low}\u2013${high} %`,
    mcSeed: (seed) => `seed ${seed}`,
    // Monitoring worksheet
    chipsWord: "chips",
    worksheetPoor: (n) => `${n} layers exceed the allowed termination error`,
    worksheetOrder: "Steps run in deposition order; step 1 is the layer next to the substrate.",
    // Design facts
    incidentMedium: "Incident",
    substrate: "Substrate",
    exitMedium: "Exit",
    layerCount: "Layers",
    totalThickness: "Total",
    evaluation: "Evaluation",
    evalModes: { front: "front surface", back: "back surface", total: "both surfaces" },
    // Layer table and materials
    material: "Material",
    dNm: "d, nm",
    otNm: "OT, nm",
    qwotAt: "QWOT at",
    layersWord: "layers",
    layersCol: "Layers",
    structure: "Structure",
    totalNm: "Total, nm",
    orderNote: "Layer 1 is next to the substrate.",
    lockedNote: "thickness locked",
    groupedNote: "Identical periods are grouped; only rows identical at the printed precision merge.",
    frontCoating: "Front coating",
    backCoating: "Back coating",
    noLayers: "No layers",
    materials: "Materials",
    materialsAt: (lam) => `n and k at ${lam} nm`,
    // Spectra, color, integrals
    wavelengthNm: "Wavelength, nm",
    lambdaColumn: "\u03BB, nm",
    aoi: "AOI",
    spectralAxis: { nm: "Wavelength, nm", um: "Wavelength, \xB5m", cm1: "Wavenumber, cm\u207B\xB9", THz: "Frequency, THz", eV: "Photon energy, eV" },
    reflectance: "Reflectance",
    transmittance: "Transmittance",
    quantity: "Quantity",
    value: "Value",
    dominantWl: "Dominant \u03BB",
    purity: "purity",
    compl: "compl.",
    // Specification and merit function
    requirement: "Requirement",
    verdict: "Verdict",
    detail: "Detail",
    noQualifiers: "No design requirements defined.",
    allPass: "All requirements met",
    someFail: "Some requirements not met",
    type: "Type",
    pol: "Pol",
    target: "Target",
    weight: "Weight",
    lambdaOrLayer: "\u03BB / Layer",
    layerRange: (first, last) => first === last ? `Layer ${first}` : `Layers ${first}-${last}`,
    noOperands: "No merit-function operands defined.",
    depthNm: "Depth z, nm",
    noNotes: "No notes.",
    prepared: "Prepared",
    checked: "Checked",
    approved: "Approved",
    nameDate: "name, date",
    // The Report window
    window: {
      polAvg: "avg",
      template: "Template",
      designs: "Designs",
      paper: "Paper",
      language: "Language",
      document: "Document",
      branding: "Branding",
      blocks: "Blocks",
      blocksOn: (on, total) => `${on} of ${total} on`,
      dragToReorder: "Drag to reorder",
      addBlock: "Add block",
      inReport: "in report",
      sourceHint: "A block copies the settings of its window as they stand now, or the saved defaults if that window has not been opened. Change them from the block's gear.",
      groups: { builtin: "In every new report", analysis: "Analysis", tolerance: "Tolerance", production: "Production", design: "Design", other: "Other" },
      blockNames: {
        title: "Title",
        facts: "Design facts",
        layers: "Layer table",
        materials: "Materials",
        notes: "Notes",
        spectrum: "Spectrum",
        color: "Color",
        integrals: "Integral values",
        ellipsometry: "Ellipsometry",
        efield: "Electric field",
        riProfile: "Refractive index profile",
        gdGdd: "Group delay, GDD, TOD",
        monteCarlo: "Monte Carlo",
        worksheet: "Monitoring worksheet",
        qualifiers: "Specification verdict",
        merit: "Merit function",
        signatures: "Signatures"
      },
      sourceWindows: {
        spectrum: "Optical Evaluation",
        color: "Color Evaluation",
        integrals: "Integral Values",
        ellipsometry: "Ellipsometry",
        efield: "Electric Field",
        riProfile: "Refractive Index Profile",
        gdGdd: "Group Delay / GDD",
        monteCarlo: "Monte Carlo",
        worksheet: "Monitor Worksheet"
      },
      lastRun: "last run in the window",
      monteCarloHint: "The block prints the last run made in the Monte Carlo window for this design, with the error settings it ran with. Run it there again to refresh.",
      envelope: "Min and max",
      quantities: "Quantities",
      target: "Of",
      sides: { front: "Front", back: "Back" },
      phase: "Phase",
      dispersionNames: { gd: "GD", gdd: "GDD", cdc: "CDC", tod: "TOD" },
      asInWindow: "as set in the window",
      worksheetHint: "The chip plan, the monitoring wavelengths, the chip glass and the monitor settings are those of the Monitor Worksheet window for this design. Change them there and the report follows.",
      templates: { "design-record": "Design record", "customer": "Customer report", "comparison": "Comparison" },
      builtinTemplates: "Built in",
      savedTemplates: "Saved",
      saveTemplate: "Save as template",
      templateName: "Template name",
      save: "Save",
      deleteTemplate: "Delete",
      templateSaved: "Template saved",
      templateNameRequired: "Enter a template name",
      currentDesign: "Current design",
      designCount: (n) => `${n} designs`,
      pickDesigns: "Designs in the report",
      noDesigns: "No designs open.",
      findDesign: "Find a design",
      otherDesigns: "Not in a folder",
      title: "Title",
      customer: "Customer",
      docNo: "Doc no.",
      revision: "Revision",
      date: "Date",
      designer: "Designer",
      company: "Company",
      line2: "Second line",
      accent: "Accent color",
      footer: "Footer line",
      logo: "Logo",
      loadLogo: "Load logo\u2026",
      clearLogo: "Clear logo",
      saveBranding: "Save profile",
      brandingSaved: "Profile saved",
      brandingHint: "Set once; every report uses it.",
      remove: "Remove block",
      moveUp: "Move up",
      moveDown: "Move down",
      stackDiagram: "Stack diagram",
      columns: "Columns",
      auto: "auto",
      extended: "n, OT, FWOT columns",
      groupPeriods: "Group identical periods",
      asTable: "As a table",
      range: "Wavelength, nm",
      step: "step",
      angles: "Angles, \xB0",
      curves: "Curves",
      plot: "Plot",
      plotSizes: { none: "none", s: "S", m: "M", l: "L" },
      tableEvery: "Table every",
      noTable: "no table",
      nm: "nm",
      characteristic: "Quantity",
      polarization: "Polarization",
      observer: "Observer",
      illuminant: "Illuminant",
      wavelength: "Wavelength, nm",
      useRef: "\u03BBref",
      angle: "Angle, \xB0",
      notesText: "Text",
      notesHint: "Empty uses the design notes.",
      summaryTable: (step) => `table every ${step} nm`,
      summaryNoTable: "no table",
      summaryNoPlot: "no plot",
      summaryColumns: (n) => `${n} columns`,
      summaryGrouped: "periods grouped",
      summaryExtended: "n, OT, FWOT",
      summaryDesignNotes: "design notes",
      summaryText: "own text",
      export: "Export",
      exportPdf: "PDF",
      exportHtml: "HTML, one file",
      copyTables: "Copy tables as text",
      saved: "Saved",
      copied: "Copied",
      exporting: "Exporting\u2026",
      exportFailed: (reason) => `Export failed: ${reason}`,
      status: (blocks, designs) => `${blocks} blocks \xB7 ${designs} designs`,
      previewFailed: (reason) => `The report could not be built: ${reason}`
    }
  },
  games: {
    hudBest: "best",
    start: "Start",
    playAgain: "Play again",
    caption: (name, tagline) => `${name}. ${tagline}`,
    keysHint: (controls) => `${controls}. Click the game to use the keyboard.`,
    turningPoint: {
      name: "Turning Point Cutter",
      layerOf: (n, total) => `LAYER ${n} OF ${total}`,
      runOf: (n, pattern) => `Run ${n}, ${pattern}`,
      runCleared: (n) => `Run ${n} finished`,
      runsCleared: (n) => `Runs finished: ${n}`,
      nextRun: "Next run",
      pickLevel: "RUN",
      hudRun: "run",
      patterns: {
        steady: "one turning point a layer",
        doubles: "two turning points a layer",
        mixed: "one or two, layer by layer",
        noisy: "a noisy signal",
        fast: "a fast rate"
      },
      tagline: "Cut each layer at a turning point of the monitoring signal.",
      hudLayers: "layers",
      hudBudget: "budget left",
      hudError: "total error",
      howTo: "The trace stops moving at every quarter wave. Cut the layer there and the stack survives.",
      controls: "Space or click to cut",
      cutAt: (n) => `cut at turning point ${n}`,
      signal: "R at 550 nm",
      stack: "STACK",
      budget: "BUDGET",
      glass: "GLASS",
      onPoint: (nm) => `ON POINT, ${nm} nm`,
      offBy: (nm) => `OFF BY ${nm} nm`,
      scrapped: (nm) => `SCRAPPED, ${nm} nm`,
      aborted: "Run aborted",
      deposited: (n) => `Layers deposited: ${n}`,
      totalError: (nm) => `Total thickness error: ${nm} nm`,
      bestRun: (n) => `Best run: ${n}`
    },
    photonRunner: {
      name: "Photon Runner",
      tagline: "Keep the photon running over the dust and under the shutters.",
      hudPath: "path",
      hudSpeed: "speed",
      howTo: "Jump the dust. Duck the shutters.",
      controls: "Space to jump, Down to duck",
      dayShift: "DAY SHIFT",
      nightShift: "NIGHT SHIFT",
      scattered: "Scattered",
      pathLength: (nm) => `Path length: ${nm} nm`,
      bestPath: (nm) => `Best: ${nm} nm`
    },
    flappyPhoton: {
      name: "Flappy Photon",
      tagline: "Fly the photon through the gaps in the layers.",
      hudCleared: "cleared",
      howTo: "Each flap lifts the photon. Touching a layer absorbs it.",
      controls: "Space or click to flap",
      absorbed: "Absorbed",
      cleared: (n) => `Layers cleared: ${n}`,
      bestCleared: (n) => `Best: ${n}`
    },
    refractingBreakout: {
      name: "Refracting Breakout",
      level: (n) => `LEVEL ${n}`,
      levelCleared: (n) => `Level ${n} cleared`,
      levelsCleared: (n) => `Levels cleared: ${n}`,
      bestLevels: (n) => `Best: ${n}`,
      nextLevel: "Next level",
      pickLevel: "LEVEL",
      hudLevel: "level",
      tagline: "Clear the bricks with a ball that refracts at every layer.",
      hudBricks: "bricks left",
      hudLives: "lives",
      howTo: "The ball bends at every interface, and a steep exit from the high index layer comes straight back.",
      controls: "Drag or arrow keys to move, Space to serve",
      vacuum: "vacuum",
      lives: (n) => `LIVES ${n}`,
      bricksLeft: (n) => `${n} LEFT`,
      totalInternal: "TOTAL INTERNAL REFLECTION",
      frustrated: "FRUSTRATED TIR, THE BALL TUNNELS OUT",
      stackSurvived: "Stack survived",
      livesLeft: (n) => `Every layer removed with ${n} lives left.`
    },
    sputterStorm: {
      name: "Sputter Storm",
      tagline: "Fire bursts of ions and clear the blocks before they reach the gun.",
      hudLevel: "level",
      hudTurn: "turn",
      hudRows: "rows to come",
      hudIons: "ions",
      hudBlocks: "blocks",
      howTo: "Every block takes the number of hits written on it, and one more row comes down each turn until the level has sent them all. Destroy every block to finish the level. An ion passes straight through a +1 and through a cannon, and a cannon fires along its line every time one does.",
      controls: "Drag to aim, release to fire",
      pickLevel: "LEVEL",
      levelNo: (n) => `LEVEL ${n}`,
      ionCount: (n) => `${n} IONS`,
      blocksLeft: (n) => `${n} LEFT`,
      plusOne: "+1",
      chamberFull: "Chamber full",
      levelCleared: (n) => `Level ${n} cleared`,
      clearedIn: (turns) => `Cleared in ${turns} turns.`,
      bestTurns: (turns) => `BEST ${turns}`,
      nextLevel: "Next level",
      levelsCleared: (n) => `Levels cleared: ${n}`,
      bestLevels: (n) => `Best: ${n}`
    },
    shutterPong: {
      name: "Shutter Pong",
      tagline: "Pong against the machine, first to five.",
      hudYou: "you",
      hudMachine: "machine",
      hudRally: "rally",
      hudLongest: "longest",
      controls: "Drag or W and S to move, Space to begin",
      firstTo: (n) => `First to ${n}.`,
      you: "YOU",
      machine: "MACHINE",
      rally: (n) => `rally ${n}`,
      youTake: "You take it",
      machineTakes: "Machine takes it",
      result: (win, lose, longest) => `${win} to ${lose}, longest rally ${longest}.`
    }
  }
};

// src/api/objects/admittance.js
var cell = (value) => typeof value === "number" ? String(value) : String(value).replace(/,/g, ";");
function tableRows(loci) {
  const rows = [[en_default.admittance.colLayer, en_default.admittance.colMaterial, "Re(Y)", "Im(Y)", "Re(\u0393)", "Im(\u0393)"]];
  for (const pol of ["s", "p"]) {
    const locus = loci[pol];
    for (const b of locus.boundaries) {
      rows.push([b.layer === 0 ? `\u03B7_s (${pol})` : `L${b.layer} (${pol})`, b.name, b.Y.re, b.Y.im, b.gamma.re, b.gamma.im]);
    }
    rows.push([`\u03B7\u2080 (${pol})`, loci.incident.name, locus.eta0.re, locus.eta0.im, 0, 0]);
  }
  return rows;
}
var Admittance = class {
  constructor(loci, environment = null) {
    this._loci = loci;
    this._environment = environment;
  }
  /**
   * The side computed: `'front'` or `'back'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.admittance(550).mode);
   */
  get mode() {
    return this._loci.mode;
  }
  /**
   * The wavelength, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.admittance().wavelength, 'nm');
   */
  get wavelength() {
    return this._loci.wavelength;
  }
  /**
   * The angle of incidence, degrees in the medium light comes from.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.admittance(550, { angle: 30 }).angle, 'degrees');
   */
  get angle() {
    return this._loci.angle;
  }
  /**
   * The plane the arcs are in: `'admittance'`, the Y plane, or
   * `'reflection'`, the plane of the reflection coefficient Γ.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.admittance(550, { plane: 'reflection' }).plane);
   */
  get plane() {
    return this._loci.plane;
  }
  /**
   * The medium light comes from, `{ material, name }`: the incident
   * medium on the front, the exit medium on the back.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.admittance(550).incident);
   */
  get incident() {
    return this._loci.incident;
  }
  /**
   * The substrate, `{ material, name }`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.admittance(550).substrate.name);
   */
  get substrate() {
    return this._loci.substrate;
  }
  /**
   * The s locus, `{ eta0, etaSubstrate, boundaries, arcs }`: eta0 and
   * etaSubstrate the admittances of the medium and the substrate;
   * boundaries the window's table, one `{ layer, material, name, Y, gamma }`
   * per boundary from the substrate out, layer 0 the bare substrate and
   * then each layer with a thickness by its number as design.layers
   * numbers it, Y the admittance at its outer surface and gamma the
   * reflection coefficient there, the last at the outer surface of the
   * coating; arcs one `{ layer, material, re, im }` per layer with a
   * thickness, from the substrate out, re and im the points the window
   * draws it through, in the plane chosen.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const { gamma } = design.admittance(550, { angle: 45 }).s.boundaries.at(-1);
   * console.log('Rs', gamma.re ** 2 + gamma.im ** 2);
   */
  get s() {
    return this._loci.s;
  }
  /**
   * The p locus, as for `s`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const { Y } = design.admittance(550, { angle: 45 }).p.boundaries.at(-1);
   * console.log('Y at the front surface, p:', Y.re, Y.im);
   */
  get p() {
    return this._loci.p;
  }
  /**
   * The materials of the side computed whose data do not reach the
   * wavelength, an array of `{ id, name, rangeNm, heldFlat }`: their n and
   * k there are held at the last value (`heldFlat` true) or extrapolated.
   * Empty when every material covers it.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.admittance(5000).outOfRange.map(m => m.id));
   */
  get outOfRange() {
    return this._loci.outOfRange;
  }
  /**
   * The environment the loci were computed in, `{ number, id, name }`,
   * when design.admittance() was given `env`; null without one, when they
   * were computed in environment 1, the design's own media and substrate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const locus of design.admittance(550, { env: 'all' })) console.log(locus.environment.number, locus.environment.name, locus.incident.material);
   */
  get environment() {
    return this._environment;
  }
  /**
   * Writes the loci to a CSV file as the window's Copy CSV writes its table
   * with both polarizations shown: for s and then p, a row for the
   * substrate, one for each layer from the substrate out and one for the
   * medium light comes from, with Re(Y), Im(Y), Re(Γ) and Im(Γ). A file
   * that is there is written over.
   *
   * @param path The file to write, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @example
   * const file = require('path').join(require('os').homedir(), `admittance-${Date.now()}.csv`);
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * design.admittance(550, { angle: 45 }).saveCsv(file);
   * console.log('Wrote', file);
   */
  saveCsv(path) {
    fs2.writeFileSync(path, tableRows(this._loci).map((row) => row.map(cell).join(",")).join("\n"), "utf8");
  }
  // What console.log prints for the loci.
  [inspect6.custom]() {
    return `<Admittance ${this.mode} at ${this.wavelength} nm, ${this.angle} degrees: ${this.s.arcs.length} layers, ${this.plane} plane>`;
  }
};

// src/api/objects/electricField.js
import fs3 from "node:fs";
import { inspect as inspect7 } from "node:util";
var CURVES = [["avg", en_default.eField.polSuffixAvg], ["s", en_default.eField.polSuffixS], ["p", en_default.eField.polSuffixP]];
function tableRows2(field) {
  const header = [en_default.eField.xColumns[field.depthUnit], ...CURVES.map(([, suffix]) => `E (${suffix}) [V/m]`)];
  return [header, ...field.depth.map((depth, i) => [depth, ...CURVES.map(([pol]) => field[pol].amplitude[i])])];
}
var ElectricField = class {
  constructor(field, environment = null) {
    this._field = field;
    this._environment = environment;
  }
  /**
   * The side computed: `'front'` or `'back'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.electricField(550).mode);
   */
  get mode() {
    return this._field.mode;
  }
  /**
   * The wavelength the field was computed at, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.electricField().wavelength, 'nm');
   */
  get wavelength() {
    return this._field.wavelength;
  }
  /**
   * The angle of incidence, degrees in the medium light comes from.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.electricField(550, { angle: 30 }).angle, 'degrees');
   */
  get angle() {
    return this._field.angle;
  }
  /**
   * The wavelength λ0 the depth was read at, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.electricField(633, { depthUnit: 'QWOT' }).reference, 'nm');
   */
  get reference() {
    return this._field.reference;
  }
  /**
   * The unit `depth` is in: `'nm'`, `'OT'`, `'QWOT'` or `'FWOT'`; `'nm'`
   * where an optical unit was asked for and a material has no index at the
   * reference wavelength.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.electricField(550, { depthUnit: 'FWOT' }).depthUnit);
   */
  get depthUnit() {
    return this._field.depthUnit;
  }
  /**
   * The samples taken across each layer.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.electricField(550, { pointsPerLayer: 200 }).pointsPerLayer);
   */
  get pointsPerLayer() {
    return this._field.pointsPerLayer;
  }
  /**
   * The depth of each sample from the outer surface, nm, an array: the
   * first at the surface, the last at the substrate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const { z } = design.electricField(550);
   * console.log(z.length, 'samples down to', z.at(-1), 'nm');
   */
  get z() {
    return this._field.z;
  }
  /**
   * The depth of each sample in `depthUnit`, an array.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.electricField(550, { depthUnit: 'QWOT' }).depth.at(-1), 'quarter waves');
   */
  get depth() {
    return this._field.depth;
  }
  /**
   * One object per layer with a thickness, in the order light meets them,
   * `{ number, material, start, end, depthStart, depthEnd }`: number as
   * design.layers and design.backLayers number it; material by id; start
   * and end its depth from the outer surface in nm, depthStart and depthEnd
   * in `depthUnit`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * for (const l of design.electricField(550).layers) console.log(l.number, l.material, l.start.toFixed(1), 'to', l.end.toFixed(1), 'nm');
   */
  get layers() {
    return this._field.layers;
  }
  /**
   * The s field, `{ e2, e2Tangential, e2Normal, amplitude }`, one value per
   * sample: |E|² of the whole field and of its components along and normal
   * to the layers, as fractions of the incident |E|², and the whole field's
   * amplitude in V/m for 1 W/m² incident.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log('peak |E|², s:', Math.max(...design.electricField(550).s.e2));
   */
  get s() {
    return this._field.s;
  }
  /**
   * The p field, as for `s`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const { p } = design.electricField(550, { angle: 45 });
   * console.log('peak normal component, p:', Math.max(...p.e2Normal));
   */
  get p() {
    return this._field.p;
  }
  /**
   * The unpolarized field, the mean of the s and p fields sample by
   * sample, as for `s`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log('peak amplitude, avg:', Math.max(...design.electricField(550, { angle: 45 }).avg.amplitude), 'V/m');
   */
  get avg() {
    return this._field.avg;
  }
  /**
   * The incident beam's amplitude in V/m for 1 W/m², from the index of the
   * medium light comes from: |E|² of 1 reads this amplitude.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.electricField(550).incidentAmplitude, 'V/m');
   */
  get incidentAmplitude() {
    return this._field.incidentAmplitude;
  }
  /**
   * The materials of the side computed whose data do not reach the
   * wavelength, an array of `{ id, name, rangeNm, heldFlat }`, as for an
   * Admittance.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.electricField(5000).outOfRange.length, 'materials stop short of 5000 nm');
   */
  get outOfRange() {
    return this._field.outOfRange;
  }
  /**
   * The environment the field was computed in, `{ number, id, name }`,
   * when design.electricField() was given `env`; null without one, when it
   * was computed in environment 1, the design's own media and substrate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const field of design.electricField(550, { env: 'all' })) console.log(field.environment.number, field.environment.name, Math.max(...field.s.e2).toFixed(4));
   */
  get environment() {
    return this._environment;
  }
  /**
   * Writes the field to a CSV file as the window's Copy CSV writes its
   * table with its factory display: a row per sample with the depth in
   * `depthUnit` and the amplitude of the whole field in V/m for 1 W/m², for
   * avg, s and p. A file that is there is written over.
   *
   * @param path The file to write, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @example
   * const file = require('path').join(require('os').homedir(), `field-${Date.now()}.csv`);
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * design.electricField(550).saveCsv(file);
   * console.log('Wrote', file);
   */
  saveCsv(path) {
    fs3.writeFileSync(path, tableRows2(this._field).map((row) => row.join(",")).join("\n"), "utf8");
  }
  // What console.log prints for the field.
  [inspect7.custom]() {
    return `<ElectricField ${this.mode} at ${this.wavelength} nm, ${this.angle} degrees: ${this.layers.length} layers, ${this.z.length} samples>`;
  }
};

// src/api/objects/color.js
import { inspect as inspect8 } from "node:util";
var Color = class {
  constructor(colour, environment = null) {
    this._colour = colour;
    this._environment = environment;
  }
  /**
   * The sides computed: `'front'`, `'back'` or `'total'`, the whole part.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color().mode);
   */
  get mode() {
    return this._colour.mode;
  }
  /**
   * What is coloured: `'R'` or `'T'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color({ quantity: 'T' }).quantity);
   */
  get quantity() {
    return this._colour.quantity;
  }
  /**
   * The angle of incidence, degrees in the incident medium.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color({ angle: 30 }).angle, 'degrees');
   */
  get angle() {
    return this._colour.angle;
  }
  /**
   * The polarization: `'avg'`, `'s'` or `'p'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color({ angle: 45, pol: 's' }).pol);
   */
  get pol() {
    return this._colour.pol;
  }
  /**
   * The CIE standard observer, by its field in degrees: `2` or `10`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color({ observer: 10 }).observer);
   */
  get observer() {
    return this._colour.observer;
  }
  /**
   * The CIE illuminant: `'D65'`, `'D50'`, `'A'` or `'E'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color({ illuminant: 'A' }).illuminant);
   */
  get illuminant() {
    return this._colour.illuminant;
  }
  /**
   * The wavelength step of the spectrum the colour is integrated on, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color({ step: 1 }).step, 'nm');
   */
  get step() {
    return this._colour.step;
  }
  /**
   * The tristimulus X, on the scale where the white's Y is 100.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color().X);
   */
  get X() {
    return this._colour.X;
  }
  /**
   * The tristimulus Y: the luminous reflectance or transmittance, %.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log('luminous R', design.color().Y.toFixed(2), '%');
   */
  get Y() {
    return this._colour.Y;
  }
  /**
   * The tristimulus Z, on the scale where the white's Y is 100.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color().Z);
   */
  get Z() {
    return this._colour.Z;
  }
  /**
   * The chromaticity x.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color().x.toFixed(4));
   */
  get x() {
    return this._colour.x;
  }
  /**
   * The chromaticity y.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color().y.toFixed(4));
   */
  get y() {
    return this._colour.y;
  }
  /**
   * The illuminant's white, `{ X, Y, Z }` with Y 100: R or T of 1,
   * integrated on the same grid.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color({ illuminant: 'D50' }).white);
   */
  get white() {
    return this._colour.white;
  }
  /**
   * The white's chromaticity, `{ x, y }`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color().whiteXy);
   */
  get whiteXy() {
    return this._colour.whiteXy;
  }
  /**
   * CIE L*a*b*, `{ L, a, b, C, h }`, the hue angle h in degrees.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const { L, a, b } = design.color().lab;
   * console.log(L.toFixed(2), a.toFixed(2), b.toFixed(2));
   */
  get lab() {
    return this._colour.lab;
  }
  /**
   * CIE L*u*v*, `{ L, u, v, C, h, s }`, the hue angle h in degrees and s
   * the saturation.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color().luv);
   */
  get luv() {
    return this._colour.luv;
  }
  /**
   * The CIE 1976 UCS chromaticity, `{ u, v }`: u′ and v′.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color().uv1976);
   */
  get uv1976() {
    return this._colour.uv1976;
  }
  /**
   * The CIE 1960 UCS chromaticity, `{ u, v }`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color().uv1960);
   */
  get uv1960() {
    return this._colour.uv1960;
  }
  /**
   * Hunter Lab, `{ L, a, b }`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color().hunterLab);
   */
  get hunterLab() {
    return this._colour.hunterLab;
  }
  /**
   * `{ wavelength, complementary, purity }`: the dominant wavelength in nm,
   * or for a purple null and its complementary wavelength in nm; purity the
   * excitation purity as a fraction of 1, measured to the purple line for a
   * purple. Both wavelengths are null for the white itself.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const { wavelength, complementary, purity } = design.color().dominant;
   * console.log(wavelength ?? `complementary ${complementary}`, 'nm, purity', purity.toFixed(3));
   */
  get dominant() {
    return this._colour.dominant;
  }
  /**
   * The correlated colour temperature, K: the temperature of the nearest
   * blackbody in CIE 1960 u, v, from the 2 degree chromaticity whatever the
   * observer; NaN when that blackbody is at either end of 1000 K to 1e6 K,
   * or more than 0.05 from the Planckian locus.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('HL');
   * console.log(design.color({ quantity: 'T' }).cct.toFixed(0), 'K');
   */
  get cct() {
    return this._colour.cct;
  }
  /**
   * The distance from the Planckian locus in CIE 1960 u, v, positive above
   * it; NaN when the nearest blackbody is at either end of 1000 K to 1e6 K.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('HL');
   * console.log(design.color({ quantity: 'T' }).duv.toFixed(4));
   */
  get duv() {
    return this._colour.duv;
  }
  /**
   * The colour the window's patches show with Exposure set to As is,
   * `{ r, g, b }`, each 0 to 255: sRGB against a perfect white reflector,
   * adapted from the illuminant's white to D65.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const { r, g, b } = design.color().srgb;
   * console.log(`rgb(${r}, ${g}, ${b})`);
   */
  get srgb() {
    return this._colour.srgb;
  }
  /**
   * The materials of the sides computed whose data stop inside 380-780
   * nm, an array of `{ id, name, rangeNm, heldFlat }`: outside `rangeNm`
   * their n and k are held at the last value (`heldFlat` true) or
   * extrapolated. Empty when every material covers the band.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.color().outOfRange.map(m => m.id));
   */
  get outOfRange() {
    return this._colour.outOfRange;
  }
  /**
   * The environment the colour was computed in, `{ number, id, name }`,
   * when design.color() was given `env`; null without one, when it was
   * computed in environment 1, the design's own media and substrate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const c of design.color({ env: 'all' })) console.log(c.environment.number, c.environment.name, c.x.toFixed(4), c.y.toFixed(4));
   */
  get environment() {
    return this._environment;
  }
  // What console.log prints for the colour.
  [inspect8.custom]() {
    const { mode, quantity, illuminant, observer, x, y, Y } = this._colour;
    return `<Color ${quantity} ${mode}, ${illuminant} ${observer} degrees: x ${x.toFixed(4)}, y ${y.toFixed(4)}, Y ${Y.toFixed(3)}>`;
  }
};

// src/api/objects/integrals.js
import fs4 from "node:fs";
import { inspect as inspect9 } from "node:util";

// src/components/windows/analysis/integralValues/exportModel.js
function band(definition, units) {
  const custom = definition.builtin ? null : definition._custom;
  if (custom) return `${Number(custom.band[0].toFixed(3))}-${Number(custom.band[1].toFixed(3))} ${units.nm}`;
  const { lamMin, lamMax } = definition.weighting;
  return lamMin === lamMax ? "" : `${lamMin.toFixed(0)}-${lamMax.toFixed(0)} ${units.nm}`;
}
function exportColumns(t, sets = null) {
  const iv = t.integralValues;
  return [
    { key: "label", label: iv.col_integral },
    ...sets ? [{ key: "env", label: t.environments.environment }] : [],
    { key: "value", label: iv.col_value },
    { key: "percent", label: "%" },
    { key: "min", label: iv.col_min },
    { key: "lamAtMin", label: `${iv.col_min} \u03BB (${t.units.nm})` },
    { key: "max", label: iv.col_max },
    { key: "lamAtMax", label: `${iv.col_max} \u03BB (${t.units.nm})` },
    { key: "band", label: iv.col_band }
  ];
}
var finiteOrNull = (value) => Number.isFinite(value) ? value : null;
function exportRow(definition, result = {}, units) {
  const value = finiteOrNull(result.value);
  return {
    label: definition.label,
    value,
    percent: value === null ? null : value * 100,
    min: finiteOrNull(result.min),
    lamAtMin: finiteOrNull(result.lamAtMin),
    max: finiteOrNull(result.max),
    lamAtMax: finiteOrNull(result.lamAtMax),
    band: band(definition, units)
  };
}
function exportRows(integrals2, results, units) {
  if (!results) return [];
  if (Array.isArray(results)) {
    return (integrals2 || []).flatMap((definition) => results.map((set) => ({
      ...exportRow(definition, set.results[definition.key], units),
      env: set.env.label
    })));
  }
  return (integrals2 || []).map((definition) => exportRow(definition, results[definition.key], units));
}

// src/api/objects/integrals.js
function cell2(value) {
  if (value == null) return "";
  return typeof value === "number" ? String(value) : String(value).replace(/,/g, ";");
}
function tableRows3(rows) {
  const definitions = rows.map((r) => ({ key: r.key, label: r.key, weighting: { lamMin: r.band[0], lamMax: r.band[1] } }));
  const results = Object.fromEntries(rows.map((r) => [r.key, { value: r.value, min: r.min, lamAtMin: r.minAt, max: r.max, lamAtMax: r.maxAt }]));
  return exportRows(definitions, results, en_default.units);
}
var Integrals = class {
  constructor(table, environment = null) {
    this._table = table;
    this._environment = environment;
  }
  /**
   * The sides computed: `'front'`, `'back'` or `'total'`, the whole part.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('HL');
   * console.log(design.integrals().mode);
   */
  get mode() {
    return this._table.mode;
  }
  /**
   * The first wavelength of the spectrum, nm.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('HL');
   * console.log(design.integrals({ start: 350 }).start, 'nm');
   */
  get start() {
    return this._table.start;
  }
  /**
   * The last wavelength of the spectrum, nm.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('HL');
   * console.log(design.integrals({ end: 1200 }).end, 'nm');
   */
  get end() {
    return this._table.end;
  }
  /**
   * The wavelength step, nm.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('HL');
   * console.log(design.integrals({ step: 1 }).step, 'nm');
   */
  get step() {
    return this._table.step;
  }
  /**
   * The angle of incidence, degrees in the incident medium.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('HL');
   * console.log(design.integrals({ angle: 30 }).angle, 'degrees');
   */
  get angle() {
    return this._table.angle;
  }
  /**
   * The polarization: `'avg'`, `'s'` or `'p'`.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('HL');
   * console.log(design.integrals({ angle: 45, pol: 'p' }).pol);
   */
  get pol() {
    return this._table.pol;
  }
  /**
   * The rows, the built-in ones first as the window lists them, then
   * yours, each `{ key, quantity, value, min, minAt, max, maxAt, band,
   * covered, spectrumSpan }`: `quantity` `'T'`, `'R'` or `'A'`; `value` the
   * weighted average and `min` and `max` the lowest and highest value over
   * the band, fractions of 1; `minAt` and `maxAt` their wavelengths, nm;
   * `band` the band integrated, `[start, end]` in nm; `covered` whether the
   * spectrum spans the band, its numbers NaN when it does not or when the
   * weighting is 0 over the whole band;
   * `spectrumSpan` the spectrum's first and last wavelength, nm.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('HL');
   * for (const row of design.integrals().rows) console.log(row.key, row.covered ? row.value.toFixed(4) : 'no value');
   */
  get rows() {
    return this._table.rows;
  }
  /**
   * The row of the integral named `key`, as `rows` gives it.
   *
   * @param key The row's key: Tvis, Rvis, Avis, Tsol, Rsol, Asol, TUV, RUV, TNIR, RNIR, or the key of a row of your own.
   * @returns The row.
   * @throws a key no row has
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('HL');
   * const { value, min, minAt } = design.integrals().get('Rvis');
   * console.log('Rvis', value.toFixed(4), 'lowest', min.toFixed(4), 'at', minAt, 'nm');
   */
  get(key) {
    const row = this._table.rows.find((r) => r.key === key);
    if (!row) throw new Error(`integrals: no row has the key ${inspect9(key)}; the keys are ${this._table.rows.map((r) => r.key).join(", ")}`);
    return row;
  }
  /**
   * The materials of the sides computed whose data stop inside the range,
   * an array of `{ id, name, rangeNm, heldFlat }`: outside `rangeNm` their
   * n and k are held at the last value (`heldFlat` true) or extrapolated.
   * Empty when every material covers it.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('HL');
   * console.log(design.integrals().outOfRange.map(m => m.id));
   */
  get outOfRange() {
    return this._table.outOfRange;
  }
  /**
   * The environment the integrals were computed in, `{ number, id, name }`,
   * when design.integrals() was given `env`; null without one, when they
   * were computed in environment 1, the design's own media and substrate.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('HL');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const iv of design.integrals({ env: 'all' })) console.log(iv.environment.number, iv.environment.name, 'Rvis', iv.get('Rvis').value.toFixed(4));
   */
  get environment() {
    return this._environment;
  }
  /**
   * Writes the rows to a CSV file as the window's English export writes
   * its table: Integral, Value, %, Min, Min λ (nm), Max, Max λ (nm) and
   * Band, with each row named by its key, which for the built-in rows is
   * the window's own name, and an empty cell where a row has no value. A
   * file that is there is written over.
   *
   * @param path The file to write, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @example
   * const file = require('path').join(require('os').homedir(), `integrals-${Date.now()}.csv`);
   * const design = tf.newDesign('AR');
   * design.stack('HL');
   * design.integrals().saveCsv(file);
   * console.log('Wrote', file);
   */
  saveCsv(path) {
    const columns = exportColumns(en_default);
    const lines = [columns.map((c) => c.label), ...tableRows3(this._table.rows).map((row) => columns.map((c) => row[c.key]))];
    fs4.writeFileSync(path, lines.map((line) => line.map(cell2).join(",")).join("\n"), "utf8");
  }
  // What console.log prints for the rows.
  [inspect9.custom]() {
    const { mode, start, end, rows } = this._table;
    return `<Integrals ${mode} from ${start} to ${end} nm: ${rows.length} rows>`;
  }
};

// src/api/objects/ellipsometry.js
import fs5 from "node:fs";
import { inspect as inspect10 } from "node:util";
var PSI = "\u03A8 (\xB0)";
var DELTA = "\u0394 (\xB0)";
var Ellipsometry = class _Ellipsometry {
  constructor(result, environment = null) {
    const { mode, wavelength, deltaConvention, outOfRange } = result;
    this._environment = environment;
    const angular = !Array.isArray(wavelength);
    const series = angular ? [{ psi: result.psi, delta: result.delta }] : result.angles;
    const angles = angular ? result.angle : series.map((one) => one.angle);
    const over = angular ? (values) => angleCurveOf(values, angles) : (values) => curveOf(values, wavelength);
    this._values = { mode, wavelength, angles, deltaConvention, outOfRange, angular, name: null };
    this._series = series;
    this._curves = series.map(({ psi, delta }) => ({ psi: over(psi), delta: over(delta) }));
  }
  // The result with the name of the design it was computed on, which its CSV
  // file gives.
  _named(name) {
    this._values.name = name;
    return this;
  }
  /**
   * The side computed: `'front'` or `'back'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.ellipsometry().mode);
   */
  get mode() {
    return this._values.mode;
  }
  /**
   * Against wavelength, the wavelengths, nm; against angle, the one
   * wavelength, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.ellipsometry(400, 800, { step: 100 }).wavelength.join(', '), design.ellipsometryVsAngle(633).wavelength);
   */
  get wavelength() {
    return this._values.wavelength;
  }
  /**
   * The angles of incidence, degrees in the medium light comes from:
   * against wavelength, those asked, in the order asked; against angle,
   * the angles swept.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const e = design.ellipsometry(400, 800, { angles: [55, 70] });
   * for (const a of e.angles) console.log(a, Math.min(...e.angle(a).psi));
   */
  get angles() {
    return this._values.angles;
  }
  /**
   * The sign of Δ: `'azzam'`, the Azzam-Bashara sign an ellipsometer
   * writes, or `'reversed'`, 360 degrees minus that.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.ellipsometry(400, 800, { deltaConvention: 'reversed' }).deltaConvention);
   */
  get deltaConvention() {
    return this._values.deltaConvention;
  }
  /**
   * Ψ, degrees from 0 to 90, where tan Ψ is |r_p| / |r_s|, and NaN where
   * the computed r_s or r_p is exactly zero: against wavelength a Curve at
   * the first angle, against angle an AngleCurve.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.ellipsometry().psi.mean(500, 600));
   */
  get psi() {
    return this._curves[0].psi;
  }
  /**
   * Δ, degrees from 0 up to 360, the phase of r_p / r_s in the convention
   * `deltaConvention` names, and NaN where Ψ is: against wavelength a Curve
   * at the first angle, against angle an AngleCurve.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(Math.max(...design.ellipsometryVsAngle(633).delta));
   */
  get delta() {
    return this._curves[0].delta;
  }
  /**
   * The materials of the side computed whose data stop inside the range,
   * or do not reach the one wavelength of a sweep against angle, an array
   * of `{ id, name, rangeNm, heldFlat }`: outside `rangeNm` their n and k
   * are held at the last value (`heldFlat` true) or extrapolated. Empty
   * when every material covers it.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.ellipsometry(200, 2500, { step: 10 }).outOfRange.map(m => m.id));
   */
  get outOfRange() {
    return this._values.outOfRange;
  }
  /**
   * The environment Ψ and Δ were computed in, `{ number, id, name }`, when
   * design.ellipsometry() or design.ellipsometryVsAngle() was given `env`;
   * null without one, when they were computed in environment 1, the
   * design's own media and substrate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const e of design.ellipsometry(400, 800, { env: 'all' })) console.log(e.environment.number, e.environment.name, e.psi.mean().toFixed(2));
   */
  get environment() {
    return this._environment;
  }
  /**
   * The sweep against wavelength at one of the angles it was computed at.
   *
   * @param angle The angle of incidence, degrees.
   * @returns An Ellipsometry of that angle alone.
   * @throws an angle the sweep was not computed at, or a sweep against angle
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const e = design.ellipsometry(400, 800, { angles: [55, 70] });
   * console.log(Math.min(...e.angle(70).psi));
   */
  angle(angle) {
    const { mode, wavelength, angles, deltaConvention, outOfRange, angular } = this._values;
    if (angular) throw new Error(`angle: this sweep runs over angle at ${wavelength} nm; psi and delta hold it`);
    const i = angles.indexOf(angle);
    if (i < 0) throw new Error(`angle: the sweep was computed at [${angles.join(", ")}], not at ${angle}`);
    return new _Ellipsometry({ mode, wavelength, deltaConvention, outOfRange, angles: [this._series[i]] }, this._environment)._named(this._values.name);
  }
  /**
   * Writes Ψ and Δ to a CSV file as the window's export writes its table:
   * a column of wavelengths, λ (nm), or of angles, AOI (°), then Ψ (°) and
   * Δ (°). Against wavelength at more than one angle, Ψ and Δ come for each
   * angle in turn, each headed with its angle. Against wavelength at one
   * angle, two # lines come first, as Measured Ellipsometry's export of the
   * design's Ψ/Δ writes them: the design's name, then the angle and the side,
   * which its import reads back. A file that is there is written over.
   *
   * @param path The file to write, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @example
   * const file = require('path').join(require('os').homedir(), `ellipsometry-${Date.now()}.csv`);
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * design.ellipsometry(400, 800, { step: 5 }).saveCsv(file);
   * console.log('Wrote', file);
   */
  saveCsv(path) {
    const { mode, wavelength, angles, angular, name } = this._values;
    const xs = angular ? angles : wavelength;
    const conditions = !angular && angles.length === 1 ? [`# ${name || "design"}`, `# AOI ${angles[0]} deg, ${mode} side`] : [];
    const headed = (label, angle) => angles.length === 1 ? label : `${label} at ${angle} deg`;
    const header = angular ? [en_default.spectrumExchange.aoiLabel, PSI, DELTA] : [en_default.spectralAxis.lambdaShort, ...angles.flatMap((angle) => [headed(PSI, angle), headed(DELTA, angle)])];
    const rows = xs.map((x, i) => [x, ...this._series.flatMap(({ psi, delta }) => [psi[i], delta[i]])]);
    fs5.writeFileSync(path, [...conditions, ...[header, ...rows].map((row) => row.join(","))].join("\n"), "utf8");
  }
  // What console.log prints for a sweep.
  [inspect10.custom]() {
    const { mode, wavelength, angles, deltaConvention, angular } = this._values;
    return angular ? `<Ellipsometry ${mode} at ${wavelength} nm, ${angles[0]} to ${angles[angles.length - 1]} degrees, ${angles.length} points, ${deltaConvention}>` : `<Ellipsometry ${mode} from ${wavelength[0]} to ${wavelength[wavelength.length - 1]} nm, ${wavelength.length} points, angles [${angles.join(", ")}], ${deltaConvention}>`;
  }
};

// src/api/objects/groupDelay.js
import fs6 from "node:fs";
import { inspect as inspect11 } from "node:util";

// src/utils/physics/spectralAxis.js
var C_NM_THZ = 299792.458;
var HC_EV_NM = 1239.841984;
var SPECTRAL_UNITS = {
  nm: { id: "nm", decimals: 0, toNm: (value) => value, fromNm: (nm) => nm },
  um: { id: "um", decimals: 3, toNm: (value) => value * 1e3, fromNm: (nm) => nm / 1e3 },
  cm1: { id: "cm1", decimals: 0, toNm: (value) => 1e7 / value, fromNm: (nm) => 1e7 / nm },
  THz: { id: "THz", decimals: 1, toNm: (value) => C_NM_THZ / value, fromNm: (nm) => C_NM_THZ / nm },
  eV: { id: "eV", decimals: 3, toNm: (value) => HC_EV_NM / value, fromNm: (nm) => HC_EV_NM / nm }
};
var SPECTRAL_UNIT_IDS = ["nm", "um", "cm1", "THz", "eV"];
var STEP_UNITS = {
  nm: { evenIn: "wavelength", scale: 1 },
  um: { evenIn: "wavelength", scale: 1e-3 },
  cm1: { evenIn: "wavenumber", scale: 1 },
  THz: { evenIn: "wavenumber", scale: C_NM_THZ / 1e7 },
  eV: { evenIn: "wavenumber", scale: HC_EV_NM / 1e7 }
};
var STEP_KEY = { wavelength: "lambdaStep", wavenumber: "wavenumberStep" };
function unitFor(id) {
  return SPECTRAL_UNITS[id] || SPECTRAL_UNITS.nm;
}
function fromNm(nm, unit) {
  return unitFor(unit).fromNm(nm);
}
function gridEvenIn(unit) {
  return STEP_UNITS[unitFor(unit).id].evenIn;
}
function spanIn(evenIn, nmStart, nmEnd) {
  const unit = evenIn === "wavenumber" ? "cm1" : "nm";
  return Math.abs(fromNm(nmEnd, unit) - fromNm(nmStart, unit));
}
function switchSpectralUnit(params, unit) {
  const from = gridEvenIn(params.spectralUnit);
  const to = gridEvenIn(unit);
  const patch = { spectralUnit: unit };
  const span = spanIn(from, params.lambdaStart, params.lambdaEnd);
  const step = params[STEP_KEY[from]];
  if (from !== to && span > 0 && step > 0) {
    const intervals = span / step;
    const target = spanIn(to, params.lambdaStart, params.lambdaEnd);
    patch[STEP_KEY[to]] = Number((target / intervals).toPrecision(12));
  }
  return patch;
}

// src/components/windows/analysis/knots.js
function knotSteps(knotSamples, key, { order, continuousOrder = 3 } = {}) {
  const sides = /* @__PURE__ */ new Map();
  if (order <= continuousOrder) return sides;
  for (const sample of knotSamples || []) {
    const pair = sample[key];
    if (!pair || !Number.isFinite(pair[0]) || !Number.isFinite(pair[1])) continue;
    sides.set(sample.index, pair);
  }
  return sides;
}
function stepAtKnots(lambda, values, sides) {
  if (!sides.size) return { lambda, y: values };
  const steppedLambda = [];
  const y = [];
  for (let index = 0; index < lambda.length; index++) {
    const pair = sides.get(index);
    if (pair) {
      steppedLambda.push(lambda[index], lambda[index]);
      y.push(pair[0], pair[1]);
    } else {
      steppedLambda.push(lambda[index]);
      y.push(values[index]);
    }
  }
  return { lambda: steppedLambda, y };
}

// src/utils/physics/plotQuantities/surfaceSpec.js
var COLORSCALES = ["Turbo", "Jet", "Viridis", "Cividis", "Hot", "Portland", "Electric", "Greys"];

// src/constants/analysisDefaults.js
function palette(prefix, hexes) {
  return Object.fromEntries(hexes.map((hex, i) => [`${prefix}${i + 1}`, hex]));
}
var ENVIRONMENT_COLORS = [
  "#ef5350",
  "#ffa726",
  "#ab47bc",
  "#26a69a",
  "#66bb6a",
  "#ec407a",
  "#42a5f5",
  "#8d6e63",
  "#5c6bc0",
  "#78909c"
];
var LAMBDA = { positive: true, step: 10 };
var AOI = { def: 0, min: 0, max: 89, step: 1 };
var AOI_LIST = { def: [0], min: 0, max: 89.9, maxLength: 6 };
var POL = { def: "avg", options: ["avg", "s", "p"], labelsAt: "settings.analysis.polarizations" };
var SIDE = { def: "front", options: ["front", "back"], labelsAt: "settings.analysis.sides" };
function lambdaRange(from, to) {
  return {
    lambdaStart: { def: from, ...LAMBDA },
    lambdaEnd: { def: to, ...LAMBDA }
  };
}
var EVAL_GRID = { lambdaStart: 400, lambdaEnd: 800, lambdaStep: 0.5 };
var EVAL_WAVENUMBER_STEP = switchSpectralUnit(EVAL_GRID, "cm1").wavenumberStep;
var ANALYSIS_DEFAULTS = {
  opticalEvaluation: {
    colors: {
      T: "#2196f3",
      R: "#ef5350",
      A: "#66bb6a",
      Ts: "#64b5f6",
      Rs: "#ef9a9a",
      As: "#a5d6a7",
      Tp: "#1565c0",
      Rp: "#c62828",
      Ap: "#2e7d32",
      ...palette("env", ENVIRONMENT_COLORS)
    },
    // The spectral range is stored in nanometres because the physics engine
    // always works in vacuum wavelength, and the Settings fields convert it
    // through utils/physics/spectralAxis.js. The unit below also decides how
    // the points are spaced: evenly in wavelength for nm and µm, at
    // `lambdaStep` nm, and evenly in wavenumber for cm⁻¹, THz and eV, at
    // `wavenumberStep` cm⁻¹.
    numbers: {
      lambdaStart: { def: EVAL_GRID.lambdaStart, positive: true, step: 1 },
      lambdaEnd: { def: EVAL_GRID.lambdaEnd, positive: true, step: 1 },
      lambdaStep: { def: EVAL_GRID.lambdaStep, positive: true },
      wavenumberStep: { def: EVAL_WAVENUMBER_STEP, positive: true },
      // Match the bounds enforced by Optical Evaluation's own axis controls.
      yMin: { def: 0, min: -10, max: 200, step: 5 },
      yMax: { def: 100, min: -10, max: 200, step: 5 }
    },
    enums: {
      spectralUnit: { def: "nm", options: SPECTRAL_UNIT_IDS },
      // Whether T, R and A are read as percentages, as fractions of the
      // incident flux, or logarithmically in decibels or optical density. The
      // bounds above are always percentages; the window converts them for
      // display, as it does the spectral range.
      yScale: { def: "percent", options: ["percent", "fraction", "dB", "OD"] }
    },
    // This window draws one set of curves per angle. Entered as a list because
    // it is a list: a single number would lose the comparison it is for.
    lists: { thetas: AOI_LIST },
    booleans: { yAuto: false, showTargets: true, showTable: false }
  },
  wavelengthAngleMap: {
    // Both axes are swept, so each carries a range and a step of its own. The
    // angle range opens at 0 to 60°, the span most coatings are specified over;
    // the field takes anything up to 89°.
    numbers: {
      ...lambdaRange(400, 800),
      lambdaStep: { def: 0.5, positive: true, step: 0.5 },
      angleStart: { def: 0, min: 0, max: 89, step: 5 },
      angleEnd: { def: 60, min: 0, max: 89, step: 5 },
      angleStep: { def: 1, min: 0.05, max: 45, step: 0.5 }
    },
    enums: {
      channel: { def: "T", options: ["T", "R", "A"] },
      pol: POL,
      render: { def: "heatmap", options: ["heatmap", "surface"] },
      // The same colorscales the Plot Engine surface offers, so a map moved
      // between the two windows keeps its appearance.
      colorscale: { def: "Turbo", options: COLORSCALES }
    },
    booleans: { showTable: false }
  },
  plotEngine: {
    // Handed to each new curve in turn.
    colors: palette("series", [
      "#4fc3f7",
      "#ef5350",
      "#66bb6a",
      "#ffb74d",
      "#ba68c8",
      "#81c784",
      "#ff8a65",
      "#7986cb",
      "#a1887f",
      "#90a4ae"
    ])
  },
  colorEvaluation: {
    // The white point's cross and the outline of each coating point. Both sit
    // on the diagram's colour fill, which is the same in every theme, so they
    // are dark; the spectral locus, drawn against the plot, follows the theme.
    // Under All each environment's points are outlined in its own colour.
    colors: { whitePoint: "#111111", coating: "#111111", ...palette("env", ENVIRONMENT_COLORS) },
    numbers: {
      // Step of the spectrum the colour is integrated on, nm. A feature
      // narrower than the step is not seen, so it starts fine.
      step: { def: 0.5, positive: true, step: 1 },
      // A range of angles opens at 0 to 60°, the span most coatings are
      // specified over, every 10°. Its ends go as far as the angle chips do,
      // and the step down to the 0.1° the chips hold.
      angleStart: { def: 0, min: 0, max: AOI_LIST.max, step: 5 },
      angleEnd: { def: 60, min: 0, max: AOI_LIST.max, step: 5 },
      angleStep: { def: 10, min: 0.1, max: AOI_LIST.max, step: 1 }
    },
    // The colour at each angle is one point on the diagram, so a coating's
    // shift with angle reads as a path. Up to 91 angles, a range or a list: each
    // is one spectrum at the window's step, computed on the window's thread,
    // and 91 of them take 0.2 to 0.6 s for stacks of 12 to 48 layers, about
    // where dragging a layer starts to stall.
    lists: { thetas: { ...AOI_LIST, maxLength: 91 } },
    enums: {
      // The angles as typed one by one, or as a range in equal steps.
      angleMode: { def: "list", options: ["list", "range"], labelsAt: "colorEval.angleModes" },
      characteristic: { def: "R", options: ["R", "T"] },
      pol: POL,
      observer: { def: "2", options: ["2", "10"] },
      illuminant: { def: "D65", options: ["D65", "D50", "A", "E"] },
      // How the colour patches are shown: the hue at full brightness, or as is,
      // scaled against a perfect white reflector. Full brightness to start with,
      // since a dim reflection, an antireflection coating's for one, shows near
      // black as is.
      exposure: { def: "fit", options: ["fit", "1"], labelsAt: "colorEval.exposures" }
    },
    // What the diagram draws besides the colour: wavelength labels along the
    // spectral locus, the white point, the Planckian locus, the triangle of
    // the sRGB primaries and the merit function's colour targets.
    booleans: {
      showTable: false,
      showWavelengths: true,
      showWhite: true,
      showPlanckian: false,
      showSrgb: false,
      showTargets: true
    }
  },
  gdGddEvaluation: {
    // The curve, and under All each environment's curve in its own colour.
    colors: { curve: "#4fc3f7", ...palette("env", ENVIRONMENT_COLORS) },
    numbers: {
      lamStart: { def: 400, ...LAMBDA },
      lamEnd: { def: 800, ...LAMBDA },
      theta: AOI
    },
    enums: {
      quantity: { def: "gd", options: ["phase", "gd", "gdd", "cdc", "tod"] },
      target: { def: "R", options: ["R", "T"] },
      pol: POL
    },
    // The manual Y bounds are not here: the window clears them whenever the
    // quantity changes, because a range in fs means nothing once the curve is
    // in fs³, so a saved pair would not survive to be used.
    booleans: { showRef: true, showTargets: true, showTable: false, yAuto: true }
  },
  pulseAnalysis: {
    // The Fourier-limited pulse and the input spectrum; the chirped input and
    // the GDD that undoes it; the output pulse and its spectrum; the response's
    // GDD on the spectrum view.
    colors: { flp: "#4fc3f7", input: "#9e9e9e", output: "#ffb74d", gdd: "#ef5350" },
    numbers: {
      centerWavelength: { def: 800, ...LAMBDA },
      // Transform-limited intensity FWHM of a Gaussian or sech² pulse, fs.
      duration: { def: 10, positive: true, step: 1 },
      // Spectral intensity FWHM of a super-Gaussian, nm.
      bandwidth: { def: 100, positive: true, step: 5 },
      theta: AOI
    },
    enums: {
      shape: {
        def: "gaussian",
        options: ["gaussian", "sech2", "superGaussian"],
        labelsAt: "pulseAnalysis.shapes"
      },
      target: { def: "R", options: ["R", "T"] },
      pol: POL,
      domain: { def: "time", options: ["time", "spectrum"], labelsAt: "pulseAnalysis.domains" },
      timeAxis: {
        def: "removed",
        options: ["removed", "absolute"],
        labelsAt: "pulseAnalysis.timeAxes"
      }
    },
    booleans: { showTable: false }
  },
  materialDispersion: {
    colors: { curve: "#4fc3f7" },
    numbers: {
      // The bounds the window's own thickness field takes, 1 pm to 100 m.
      thicknessMm: { def: 1, min: 1e-9, max: 1e5, step: 0.1 },
      start: { def: 400, ...LAMBDA },
      end: { def: 1100, ...LAMBDA }
    },
    enums: {
      thicknessUnit: { def: "mm", options: ["nm", "um", "mm"] },
      quantity: { def: "gdd", options: ["phase", "gd", "gdd", "cdc", "tod"] }
    },
    booleans: { showTable: false }
  },
  ellipsometryEvaluation: {
    // Ψ and Δ, and under All each environment's Ψ and Δ in its own colour.
    colors: { psi: "#4fc3f7", delta: "#ef5350", ...palette("env", ENVIRONMENT_COLORS) },
    numbers: {
      ...lambdaRange(400, 800),
      lambdaStep: { def: 0.5, positive: true, step: 0.5 },
      thetaDeg: { def: 65, min: 0, max: 89, step: 1 },
      // The angular scan runs to 89.5°, the limit its own fields take.
      angleStart: { def: 45, min: 0, max: 89.5, step: 1 },
      angleEnd: { def: 80, min: 0, max: 89.5, step: 1 },
      angleStep: { def: 0.5, min: 0.05, max: 45, step: 0.05 }
    },
    enums: {
      mode: { def: "spectral", options: ["spectral", "angular"] },
      deltaConvention: { def: "azzam", options: ["azzam", "reversed"] }
    },
    booleans: { showPsi: true, showDelta: true, showTable: false }
  },
  admittanceDiagram: {
    colors: {
      start: "#ffca28",
      end: "#66bb6a",
      target: "#ef5350",
      // One colour per distinct material in the stack, in order of first
      // appearance. Local to this window — the arcs are not tinted from the
      // material definitions the way the E-field and profile plots are.
      ...palette("mat", [
        "#4fc3f7",
        "#ef5350",
        "#66bb6a",
        "#ffca28",
        "#ab47bc",
        "#26c6da",
        "#ff7043",
        "#ec407a",
        "#78909c",
        "#8d6e63"
      ]),
      // Under All each environment's locus in its own colour instead.
      ...palette("env", ENVIRONMENT_COLORS)
    },
    numbers: { theta: { ...AOI, step: 0.5 } },
    enums: {
      view: { def: "admittance", options: ["admittance", "reflection"] },
      pol: POL,
      side: SIDE
    },
    booleans: { showTable: false }
  },
  eFieldEvaluation: {
    // Each polarization's curve, and under All each environment's in its own colour.
    colors: { avg: "#66bb6a", s: "#4fc3f7", p: "#ef5350", ...palette("env", ENVIRONMENT_COLORS) },
    numbers: { theta: AOI },
    enums: {
      pol: POL,
      // Volts per metre for 1 W/m² incident is the quantity Essential Macleod
      // plots and the one a damage threshold is quoted against, so it leads.
      // These two store internal ids, so they name the locale tables that
      // spell them out for the Settings dialog.
      quantity: {
        def: "amplitude",
        options: ["amplitude", "fractionSquared", "absoluteSquared"],
        labelsAt: "eField.quantities"
      },
      // The resultant field, with its component along the layers and its
      // component normal to them available separately.
      component: {
        def: "total",
        options: ["total", "tangential", "normal"],
        labelsAt: "eField.components"
      },
      // Depth read as physical distance or as optical distance, the running
      // sum of n·d. The dimensionless units are fixed at the design's
      // reference wavelength, the same λ₀ the Design Editor's thickness column
      // uses, so a peak can be traced to a row in the layer table.
      xUnit: {
        def: "nm",
        options: ["nm", "OT", "QWOT", "FWOT"],
        labelsAt: "eField.xUnits"
      }
    },
    // The depth axis normally reads optical distance at the design's own
    // reference wavelength, so it and the layer table carry the same numbers.
    // Clearing this frees λ₀ to be typed, for reading a stack against a
    // wavelength it was not written in.
    booleans: { showTable: false, axisRefFromDesign: true }
  },
  refractiveIndexProfiler: {
    // n and k, and under All each environment's profile in its own colour.
    colors: { n: "#4fc3f7", k: "#ef5350", ...palette("env", ENVIRONMENT_COLORS) },
    // Both n and k on one plot, and the total profile across both sides, are
    // choices of this window alone, so it names its own labels for them.
    enums: {
      quantity: { def: "n", options: ["n", "k", "both"], labelsAt: "riProfile.quantities" },
      side: { ...SIDE, options: ["front", "back", "total"], labelsAt: "riProfile" }
    },
    booleans: { showTable: false }
  },
  layerThicknesses: {
    // Bars are tinted per material; this is the fallback for a layer whose
    // material carries no colour.
    colors: { fallback: "#4fc3f7" },
    enums: {
      units: { def: "nm", options: ["nm", "OT", "QWOT", "FWOT"] },
      side: SIDE
    },
    booleans: { showTable: false }
  },
  integralValues: {
    colors: {
      T: "#4fc3f7",
      R: "#ef5350",
      A: "#66bb6a",
      limits: "#ffd54f",
      min: "#ef5350",
      max: "#66bb6a",
      ...palette("env", ENVIRONMENT_COLORS)
    },
    // The band runs from the ultraviolet to the short-wave infrared because the
    // integrals include solar-weighted ones, which need the whole AM1.5 range.
    numbers: {
      ...lambdaRange(300, 2500),
      lambdaStep: { def: 0.5, positive: true, step: 0.5 },
      theta: AOI
    },
    enums: { polarization: POL },
    booleans: { showTable: true }
  },
  layerSensitivity: {
    // Bars are tinted per material; this is the fallback for a layer whose
    // material carries no colour.
    colors: { fallback: "#4fc3f7" },
    numbers: {
      relPct: { def: 1, min: 0.01, max: 100, step: 0.1 },
      absDeltaNm: { def: 1, min: 1e-3, max: 1e3, step: 0.1 }
    },
    enums: {
      mode: { def: "relative", options: ["relative", "absolute"] },
      scale: { def: "normalized", options: ["normalized", "absolute"] }
    },
    booleans: { includeLocked: false, showChart: false }
  },
  monitorWorksheet: {
    colors: {
      // The part of each layer's curve the run actually traverses, the same
      // layer continued past its cut so the next turning point is visible, the
      // mark at each cut, and a layer whose termination error is out of budget.
      signal: "#4fc3f7",
      continuation: "#8a8a8a",
      cut: "#9aa0a8",
      poor: "#ef5350"
    },
    numbers: {
      // Two to four layers on a chip is the usual indirect-monitoring setup;
      // direct monitoring holds a whole run on one chip. A value beyond the
      // run length just means one chip for everything, so no tighter bound
      // exists to enforce.
      layersPerChip: { def: 3, min: 1, max: 1e4, step: 1 },
      // Witness thickness / part thickness, the monitor-to-work ratio.
      witnessRatio: { def: 1, min: 0.05, max: 10, step: 0.01 },
      // The monitor's own signal error, as a percentage of the reading. Same
      // quantity and convention as the Monitoring Simulator's random error.
      signalErrorPct: { def: 0.3, min: 1e-3, max: 50, step: 0.1 },
      // The monitor's photometric noise floor, in percent of full scale. It
      // does not shrink with the reading, so a wavelength where the signal
      // has saturated scores as unusable rather than as noiseless.
      absSignalErrorPct: { def: 0.1, min: 0, max: 10, step: 0.05 },
      // A layer is flagged when terminating it costs more thickness than this,
      // as a percentage of the layer. 1 % is the perturbation the tolerance
      // windows ship with, so it is the error the design is already read at.
      maxTerminationErrPct: { def: 1, min: 0.01, max: 100, step: 0.1 },
      // How many layers the chart opens on. A whole run drawn end to end is a
      // picket fence, so the chart shows a window and scrolls along the run.
      layersInView: { def: 8, min: 2, max: 200, step: 1 },
      theta: AOI
    },
    enums: {
      char: { def: "T", options: ["T", "R"] },
      polarization: POL
    }
  },
  errorAnalysis: {
    colors: { T: "#4fc3f7", R: "#ef5350", A: "#66bb6a" },
    numbers: {
      ...lambdaRange(400, 800),
      lambdaStep: { def: 0.5, positive: true, step: 0.5 },
      theta: AOI,
      nTrials: { def: 200, min: 1, max: 1e5, step: 50 },
      corridorSigma: { def: 1, min: 0.1, max: 10, step: 0.5 },
      rmsAbsNm: { def: 0, min: 0, max: 1e3, step: 0.1 },
      rmsRelPct: { def: 1, min: 0, max: 100, step: 0.1 },
      rmsReN: { def: 0, min: 0, max: 2, step: 1e-3 },
      rmsImN: { def: 0, min: 0, max: 2, step: 1e-3 }
    },
    enums: {
      char: { def: "R", options: ["T", "R", "A"] },
      polarization: POL,
      distribution: { def: "gaussian", options: ["gaussian", "uniform", "truncated"] }
    },
    booleans: {
      perMaterial: false,
      keepOPT: false,
      showEnvelope: false,
      showEditor: true,
      showTable: false
    }
  },
  inhomogeneities: {
    colors: {
      T: "#4fc3f7",
      R: "#ef5350",
      A: "#66bb6a",
      Ts: "#81d4fa",
      Rs: "#ef9a9a",
      As: "#a5d6a7",
      Tp: "#0288d1",
      Rp: "#c62828",
      Ap: "#2e7d32"
    },
    numbers: {
      ...lambdaRange(400, 800),
      lambdaStep: { def: 0.5, positive: true, step: 0.5 },
      aoi: AOI
    },
    booleans: { showEditor: true, showTable: false }
  },
  systematicDeviations: {
    colors: { T: "#4fc3f7", R: "#ef5350", A: "#66bb6a" },
    numbers: {
      ...lambdaRange(400, 800),
      lambdaStep: { def: 0.5, positive: true, step: 0.5 },
      aoi: { ...AOI, step: 5 }
    },
    enums: {
      mode: { def: "single", options: ["single", "sweep"] },
      channel: { def: "all", options: ["all", "T", "R", "A"] },
      sweepChannel: { def: "T", options: ["T", "R", "A"] },
      pol: POL
    },
    booleans: { showBaseline: true, showEditor: true, showTable: false }
  },
  stressAnalysis: {
    // Bars are tinted per material; this is the fallback for a layer whose
    // material carries no colour.
    colors: { fallback: "#4fc3f7" },
    booleans: { showWhole: true, showTable: false }
  },
  roughnessScattering: {
    colors: {
      R: "#ef5350",
      T: "#4fc3f7",
      tis: "#ffb74d",
      Ts: "#81d4fa",
      Rs: "#ef9a9a",
      Tp: "#0288d1",
      Rp: "#c62828"
    },
    numbers: {
      ...lambdaRange(400, 800),
      lambdaStep: { def: 0.5, positive: true, step: 0.5 },
      aoi: AOI
    },
    enums: { units: { def: "ppm", options: ["ppm", "frac"] } },
    booleans: { showEditor: true, showTable: false }
  },
  // The Report window: what a new report opens with. 'app' as the language
  // means the language the app is running in; the codes are the locales the
  // app ships.
  report: {
    enums: {
      paper: { def: "A4", options: ["A4", "Letter"] },
      lang: { def: "app", options: ["app", "en", "ru", "zh", "it"] }
    }
  }
};
var ANALYSIS_WINDOW_IDS = Object.keys(ANALYSIS_DEFAULTS);

// src/utils/math/significantFigures.js
var SMALL = 1e-4;
var LARGE = 1e6;
function trimTrailingZeros(text) {
  return text.replace(/\.0+$|(\.\d*?[1-9])0+$/, "$1");
}
function toCompactExponential(value, digits) {
  return value.toExponential(Math.max(0, digits - 1)).replace(/(\.\d*?[1-9])0+(?=e)/, "$1").replace(/\.0+(?=e)/, "").replace("e+", "e");
}
function toSignificantFigures(value, digits = 5) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  if (number === 0) return "0";
  const places = Math.max(1, Math.floor(digits));
  const magnitude = Math.abs(number);
  if (magnitude < SMALL || magnitude >= LARGE) return toCompactExponential(number, places);
  const precise = number.toPrecision(places);
  return precise.includes("e") ? toCompactExponential(number, places) : trimTrailingZeros(precise);
}

// src/components/ui/chartOptions.js
function cleanTickValue(value) {
  return Number(Number(value).toPrecision(12));
}
function niceTickInterval(span, { targetTicks = 10, min = 0 } = {}) {
  if (!(Number.isFinite(span) && span > 0)) return Math.max(min, 1);
  const rough = span / Math.max(1, targetTicks);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const normalized = rough / magnitude;
  const step = [1, 2, 2.5, 5, 10].find((value) => value >= normalized) || 10;
  return cleanTickValue(Math.max(min, step * magnitude));
}
function niceAxisBounds(low, high, options = {}) {
  if (!(Number.isFinite(low) && Number.isFinite(high))) return null;
  if (low === high) {
    const pad = Math.max(Math.abs(low) * 0.05, options.minInterval || 1);
    low -= pad;
    high += pad;
  }
  if (low > high) [low, high] = [high, low];
  const interval = niceTickInterval(high - low, {
    targetTicks: options.targetTicks,
    min: options.minInterval
  });
  let min = Math.floor(low / interval) * interval;
  let max = Math.ceil(high / interval) * interval;
  if (options.includeZero) {
    min = Math.min(0, min);
    max = Math.max(0, max);
  }
  return {
    min: cleanTickValue(min),
    max: cleanTickValue(max),
    interval
  };
}

// src/components/windows/analysis/chrome/environmentTable.js
function environmentTable(tables, label) {
  const listed = tables.filter(({ table }) => table);
  if (!listed.length) return null;
  return {
    columns: [{ key: "env", label, align: "left" }, ...listed[0].table.columns],
    rows: listed.flatMap(({ env, table }) => table.rows.map((row) => ({ env: env.label, ...row })))
  };
}

// src/components/windows/analysis/gdGddEvaluation/viewModel.js
var QUANTITIES3 = {
  phase: { key: "phaseDeg", source: "phaseDeg", labelKey: "phaseAxis", unit: "\xB0", decimals: 2, order: 0, tableIndex: 3 },
  gd: { key: "gd", labelKey: "gdAxis", unitKey: "fs", decimals: 3, order: 1, tableIndex: 0 },
  gdd: { key: "gdd", labelKey: "gddAxis", unitKey: "fs2", decimals: 3, order: 2, tableIndex: 1 },
  cdc: { key: "cdc", labelKey: "cdcAxis", unitKey: "fsPerNm", significantFigures: 5, order: 2, tableIndex: 2 },
  tod: { key: "tod", labelKey: "todAxis", unitKey: "fs3", decimals: 3, order: 3, tableIndex: 4 }
};
var GD_GDD_QUANTITIES = Object.keys(QUANTITIES3);
function quantityEntry(quantity) {
  return Object.hasOwn(QUANTITIES3, quantity) ? QUANTITIES3[quantity] : QUANTITIES3.gd;
}
function formatQuantity(entry, value) {
  if (!Number.isFinite(value)) return "";
  return entry.significantFigures ? toSignificantFigures(value, entry.significantFigures) : value.toFixed(entry.decimals);
}
function quantityMeta(quantity, text, colors = ANALYSIS_DEFAULTS.gdGddEvaluation.colors, units = {}) {
  const entry = quantityEntry(quantity);
  const unit = entry.unitKey ? units[entry.unitKey] : entry.unit;
  return { ...entry, unit, label: text[entry.labelKey], color: colors.curve };
}
function phaseFromReference(lambda, phaseDeg, referenceLambda) {
  let closestIndex = 0;
  let closestDistance = Infinity;
  for (let i = 0; i < lambda.length; i++) {
    const distance = Math.abs(lambda[i] - referenceLambda);
    if (distance < closestDistance) {
      closestDistance = distance;
      closestIndex = i;
    }
  }
  const offset = phaseDeg[closestIndex];
  if (!Number.isFinite(offset)) return phaseDeg;
  return phaseDeg.map((value) => Number.isFinite(value) ? value - offset : value);
}
function buildPlotData(raw, meta, quantity, referenceLambda, showReference) {
  if (!raw || !raw.lambda.length) return null;
  let y = raw[meta.key];
  if (quantity === "phase" && showReference) y = phaseFromReference(raw.lambda, y, referenceLambda);
  const extent = centralExtent(y);
  const sides = knotSteps(raw.knotSamples, meta.key, {
    order: meta.order,
    continuousOrder: raw.phaseContinuousOrder ?? 3
  });
  return { ...stepAtKnots(raw.lambda, y, sides), extent };
}
var KNOT_SIDE_LABELS = ["\u03BB\u2212", "\u03BB+"];
var WAVELENGTH_DECIMALS = 4;
function formatWavelength(value) {
  const text = value.toFixed(WAVELENGTH_DECIMALS).replace(/0+$/, "");
  return text.endsWith(".") ? `${text}0` : text;
}
function tableSeries(raw, text) {
  return Object.entries(QUANTITIES3).map(([id, entry]) => ({ ...entry, key: id, label: text[entry.labelKey] })).sort((left, right) => left.tableIndex - right.tableIndex).filter((series) => Array.isArray(raw[series.source || series.key]));
}
function optionalColumns(raw) {
  return {
    knots: (raw?.knotSamples || []).length > 0,
    outside: (raw?.outsideRange || []).some(Boolean)
  };
}
function buildTable(raw, lambdaAxis, text, outsideLabel, shown2 = optionalColumns(raw)) {
  if (!raw?.lambda?.length) return { columns: [], rows: [] };
  const series = tableSeries(raw, text);
  const knots = new Map((raw.knotSamples || []).map((sample) => [sample.index, sample]));
  const { outside } = shown2;
  const columns = [
    { key: "lambda", label: lambdaAxis, align: "left", fmt: formatWavelength },
    ...shown2.knots ? [{ key: "knot", label: text.knotColumn, align: "left", fmt: (value) => value || "" }] : [],
    ...outside ? [{ key: "outside", label: outsideLabel, align: "left", fmt: (value) => value || "" }] : [],
    ...series.map((entry) => ({ key: entry.key, label: entry.label, fmt: (value) => formatQuantity(entry, value) }))
  ];
  const valueAt = (item, index, side) => {
    const fromSeries = Boolean(item.source) || side === null;
    return fromSeries ? raw[item.source || item.key][index] : knots.get(index)[item.key][side];
  };
  const rowAt = (index, side) => {
    const row = { lambda: raw.lambda[index] };
    if (side !== null) row.knot = KNOT_SIDE_LABELS[side];
    if (outside) row.outside = raw.outsideRange?.[index] || "";
    for (const item of series) row[item.key] = valueAt(item, index, side);
    return row;
  };
  const rows = [];
  for (let index = 0; index < raw.lambda.length; index++) {
    for (const side of knots.has(index) ? [0, 1] : [null]) rows.push(rowAt(index, side));
  }
  return { columns, rows };
}
var TAIL_FRACTION = 0.02;
var OUTLIER_RATIO = 4;
var RANGE_PADDING = 0.06;
function centralExtent(values) {
  const finite2 = [];
  for (const value of values || []) if (Number.isFinite(value)) finite2.push(value);
  if (!finite2.length) return null;
  const sorted = finite2.sort((a, b) => a - b);
  const low = sorted[0];
  const high = sorted[sorted.length - 1];
  const fullSpan = high - low;
  const quantile = (fraction) => sorted[Math.round(fraction * (sorted.length - 1))];
  const innerLow = quantile(TAIL_FRACTION);
  const innerHigh = quantile(1 - TAIL_FRACTION);
  const innerSpan = innerHigh - innerLow;
  if (!(fullSpan > 0) || !(innerSpan > 0) || fullSpan < OUTLIER_RATIO * innerSpan) {
    return { low, high, span: fullSpan, narrowed: false };
  }
  return { low: innerLow, high: innerHigh, span: innerSpan, narrowed: true };
}
function autoYRange(plotData) {
  const extent = plotData?.extent ?? centralExtent(plotData?.y);
  if (!extent) return null;
  const pad = extent.span * RANGE_PADDING;
  const bounds = niceAxisBounds(extent.low - pad, extent.high + pad, { targetTicks: 10 });
  const range = [bounds.min, bounds.max];
  if (!extent.narrowed) return { range, interval: bounds.interval, outside: 0 };
  let outside = 0;
  for (const value of plotData.y) {
    if (Number.isFinite(value) && (value < range[0] || value > range[1])) outside++;
  }
  return { range, interval: bounds.interval, outside };
}
function allEnvironmentsTable(sets, tableOf, environmentLabel) {
  const needs = sets.map((set) => optionalColumns(set.raw));
  const shown2 = { knots: needs.some((need) => need.knots), outside: needs.some((need) => need.outside) };
  return environmentTable(sets.map((set) => ({ env: set.env, table: tableOf(set.raw, shown2) })), environmentLabel);
}
function buildGdGddView(raw, options, text, colors, lambdaAxis) {
  const meta = quantityMeta(options.quantity, text, colors, options.units);
  const plot = (one) => buildPlotData(
    one,
    meta,
    options.quantity,
    options.referenceLambda,
    options.showReference
  );
  const tableOf = (one, shown2) => buildTable(one, lambdaAxis, text, options.outsideLabel, shown2);
  if (options.sets) {
    const sets = options.sets.map((set) => ({ env: set.env, data: plot(set.raw) }));
    const table2 = allEnvironmentsTable(options.sets, tableOf, options.environmentLabel);
    return {
      meta,
      plotData: sets[0].data,
      sets,
      autoRange: autoYRange({ y: sets.flatMap((set) => set.data?.y ?? []) }),
      tableColumns: table2.columns,
      tableRows: table2.rows
    };
  }
  const table = tableOf(raw);
  const plotData = plot(raw);
  return {
    meta,
    plotData,
    autoRange: autoYRange(plotData),
    tableColumns: table.columns,
    tableRows: table.rows
  };
}

// src/api/objects/groupDelay.js
function cell3(value) {
  if (value == null) return "";
  return typeof value === "number" ? String(value) : String(value).replace(/,/g, ";");
}
function windowSpectrum(result) {
  const index = new Map(result.wavelength.map((wavelength, i) => [wavelength, i]));
  return {
    lambda: result.wavelength,
    phaseDeg: result.phase,
    gd: result.gd,
    gdd: result.gdd,
    tod: result.tod,
    cdc: result.cdc,
    outsideRange: result.outside,
    knotSamples: result.knots.map((knot) => ({ ...knot, index: index.get(knot.wavelength), wavelengthNm: knot.wavelength }))
  };
}
var GroupDelay = class {
  constructor(result, environment = null) {
    this._result = result;
    this._environment = environment;
    this._curves = Object.fromEntries(["phase", "gd", "gdd", "tod", "cdc"].map((key) => [key, curveOf(result[key], result.wavelength)]));
  }
  /**
   * The sides computed: `'front'` or `'back'`, one coated side, or
   * `'total'`, the whole part in transmission.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.groupDelay().mode, design.groupDelay(400, 800, { response: 'T', side: 'total' }).mode);
   */
  get mode() {
    return this._result.mode;
  }
  /**
   * The light whose phase is taken: `'R'`, reflected, or `'T'`,
   * transmitted.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.groupDelay(400, 800, { response: 'T' }).response);
   */
  get response() {
    return this._result.response;
  }
  /**
   * The angle of incidence, degrees in the medium light comes from.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.groupDelay(400, 800, { angle: 45 }).angle, 'degrees');
   */
  get angle() {
    return this._result.angle;
  }
  /**
   * The polarization: `'avg'`, `'s'` or `'p'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.groupDelay(400, 800, { angle: 45, pol: 'p' }).pol);
   */
  get pol() {
    return this._result.pol;
  }
  /**
   * The wavelength step, nm, or `'auto'`, the window's own grid.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.groupDelay(400, 800, { step: 'auto' }).step);
   */
  get step() {
    return this._result.step;
  }
  /**
   * The wavelength the phase is shifted to 0 at, nm, or `null` for the
   * absolute phase: without a reference, or when the sample nearest it has
   * no value.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.groupDelay(400, 800, { reference: 550 }).reference, 'nm');
   */
  get reference() {
    return this._result.reference;
  }
  /**
   * The wavelengths, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.groupDelay(400, 800, { step: 100 }).wavelength.join(', '));
   */
  get wavelength() {
    return this._result.wavelength;
  }
  /**
   * The phase φ, degrees, a Curve: unwrapped along the grid, absolute, or
   * 0 at the sample nearest the reference when one was given.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * const g = design.groupDelay(500, 600, { reference: 550 });
   * console.log('phase from 500 to 600 nm:', g.phase.min().toFixed(1), 'to', g.phase.max().toFixed(1), 'degrees');
   */
  get phase() {
    return this._curves.phase;
  }
  /**
   * The group delay, fs, a Curve.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log('mean GD from 520 to 580 nm:', design.groupDelay().gd.mean(520, 580).toFixed(3), 'fs');
   */
  get gd() {
    return this._curves.gd;
  }
  /**
   * The GDD, fs², a Curve.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * const g = design.groupDelay();
   * console.log('GDD from 520 to 580 nm:', g.gdd.min(520, 580).toFixed(3), 'to', g.gdd.max(520, 580).toFixed(3), 'fs²');
   */
  get gdd() {
    return this._curves.gdd;
  }
  /**
   * The TOD, fs³, a Curve.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log('mean TOD from 520 to 580 nm:', design.groupDelay().tod.mean(520, 580).toFixed(3), 'fs³');
   */
  get tod() {
    return this._curves.tod;
  }
  /**
   * The CDC, GDD · 2πc/λ², fs/nm, a Curve: the chromatic dispersion as
   * Essential Macleod reports it, with the sign of GDD. The slope of group
   * delay against wavelength, dGD/dλ, is its negative.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log('mean CDC from 520 to 580 nm:', design.groupDelay().cdc.mean(520, 580).toFixed(5), 'fs/nm');
   */
  get cdc() {
    return this._curves.cdc;
  }
  /**
   * For each wavelength, the name of the material whose data its value was
   * taken outside of, or `null`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * const g = design.groupDelay(200, 2500, { step: 10 });
   * console.log(g.wavelength.filter((_, i) => g.outside[i]).length, 'wavelengths outside a material\'s data');
   */
  get outside() {
    return this._result.outside;
  }
  /**
   * The table knots that are exactly wavelengths of the grid, an array of
   * `{ wavelength, gd, gdd, tod, cdc }`, each quantity a pair `[left, right]`
   * of its values on the two sides of the knot; the value the curves hold
   * at that wavelength reads the material averaged across the knot. On the
   * uniform grid none is read when the knots in range are dense against the
   * grid, more than one per 8 points, and on `side: 'total'` none is read.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * for (const knot of design.groupDelay().knots.slice(0, 3)) console.log(knot.wavelength, 'nm: GDD', knot.gdd[0].toFixed(3), 'and', knot.gdd[1].toFixed(3), 'fs²');
   */
  get knots() {
    return this._result.knots;
  }
  /**
   * The wavelengths with no value, an array of `{ wavelength, reason }`;
   * the curves are NaN there. Empty when every wavelength has one.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.groupDelay().invalid.length, 'wavelengths with no value');
   */
  get invalid() {
    return this._result.invalid;
  }
  /**
   * The material models the values come from, each `'name: model'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.groupDelay().models.join('\n'));
   */
  get models() {
    return this._result.models;
  }
  /**
   * The materials of the sides computed whose data stop inside the range,
   * an array of `{ id, name, rangeNm, heldFlat }`: outside `rangeNm` their n
   * and k are held at the last value (`heldFlat` true) or extrapolated.
   * Empty when every material covers it.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.groupDelay(200, 2500, { step: 10 }).outOfRange.map(m => m.id));
   */
  get outOfRange() {
    return this._result.outOfRange;
  }
  /**
   * The environment the curves were computed in, `{ number, id, name }`,
   * when design.groupDelay() was given `env`; null without one, when they
   * were computed in environment 1, the design's own media and substrate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const g of design.groupDelay(500, 600, { step: 1, env: 'all' })) console.log(g.environment.number, g.environment.name, g.gdd.mean(540, 560).toFixed(3), 'fs²');
   */
  get environment() {
    return this._environment;
  }
  /**
   * Writes the curves to a CSV file as the window's Copy CSV writes its
   * table: λ (nm), then Knot where a table knot is sampled, a row for each
   * side of it, λ− and λ+, then Outside data where a value was taken outside
   * a material's data, then Group Delay (fs), GDD (fs²), CDC (fs/nm),
   * Phase φ (°) and TOD (fs³). The phase is the one `phase` holds. A file
   * that is there is written over.
   *
   * @param path The file to write, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @example
   * const file = require('path').join(require('os').homedir(), `group-delay-${Date.now()}.csv`);
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * design.groupDelay(400, 800, { step: 1 }).saveCsv(file);
   * console.log('Wrote', file);
   */
  saveCsv(path) {
    const view = buildGdGddView(
      windowSpectrum(this._result),
      { quantity: "gd", outsideLabel: en_default.materialRange.outsideColumn, units: en_default.units },
      en_default.gdgdd,
      void 0,
      en_default.spectralAxis.lambdaShort
    );
    const lines = [view.tableColumns.map((column) => column.label), ...view.tableRows.map((row) => view.tableColumns.map((column) => cell3(row[column.key])))];
    fs6.writeFileSync(path, lines.map((line) => line.join(",")).join("\n"), "utf8");
  }
  // What console.log prints for the curves.
  [inspect11.custom]() {
    const { mode, response, pol, angle, wavelength } = this._result;
    return `<GroupDelay ${mode} ${response} ${pol} at ${angle} degrees from ${wavelength[0]} to ${wavelength[wavelength.length - 1]} nm, ${wavelength.length} points>`;
  }
};

// src/api/objects/pulse.js
import fs7 from "node:fs";
import { inspect as inspect12 } from "node:util";

// src/components/windows/analysis/pulseAnalysis/viewModel.js
var finite = (value) => Number.isFinite(value);
var duration = (value) => {
  if (!finite(value)) return "\u2013";
  return Math.abs(value) >= 1e3 ? value.toFixed(0) : value.toPrecision(4);
};
var fixed = (digits) => (value) => finite(value) ? value.toFixed(digits) : "\u2013";
function resultsTable(view, text, units = {}) {
  const m = view.metrics;
  const rows = [
    { quantity: text.rowFlp, value: m.flpFwhmFs, format: duration, unit: units.fs },
    ...view.chirped ? [{ quantity: text.rowInput, value: m.inputFwhmFs, format: duration, unit: units.fs }] : [],
    { quantity: text.rowOutput, value: m.outputFwhmFs, format: duration, unit: units.fs },
    { quantity: text.rowRms, value: m.outputRmsFs, format: duration, unit: units.fs },
    { quantity: text.rowPeak, value: 100 * m.peakVsFlp, format: fixed(1), unit: "%" },
    { quantity: text.rowTransformLimit, value: 100 * m.transformLimitedRatio, format: fixed(1), unit: "%" },
    { quantity: text.rowEnergy, value: 100 * m.energyRatio, format: fixed(1), unit: "%" },
    { quantity: text.rowDelay, value: m.delayFs, format: fixed(1), unit: units.fs },
    { quantity: text.rowGdd, value: m.residualGddFs2, format: fixed(1), unit: units.fs2 },
    { quantity: text.rowTod, value: m.residualTodFs3, format: duration, unit: units.fs3 },
    { quantity: text.rowInputBand, value: m.inputBandwidthNm, format: fixed(1), unit: units.nm },
    { quantity: text.rowOutputBand, value: m.outputBandwidthNm, format: fixed(1), unit: units.nm },
    { quantity: text.rowTbp, value: m.outputTimeBandwidth, format: fixed(3), unit: "" }
  ];
  const columns = [
    { key: "quantity", label: text.quantityColumn, align: "left" },
    { key: "value", label: text.valueColumn, fmt: (value, row) => row.format(value) },
    { key: "unit", label: text.unitColumn, align: "left" }
  ];
  return { columns, rows };
}

// src/api/pulse.js
var METRICS = [
  ["flpFwhm", "flpFwhmFs"],
  ["inputFwhm", "inputFwhmFs"],
  ["outputFwhm", "outputFwhmFs"],
  ["outputRms", "outputRmsFs"],
  ["peakVsFlp", "peakVsFlp"],
  ["transformLimitedRatio", "transformLimitedRatio"],
  ["energyRatio", "energyRatio"],
  ["delay", "delayFs"],
  ["residualGdd", "residualGddFs2"],
  ["residualTod", "residualTodFs3"],
  ["inputBandwidth", "inputBandwidthNm"],
  ["outputBandwidth", "outputBandwidthNm"],
  ["timeBandwidth", "outputTimeBandwidth"]
];
function windowMetrics(pulse) {
  return { chirped: pulse.chirped, metrics: Object.fromEntries(METRICS.map(([name, key]) => [key, pulse.metrics[name]])) };
}

// src/api/objects/pulse.js
function cell4(value) {
  if (value == null) return "";
  return typeof value === "number" ? String(value) : String(value).replace(/,/g, ";");
}
var Pulse = class {
  constructor(result, environment = null) {
    this._result = result;
    this._environment = environment;
  }
  /**
   * The sides computed: `'front'` or `'back'`, one coated side, or
   * `'total'`, the whole part in transmission.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.pulse({ centre: 550 }).mode, design.pulse({ centre: 550, response: 'T', side: 'total' }).mode);
   */
  get mode() {
    return this._result.mode;
  }
  /**
   * The pulse taken: `'R'`, the reflected one, or `'T'`, the transmitted one.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.pulse({ centre: 550, response: 'T' }).response);
   */
  get response() {
    return this._result.response;
  }
  /**
   * The polarization: `'avg'`, `'s'` or `'p'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.pulse({ centre: 550, angle: 45, pol: 'p' }).pol);
   */
  get pol() {
    return this._result.pol;
  }
  /**
   * The angle of incidence, degrees in the medium light comes from.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.pulse({ centre: 550, angle: 30 }).angle, 'degrees');
   */
  get angle() {
    return this._result.angle;
  }
  /**
   * The bounces off the coating, or passes through it.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.pulse({ centre: 550, passes: 4 }).passes, 'bounces');
   */
  get passes() {
    return this._result.passes;
  }
  /**
   * Where the spectrum comes from: `'model'`, the shape, or `'design'`,
   * the spectrum the design holds.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.pulse({ centre: 550 }).source);
   */
  get source() {
    return this._result.source;
  }
  /**
   * The centre wavelength, nm: the one given, 800 nm, or with the design's
   * spectrum its centroid.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.pulse().centre, 'nm');
   */
  get centre() {
    return this._result.centre;
  }
  /**
   * `false` when the time window reached its largest size before the
   * output fitted inside it, so part of the output may wrap round from one
   * end to the other and the curves and metrics are not reliable; `true`
   * otherwise.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.pulse({ centre: 550 }).converged);
   */
  get converged() {
    return this._result.converged;
  }
  /**
   * Whether the input's own chirp changes its shape anywhere by more than
   * 1e-4 of the Fourier-limited peak; the window's table lists the input's
   * FWHM only then.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.pulse({ centre: 550 }).chirped, design.pulse({ centre: 550, gdd: 50 }).chirped);
   */
  get chirped() {
    return this._result.chirped;
  }
  /**
   * The window's Results table: `flpFwhm`, `inputFwhm` and `outputFwhm`,
   * the intensity FWHM of the Fourier-limited pulse, the input and the
   * output, fs; `outputRms`, the output's RMS width, fs; `peakVsFlp`, the
   * output's peak over the Fourier-limited pulse's, and
   * `transformLimitedRatio`, over the peak the output's own spectrum would
   * reach with a flat phase, fractions of 1; `energyRatio`, the energy out
   * over the energy in; `delay`, the output's delay after the input, fs;
   * `residualGdd` and `residualTod`, the output's GDD, fs², and TOD, fs³,
   * averaged over its spectrum; `inputBandwidth` and `outputBandwidth`, the
   * spectral intensity FWHM, nm; `timeBandwidth`, the output's
   * time-bandwidth product.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * const m = design.pulse({ centre: 550, duration: 20 }).metrics;
   * console.log('FLP', m.flpFwhm.toFixed(2), 'fs, out', m.outputFwhm.toFixed(2), 'fs, residual GDD', m.residualGdd.toFixed(2), 'fs²');
   */
  get metrics() {
    return this._result.metrics;
  }
  /**
   * The time curves, `flp`, `input` and `output`, each `{ t, intensity }`:
   * t in fs, the intensity on the scale where the Fourier-limited pulse
   * peaks at 1. They hold the transform's samples from the first to the
   * last above 1e-4 of that peak, and past 4000 samples the lowest and
   * highest of each run in turn, so each curve has its own t. The output is
   * at its absolute delay; the window's Delay removed view moves it back by
   * `metrics.delay`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * const { output } = design.pulse({ centre: 550 }).time;
   * console.log(output.t.length, 'samples, peak', Math.max(...output.intensity).toFixed(4));
   */
  get time() {
    return this._result.time;
  }
  /**
   * The spectrum curves, each `{ wavelength, values }`, wavelengths in nm
   * rising: `input` and `output`, the spectral intensity on the scale where
   * the input peaks at 1; `coatingGdd`, the response's GDD times the
   * passes, fs², the mean of s and p with `pol: 'avg'`; `compensatingGdd`,
   * the GDD that undoes the input's own chirp, fs². They hold the
   * transform's samples where the input is above 1e-3 of its peak, or a
   * fresh evaluation at least 600 points across that band when the
   * transform has fewer. Past 4000 samples each keeps the lowest and highest
   * of each run of its own values in turn, so each curve then has its own
   * wavelengths. `band` is `[low, high]`, nm, the band they cover.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * const s = design.pulse({ centre: 550 }).spectrum;
   * console.log('from', s.band[0].toFixed(1), 'to', s.band[1].toFixed(1), 'nm,', s.coatingGdd.wavelength.length, 'points');
   */
  get spectrum() {
    return this._result.spectrum;
  }
  /**
   * On the whole part, the time from this pulse to the first echo
   * reflected inside the substrate, fs, the substrate's group delay there
   * and back at the centre wavelength; `null` on one side.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.pulse({ centre: 550, response: 'T', side: 'total' }).echoDelay.toFixed(0), 'fs');
   */
  get echoDelay() {
    return this._result.echoDelay;
  }
  /**
   * The materials of the sides computed whose data stop inside the
   * spectrum's band, an array of `{ id, name, rangeNm, heldFlat }`: outside
   * `rangeNm` their n and k are held at the last value (`heldFlat` true) or
   * extrapolated. Empty when every material covers it.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * console.log(design.pulse({ centre: 550 }).outOfRange.map(m => m.id));
   */
  get outOfRange() {
    return this._result.outOfRange;
  }
  /**
   * The environment the pulse was computed in, `{ number, id, name }`,
   * when design.pulse() was given `env`; null without one, when it was
   * computed in environment 1, the design's own media and substrate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * design.environments.add({ name: 'Dome edge', thicknessFactors: { TiO2: 0.98, SiO2: 0.98 } });
   * for (const p of design.pulse({ centre: 550, env: 'all' })) console.log(p.environment.number, p.environment.name, p.metrics.outputFwhm.toFixed(2), 'fs');
   */
  get environment() {
    return this._environment;
  }
  /**
   * Writes the metrics to a CSV file as the window's Copy CSV writes its
   * Results table: Quantity, Value and Unit, a row for each metric in the
   * window's words, the peaks and the energy in percent, and the input's
   * FWHM only when the input is chirped. A file that is there is written
   * over.
   *
   * @param path The file to write, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @example
   * const file = require('path').join(require('os').homedir(), `pulse-${Date.now()}.csv`);
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * design.pulse({ centre: 550 }).saveCsv(file);
   * console.log('Wrote', file);
   */
  saveCsv(path) {
    const table = resultsTable(windowMetrics(this._result), en_default.pulseAnalysis, en_default.units);
    const lines = [table.columns.map((column) => column.label), ...table.rows.map((row) => table.columns.map((column) => cell4(row[column.key])))];
    fs7.writeFileSync(path, lines.map((line) => line.join(",")).join("\n"), "utf8");
  }
  // What console.log prints for the pulse.
  [inspect12.custom]() {
    const { mode, response, pol, angle, centre, passes } = this._result;
    return `<Pulse ${mode} ${response} ${pol} at ${angle} degrees, centre ${centre} nm, ${passes} pass${passes === 1 ? "" : "es"}>`;
  }
};

// src/api/objects/inhomogeneities.js
import fs8 from "node:fs";
import { inspect as inspect13 } from "node:util";

// src/components/windows/analysis/inhomogeneities/figure.js
var CURVE_GROUPS = [
  { q: "T", members: [{ pol: "avg", key: "T" }, { pol: "s", key: "Ts" }, { pol: "p", key: "Tp" }] },
  { q: "R", members: [{ pol: "avg", key: "R" }, { pol: "s", key: "Rs" }, { pol: "p", key: "Rp" }] },
  { q: "A", members: [{ pol: "avg", key: "A" }, { pol: "s", key: "As" }, { pol: "p", key: "Ap" }] }
];
var OVERLAY_CURVES = CURVE_GROUPS.flatMap((group) => group.members.map((member) => member.key));
function enabledOverlayCurves(showCurves) {
  return OVERLAY_CURVES.filter((key) => showCurves?.[key]);
}

// src/components/windows/analysis/inhomogeneities/tableModel.js
var PERCENT = { fmt: (value) => value == null ? "" : (value * 100).toFixed(4), scale: 100 };
function overlayColumns(t, showCurves) {
  const ih = t.inhomogeneities;
  const columns = [{ key: "lambda", label: t.spectralAxis.lambdaShort, fmt: (value) => value.toFixed(1) }];
  for (const key of enabledOverlayCurves(showCurves)) {
    columns.push({ key: `${key}0`, label: `${key} ${ih.colHomogeneous}`, ...PERCENT });
    columns.push({ key, label: `${key} ${ih.colGraded}`, ...PERCENT });
  }
  return columns;
}
function overlayRows(baseline, perturbed, showCurves) {
  if (!perturbed?.lambda?.length) return [];
  const keys = enabledOverlayCurves(showCurves).filter((key) => perturbed[key]);
  return perturbed.lambda.map((lambda, index) => {
    const row = { lambda };
    for (const key of keys) {
      row[`${key}0`] = baseline?.[key] ? baseline[key][index] : null;
      row[key] = perturbed[key][index];
    }
    return row;
  });
}

// src/api/objects/inhomogeneities.js
var EVERY_CURVE = Object.fromEntries(OVERLAY_CURVES.map((key) => [key, true]));
var cell5 = (value, scale = 1) => value == null ? "" : String(value * scale);
var curvesOf = (spectrum2, wavelength) => Object.fromEntries(Object.entries(spectrum2).map(([key, values]) => [key, curveOf(values, wavelength, key)]));
var Inhomogeneities = class {
  constructor(result, environment = null) {
    this._result = result;
    this._environment = environment;
    this._homogeneous = curvesOf(result.homogeneous, result.wavelength);
    this._graded = curvesOf(result.graded, result.wavelength);
    this._specification = result.specification ? new SpecReport(result.specification) : null;
  }
  /**
   * The sides computed: `'front'`, `'back'` or `'total'`, the whole part.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(design.inhomogeneities().mode, design.inhomogeneities({ side: 'total' }).mode);
   */
  get mode() {
    return this._result.mode;
  }
  /**
   * The angle of incidence, degrees in the incident medium.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(design.inhomogeneities({ angle: 30 }).angle, 'degrees');
   */
  get angle() {
    return this._result.angle;
  }
  /**
   * The wavelengths, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(design.inhomogeneities({ step: 100 }).wavelength.join(', '));
   */
  get wavelength() {
    return this._result.wavelength;
  }
  /**
   * The design as it stands: `R`, `T` and `A` for unpolarized light and
   * `Rs`, `Rp`, `Ts`, `Tp`, `As` and `Ap` for s and p, each a Curve of
   * fractions of 1.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log('peak R', design.inhomogeneities().homogeneous.R.max().toFixed(5));
   */
  get homogeneous() {
    return this._homogeneous;
  }
  /**
   * The design with the interlayers in, the same curves as `homogeneous`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const r = design.inhomogeneities({ interlayers: [{ interface: 4, thickness: 3 }, { interface: 5, thickness: 3 }] });
   * console.log('peak R', r.graded.R.max().toFixed(5), 'against', r.homogeneous.R.max().toFixed(5));
   */
  get graded() {
    return this._graded;
  }
  /**
   * The interlayers, in the order given, with their defaults filled in, an
   * array of `{ side, interface, thickness, profile, slices, materials }`:
   * `materials` the two that meet there, by id, in the order the interlayer
   * grades from one to the other.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * for (const row of design.inhomogeneities({ interlayers: [{ interface: 0 }, { interface: 9 }] }).interlayers) {
   *     console.log(row.side, row.interface, row.thickness, 'nm', row.profile, row.slices, 'slices:', row.materials.join(' to '));
   * }
   */
  get interlayers() {
    return this._result.interlayers;
  }
  /**
   * What the interlayers add to the coating, nm: the window's Σ.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(design.inhomogeneities({ interlayers: [{ interface: 1, thickness: 2 }, { interface: 2 }] }).addedThickness, 'nm');
   */
  get addedThickness() {
    return this._result.addedThickness;
  }
  /**
   * The verdict for the design with its interlayers in, a SpecReport as
   * specification.check() gives one, each check read at its own Step, as
   * the badge under the window's chart reads it; `null` when the design has
   * no specification.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.98 });
   * const report = design.inhomogeneities({ interlayers: [{ interface: 4, thickness: 10 }] }).specification;
   * console.log(report.passed, report.rows[0].value.toFixed(5));
   */
  get specification() {
    return this._specification;
  }
  /**
   * The materials of the sides computed whose data stop inside the range,
   * an array of `{ id, name, rangeNm, heldFlat }`: outside `rangeNm` their n
   * and k are held at the last value (`heldFlat` true) or extrapolated.
   * Empty when every material covers it.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(design.inhomogeneities({ start: 200, end: 2500, step: 10 }).outOfRange.map(m => m.id));
   */
  get outOfRange() {
    return this._result.outOfRange;
  }
  /**
   * The environment the spectra were computed in, `{ number, id, name
   * }`, when design.inhomogeneities() was given `env`; null without one,
   * when they were computed in environment 1, the design's own media and
   * substrate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const r of design.inhomogeneities({ interlayers: [{ interface: 4 }], start: 450, end: 650, step: 1, env: 'all' })) console.log(r.environment.number, r.environment.name, r.graded.R.at(550).toFixed(5));
   */
  get environment() {
    return this._environment;
  }
  /**
   * Writes the curves to a CSV file as the window's Copy CSV writes its
   * table with every curve switched on: λ (nm), then for T, Ts, Tp, R, Rs,
   * Rp, A, As and Ap in turn the homogeneous and the graded value in %, as
   * the headings name them. A file that is there is written over.
   *
   * @param path The file to write, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @example
   * const file = require('path').join(require('os').homedir(), `interlayers-${Date.now()}.csv`);
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.inhomogeneities({ interlayers: [{ interface: 4 }] }).saveCsv(file);
   * console.log('Wrote', file);
   */
  saveCsv(path) {
    const { wavelength, homogeneous, graded } = this._result;
    const columns = overlayColumns(en_default, EVERY_CURVE);
    const rows = overlayRows({ lambda: wavelength, ...homogeneous }, { lambda: wavelength, ...graded }, EVERY_CURVE);
    const lines = [columns.map((column) => column.label), ...rows.map((row) => columns.map((column) => cell5(row[column.key], column.scale)))];
    fs8.writeFileSync(path, lines.map((line) => line.join(",")).join("\n"), "utf8");
  }
  // What console.log prints for the spectra.
  [inspect13.custom]() {
    const { mode, angle, wavelength, interlayers } = this._result;
    return `<Inhomogeneities ${mode} at ${angle} degrees from ${wavelength[0]} to ${wavelength[wavelength.length - 1]} nm, ${wavelength.length} points, ${interlayers.length} interlayer${interlayers.length === 1 ? "" : "s"}>`;
  }
};

// src/api/objects/roughness.js
import fs9 from "node:fs";
import { inspect as inspect14 } from "node:util";

// src/components/windows/analysis/roughnessScattering/figure.js
var SCATTER_CURVES = ["T", "Ts", "Tp", "R", "Rs", "Rp"];
function enabledScatterCurves(showCurves, calc) {
  return SCATTER_CURVES.filter((key) => showCurves?.[key] && calc?.specular?.[key]);
}
function lossTitle(name, units) {
  return `${name} (${units === "ppm" ? "ppm" : "frac"})`;
}

// src/components/windows/analysis/roughnessScattering/tableModel.js
var PERCENT2 = { fmt: (value) => value == null ? "" : (value * 100).toFixed(4), scale: 100 };
function scatterColumns(t, units, showCurves, calc) {
  const rs = t.roughnessScattering;
  const columns = [{ key: "lambda", label: t.spectralAxis.lambdaShort, fmt: (value) => value.toFixed(1) }];
  for (const key of enabledScatterCurves(showCurves, calc)) {
    columns.push({ key: `${key}0`, label: `${key} ${rs.traceIdeal} (%)`, ...PERCENT2 });
    columns.push({ key, label: `${key} ${rs.traceSpecular} (%)`, ...PERCENT2 });
  }
  columns.push({
    key: "loss",
    label: lossTitle(rs.traceLoss, units),
    fmt: (value) => units === "ppm" ? (value * 1e6).toFixed(2) : value.toExponential(3),
    scale: units === "ppm" ? 1e6 : 1
  });
  return columns;
}
function scatterRows(calc, showCurves) {
  if (!calc?.lambda?.length) return [];
  const keys = enabledScatterCurves(showCurves, calc);
  return calc.lambda.map((lambda, index) => {
    const row = { lambda, loss: calc.loss[index] };
    for (const key of keys) {
      row[`${key}0`] = calc.ideal[key][index];
      row[key] = calc.specular[key][index];
    }
    return row;
  });
}

// src/api/objects/roughness.js
var EVERY_CURVE2 = Object.fromEntries(SCATTER_CURVES.map((key) => [key, true]));
var cell6 = (value, scale = 1) => value == null ? "" : String(value * scale);
var curvesOf2 = (spectrum2, wavelength) => Object.fromEntries(Object.entries(spectrum2).map(([key, values]) => [key, curveOf(values, wavelength, key)]));
var Roughness = class {
  constructor(result, environment = null) {
    this._result = result;
    this._environment = environment;
    this._smooth = curvesOf2(result.smooth, result.wavelength);
    this._rough = curvesOf2(result.rough, result.wavelength);
    this._loss = curveOf(result.loss, result.wavelength, "loss");
  }
  /**
   * The sides computed: `'front'`, `'back'` or `'total'`, the whole part.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(design.roughness().mode, design.roughness({ side: 'total' }).mode);
   */
  get mode() {
    return this._result.mode;
  }
  /**
   * The angle of incidence, degrees in the incident medium.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(design.roughness({ angle: 30 }).angle, 'degrees');
   */
  get angle() {
    return this._result.angle;
  }
  /**
   * The wavelengths, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(design.roughness({ step: 100 }).wavelength.join(', '));
   */
  get wavelength() {
    return this._result.wavelength;
  }
  /**
   * The design as it stands: `R` and `T` for unpolarized light and `Rs`,
   * `Rp`, `Ts` and `Tp` for s and p, each a Curve of fractions of 1.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log('peak R', design.roughness().smooth.R.max().toFixed(5));
   */
  get smooth() {
    return this._smooth;
  }
  /**
   * The design with its rough interfaces, the same curves as `smooth`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const r = design.roughness({ sigma: 3, range: 'short' });
   * console.log('peak R', r.rough.R.max().toFixed(5), 'against', r.smooth.R.max().toFixed(5));
   */
  get rough() {
    return this._rough;
  }
  /**
   * The light lost from the specular beams, smooth R + T minus rough R + T
   * for unpolarized light, a Curve of fractions of 1. In an absorbing design
   * it holds the change in absorption too, and where a transition layer
   * replaces part of an absorbing layer it can fall below 0.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const loss = design.roughness({ sigma: 2 }).loss;
   * console.log('largest loss', (loss.max() * 1e6).toFixed(1), 'ppm');
   */
  get loss() {
    return this._loss;
  }
  /**
   * The layers set to 0 nm because their transition layer took more than
   * they had, an array of `{ side, number }`, numbered as the Design Editor
   * numbers them. Empty when every layer is thicker than 2σ.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.layers[1].thickness = 3;
   * console.log(design.roughness({ sigma: 2 }).thinned);
   */
  get thinned() {
    return this._result.thinned;
  }
  /**
   * `true` when a long-range interface with a σ above 0 is in. The
   * long-range layer is derived for one surface at normal incidence, so at
   * an angle, under a cone or in a multilayer it is an estimate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(design.roughness().longRange, design.roughness({ range: 'short' }).longRange);
   */
  get longRange() {
    return this._result.longRange;
  }
  /**
   * The materials of the sides computed whose data stop inside the range,
   * an array of `{ id, name, rangeNm, heldFlat }`: outside `rangeNm` their n
   * and k are held at the last value (`heldFlat` true) or extrapolated.
   * Empty when every material covers it.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(design.roughness({ start: 200, end: 2500, step: 10 }).outOfRange.map(m => m.id));
   */
  get outOfRange() {
    return this._result.outOfRange;
  }
  /**
   * The environment the spectra were computed in, `{ number, id, name
   * }`, when design.roughness() was given `env`; null without one, when
   * they were computed in environment 1, the design's own media and
   * substrate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const r of design.roughness({ sigma: 2, start: 400, end: 700, step: 1, env: 'all' })) console.log(r.environment.number, r.environment.name, (r.loss.at(550) * 1e6).toFixed(1), 'ppm');
   */
  get environment() {
    return this._environment;
  }
  /**
   * Writes the curves to a CSV file as the window's Copy CSV writes its
   * table with every curve switched on: λ (nm), then for T, Ts, Tp, R, Rs
   * and Rp in turn the smooth and the rough value in %, then the loss in
   * ppm, as the headings name them. A file that is there is written over.
   *
   * @param path The file to write, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @example
   * const file = require('path').join(require('os').homedir(), `roughness-${Date.now()}.csv`);
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.roughness({ sigma: 2 }).saveCsv(file);
   * console.log('Wrote', file);
   */
  saveCsv(path) {
    const { wavelength, smooth, rough, loss } = this._result;
    const calc = { lambda: wavelength, ideal: smooth, specular: rough, loss };
    const columns = scatterColumns(en_default, "ppm", EVERY_CURVE2, calc);
    const rows = scatterRows(calc, EVERY_CURVE2);
    const lines = [columns.map((column) => column.label), ...rows.map((row) => columns.map((column) => cell6(row[column.key], column.scale)))];
    fs9.writeFileSync(path, lines.map((line) => line.join(",")).join("\n"), "utf8");
  }
  // What console.log prints for the spectra.
  [inspect14.custom]() {
    const { mode, angle, wavelength, thinned } = this._result;
    return `<Roughness ${mode} at ${angle} degrees from ${wavelength[0]} to ${wavelength[wavelength.length - 1]} nm, ${wavelength.length} points, ${thinned.length} layer${thinned.length === 1 ? "" : "s"} thinned to 0 nm>`;
  }
};

// src/api/objects/stress.js
import fs10 from "node:fs";
import { inspect as inspect15 } from "node:util";

// src/components/windows/analysis/stressAnalysis/tableModel.js
var DASH = "\u2014";
function fixed2(digits) {
  return (value) => value == null ? DASH : value.toFixed(digits);
}
function filmColumns(sa, bothSides) {
  return [
    ...bothSides ? [{ key: "sideLabel", label: sa.colSide, align: "left" }] : [],
    { key: "layerNumber", label: sa.colLayer },
    { key: "materialName", label: sa.colMaterial, align: "left" },
    { key: "thicknessNm", label: sa.colThickness, fmt: fixed2(2) },
    { key: "stressMPa", label: sa.colStress, fmt: fixed2(2) },
    { key: "strainEnergy", label: sa.colStrainEnergy, fmt: fixed2(4) },
    { key: "delamination", label: sa.colDelamination, fmt: fixed2(3) },
    { key: "shearMPa", label: sa.colShear, fmt: fixed2(2) }
  ];
}
function filmRows(rows, sa) {
  return rows.map((row) => ({ ...row, sideLabel: row.side === "back" ? sa.back : sa.front }));
}

// src/api/objects/stress.js
var cell7 = (value) => value == null ? "" : typeof value === "number" ? String(value) : String(value).replace(/,/g, ";");
var windowRow = (film) => ({
  side: film.side,
  layerNumber: film.number,
  materialName: film.name,
  thicknessNm: film.thickness,
  stressMPa: film.stress,
  strainEnergy: film.strainEnergy,
  delamination: film.delamination,
  shearMPa: film.shear
});
var Stress = class {
  constructor(result, environment = null) {
    this._result = result;
    this._environment = environment;
  }
  /**
   * The coatings counted: `'front'`, `'back'` or `'total'`, both faces.
   *
   * @example
   * const design = tf.newDesign('Two-sided');
   * design.sides = 'both';
   * console.log(design.stress().mode);
   */
  get mode() {
    return this._result.mode;
  }
  /**
   * The temperatures, `{ temperature, depositionTemperature }` in °C, the
   * one not set reading 20, or null when the design sets neither and each
   * film carries its intrinsic stress alone.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.depositionTemperature = 250;
   * console.log(design.stress().run);
   */
  get run() {
    return this._result.run;
  }
  /**
   * The substrate, `{ material, thickness, diameter }`: the material by id,
   * the thickness and the diameter in mm, the diameter null when it is not
   * set.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.substrate.diameter = 25.4;
   * console.log(design.stress().substrate);
   */
  get substrate() {
    return this._result.substrate;
  }
  /**
   * The part: `force`, Σ σ·d over the films counted, N/m; `radius`, the
   * radius of curvature, m, null at no force; `deflection`, the centre
   * deflection, µm, null without a diameter; `strainEnergy`, the films'
   * total, J/m²; `cracking`, the sum over the films of U/2γ. With coatings
   * on both faces the force is F_front − F_back; a coating on one face alone
   * reads the same on the back as on the front. The radius and the
   * deflection are positive for the convex face a compressive coating
   * leaves. Each null when a constant it needs is missing; a film that
   * states no stress counts as carrying none in the force, the radius and
   * the deflection, and leaves the strain energy and the cracking parameter
   * null.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * console.log(design.stress().whole);
   */
  get whole() {
    return this._result.whole;
  }
  /**
   * One per film counted, front first, each `{ side, number, material,
   * name, thickness, stress, strainEnergy, delamination, shear }`: number
   * from 1 at the substrate, as `layers` numbers them; material by id and
   * name as the window shows it; thickness in nm; stress in MPa, tensile
   * positive; strainEnergy in J/m²; delamination, at 1 the energy to let go
   * at the interface below the film; shear, the peak shear at the coating's
   * edge, MPa. stress is null when the material states none; strainEnergy
   * is then null too, and so is the delamination of that film and of every
   * film below it, while shear counts it as carrying none. A missing
   * thermal constant does not leave stress null: with the temperatures set, it
   * leaves out the terms that need that constant, as design.stress() says.
   * The other three are null when another constant they need is missing.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^2 H');
   * for (const film of design.stress().films) console.log(film.number, film.name, film.thickness.toFixed(2), 'nm', film.stress);
   */
  get films() {
    return this._result.films;
  }
  /**
   * The materials that leave a constant out, the substrate's included, an
   * array of `{ material, name, fields }`: material by id, and fields the
   * constants it lacks by their names on the material's mechanical record.
   * Each material is listed once: one that is the substrate and a film, or
   * that two ids name, as `SiO2` and `builtin:SiO2` do, is one entry, under
   * the id the films name it by first. Empty when every material states
   * every constant.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^2 H');
   * for (const m of design.stress().missing) console.log(m.material, m.fields.join(', '));
   */
  get missing() {
    return this._result.missing;
  }
  /**
   * The environment the stress was computed in, `{ number, id, name }`,
   * when design.stress() was given `env`; null without one, when it was
   * computed in environment 1, the design's own substrate and layers.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.environments.add({ name: 'Dome edge', thicknessFactors: { TiO2: 0.95, SiO2: 0.97 } });
   * for (const s of design.stress({ env: 'all' })) console.log(s.environment.number, s.environment.name, s.films[0].thickness.toFixed(2), 'nm');
   */
  get environment() {
    return this._environment;
  }
  /**
   * Writes the films to a CSV file as the window's Copy CSV writes its
   * per-film table: the side when both faces are counted, then the layer,
   * the material, d (nm), the stress (MPa), U (J/m²), the delamination
   * factor and the edge shear (MPa), an empty cell where `films` holds
   * null. A file that is there is written over.
   *
   * @param path The file to write, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @example
   * const file = require('path').join(require('os').homedir(), `stress-${Date.now()}.csv`);
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.stress().saveCsv(file);
   * console.log('Wrote', file);
   */
  saveCsv(path) {
    const sa = en_default.stressAnalysis;
    const rows = filmRows(this._result.films.map(windowRow), sa);
    const columns = filmColumns(sa, rows.some((row) => row.side === "front") && rows.some((row) => row.side === "back"));
    const lines = [columns.map((column) => cell7(column.label)), ...rows.map((row) => columns.map((column) => cell7(row[column.key])))];
    fs10.writeFileSync(path, lines.map((line) => line.join(",")).join("\n"), "utf8");
  }
  // What console.log prints for the result.
  [inspect15.custom]() {
    const { mode, films, whole, missing } = this._result;
    return `<Stress ${mode}: ${films.length} film${films.length === 1 ? "" : "s"}, force ${whole.force} N/m, ${missing.length} material${missing.length === 1 ? "" : "s"} missing constants>`;
  }
};

// src/api/objects/specification.js
import { inspect as inspect16 } from "node:util";

// src/utils/synthesis/qualifiers/constants.js
var SIDE_KINDS = ["THICKNESS_BUDGET", "LAYER_COUNT"];

// src/api/objects/specification.js
var ADD_WORDS2 = {
  method: "add",
  call: "setSpecification: check 0",
  names: { lambda: "start", lambdaStart: "start", lambdaEnd: "end" },
  hidden: ["kind", "lambda", "lambdaStart", "lambdaEnd", "id"]
};
var YIELD_WORDS = { method: "estimateYield", call: "estimateYield", hidden: ["runs"], extra: ["progress", "stop"] };
var AT_ONE_WAVELENGTH = ["T_AT", "R_AT", "A_AT"];
var NO_WAVELENGTH = [...SIDE_KINDS, "PPEF"];
function wavelengthsOf(kind, start, end) {
  if (AT_ONE_WAVELENGTH.includes(kind)) {
    if (end !== void 0) throw new Error(`add: ${kind} is checked at one wavelength, start, and takes no end, not ${shown(end)}`);
    return { lambda: start };
  }
  if (NO_WAVELENGTH.includes(kind)) {
    if (start !== void 0 || end !== void 0) {
      throw new Error(`add: ${kind} reads no wavelength, and takes no start or end, not ${shown(start !== void 0 ? start : end)}`);
    }
    return {};
  }
  return { lambdaStart: start, lambdaEnd: end };
}
function refuseArgumentOptions2(options) {
  const given = Object.keys(options ?? {});
  const argument = given.find((name) => ["kind", "lambda", "lambdaStart", "lambdaEnd"].includes(name));
  if (argument) throw new Error(`add: unknown option '${argument}'; a check's kind and wavelengths are add()'s arguments, kind, start and end`);
  if (given.includes("id")) throw new Error("add: unknown option 'id'; each check add() adds gets an id of its own");
}
var SpecCheck = class {
  constructor(check) {
    this._check = JSON.parse(JSON.stringify(check));
  }
  /**
   * What the check checks, such as `'R_AVG'` or `'LAYER_COUNT'`;
   * specification.add() lists the kinds.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('LAYER_COUNT', { cmp: 'le', target: 15 });
   * console.log(design.specification.rows[0].kind);
   */
  get kind() {
    return this._check.kind;
  }
  /**
   * The check's label, `''` when it has none.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { label: 'Stop band' });
   * console.log(design.specification.rows[0].label);
   */
  get label() {
    return this._check.label ?? null;
  }
  /**
   * `false` for a check left out of the verdict.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { enabled: false });
   * console.log(design.specification.rows[0].enabled);
   */
  get enabled() {
    return this._check.enabled ?? null;
  }
  /**
   * The comparison: `'ge'`, `'le'`, `'eq'` or `'between'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('LAYER_COUNT', { cmp: 'le', target: 15 });
   * console.log(design.specification.rows[0].cmp);
   */
  get cmp() {
    return this._check.cmp ?? null;
  }
  /**
   * The bound of `'ge'` and `'le'`, and the value `'eq'` holds to, in the
   * check's unit: T, R and A as fractions of 1, wavelengths, widths and
   * thicknesses in nm, a layer count as a count, PPEF in dB.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9 });
   * console.log(design.specification.rows[0].target);
   */
  get target() {
    return this._check.target ?? null;
  }
  /**
   * The tolerance of `'eq'`, in the check's unit.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('CENTRAL_LAMBDA', 500, 600, { cmp: 'eq', target: 550 });
   * console.log(design.specification.rows[0].tol, 'nm');
   */
  get tol() {
    return this._check.tol ?? null;
  }
  /**
   * The lowest value of `'between'`, in the check's unit.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AT', 550, { cmp: 'between', lo: 0.95, hi: 1 });
   * console.log(design.specification.rows[0].lo);
   */
  get lo() {
    return this._check.lo ?? null;
  }
  /**
   * The highest value of `'between'`, in the check's unit.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AT', 550, { cmp: 'between', lo: 0.95, hi: 1 });
   * console.log(design.specification.rows[0].hi);
   */
  get hi() {
    return this._check.hi ?? null;
  }
  /**
   * The wavelength of a check at one wavelength, T_AT, R_AT or A_AT, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AT', 550, { cmp: 'ge', target: 0.99 });
   * console.log(design.specification.rows[0].wavelength, 'nm');
   */
  get wavelength() {
    return this._check.lambda ?? null;
  }
  /**
   * The first wavelength of the band a check over a band reads, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9 });
   * console.log(design.specification.rows[0].start, 'nm');
   */
  get start() {
    return this._check.lambdaStart ?? null;
  }
  /**
   * The last wavelength of the band, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9 });
   * console.log(design.specification.rows[0].end, 'nm');
   */
  get end() {
    return this._check.lambdaEnd ?? null;
  }
  /**
   * The angle of incidence, degrees in the incident medium.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { aoi: 45, pol: 's' });
   * console.log(design.specification.rows[0].aoi);
   */
  get aoi() {
    return this._check.aoi ?? null;
  }
  /**
   * The polarization, `'avg'`, `'s'` or `'p'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { aoi: 45, pol: 's' });
   * console.log(design.specification.rows[0].pol);
   */
  get pol() {
    return this._check.pol ?? null;
  }
  /**
   * What MIN_MAX, INTEGRAL, CENTRAL_LAMBDA, FWHM and EDGE_LAMBDA read:
   * `'T'`, `'R'` or `'A'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('MIN_MAX', 520, 580, { channel: 'R', direction: 'min', cmp: 'ge', target: 0.9 });
   * console.log(design.specification.rows[0].channel);
   */
  get channel() {
    return this._check.channel ?? null;
  }
  /**
   * For MIN_MAX, CENTRAL_LAMBDA, FWHM and EDGE_LAMBDA: `'max'`, the
   * highest value or a peak, or `'min'`, the lowest value or a dip.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('MIN_MAX', 520, 580, { channel: 'R', direction: 'min', cmp: 'ge', target: 0.9 });
   * console.log(design.specification.rows[0].direction);
   */
  get direction() {
    return this._check.direction ?? null;
  }
  /**
   * For FWHM and EDGE_LAMBDA, the level the curve crosses, 0 to 1: with
   * direction `'max'` that fraction of the band's highest value, with
   * `'min'` that fraction of the way from its lowest value up to 1.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('FWHM', 400, 800, { channel: 'R', level: 0.5, cmp: 'ge', target: 100 });
   * console.log(design.specification.rows[0].level);
   */
  get level() {
    return this._check.level ?? null;
  }
  /**
   * For EDGE_LAMBDA, `'left'` or `'right'`, the crossing below or above the
   * peak; null for the one below it, or the one above where there is none
   * below.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('EDGE_LAMBDA', 400, 800, { channel: 'R', edgeSide: 'right', cmp: 'ge', target: 600 });
   * console.log(design.specification.rows[0].edgeSide);
   */
  get edgeSide() {
    return this._check.edgeSide ?? null;
  }
  /**
   * The window's Step, or null for its default; specification.add() says
   * what it is on each kind.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { flag: 2 });
   * console.log(design.specification.rows[0].flag);
   */
  get flag() {
    return this._check.flag ?? null;
  }
  /**
   * For THICKNESS_BUDGET and LAYER_COUNT, the layers added up: `'front'`,
   * `'back'` or `'both'`.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('THICKNESS_BUDGET', { cmp: 'le', target: 2000 });
   * console.log(design.specification.rows[0].side);
   */
  get side() {
    return this._check.side ?? null;
  }
  /**
   * For INTEGRAL, the integral preset that set its channel, band, source
   * and detector, such as `'Tvis'`, or `''` for none.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.specification.add('INTEGRAL', { presetKey: 'Rvis', cmp: 'le', target: 0.01 });
   * console.log(design.specification.rows[0].presetKey);
   */
  get presetKey() {
    return this._check.presetKey ?? null;
  }
  /**
   * For INTEGRAL, the preset's name as the window shows it.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.specification.add('INTEGRAL', { presetKey: 'Rvis', cmp: 'le', target: 0.01 });
   * console.log(design.specification.rows[0].presetLabel);
   */
  get presetLabel() {
    return this._check.presetLabel ?? null;
  }
  /**
   * For INTEGRAL, the source the band is weighted by, such as
   * `{ id: 'D65' }`.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.specification.add('INTEGRAL', { presetKey: 'Rvis', cmp: 'le', target: 0.01 });
   * console.log(design.specification.rows[0].source);
   */
  get source() {
    return this._check.source ?? null;
  }
  /**
   * For INTEGRAL, the detector the band is weighted by, such as
   * `{ id: 'photopic' }`.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.specification.add('INTEGRAL', { presetKey: 'Rvis', cmp: 'le', target: 0.01 });
   * console.log(design.specification.rows[0].detector);
   */
  get detector() {
    return this._check.detector ?? null;
  }
  /**
   * For INTEGRAL, FWHM and EDGE_LAMBDA, how many points the band is sampled
   * at; null for the default.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('FWHM', 400, 800, { channel: 'R', bandPoints: 801, cmp: 'ge', target: 100 });
   * console.log(design.specification.rows[0].bandPoints);
   */
  get bandPoints() {
    return this._check.bandPoints ?? null;
  }
  /**
   * For PPEF, the id of the measured curve the error is taken against;
   * null on a check of another kind, such as the layer count below.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('LAYER_COUNT', { cmp: 'le', target: 15 });
   * const check = design.specification.rows[0];
   * console.log(check.kind, 'is taken against no curve:', check.curveId);
   */
  get curveId() {
    return this._check.curveId ?? null;
  }
  /**
   * The id of the environment the check is judged in alone; null for a
   * check of every environment that is on.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * design.specification.add('R_AT', 550, { cmp: 'ge', target: 0.95, env: 2 });
   * console.log(design.specification.rows[0].env);
   */
  get env() {
    return this._check.env ?? null;
  }
  // What console.log prints for a check.
  [inspect16.custom]() {
    return `<SpecCheck ${this.kind} ${this.cmp} ${this.cmp === "between" ? `${this.lo}..${this.hi}` : this.target}>`;
  }
};
var Specification = class {
  constructor(design) {
    this._design = design;
  }
  /**
   * Adds a check at the end of the specification, made as the
   * Specification window makes a row: a field left out takes the value a
   * row added there starts with, and a thickness budget or layer count
   * given no side adds up the side the design coats. The wavelengths
   * follow the kind: one, `start`, for a check at one wavelength, `start`
   * and `end` for a check over a band, and none for THICKNESS_BUDGET,
   * LAYER_COUNT and PPEF. An INTEGRAL check given a preset takes its band
   * from the preset, so its `start` and `end` may be left out.
   *
   * @param kind What is checked: `'T_AT'`, `'R_AT'` or `'A_AT'` at one wavelength; `'T_AVG'`, `'R_AVG'` or `'A_AVG'`, the average over a band; `'MIN_MAX'`, the lowest or highest value over a band; `'INTEGRAL'`, a weighted average such as Tvis; `'CENTRAL_LAMBDA'`, the wavelength of the band's peak or dip; `'FWHM'`, the width of the peak at `level`; `'EDGE_LAMBDA'`, where the curve crosses `level` of the peak; `'THICKNESS_BUDGET'`, the total thickness; `'LAYER_COUNT'`, the number of layers; `'PPEF'`, the peak-to-peak error against a measured curve.
   * @param [start] The wavelength of a check at one wavelength, or the first wavelength of the band, nm. Without it, 550 nm for one wavelength and 400 nm for a band.
   * @param [end] The last wavelength of the band, nm, no lower than `start`. Without it, 700 nm.
   * @param [options]
   * @param [options.cmp='ge'] The comparison: `'ge'` or `'le'` with `target`, `'eq'` within `target` plus or minus `tol`, or `'between'` from `lo` to `hi`.
   * @param [options.target=0.99] The bound, in the check's unit: T, R and A as fractions of 1, where the window shows percent; wavelengths, widths and thicknesses in nm; a layer count as a count; PPEF in dB.
   * @param [options.tol] The tolerance of `'eq'`, in the check's unit; 0 or less holds the value to the target itself. Without it, 0.01 for T, R and A, 1 nm for a centre or an edge, 2 nm for a width, 10 nm for a thickness, 0 for a layer count, 0.05 dB for PPEF.
   * @param [options.lo=0.95] The lowest value of `'between'`, in the check's unit.
   * @param [options.hi=1] The highest value of `'between'`, no lower than `lo`.
   * @param [options.aoi=0] The angle of incidence, degrees in the incident medium.
   * @param [options.pol='avg'] `'avg'`, `'s'` or `'p'`.
   * @param [options.channel='T'] What MIN_MAX, INTEGRAL, CENTRAL_LAMBDA, FWHM and EDGE_LAMBDA read: `'T'`, `'R'` or `'A'`.
   * @param [options.direction='max'] For MIN_MAX, CENTRAL_LAMBDA, FWHM and EDGE_LAMBDA: `'max'`, the highest value or a peak, or `'min'`, the lowest value or a dip.
   * @param [options.level=0.5] For FWHM and EDGE_LAMBDA, the level the curve crosses, 0 to 1: with direction `'max'` that fraction of the band's highest value, with `'min'` that fraction of the way from its lowest value up to 1. A level below 0.001 or above 0.999 is taken as 0.001 or 0.999.
   * @param [options.edgeSide] For EDGE_LAMBDA, `'right'` for the crossing above the peak; otherwise the one below it, or the one above where there is none below.
   * @param [options.flag] The window's Step, null for its default: on T_AVG, R_AVG, A_AVG and INTEGRAL 1 to 4, a grid step of exactly 1, 0.1, 0.01 or 0.001 nm, the default, also given as 0, being the design's fringe grid, no more than 2 nm apart; on FWHM and EDGE_LAMBDA, and on MIN_MAX and CENTRAL_LAMBDA of the highest T or A or the lowest R, 2 to 4, a search at 0.1, 0.01 or 0.001 nm, the default being 1 nm. Every check with a Step also takes a step in nm as a negative number, -2 for 2 nm, -0.001 or below. A check at one wavelength, MIN_MAX and CENTRAL_LAMBDA of the lowest T or A or the highest R, a thickness budget, a layer count and PPEF have no Step, and take null.
   * @param [options.side] For THICKNESS_BUDGET and LAYER_COUNT, the layers added up: `'front'`, `'back'` or `'both'`. Without it, the side the design coats.
   * @param [options.presetKey=''] For INTEGRAL, one of the integral presets Tvis, Rvis, Avis, Tsol, Rsol, Asol, TUV, RUV, TNIR and RNIR, which sets the channel, band, source, detector and `presetLabel` as picking it in the window does, or `''` for none.
   * @param [options.presetLabel=''] For INTEGRAL, the preset's name as the window shows it.
   * @param [options.source={ id: 'D65' }] For INTEGRAL without a preset, the source: `{ id }`, the id one of D65, D50, A, AM1.5G, E, blackbody (with `T` in K) or custom (with `table`, rows of [nm, value]).
   * @param [options.detector={ id: 'photopic' }] For INTEGRAL without a preset, the detector: `{ id }`, the id photopic, flat or custom (with `table`).
   * @param [options.bandPoints] For INTEGRAL, FWHM and EDGE_LAMBDA, how many points the band is sampled at in place of the default, a whole number of 2 or more; a width or edge scan takes 11 at the least.
   * @param [options.curveId] For PPEF, the id of one of the design's measured curves.
   * @param [options.label=''] The check's label.
   * @param [options.enabled=true] `false` leaves the check out of the verdict.
   * @param [options.env] On a design with more than one environment, the environment the check is judged in alone, by its number from 1 or its id; the check holds the id. Without it, the check is judged in every environment that is on.
   * @throws a kind this version does not evaluate, a field no check has, a value its field cannot take, a band whose end is below its start, or a `hi` below `lo`
   * @throws a wavelength the kind does not read, more than `start` and `end` before the options, or the check's kind, wavelengths or id among the options
   * @throws a preset the window does not offer, a field the check gives otherwise than its preset sets it, a PPEF check whose curve is not one of the design's measured curves, or a flag on a check with no Step
   * @throws an `env` on a design with one environment, or one that names no environment of the design
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AT', 550, { cmp: 'ge', target: 0.99 });
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97, aoi: 45, pol: 's' });
   * design.specification.add('LAYER_COUNT', { cmp: 'le', target: 15 });
   * console.log(design.specification.length, 'checks, the layer count on the', design.specification.rows[2].side);
   */
  add(kind, ...args) {
    const [[start, end], options] = trailingOptions("add", args, ["start", "end"]);
    refuseArgumentOptions2(options);
    const check = defined({ ...options, kind, ...wavelengthsOf(kind, start, end) });
    const design = this._design;
    const [made] = worded(ADD_WORDS2, () => setSpecification(design._data, [check])).qualifiers;
    design._data = { ...design._data, qualifiers: [...this._checks(), made] };
  }
  /**
   * Takes check `index` out; the checks after it move one up.
   *
   * @param index The check's place in the specification, from 0, as in `rows`.
   * @throws an index the specification has no check at
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * design.specification.add('LAYER_COUNT', { cmp: 'le', target: 15 });
   * design.specification.remove(0);
   * console.log(design.specification.length, 'check:', design.specification.rows[0].kind);
   */
  remove(index) {
    const checks = this._checks();
    if (!(Number.isInteger(index) && index >= 0 && index < checks.length)) {
      throw new Error(`check ${shown(index)}: the specification has ${checks.length} checks, numbered from 0`);
    }
    this._design._data = { ...this._design._data, qualifiers: checks.filter((_, i) => i !== index) };
  }
  /**
   * Takes every check out of the specification.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * design.specification.clear();
   * console.log(design.specification.length, 'checks');
   */
  clear() {
    const design = this._design;
    design._data = setSpecification(design._data, []);
  }
  /**
   * The checks, in order, each a SpecCheck.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * design.specification.add('LAYER_COUNT', { cmp: 'le', target: 15 });
   * for (const check of design.specification.rows) console.log(check.kind, check.cmp, check.target);
   */
  get rows() {
    return this._checks().map((check) => new SpecCheck(check));
  }
  /**
   * How many checks the specification has.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.specification.add('LAYER_COUNT', { cmp: 'le', target: 15 });
   * console.log(design.specification.length, 'check');
   */
  get length() {
    return this._checks().length;
  }
  /**
   * The design as it is now judged against its specification, as the
   * Specification window judges it: each check read at its own Step, and
   * averaged over the design's cone of incidence when it has one. A design
   * with more than one environment is judged in each environment that is
   * on, and a check passes when it passes in each environment it is judged
   * in.
   *
   * @returns A SpecReport.
   * @throws a design with no check
   * @throws a design that names a material that resolves to nothing
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * design.specification.add('LAYER_COUNT', { cmp: 'le', target: 9 });
   * const report = design.specification.check();
   * for (const row of report.rows) console.log(row.kind, row.value, row.unit, row.passed, 'margin', row.margin);
   * console.log('Passes:', report.passed);
   */
  check() {
    return new SpecReport(worded({ method: "check", call: "checkSpecification" }, () => checkSpecification(this._design._data)));
  }
  /**
   * The share of Monte Carlo trials with random layer errors that meet the
   * specification, as the Monte Carlo window counts its yield: each trial
   * is judged by every enabled check, at the check's own Step, on what the
   * design's `sides` and `scoreOn` say. The trials draw the errors
   * design.monteCarlo() draws with the same seed and settings, so the yield
   * is its `spec`; no spread is computed. On a design with more than one
   * environment a trial meets the specification when every enabled check
   * passes in every environment it is judged in, and `environments` gives
   * each environment's own yield. The design is not changed.
   *
   * @param runs How many trials, a whole number of 1 or more.
   * @param [options]
   * @param [options.threads] Maximum parallel trial workers. Default: up to 16 available CPU threads.
   * @param [options.thicknessRelPct=1] The thickness error, % of each layer.
   * @param [options.thicknessAbsNm=0] A thickness error in nm added to every layer's.
   * @param [options.indexRe=0] The error on n, an absolute amount: one standard deviation with `'gaussian'`, a bound with `'uniform'` and `'truncated'`.
   * @param [options.indexIm=0] The error on k, an amount as `indexRe` is on n; k does not go below 0.
   * @param [options.distribution='gaussian'] `'gaussian'`, `'uniform'` or `'truncated'` (a bound at three standard deviations).
   * @param [options.seed] The number the draws start from, a whole number from 1 to 2^32 - 1; the same seed and settings repeat the run. Without it, a fresh one, which the result reports.
   * @param [options.progress] A function called with a Progress (`trial` and `total`) as the trials go. An error it throws ends the run, which then rejects with it.
   * @param [options.stop] An AbortSignal; aborting its AbortController ends the run, which then answers with the trials it made.
   * @returns A promise of a Yield.
   * @throws a design with no enabled check, or an environment a check is judged in with no layer the trials can change on the side it is scored on
   * @throws a setting it does not take, a value outside its range, or a design that names a material that resolves to nothing
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.97 });
   * const y = await design.specification.estimateYield(100, { thicknessRelPct: 2, seed: 1 });
   * console.log('Yield', y.value, 'of', y.runs, 'trials; fails:', y.checks.map(check => check.failRate));
   */
  async estimateYield(runs, options) {
    const { progress, stop, ...settings } = optionsOf("estimateYield", options);
    if ("runs" in settings) throw new Error("estimateYield: unknown option 'runs'; the trials are estimateYield()'s first argument");
    const control = hooksFor(progress, stop, () => ["onProgress"]);
    const data = this._design._data;
    const run = () => worded(YIELD_WORDS, () => estimateYield(data, { ...defined(settings), runs }, control.hooks));
    return new Yield(await ended(control, run));
  }
  _checks() {
    return this._design._data.qualifiers || [];
  }
  // What console.log prints for a specification.
  [inspect16.custom]() {
    return `<Specification of ${this.length} checks>`;
  }
};

// src/api/objects/stackViews.js
import fs11 from "node:fs";
import { inspect as inspect17 } from "node:util";
var REGIONS = { front: "Front", substrate: "Substrate", back: "Back" };
function tableRows4(profile) {
  if (profile.mode !== "total") {
    const { substrate: substrate2 } = profile;
    return [["z (nm)", "n", "k"], ...profile.layers.map((layer) => [layer.start, layer.n, layer.k]), [profile.thickness, substrate2.n, substrate2.k]];
  }
  const coat = (side) => {
    const layers = profile.layers.filter((layer) => layer.side === side);
    const last = layers[layers.length - 1];
    return last ? [...layers.map((layer) => [REGIONS[side], layer.start, "nm", layer.n, layer.k]), [REGIONS[side], last.end, "nm", last.n, last.k]] : [];
  };
  const { substrate } = profile;
  const bulk = substrate ? [[REGIONS.substrate, 0, "mm", substrate.n, substrate.k], [REGIONS.substrate, substrate.thickness, "mm", substrate.n, substrate.k]] : [];
  return [["region", "z", "unit", "n", "k"], ...coat("front"), ...bulk, ...coat("back")];
}
var IndexProfile = class {
  constructor(profile, environment = null) {
    this._profile = profile;
    this._environment = environment;
  }
  /**
   * What it was laid out on: `'front'` or `'back'`, that side alone, or
   * `'total'`, the whole part.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.indexProfile().mode);
   */
  get mode() {
    return this._profile.mode;
  }
  /**
   * The wavelength n and k were read at, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.indexProfile().wavelength, 'nm');
   */
  get wavelength() {
    return this._profile.wavelength;
  }
  /**
   * The medium light comes from, `{ material, n, k }`: the incident
   * medium on the front, the exit medium on the back; null on the whole
   * part, whose profile starts at the front's outer layer.
   *
   * @example
   * const design = tf.newDesign('Prism coating');
   * design.stack('(HL)^2');
   * design.incidentMedium = 'BK7';
   * const { incident } = design.indexProfile();
   * console.log(incident.material, incident.n);
   */
  get incident() {
    return this._profile.incident;
  }
  /**
   * The substrate, `{ material, n, k }`; on the whole part also
   * `thickness`, mm, and null when the design gives the substrate no
   * thickness.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const { substrate } = design.indexProfile({ side: 'total' });
   * console.log(substrate.material, substrate.n, substrate.thickness, 'mm');
   */
  get substrate() {
    return this._profile.substrate;
  }
  /**
   * One object per layer with a thickness, `{ number, material, n, k,
   * thickness, start, end }`: number as design.layers and
   * design.backLayers number it, 1 next to the substrate; material by id;
   * thickness, start and end in nm, start and end the layer's depth from
   * its side's outer surface. On one side the layers run from the outer
   * surface in. On the whole part each also has `side`; the front's come
   * first, from its outer surface in, then the back's from the substrate
   * out, with start and end from the substrate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * for (const l of design.indexProfile().layers) console.log(l.number, l.material, l.n, l.k, l.start, l.end);
   */
  get layers() {
    return this._profile.layers;
  }
  /**
   * The physical thickness of the layers, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.indexProfile().thickness, 'nm');
   */
  get thickness() {
    return this._profile.thickness;
  }
  /**
   * The optical thickness of the layers, the sum of n times thickness at
   * the wavelength, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.indexProfile({ wavelength: 550 }).opticalThickness, 'nm');
   */
  get opticalThickness() {
    return this._profile.opticalThickness;
  }
  /**
   * The materials whose data do not reach the wavelength, an array of
   * `{ id, name, rangeNm, heldFlat }`: their n and k there are held at the
   * last value (`heldFlat` true) or extrapolated. Empty when every
   * material covers it.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.indexProfile({ wavelength: 5000 }).outOfRange.map(m => m.id));
   */
  get outOfRange() {
    return this._profile.outOfRange;
  }
  /**
   * The environment the profile was computed in, `{ number, id, name }`,
   * when design.indexProfile() was given `env`; null without one, when it
   * was computed in environment 1, the design's own media and substrate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * design.environments.add({ name: 'Dome edge', thicknessFactors: { TiO2: 0.95, SiO2: 0.97 } });
   * for (const profile of design.indexProfile({ env: 'all' })) console.log(profile.environment.number, profile.environment.name, profile.thickness.toFixed(1), 'nm');
   */
  get environment() {
    return this._environment;
  }
  /**
   * Writes the profile to a CSV file, the table the window exports less
   * the stretch of medium and substrate it draws at each end: a row for
   * each step of n and k with the depth it starts at,
   * `z (nm)`, from the outer surface to the substrate, which the last row
   * gives. On the whole part the columns are `region`, `z`, `unit`, `n` and
   * `k`, each part's depths counted from its start, in nm and for the
   * substrate in mm. A file that is there is written over.
   *
   * @param path The file to write, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @example
   * const file = require('path').join(require('os').homedir(), `profile-${Date.now()}.csv`);
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * design.indexProfile({ wavelength: 633 }).saveCsv(file);
   * console.log('Wrote', file);
   */
  saveCsv(path) {
    fs11.writeFileSync(path, tableRows4(this._profile).map((row) => `${row.join(",")}\r
`).join(""), "utf8");
  }
  // What console.log prints for a profile.
  [inspect17.custom]() {
    return `<IndexProfile ${this.mode} at ${this.wavelength} nm: ${this.layers.length} layers, ${this.thickness} nm>`;
  }
};
var LayerThicknesses = class {
  constructor(listed, environment = null) {
    this._listed = listed;
    this._environment = environment;
  }
  /**
   * What was listed: `'front'` or `'back'`, that side's layers, or
   * `'total'`, both sides.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.layerThicknesses().mode);
   */
  get mode() {
    return this._listed.mode;
  }
  /**
   * The wavelength λ0 the optical thicknesses were taken at, nm.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.layerThicknesses().wavelength, 'nm');
   */
  get wavelength() {
    return this._listed.wavelength;
  }
  /**
   * One object per layer, from layer 1 next to the substrate outward,
   * `{ number, material, thickness, opticalThickness, qwot, fwot }`:
   * number as design.layers and design.backLayers number it; material by
   * id; thickness, nm; opticalThickness, n times thickness, nm; qwot,
   * 4 n d / λ0, and fwot, n d / λ0, with n the material's index at the
   * wavelength. The three optical values are null for a layer with no
   * material. On both sides each row also has `side`, the front's rows
   * first.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * for (const row of design.layerThicknesses({ wavelength: 600 }).rows) console.log(row.number, row.opticalThickness, row.qwot, row.fwot);
   */
  get rows() {
    return this._listed.rows;
  }
  /**
   * The materials whose data do not reach the wavelength, an array of
   * `{ id, name, rangeNm, heldFlat }`, as for an IndexProfile.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.layerThicknesses({ wavelength: 5000 }).outOfRange.length, 'materials stop short of 5000 nm');
   */
  get outOfRange() {
    return this._listed.outOfRange;
  }
  /**
   * The environment the layers were listed in, `{ number, id, name }`,
   * when design.layerThicknesses() was given `env`; null without one,
   * when they were listed in environment 1, the design's own layers.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * design.environments.add({ name: 'Dome edge', thicknessFactors: { TiO2: 0.95, SiO2: 0.97 } });
   * for (const listed of design.layerThicknesses({ env: 'all' })) console.log(listed.environment.number, listed.environment.name, listed.rows[0].thickness.toFixed(2), 'nm');
   */
  get environment() {
    return this._environment;
  }
  // What console.log prints for the rows.
  [inspect17.custom]() {
    return `<LayerThicknesses ${this.mode} at ${this.wavelength} nm: ${this.rows.length} layers>`;
  }
};

// src/api/objects/design.js
class MonteCarloRun {
  #sampled;
  constructor(sampled) {
    this.#sampled = sampled;
  }
  get nTrials() {
    return this.#sampled.nTrials;
  }
  get seed() {
    return this.#sampled.seed;
  }
  get settings() {
    return structuredClone(this.#sampled.settings);
  }
  get spec() {
    return structuredClone(this.#sampled.spec);
  }
  get trials() {
    return structuredClone(this.#sampled.trials);
  }
  /** Evaluate the recorded trials, or pass a one-based trial number to read its curve. */
  async evaluate(view, options) {
    const { progress, stop, ...settings } = optionsOf("evaluate", options);
    const control = hooksFor(progress, stop, () => ["onProgress"]);
    const words = { method: "evaluate", call: "monteCarloView", extra: ["progress", "stop"] };
    return ended(control, () => worded(words, () => monteCarloView(this.#sampled, view, defined(settings), control.hooks)));
  }
  /** Return a new Design with the chosen trial's thicknesses and material offsets. */
  trialDesign(number, name) {
    const words = { method: "trialDesign", call: "monteCarloTrialDesign" };
    return new Design(worded(words, () => monteCarloTrialDesign(this.#sampled, number, name)));
  }
}
var STEPS = { nm: "absolute", percent: "relative" };
var SETUP_NAMES = {
  referenceWavelength: "reference",
  substrate: "substrate.material",
  substrateThicknessMm: "substrate.thickness",
  stressTemperatureC: "stressTemperature",
  depositionTemperatureC: "depositionTemperature",
  substrateDiameterMm: "substrate.diameter",
  temperatureC: "temperature"
};
var COMPARE_OPTIONS = ["curve", "angle", "pol", "quantity", "scale", "xUnit", "grid", "step", "thinEvery", "db", "levelFree"];
var FIT_OPTIONS = ["grid", "step", "thinEvery", "db", "weight", "output", "constraints"];
var SETTING_NAMES = { ...SETUP_NAMES, surfaceMode: "sides", mfEvalMode: "scoreOn" };
function environmentNamed(design, env) {
  if (env === void 0) return null;
  const { number, id, name } = environments(design).find((e) => e.number === env || e.id === env);
  return { number, id, name };
}
function madeIn(design, env, answer, make) {
  if (env !== "all") return make(answer, environmentNamed(design, env));
  return answer.environments.map(({ number, id, name, ...found }) => make(found, { number, id, name }));
}
var STACK_OPTIONS = { at: "referenceWavelength", side: "side", fromSubstrate: "startFromSubstrate" };
var STACK_NAMES = Object.fromEntries(Object.entries(STACK_OPTIONS).map(([name, apiName]) => [apiName, name]));
var CLEAN_NAMES = { mergeAdjacent: "merge", cleanBack: "back" };
var Substrate = class {
  constructor(design) {
    this._design = design;
  }
  /**
   * The substrate's material, by id.
   *
   * @throws a material id that resolves to nothing
   * @example
   * const design = tf.newDesign('Bare SiO2');
   * design.substrate.material = 'SiO2';
   * console.log(design.substrate.material);
   */
  get material() {
    return this._design._data.substrate.material;
  }
  set material(material) {
    this._design._setup({ substrate: material });
  }
  /**
   * The substrate's thickness, mm.
   *
   * @throws a thickness of 0 or less
   * @example
   * const design = tf.newDesign('Bare BK7');
   * design.substrate.thickness = 3;
   * console.log(design.substrate.thickness, 'mm');
   */
  get thickness() {
    return this._design._data.substrate.thickness;
  }
  set thickness(thickness) {
    this._design._setup({ substrateThicknessMm: thickness });
  }
  /**
   * The substrate's diameter, mm, which only the Stress window's centre
   * deflection needs, or null when it is not set. Setting it to null unsets
   * it.
   *
   * @throws a diameter of 0 or less
   * @example
   * const design = tf.newDesign('Bare BK7');
   * design.substrate.diameter = 25.4;
   * console.log(design.substrate.diameter, 'mm');
   */
  get diameter() {
    return this._design._data.substrate.diameterMm ?? null;
  }
  set diameter(diameter) {
    this._design._setup({ substrateDiameterMm: diameter });
  }
  // What console.log prints for a substrate.
  [inspect18.custom]() {
    return `<Substrate ${this.material} ${this.thickness} mm>`;
  }
};
var Design = class _Design {
  constructor(data) {
    this._data = data;
  }
  /**
   * The design's name. In the Script Console, a new name of `tf.design` is
   * not applied to the open design, whose name is its file's.
   *
   * @throws a name that is not text, or is empty
   * @example
   * const design = tf.newDesign('Bare BK7');
   * design.name = 'BK7 window';
   * console.log(design.name);
   */
  get name() {
    return this._data.name;
  }
  set name(name) {
    this._setup({ name });
  }
  /**
   * The reference wavelength, nm, at which stack formulas count quarter
   * waves. Setting it rescales every layer to keep its count of quarter
   * waves, as the Design Editor's reference wavelength field does.
   *
   * @throws a wavelength of 0 or less
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.reference = 600;
   * console.log(design.reference, 'nm, layer 1', design.layers[1].thickness, 'nm');
   */
  get reference() {
    return this._data.referenceWavelength;
  }
  set reference(wavelength) {
    this._setup({ referenceWavelength: wavelength });
  }
  /**
   * Which sides carry layers: `'front'`, `'back'`, `'both'`, or
   * `'symmetric'`, whose back mirrors its front. Making a design symmetric
   * gives it the mirror of its front as its back.
   *
   * With `scoreOn`, it decides what a spectrum, the merit and every run
   * compute on: the front alone, the back alone, or the whole part, which
   * each result gives as its `mode`.
   *
   * @throws any other value
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.sides = 'both';
   * console.log(design.sides, design.spectrum(400, 700).mode);
   */
  get sides() {
    return nameOf(SIDES, this._data.surfaceMode || "front_only");
  }
  set sides(sides) {
    this._setup({ surfaceMode: named(SIDES, "sides", sides) });
  }
  /**
   * How a design coated on one side is scored: `'side'`, its coated side
   * alone, or `'whole part'`, the substrate's other surface included. A
   * design coated on both sides is scored as the whole part. It is the
   * Design Editor's Ignore other side: `'side'` with it ticked.
   *
   * @throws any other value
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.scoreOn = 'whole part';
   * console.log(design.scoreOn, design.spectrum(400, 700).mode);
   */
  get scoreOn() {
    return nameOf(SCORE_ON, this._data.mfEvalMode || "side");
  }
  set scoreOn(scoreOn) {
    this._setup({ mfEvalMode: named(SCORE_ON, "scoreOn", scoreOn) });
  }
  /**
   * The medium the light comes from, by material id.
   *
   * @throws a material id that resolves to nothing
   * @example
   * const design = tf.newDesign('Prism coating');
   * design.stack('(HL)^2');
   * design.incidentMedium = 'BK7';
   * console.log(design.incidentMedium);
   */
  get incidentMedium() {
    return this._data.incidentMedium;
  }
  set incidentMedium(material) {
    this._setup({ incidentMedium: material });
  }
  /**
   * The medium behind the substrate, by material id.
   *
   * @throws a material id that resolves to nothing
   * @example
   * const design = tf.newDesign('Cemented');
   * design.exitMedium = 'BK7';
   * console.log(design.exitMedium);
   */
  get exitMedium() {
    return this._data.exitMedium;
  }
  set exitMedium(material) {
    this._setup({ exitMedium: material });
  }
  /**
   * The temperature the Stress window evaluates the part at, °C, or null
   * when it is not set. While only the deposition temperature is set it
   * reads 20 °C; with neither set, each film carries its intrinsic stress
   * alone. Setting it to null unsets it.
   *
   * @throws a temperature of -273.15 °C or less
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stressTemperature = 60;
   * console.log(design.stressTemperature, '°C');
   */
  get stressTemperature() {
    return this._data.stress?.temperatureC ?? null;
  }
  set stressTemperature(temperature) {
    this._setup({ stressTemperatureC: temperature });
  }
  /**
   * The temperature the films were deposited at, °C, or null when it is
   * not set. While only the other temperature is set it reads 20 °C.
   * Setting it to null unsets it.
   *
   * @throws a temperature of -273.15 °C or less
   * @example
   * const design = tf.newDesign('Mirror');
   * design.depositionTemperature = 250;
   * console.log(design.depositionTemperature, '°C');
   */
  get depositionTemperature() {
    return this._data.stress?.depositionTemperatureC ?? null;
  }
  set depositionTemperature(temperature) {
    this._setup({ depositionTemperatureC: temperature });
  }
  /**
   * The temperature, °C, the design's layer thicknesses and its materials'
   * n and k are given at: environment 1's, which another environment's
   * temperature is a change from. It reads 20 when not set; setting it to
   * null unsets it.
   *
   * @throws a temperature of -273.15 °C or less
   * @example
   * const design = tf.newDesign('Bandpass');
   * design.temperature = 25;
   * console.log(design.temperature, '°C');
   */
  get temperature() {
    return this._data.temperatureC ?? 20;
  }
  set temperature(temperature) {
    this._setup({ temperatureC: temperature });
  }
  /**
   * The cone of incidence the merit and the spectra average over, as the
   * Design Editor's Cone angle sets it: `{ enabled, halfAngleDeg,
   * distribution, gridPoints, userTable }` with the parts set, or null for
   * none. Reading it gives a copy; setting it sets the parts given, as
   * setDesignSetup's `cone` does, and null removes the cone.
   *
   * @throws a part it does not have, or a value the part cannot take
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.cone = { enabled: true, halfAngleDeg: 10 };
   * console.log(design.cone.halfAngleDeg, '° half-angle');
   */
  get cone() {
    return this._data.cone ? { ...this._data.cone } : null;
  }
  set cone(cone) {
    this._setup({ cone });
  }
  /**
   * The substrate: its material, thickness and diameter, a Substrate.
   *
   * @example
   * const design = tf.newDesign('Bare BK7');
   * design.substrate.thickness = 3;
   * console.log(design.substrate);
   */
  get substrate() {
    return new Substrate(this);
  }
  /**
   * The front's layers, a Layers numbered from 1 next to the substrate.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.layers[1].thickness = 12.5;
   * console.log(design.layers);
   */
  get layers() {
    return new Layers(this, "front");
  }
  /**
   * The back's layers, a Layers numbered from 1 next to the substrate. On a
   * symmetric design they mirror the front and cannot be changed here.
   *
   * @example
   * const design = tf.newDesign('Two-sided AR');
   * design.sides = 'both';
   * design.backLayers.append('MgF2', 100);
   * console.log(design.backLayers);
   */
  get backLayers() {
    return new Layers(this, "back");
  }
  /**
   * The design's environments, an Environments numbered from 1: the design
   * itself, then each other condition the same coating is used in, such as
   * another substrate or the coating under water.
   *
   * @example
   * const design = tf.newDesign('Window AR');
   * design.stack('(HL)^2');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * console.log(design.environments);
   */
  get environments() {
    return new Environments(this);
  }
  /**
   * The merit function, a Merit: its rows and the merit they add up to.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 420, 680, { target: 0 });
   * console.log(design.merit.value);
   */
  get merit() {
    return new Merit(this);
  }
  /**
   * The specification, a Specification: the pass or fail checks of the
   * Specification window, the verdict on them and the yield against them.
   *
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^5 H');
   * design.specification.add('R_AVG', 520, 580, { cmp: 'ge', target: 0.9 });
   * console.log(design.specification.check().passed);
   */
  get specification() {
    return new Specification(this);
  }
  /**
   * Replaces the layers of one side with those a stack formula builds, as
   * the Stack Formula dialog's Replace builds them. Each letter is a quarter
   * wave at the reference wavelength, so `'(HL)^5 H'` is eleven quarter-wave
   * layers. Filling a side a design coated on one side does not score makes
   * it coated on both, as the dialog does.
   *
   * @param formula The layers alone, such as `'(HL)^5 H'`; the media stay the design's.
   * @param [options]
   * @param [options.at] The wavelength, nm, the quarter waves are counted at, which the design then keeps as its reference. Without it, the design's reference wavelength.
   * @param [options.side='front'] `'front'` or `'back'`; a symmetric design takes the front.
   * @param [options.fromSubstrate=true] `true` makes the formula's first letter the layer on the substrate, `false` the layer next to the incident medium.
   * @param [options.H] The material of the letter H, by id, such as `'Ta2O5'`; any other letter of the formula likewise. A letter left out is H TiO2, L SiO2 or M Al2O3.
   * @throws a formula that does not read, saying where the reading stopped; a formula that names media; a letter the formula does not use; an option stack does not take; the back of a symmetric design; or a material id that resolves to nothing
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H', { H: 'Ta2O5', L: 'SiO2', at: 600 });
   * console.log(design.layers.length, 'layers at', design.reference, 'nm');
   */
  stack(formula, options) {
    const given = optionsOf("stack", options);
    const unknown = Object.keys(given).find((name) => name.length > 1 && !Object.hasOwn(STACK_OPTIONS, name));
    if (unknown) throw new Error(`stack: unknown option '${unknown}'; the options are at, side, fromSubstrate, and a letter for each symbol`);
    const symbols = Object.fromEntries(Object.entries(given).filter(([name]) => name.length === 1));
    const settings = Object.fromEntries(Object.entries(STACK_OPTIONS).map(([name, apiName]) => [apiName, given[name]]));
    this._data = worded(
      { method: "stack", call: "stackFromFormula", names: STACK_NAMES },
      () => stackFromFormula(this._data, { ...settings, formula, symbols })
    );
  }
  /**
   * Cleans the stack as the Design Cleaner window does: adjacent layers of
   * one material merged into one, and layers thinner than `minThickness`
   * taken out, in passes, since taking a layer out can leave two layers of
   * one material touching. A layer taken out hands its optical thickness at
   * the design's reference wavelength to the unlocked neighbour with the
   * closer index, so the total optical thickness is kept; only layers with n
   * above k there take part, and a metal layer is taken out alone. Locked
   * layers are never merged, taken out or given thickness. `side` cleans one side and
   * leaves the other exactly as it was, and a symmetric design's back
   * follows its front. The design then holds the cleaned layers.
   *
   * The merit usually worsens a little, since the stack changed. To do what
   * the window's Re-optimize does, add an MNT row at `minThickness` and
   * refine with sqp: `design.merit.add('MNT', { target: 5 })`, then
   * `await design.refine({ method: 'sqp', maxIter: 80 })`. The layers end
   * on the thicknesses the window's pass gives. The window's pass keeps each
   * layer at `minThickness` or above, and sqp keeps each layer inside the
   * MNT row; without that row refine keeps layers at 1 nm or above.
   *
   * @param [options]
   * @param [options.minThickness=5] The thinnest layer kept, nm: a layer below it is taken out. 0 takes none out.
   * @param [options.merge=true] `true` merges adjacent layers of one material.
   * @param [options.side='both'] The side cleaned, `'front'`, `'back'` or `'both'`; the other side is left as it was. `'both'` also cleans the back of a design scored on its front alone, whose back the layer edits refuse to change, and cleans whichever side has layers on a design coated on one side. A symmetric design takes `'front'` or `'both'`.
   * @param [options.back] The older switch for the side, left out when side is given: `true` cleans both sides; `false` cleans the front alone, also on a design coated on the back alone, where it does nothing.
   * @returns A CleanReport.
   * @throws an option clean does not take, a minThickness that is not a number of 0 or more, a merge or back other than `true` or `false`, a side other than `'front'`, `'back'` or `'both'`, both side and back, a side with no layers, the back of a symmetric design, or a design with no layers
   * @example
   * const design = tf.newDesign('Two-sided AR');
   * design.stack('(HL)^2 0.03H L');
   * design.sides = 'both';
   * design.stack('L 0.02H 2L', { side: 'back' });
   * const report = design.clean({ side: 'back' });
   * for (const op of report.operations) console.log(op.kind, op.side, 'layer', op.number, op.material, op.thickness);
   * console.log(design.layers.length, 'front layers,', design.backLayers.length, 'back layers now');
   */
  clean(options) {
    const { minThickness, merge, side, back } = checkOptions("clean", options, ["minThickness", "merge", "side", "back"]);
    const cleaned = worded(
      { method: "clean", call: "cleanDesign", names: CLEAN_NAMES },
      () => cleanDesign(this._data, defined({ minThickness, mergeAdjacent: merge, side, cleanBack: back }))
    );
    this._data = cleaned.design;
    return new CleanReport(cleaned);
  }
  /**
   * Makes every unlocked layer of one side thicker or thinner by one
   * factor. Locked layers stay as they are, and a symmetric design's back
   * follows its front.
   *
   * @param factor What each thickness is multiplied by, above 0: 1.02 makes every unlocked layer 2% thicker.
   * @param [options]
   * @param [options.side] `'front'` or `'back'`. Without it, the front, or the back of a design coated on the back alone.
   * @throws a factor that is not a number above 0, an option scaleThicknesses does not take, a side other than `'front'` or `'back'`, or a side the design does not let you edit, such as the back of a symmetric design
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.scaleThicknesses(1.05);
   * console.log(design.layers[1].thickness, 'nm');
   */
  scaleThicknesses(factor, options) {
    const { side } = checkOptions("scaleThicknesses", options, ["side"]);
    this._data = worded(
      { method: "scaleThicknesses", call: "scaleThicknesses" },
      () => scaleThicknesses(this._data, defined({ factor, side }))
    );
  }
  /**
   * Rounds the unlocked layers of one side as the Design Editor's Round /
   * quantize dialog does: to a number of decimal places of a nm, to the
   * nearest whole number of controller steps, or to the nearest whole
   * number of a QWOT increment at the reference wavelength. Locked layers
   * stay as they are, and a symmetric design's back follows its front. A
   * layer thinner than half a step rounds to 0 nm, as in the dialog; in
   * `'qwot'` mode a layer whose material has no quarter wave stays as it is.
   *
   * @param [options]
   * @param [options.mode='step'] `'decimals'`, `'step'` (a controller step in nm) or `'qwot'` (a QWOT increment).
   * @param [options.value] The number of decimal places, from 0 to 8, the step in nm, or the QWOT increment, as the mode takes. Without it, what the dialog opens with: 2 places, 0.1 nm or 1 QWOT.
   * @param [options.side] `'front'` or `'back'`. Without it, the front, or the back of a design coated on the back alone.
   * @throws an option quantize does not take, a mode other than `'decimals'`, `'step'` or `'qwot'`, a value the mode does not take, a side other than `'front'` or `'back'`, or a side the design does not let you edit
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.quantize({ mode: 'step', value: 0.5 });
   * console.log(design.layers);
   */
  quantize(options) {
    const given = checkOptions("quantize", options, ["mode", "value", "side"]);
    this._data = worded({ method: "quantize", call: "quantize" }, () => quantize(this._data, given));
  }
  /**
   * Gives the unlocked layers of one side random thickness errors, as the
   * Design Editor's Perturb dialog does: each thickness is multiplied by
   * 1 + k · percent / 100, with k drawn for each layer uniformly from -1 to
   * 1. Locked layers stay as they are, and a symmetric design's back follows
   * its front. The same seed, design and percent give the same errors.
   *
   * @param [percent=2] The largest error, ± % of each thickness, above 0 and up to 100.
   * @param [options]
   * @param [options.side] `'front'` or `'back'`. Without it, the front, or the back of a design coated on the back alone.
   * @param [options.seed] The number the draws start from, a whole number from 1 to 2^32 - 1. Without it, or with null, a fresh one.
   * @returns The seed the draws started from.
   * @throws a percent that is not above 0 and up to 100, an option perturb does not take, a seed that is not a whole number from 1 to 2^32 - 1, a side other than `'front'` or `'back'`, or a side the design does not let you edit
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const seed = design.perturb(3, { seed: 7 });
   * console.log('seed', seed, design.layers);
   */
  perturb(...args) {
    const [[percent], options] = trailingOptions("perturb", args, ["percent"]);
    const { side, seed } = checkOptions("perturb", options, ["side", "seed"]);
    const kicked = worded(
      { method: "perturb", call: "perturb" },
      () => perturb(this._data, defined({ percent, side, seed }))
    );
    this._data = kicked.design;
    return kicked.seed;
  }
  /**
   * Copies the front's layers onto the back, as the Design Editor's Copy to
   * back does: the back gets the same stack outward from the substrate, and
   * its own layers are replaced. `sides` stays as it was, so set it to
   * `'both'` to coat both.
   *
   * @throws a front the design does not let you edit, on a design coated on the back alone and scored on that side
   * @example
   * const design = tf.newDesign('Two-sided AR');
   * design.stack('H L');
   * design.sides = 'both';
   * design.copyFrontToBack();
   * console.log(design.backLayers);
   */
  copyFrontToBack() {
    this._data = worded({ method: "copyFrontToBack", call: "copySide" }, () => copySide(this._data, { from: "front" }));
  }
  /**
   * Copies the back's layers onto the front, as the Design Editor's Copy to
   * front does: the front gets the same stack outward from the substrate,
   * and its own layers are replaced. `sides` stays as it was.
   *
   * @throws a back the design does not let you edit: the back of a symmetric design, or of a design coated on the front alone and scored on that side
   * @example
   * const design = tf.newDesign('Two-sided AR');
   * design.sides = 'both';
   * design.backLayers.append('MgF2', 100);
   * design.copyBackToFront();
   * console.log(design.layers);
   */
  copyBackToFront() {
    this._data = worded({ method: "copyBackToFront", call: "copySide" }, () => copySide(this._data, { from: "back" }));
  }
  /**
   * What differs between this design and `other`: their setup, their
   * layers, compared side by side by number from the substrate, so a layer
   * added near the substrate shows every layer outside it as changed, and
   * their environments, by number. Values are compared exactly. The name,
   * merit rows, specification checks, the cone of incidence and the
   * materials a design carries are not compared.
   *
   * @param other The Design compared with this one.
   * @returns An object: `same`, true when nothing compared differs; `setup`, each setting that differs as `{ setting, before, after }`, setting by this object's name (`'incidentMedium'`, `'exitMedium'`, `'substrate.material'`, `'substrate.thickness'`, `'reference'`, `'sides'`, `'scoreOn'`, `'stressTemperature'`, `'depositionTemperature'`, `'substrate.diameter'` or `'temperature'`), before its value here and after in `other`; `layers`, each layer that differs, the front's first, as `{ side, number, before, after, change }`, before and after `{ material, thickness, locked }` or null where that design has no layer of the number, change after's thickness less before's in nm, or null; `environments`, the numbers of the environments that differ, each compared by what it sets itself, its name and its switch, which `design.environments` shows.
   * @throws an other that is not a Design
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const kicked = design.copy();
   * kicked.perturb(2, { seed: 3 });
   * for (const l of design.differences(kicked).layers) console.log(l.side, l.number, l.change);
   */
  differences(other) {
    if (!(other instanceof _Design)) throw new Error("differences: other is a Design, as tf.newDesign() or copy() give one");
    const found = designDifferences(this._data, other._data);
    const word = (setting, value) => setting === "surfaceMode" ? nameOf(SIDES, value) : setting === "mfEvalMode" ? nameOf(SCORE_ON, value) : value;
    const setup = found.setup.map(({ setting, before, after }) => ({
      setting: SETTING_NAMES[setting] ?? setting,
      before: word(setting, before),
      after: word(setting, after)
    }));
    return { same: found.same, setup, layers: found.layers, environments: found.environments };
  }
  /**
   * The periods of a non-polarizing edge filter, as the Edge Filter window
   * searches them: the five-layer period (aA bB cA bB aA), or (aB bA cB bA
   * aB), whose s and p zone edges meet at the edge wavelength at the angle
   * of incidence, a, b and c quarter waves at the edge wavelength, best
   * first: the widest rejection band, then the widest pass region. At 0° the
   * search gives the quarter-wave period both ways round, with c null. A and
   * B are taken as lossless, at their real indices at the edge wavelength.
   * Without options, the window's opening settings on this design.
   *
   * @param [options]
   * @param [options.pass='short'] `'short'`, a shortwave pass, or `'long'`, a longwave pass.
   * @param [options.edge] The edge wavelength, nm. Without it, the design's reference wavelength.
   * @param [options.angle=0] The angle of incidence, degrees in the incident medium, 0 up to but not including 90.
   * @param [options.a] Material A, by id. Without it, the lowest index of the front layers, or SiO2 when the front has fewer than two materials.
   * @param [options.b] Material B, by id. Without it, the highest index of the front layers, or TiO2.
   * @param [options.incident] The medium the light arrives from, by id. Without it, the design's incident medium.
   * @param [options.lower=0.1] The first a searched, quarter waves, from 0.
   * @param [options.upper=1] The last a searched, quarter waves, above lower and up to 2.
   * @param [options.step=0.05] The step of a, 0.0001 or more; at an angle above 0 the finest step over the widest range takes minutes.
   * @param [options.periods=10] The number of periods each solution's formula repeats.
   * @returns An object: `pass`, `edge` (nm), `angle`; `materials` and `indices`, each `{ a, b, incident }`, the ids searched and their real indices at the edge; `absorbing`, the ids of A and B with k above 0 there; `periods`; and `solutions`, best first, each `{ outer, a, b, c, sigma, zoneS, zoneP, passWidth, formula }`: outer `'A'` or `'B'`, the material of the outer and centre layers; a, b and c in quarter waves; sigma, N11 at the edge, +1 or -1; zoneS and zoneP the widths of the s and p zones and passWidth that of the pass region, nm, Infinity where it does not end; formula, the filter as Stack Formula writes it, H the higher index of A and B.
   * @throws an option it does not take or a value an option cannot take, a material id that resolves to nothing, a material with no index at the edge wavelength, A and B of one index there, or a material past its critical angle
   * @example
   * const design = tf.newDesign('Edge');
   * const found = design.edgeFilter({ edge: 1000, angle: 45, a: 'SiO2', b: 'TiO2' });
   * console.log(found.solutions.length, 'periods; best', found.solutions[0].formula);
   */
  edgeFilter(options) {
    return worded({ method: "edgeFilter", call: "edgeFilter" }, () => edgeFilter(this._data, optionsOf("edgeFilter", options)));
  }
  /**
   * Puts an edge filter in, as the Edge Filter window's Replace or Append
   * puts the period it lists in: the search is edgeFilter()'s with the same
   * options, and the solution chosen is built through Stack Formula with
   * each pair of touching outer layers joined into one. Replace puts the
   * filter in place of the side's layers, makes the edge wavelength the
   * reference wavelength, and makes the medium searched the incident medium
   * of a front filter or the exit medium of a back one; Append adds the
   * layers outside the side's own. Filling the side a one-sided design does
   * not coat makes it coated on both when its other side has layers, and on
   * the filled side alone when it has none, as the window does.
   *
   * @param [options] edgeFilter()'s options, and these.
   * @param [options.solution=0] Which solution, its place in edgeFilter()'s list, from 0, the best.
   * @param [options.side] `'front'` or `'back'`. Without it, the front, or the back of a design coated on the back alone. A symmetric design takes the front.
   * @param [options.mode='replace'] `'replace'` or `'append'`.
   * @throws what edgeFilter() throws, a solution that is not in the list, a side other than `'front'` or `'back'`, the back of a symmetric design, or a mode other than `'replace'` or `'append'`
   * @example
   * const design = tf.newDesign('Short-wave pass');
   * design.applyEdgeFilter({ edge: 700, a: 'SiO2', b: 'TiO2', periods: 8 });
   * console.log(design.layers.length, 'layers; reference', design.reference, 'nm');
   */
  applyEdgeFilter(options) {
    this._data = worded({ method: "applyEdgeFilter", call: "applyEdgeFilter" }, () => applyEdgeFilter(this._data, optionsOf("applyEdgeFilter", options)));
  }
  /**
   * Where a thin layer of each material would lower the merit, as the
   * Needle Manual window's Compute P-function finds it: the slope of the
   * optical merit against the thickness of a needle of each pool material
   * put in at each interface of one side's layers and at points inside each
   * layer. A negative gradient is a place where a needle lowers the merit.
   * The scan scores the enabled merit rows less the MNT, MXT and PPEF rows,
   * as the window does, and on a design with more than one environment
   * every environment that is on: the slope is then that of the optical
   * merit over them all.
   *
   * @param options
   * @param options.pool The materials a needle may be, by id: one or more, none twice.
   * @param [options.side] `'front'` or `'back'`. Without it, the front, or the back of a design coated on the back alone. A side the window does not scan is refused: the back of a symmetric design, or the uncoated side of a one-sided design.
   * @param [options.step=0.5] The probe needle's thickness, nm, 0.05 or more, over which a slope with no exact formula is differenced: the window's Probe δ.
   * @param [options.intraSamples=16] Points inside each layer, a whole number from 2 to 60: the window's Profile pts / layer.
   * @returns An object: `mode`, the side scanned; `mf0`, the optical merit of the design as the scan scores it, null when there is no candidate; and `candidates`, in the scan's order, none when the window would call the design needle-optimal, each `{ material, kind, layer, position, fraction, depth, gradient }`: kind `'gap'` or `'inside'`; layer, for `'inside'`, the number of the layer split, 1 next to the substrate, else null; position, for `'gap'`, how many layers lie between the gap and the substrate, else null; fraction, for `'inside'`, where the layer is split, from the side light reaches first (the incident medium on the front, the substrate on the back), else null; depth in nm from that same side; gradient, the slope of the optical merit per nm. The needle becomes layer `position + 1` or `layer + 1`.
   * @throws an option it does not take or a value an option cannot take, a side the window does not scan, a design with no merit row the scan scores, or a pool material id that resolves to nothing
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('H L');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * const profile = design.needleProfile({ pool: ['TiO2', 'SiO2', 'MgF2'] });
   * const best = profile.candidates.reduce((a, b) => (b.gradient < a.gradient ? b : a));
   * console.log(profile.candidates.length, 'candidates; steepest', best.material, best.kind, best.gradient);
   */
  needleProfile(options) {
    return worded({ method: "needleProfile", call: "needleProfile" }, () => needleProfile(this._data, optionsOf("needleProfile", options)));
  }
  /**
   * Puts one needle in, as the Needle Manual window's Apply puts in the
   * candidate picked from its profile: a layer of the candidate's material
   * at its gap, or splitting its layer in two at its fraction. A symmetric
   * design's back follows its front. Without `thickness` the needle starts
   * where the window starts it: at the thickness between 1 and 60 nm where
   * golden-section search finds the optical merit lowest, or at 1 nm when
   * no thickness there beats it.
   *
   * To do what Apply does with Refine after insert, add an MNT row at 1 nm,
   * the window's minimum thickness, and refine with sqp:
   * `design.merit.add('MNT', { target: 1 })`, then
   * `await design.refine({ method: 'sqp', maxIter: 80 })`. The layers end
   * on the thicknesses the window's refine gives.
   *
   * @param candidate A candidate from needleProfile() on this design and side.
   * @param [options]
   * @param [options.thickness] The needle's thickness, nm, from 1 to 200 at a gap and from 1 to the split layer's thickness less 1 inside one (at least 2): the window's slider range. Without it, the window's starting thickness.
   * @param [options.side] needleProfile()'s side.
   * @throws an option it does not take, a side needleProfile() refuses, a thickness outside the window's range there, a candidate this design and side do not have, or, without a thickness, a design with no merit row the scan scores
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('H L');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * const { candidates } = design.needleProfile({ pool: ['TiO2', 'SiO2', 'MgF2'] });
   * design.insertNeedle(candidates.reduce((a, b) => (b.gradient < a.gradient ? b : a)));
   * console.log(design.layers.length, 'layers; optical merit', design.merit.opticalValue);
   */
  insertNeedle(candidate, options) {
    this._data = worded({ method: "insertNeedle", call: "insertNeedle" }, () => insertNeedle(this._data, candidate, optionsOf("insertNeedle", options)));
  }
  /**
   * R, T and A over a range of wavelengths, for unpolarized light and for s
   * and p, as the Optical Evaluation window computes them. What it is
   * computed on follows the design's `sides` and `scoreOn`, and the
   * spectrum's `mode` says which it was. A design under a cone of incidence
   * is averaged over its cone. A design with more than one environment is
   * computed in environment 1, its own media and substrate, unless `env`
   * names another; the spectrum's curves then find their edges, widths and
   * peaks in that environment.
   *
   * @param start The first wavelength, nm.
   * @param end The last wavelength, nm, above `start`.
   * @param [options]
   * @param [options.step=1] The wavelength step, nm.
   * @param [options.angles=[0]] The angles of incidence, degrees in the incident medium, each from 0 up to but not including 90.
   * @param [options.env] The environment computed, by its number from 1 or its id, whether it is on or off; or `'all'` for one spectrum per environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns A Spectrum; with `env: 'all'`, an array of them, one per environment, each with its `environment`.
   * @throws a range that is not one, an angle outside 0 to 90, a design that names a material that resolves to nothing, an environment the design does not have, or more than a million points (wavelengths times angles): take a larger step or fewer angles
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const s = design.spectrum(400, 800, { step: 1, angles: [0, 45] });
   * console.log(s.mode, Math.max(...s.R), Math.min(...s.angle(45).Tp));
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const one of design.spectrum(400, 800, { env: 'all' })) console.log(one.environment.number, one.environment.name, Math.max(...one.R));
   */
  spectrum(start, end, options) {
    const { step = 1, angles = [0], env } = checkOptions("spectrum", options, ["step", "angles", "env"]);
    const answer = worded({ method: "spectrum", call: "spectrum" }, () => spectrum(this._data, { from: start, to: end, step, angles, env }));
    const asked = [...angles];
    const computed = JSON.parse(JSON.stringify(this._data));
    const spectrumOf = (found, environment) => new Spectrum(found.evalMode, found.lambda, asked, asked.map((angle) => found.angles[angle]), found.outOfRange)._named(this.name)._in(environment)._computedOn(computed);
    if (env !== "all") return spectrumOf(answer, environmentNamed(this._data, env));
    return answer.environments.map(({ number, id, name, ...found }) => spectrumOf(found, { number, id, name }));
  }
  /**
   * Where the design's spectrum crosses a level beside the peak of a band
   * at each of several angles of incidence, and how far that edge has moved
   * from where it is at the first angle, each found as an EDGE_LAMBDA check
   * of the Specification window finds it, as a spectrum curve's edge()
   * finds it. What it is computed on follows the design's `sides` and
   * `scoreOn`, as a spectrum does, and a design under a cone of incidence
   * is averaged over its cone. A design with more than one environment is
   * computed in environment 1 unless `env` names another.
   *
   * @param start The first wavelength of the band, nm.
   * @param end The last wavelength of the band, nm, above `start`.
   * @param angles The angles of incidence, degrees in the incident medium, each from 0 up to but not including 90.
   * @param [options]
   * @param [options.quantity='T'] `'R'`, `'T'` or `'A'` for unpolarized light, or `'Rs'`, `'Rp'`, `'Ts'`, `'Tp'`, `'As'` or `'Ap'`.
   * @param [options.level=0.5] The level crossed, a fraction from 0 to 1; below 0.001 or above 0.999 it is taken as 0.001 or 0.999.
   * @param [options.edgeSide] `'right'` for the crossing above the peak; otherwise the one below it, or the one above where there is none below.
   * @param [options.direction='max'] `'max'`, the level a fraction of the band's highest value, or `'min'`, a fraction of the way from its lowest value up to 1.
   * @param [options.step=1] The step the peak is searched at, nm: 1, 0.1, 0.01 or 0.001. The crossing is bracketed on a scan of the band no coarser than it, of 301 samples at the least.
   * @param [options.env] The environment computed, by its number from 1 or its id, whether it is on or off; or `'all'` for the edges of each environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns An object: `angles`, and one value per angle in each of `edge`, the crossing, nm, `shift`, the edge less the edge at the first angle, nm, both null where the spectrum does not cross the level inside the band, `reason`, then `'edgeNotCrossed'` and otherwise null, `peak`, `peakValue` and `levelValue`; `level`, the level used, `mode`, `quantity`, `direction` and `step`; and, when `env` is given, `environment`, the environment it was computed in, `{ number, id, name }`. With `env: 'all'`, an array of these, one per environment.
   * @throws a band that is not one, an empty list of angles or an angle outside 0 to 90, an option it does not take or a value an option cannot take, a design that names a material that resolves to nothing, or an environment the design does not have
   * @example
   * const design = tf.newDesign('Long-wave pass');
   * design.stack('(0.5H L 0.5H)^8');
   * const moved = design.edgeShift(600, 760, [0, 15, 30, 45], { level: 0.5 });
   * moved.angles.forEach((angle, i) => console.log(angle, 'degrees:', moved.edge[i].toFixed(2), 'nm, moved', moved.shift[i].toFixed(2), 'nm'));
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const each of design.edgeShift(600, 760, [0, 30], { env: 'all' })) console.log(each.environment.number, each.environment.name, each.shift[1].toFixed(2), 'nm');
   */
  edgeShift(start, end, angles, options) {
    const given = checkOptions("edgeShift", options, ["quantity", "level", "edgeSide", "direction", "step", "env"]);
    const words = { method: "edgeShift", call: "edgeShift", hidden: ["from", "to", "angles"] };
    const answer = worded(words, () => edgeShift(this._data, { ...given, from: start, to: end, angles }));
    if (given.env === void 0) return answer;
    if (given.env !== "all") return { ...answer, environment: environmentNamed(this._data, given.env) };
    return answer.environments.map(({ number, id, name, ...found }) => ({ ...found, environment: { number, id, name } }));
  }
  /**
   * How the design differs from a measured curve, as the MCURVE merit row
   * the Fit… dialog writes scores it: Measured Spectra's for R, T and A,
   * Measured Ellipsometry's for Ψ and Δ. The curve is sampled on the
   * dialog's grid and kept to the span every material of the design has
   * data for, and the design read at each point at the curve's angle and
   * polarization. R, T and A are read on what the design's `sides` and
   * `scoreOn` say, as the merit function scores them, averaged over a cone
   * of incidence the design has; Ψ and Δ on the front side alone, each Δ
   * difference taken the short way round the circle.
   *
   * @param measured The path of a spectrum file, read as `tf.readSpectrumFile()` reads it, or a curve as that or `tf.readEllipsometryFile()` gives one, `{ wavelength, values, quantity, angle, pol, name }`, its values fractions of 1, quantity `'T'` unless given, angle 0 and pol `'avg'`; a Ψ or Δ curve also takes `side` and `deltaConvention`, its values in degrees.
   * @param [options]
   * @param [options.curve] For a file of several curves, the one compared, by its name or its number from 0.
   * @param [options.angle] For a file, as `tf.readSpectrumFile()` takes it.
   * @param [options.pol] For a file, as `tf.readSpectrumFile()` takes it.
   * @param [options.quantity] For a file, as `tf.readSpectrumFile()` takes it.
   * @param [options.scale] For a file, as `tf.readSpectrumFile()` takes it.
   * @param [options.xUnit] For a file, as `tf.readSpectrumFile()` takes it.
   * @param [options.grid='measured'] `'measured'`, the curve's own points; `'thinned'`, every `thinEvery`-th of them and the last; or `'uniform'`, every `step` nm, the curve read between its points as the dialog reads it.
   * @param [options.step] With grid `'uniform'`, the step, nm; the curve's median spacing without it.
   * @param [options.thinEvery=2] With grid `'thinned'`, which points are kept.
   * @param [options.start] The first wavelength compared, nm; the curve's first without it.
   * @param [options.end] The last wavelength compared, nm; the curve's last without it.
   * @param [options.db=false] For a T curve, `true` compares in dB, as the dialog's dB scale does.
   * @param [options.levelFree=false] For R, T and A, `true` takes off the mean difference before the RMS, as an MCURVE row with its level free scores.
   * @returns An object: `rms`, the MCURVE row's value, a fraction of 1, dB with `db`, or degrees for Ψ and Δ; `ppef`, a PPEF row's value against it, dB, null for Ψ and Δ; `level`, the mean difference taken off with `levelFree`, otherwise null; `wavelength`, the wavelengths compared, nm, and at each `measured`, `design` and `deviation`, design less measured (less `level`); `clipped`, true when fewer wavelengths were compared than asked for; and `mode`, `name`, `quantity`, `angle`, `pol`, `grid`, `db` and `levelFree`.
   * @throws a measured that is not a file path or a curve, a file that cannot be read or holds no spectrum, a file of several curves without `curve`, an option it does not take or a value an option cannot take, no point to compare, a Ψ or Δ curve at normal incidence or on the back side or one on a design scored on its back alone, or a design that names a material that resolves to nothing
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('0.5H L');
   * const scan = { quantity: 'R', wavelength: [450, 550, 650], values: [0.021, 0.009, 0.018] };
   * const d = design.compareMeasured(scan);
   * console.log('RMS', d.rms.toFixed(4), 'PPEF', d.ppef.toFixed(2), 'dB');
   */
  compareMeasured(measured, options) {
    const { start, end, ...given } = checkOptions("compareMeasured", options, [...COMPARE_OPTIONS, "start", "end"]);
    const words = { method: "compareMeasured", call: "measuredDifference", names: { from: "start", to: "end" } };
    return worded(words, () => measuredDifference(this._data, measured, { ...given, ...defined({ from: start, to: end }) }));
  }
  /**
   * Adds measured curves to the design as the import of Measured Spectra
   * and Measured Ellipsometry adds them, each with an id of its own: R, T
   * and A to the design's spectra, Ψ and Δ to its ellipsometry, after the
   * curves it holds. The design saves them, the windows show them, and
   * `fitMeasured()` turns one into merit rows. A curve holds what it is
   * given: the file it came from, the unit that file was written in and
   * whether it was in percent are not part of it.
   *
   * @param curves A curve or a list of curves, as `tf.readSpectrumFile()` or `tf.readEllipsometryFile()` gives them, `{ wavelength, values, quantity, angle, pol, name }`: R, T and A as fractions of 1, quantity `'T'` unless given, angle 0 and pol `'avg'`; a Ψ or Δ curve also takes `side` and `deltaConvention`, `'front'` and `'azzam'` unless given, its values in degrees.
   * @throws a curve that is not an object of those fields, or a value a field cannot take
   * @example
   * const design = tf.newDesign('AR');
   * design.addMeasuredCurves({ name: 'Bench R', quantity: 'R', wavelength: [450, 550, 650], values: [0.021, 0.009, 0.018] });
   * console.log(design.compareMeasured({ quantity: 'R', wavelength: [450, 550, 650], values: [0.021, 0.009, 0.018] }).rms);
   */
  addMeasuredCurves(curves) {
    this._data = worded({ method: "addMeasuredCurves", call: "addMeasuredCurves" }, () => addMeasuredCurves(this._data, curves));
  }
  /** Return the Batch Measurements worksheet and the design's assignable curves, with IDs. */
  batchMeasurements() {
    return batchMeasurements(this._data);
  }
  /** Replace the worksheet saved with the design. Use curve IDs in each position's refs. */
  setBatchMeasurements(worksheet) {
    this._data = setBatchMeasurements(this._data, worksheet);
  }
  /**
   * Fit one film using the n,k Characterization solver.
   * @param options Select the measured curve IDs in refs and optionally override settings, rangeNm or fixThickness.
   * @param [hooks] onProgress and signal.
   */
  characterizeFilm(options, hooks) {
    return characterizeFilm(this._data, options, hooks);
  }
  /**
   * Fit every worksheet position, or the rows selected by options.positionIds.
   * @param [options] Optional positionIds, settings, rangeNm, fixThickness and values.
   * @param [hooks] onProgress and signal.
   */
  fitBatchMeasurements(options = {}, hooks) {
    return fitBatchMeasurements(this._data, options, hooks);
  }
  /** Return surface points, hull, equation and optional mesh in worksheet coordinates. */
  batchMeasurementSurface(options) {
    return batchMeasurementSurface(this._data, options);
  }
  /**
   * Adds the merit rows the Fit… dialog adds for a measured curve the
   * design holds: Measured Spectra's for R, T and A, Measured
   * Ellipsometry's for Ψ and Δ. The MCURVE block holds the curve sampled on
   * the dialog's grid, kept to the span every material of the design has
   * data for; a Ψ or Δ block is scored on the front side alone. With
   * `constraints`, an MNT and an MXT row follow it, as the dialog's
   * thickness constraints add them. `compareMeasured()` with the same
   * options gives the block's value.
   *
   * @param curve The name of a curve the design holds.
   * @param [options]
   * @param [options.grid='measured'] `'measured'`, the curve's own points; `'thinned'`, every `thinEvery`-th of them and the last; or `'uniform'`, every `step` nm, the curve read between its points as the dialog reads it.
   * @param [options.step] With grid `'uniform'`, the step, nm; the curve's median spacing without it.
   * @param [options.thinEvery=2] With grid `'thinned'`, which points are kept.
   * @param [options.start] The first wavelength kept, nm; the curve's first without it.
   * @param [options.end] The last wavelength kept, nm; the curve's last without it.
   * @param [options.db=false] For a T curve, `true` fits in dB, as the dialog's dB scale does.
   * @param [options.weight=1] The block's weight, 0 or more.
   * @param [options.output='append'] `'append'` adds the rows after the merit rows the design has; `'replace'` puts them in place of all of them.
   * @param [options.constraints] `{ min: 10, max: 1000, weight: 1 }`, thicknesses in nm, to add the dialog's MNT and MXT rows over every layer.
   * @throws a curve the design does not hold or two of that name, an option it does not take or a value an option cannot take, no point to keep, a Ψ or Δ curve at normal incidence or on the back side or one on a design scored on its back alone, or a design that names a material that resolves to nothing
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('0.5H L');
   * design.addMeasuredCurves({ name: 'Bench R', quantity: 'R', wavelength: [450, 500, 550, 600, 650], values: [0.021, 0.012, 0.009, 0.011, 0.018] });
   * design.fitMeasured('Bench R', { start: 470, end: 640 });
   * console.log(design.merit.value);
   */
  fitMeasured(curve, options) {
    const { start, end, ...given } = checkOptions("fitMeasured", options, [...FIT_OPTIONS, "start", "end"]);
    const words = { method: "fitMeasured", call: "fitMeasured", names: { from: "start", to: "end" } };
    this._data = worded(words, () => fitMeasured(this._data, curve, { ...given, ...defined({ from: start, to: end }) }));
  }
  /**
   * The refractive index of the layers at one wavelength, laid out by
   * depth, as the Refractive Index Profile window shows it. The sides
   * follow the design's `sides` and `scoreOn`, as a spectrum does, unless
   * `side` is given: on one side, the layers in the order light meets them
   * coming from that side's medium; on the whole part, the front, the
   * substrate and the back, as the window's Total view lays them. A layer
   * with no thickness is left out, as the window leaves it out. A design
   * with more than one environment is computed in environment 1, its own
   * media and substrate, unless `env` names another.
   *
   * @param [options]
   * @param [options.wavelength] The wavelength n and k are read at, nm. Without it, the design's reference wavelength.
   * @param [options.side] `'front'`, `'back'` or `'total'`, the whole part. Without it, what the design is scored on.
   * @param [options.env] The environment computed, by its number from 1 or its id, whether it is on or off; or `'all'` for one profile per environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns An IndexProfile; with `env: 'all'`, an array of them, one per environment, each with its `environment`.
   * @throws an option it does not take, a wavelength of 0 or less, a side other than `'front'`, `'back'` or `'total'`, a side with no layer thicker than 0 nm, a design that names a material that resolves to nothing, or an environment the design does not have
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const profile = design.indexProfile({ wavelength: 633 });
   * for (const l of profile.layers) console.log(l.number, l.material, l.n.toFixed(4), l.start.toFixed(1), 'to', l.end.toFixed(1), 'nm');
   * design.environments.add({ name: 'Dome edge', thicknessFactors: { TiO2: 0.95, SiO2: 0.97 } });
   * for (const one of design.indexProfile({ wavelength: 633, env: 'all' })) console.log(one.environment.number, one.environment.name, one.thickness.toFixed(1), 'nm thick');
   */
  indexProfile(options) {
    const answer = worded({ method: "indexProfile", call: "indexProfile" }, () => indexProfile(this._data, options));
    return madeIn(this._data, options?.env, answer, (found, environment) => new IndexProfile(found, environment));
  }
  /**
   * Each layer's physical and optical thickness, as the Layer Thicknesses
   * window lists them, with the optical ones taken at one wavelength. The
   * sides follow the design's `sides` and `scoreOn`, as a spectrum does,
   * unless `side` is given; on the whole part, the front's layers and then
   * the back's. Every layer has its row, one with no thickness too. A design
   * with more than one environment is listed in environment 1, its own
   * layers, unless `env` names another: there each layer is as that
   * environment deposits it.
   *
   * @param [options]
   * @param [options.wavelength] The wavelength λ0 the optical thicknesses are taken at, nm. Without it, the design's reference wavelength.
   * @param [options.side] `'front'`, `'back'` or `'total'`, both sides. Without it, what the design is scored on.
   * @param [options.env] The environment listed, by its number from 1 or its id, whether it is on or off; or `'all'` for the rows of each environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns A LayerThicknesses; with `env: 'all'`, an array of them, one per environment, each with its `environment`.
   * @throws an option it does not take, a wavelength of 0 or less, a side other than `'front'`, `'back'` or `'total'`, a side with no layers, a design that names a material that resolves to nothing, or an environment the design does not have
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * for (const row of design.layerThicknesses({ wavelength: 600 }).rows) console.log(row.number, row.material, row.thickness.toFixed(2), 'nm, QWOT', row.qwot.toFixed(4));
   * design.environments.add({ name: 'Dome edge', thicknessFactors: { TiO2: 0.95, SiO2: 0.97 } });
   * for (const one of design.layerThicknesses({ wavelength: 600, env: 'all' })) console.log(one.environment.number, one.environment.name, one.rows[0].thickness.toFixed(2), 'nm');
   */
  layerThicknesses(options) {
    const answer = worded({ method: "layerThicknesses", call: "layerThicknesses" }, () => layerThicknesses(this._data, options));
    return madeIn(this._data, options?.env, answer, (found, environment) => new LayerThicknesses(found, environment));
  }
  /**
   * The physical thickness of the layers, nm. Without `side`, of the
   * sides a TT merit row sums, as the row reads it: the front of a design
   * coated on the front or symmetric, the back of one coated on the back,
   * both of one coated on both. So a symmetric design counts its front
   * once. `'total'` counts the front and the back the design holds, a
   * symmetric design's back as the mirror of its front.
   *
   * @param [options]
   * @param [options.side] `'front'`, `'back'` or `'total'`, both sides. Without it, the coated sides.
   * @returns The thickness, nm.
   * @throws an option it does not take, or a side other than `'front'`, `'back'` or `'total'`
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.sides = 'symmetric';
   * console.log(design.totalThickness(), 'nm coated,', design.totalThickness({ side: 'total' }), 'nm on both sides');
   */
  totalThickness(options) {
    return this._facts("totalThickness", options).thickness;
  }
  /**
   * The optical thickness of the layers, the sum of n times thickness at
   * the design's reference wavelength, nm, over the layers totalThickness()
   * counts with the same `side`.
   *
   * @param [options]
   * @param [options.side] `'front'`, `'back'` or `'total'`, both sides. Without it, the coated sides.
   * @returns The optical thickness, nm; null when a material of a layer counted resolves to nothing.
   * @throws an option it does not take, or a side other than `'front'`, `'back'` or `'total'`
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * console.log(design.opticalThickness(), 'nm, seven quarter waves of', design.reference / 4, 'nm');
   */
  opticalThickness(options) {
    return this._facts("opticalThickness", options).opticalThickness;
  }
  /**
   * How many layers of each material, over the layers totalThickness()
   * counts with the same `side`.
   *
   * @param [options]
   * @param [options.side] `'front'`, `'back'` or `'total'`, both sides. Without it, the coated sides.
   * @returns An object of counts by material id.
   * @throws an option it does not take, or a side other than `'front'`, `'back'` or `'total'`
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H', { H: 'Ta2O5', L: 'SiO2' });
   * console.log(design.layerCounts());
   */
  layerCounts(options) {
    return this._facts("layerCounts", options).layerCounts;
  }
  // The design's facts (designFacts) for the method `method`.
  _facts(method, options) {
    return worded({ method, call: "designFacts" }, () => designFacts(this._data, options));
  }
  /**
   * The admittance locus of one coated side at one wavelength, for s and p,
   * as the Admittance Diagram window draws it and lists it in its table:
   * from the substrate's admittance through the admittance at the outer
   * surface of each layer to the coating's outer surface. It is computed on
   * the front, or on the back of a design coated on the back alone, unless
   * `side` is given. The design's cone of incidence is not used, as the
   * window does not use it. Complex values are `{ re, im }` in Macleod's
   * sign, the window's: an absorbing material's index is n − ik. A design
   * with more than one environment is computed in environment 1, its own
   * media and substrate, unless `env` names another.
   *
   * @param [wavelength] The wavelength, nm. Without it, the design's reference wavelength.
   * @param [options]
   * @param [options.angle=0] The angle of incidence, degrees in the medium light comes from, 0 up to but not including 90.
   * @param [options.side] `'front'` or `'back'`. Without it, the back of a design coated on the back alone and the front of any other.
   * @param [options.plane='admittance'] What the arcs are drawn in: `'admittance'`, the Y plane, or `'reflection'`, the plane of the reflection coefficient Γ.
   * @param [options.env] The environment computed, by its number from 1 or its id, whether it is on or off; or `'all'` for one set of loci per environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns An Admittance; with `env: 'all'`, an array of them, one per environment, each with its `environment`.
   * @throws an option it does not take, a wavelength of 0 or less, an angle outside 0 to 90, a side other than `'front'` or `'back'`, a plane other than `'admittance'` or `'reflection'`, a side with no layers, a design that names a material that resolves to nothing, or an environment the design does not have
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const locus = design.admittance(550, { angle: 45 });
   * const { Y, gamma } = locus.s.boundaries.at(-1);
   * console.log(locus.mode, 'Y', Y.re.toFixed(4), Y.im.toFixed(4), 'Rs', (gamma.re ** 2 + gamma.im ** 2).toFixed(6));
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const one of design.admittance(550, { env: 'all' })) console.log(one.environment.number, one.environment.name, 'eta0', one.s.eta0.re.toFixed(4));
   */
  admittance(...args) {
    const [[wavelength], options] = trailingOptions("admittance", args, ["wavelength"]);
    const words = { method: "admittance", call: "admittance", hidden: ["wavelength"] };
    const given = checkOptions("admittance", options, ["angle", "side", "plane", "env"]);
    const answer = worded(words, () => admittance(this._data, defined({ ...given, wavelength })));
    return madeIn(this._data, given.env, answer, (found, environment) => new Admittance(found, environment));
  }
  /**
   * The electric field through one coated side at one wavelength, for s, p
   * and unpolarized light, as the Electric Field window computes it, from
   * the medium light comes from to the substrate. It is computed on the
   * front, or on the back of a design coated on the back alone, unless
   * `side` is given. The design's cone of incidence is not used, as the
   * window does not use it. |E|² is a fraction of the incident |E|², and
   * the amplitude is in V/m for 1 W/m² incident. A design with more than
   * one environment is computed in environment 1, its own media and
   * substrate, unless `env` names another.
   *
   * @param [wavelength] The wavelength, nm. Without it, the design's reference wavelength.
   * @param [options]
   * @param [options.angle=0] The angle of incidence, degrees in the medium light comes from, 0 up to but not including 90.
   * @param [options.side] `'front'` or `'back'`. Without it, the back of a design coated on the back alone and the front of any other.
   * @param [options.pointsPerLayer=60] The samples taken across each layer, a whole number of 2 or more.
   * @param [options.depthUnit='nm'] What `depth` is in: `'nm'`, `'OT'` (n times thickness summed, nm), `'QWOT'` or `'FWOT'`.
   * @param [options.reference] The wavelength λ0, nm, the optical depth units read n at. Without it, the design's reference wavelength.
   * @param [options.env] The environment computed, by its number from 1 or its id, whether it is on or off; or `'all'` for one field per environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns An ElectricField; with `env: 'all'`, an array of them, one per environment, each with its `environment`.
   * @throws an option it does not take, a wavelength or reference of 0 or less, an angle outside 0 to 90, a side other than `'front'` or `'back'`, a depth unit it does not have, a pointsPerLayer that is not a whole number of 2 or more, more than a million samples, a side with no layer thicker than 0 nm, a design that names a material that resolves to nothing, or an environment the design does not have
   * @example
   * const design = tf.newDesign('Mirror', { reference: 1064 });
   * design.stack('(HL)^4 H');
   * const field = design.electricField(1064, { angle: 45 });
   * const peak = field.p.e2.indexOf(Math.max(...field.p.e2));
   * console.log('peak |E|², p:', field.p.e2[peak].toFixed(4), 'at', field.z[peak].toFixed(1), 'nm');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const one of design.electricField(1064, { env: 'all' })) console.log(one.environment.number, one.environment.name, 'peak |E|², s:', Math.max(...one.s.e2).toFixed(4));
   */
  electricField(...args) {
    const [[wavelength], options] = trailingOptions("electricField", args, ["wavelength"]);
    const words = { method: "electricField", call: "electricField", hidden: ["wavelength"] };
    const given = checkOptions("electricField", options, ["angle", "side", "pointsPerLayer", "depthUnit", "reference", "env"]);
    const answer = worded(words, () => electricField(this._data, defined({ ...given, wavelength })));
    return madeIn(this._data, given.env, answer, (found, environment) => new ElectricField(found, environment));
  }
  /**
   * The CIE colour of the design's reflectance or transmittance, as the
   * Color Evaluation window computes it: the tristimulus values of R or T
   * on the 380-780 nm band under one illuminant, and the colour spaces,
   * dominant wavelength, correlated colour temperature and sRGB swatch the
   * window shows. What it is computed on follows the design's `sides` and
   * `scoreOn`, as a spectrum does, unless `side` is given, and a design
   * under a cone of incidence is averaged over its cone, as the window
   * averages it. A side with no layers gives the colour of its bare surface.
   * A design with more than one environment is computed in environment 1,
   * its own media and substrate, unless `env` names another.
   *
   * @param [options]
   * @param [options.quantity='R'] What is coloured: `'R'` or `'T'`.
   * @param [options.angle=0] The angle of incidence, degrees in the incident medium, 0 up to but not including 90.
   * @param [options.pol='avg'] The polarization: `'avg'`, unpolarized, `'s'` or `'p'`.
   * @param [options.observer=2] The CIE standard observer, by its field in degrees: `2` (CIE 1931) or `10` (CIE 1964).
   * @param [options.illuminant='D65'] The CIE illuminant: `'D65'`, `'D50'`, `'A'` or `'E'`.
   * @param [options.step=0.5] The wavelength step of the spectrum the colour is integrated on, nm.
   * @param [options.side] `'front'`, `'back'` or `'total'`, the whole part. Without it, what the design is scored on.
   * @param [options.env] The environment computed, by its number from 1 or its id, whether it is on or off; or `'all'` for one colour per environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns A Color; with `env: 'all'`, an array of them, one per environment, each with its `environment`.
   * @throws an option it does not take, a quantity, polarization, observer, illuminant or side it does not have, an angle outside 0 to 90, a step of 0 or less, more than a million wavelengths, a design that names a material that resolves to nothing, or an environment the design does not have
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const c = design.color({ quantity: 'R', illuminant: 'D65' });
   * console.log(c.mode, 'x', c.x.toFixed(4), 'y', c.y.toFixed(4), 'Y', c.Y.toFixed(2), '%, dominant', c.dominant.wavelength?.toFixed(1), 'nm');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const one of design.color({ env: 'all' })) console.log(one.environment.number, one.environment.name, 'x', one.x.toFixed(4), 'y', one.y.toFixed(4));
   */
  color(options) {
    const answer = worded({ method: "color", call: "color" }, () => color(this._data, options));
    return madeIn(this._data, options?.env, answer, (found, environment) => new Color(found, environment));
  }
  /**
   * Weighted averages of the design's T, R and A, as the Integral Values
   * window computes them: each integral is ∫ C(λ) w(λ) dλ / ∫ w(λ) dλ over
   * its weighting's band, on the spectrum's grid. The built-in rows are the
   * window's, Tvis to RNIR; rows of your own come in `custom`. What it is
   * computed on follows the design's `sides` and `scoreOn`, as a spectrum
   * does, unless `side` is given, and a design under a cone of incidence is
   * averaged over its cone, as the window averages it. A row whose band the
   * spectrum does not span has no value: its numbers are NaN and `covered`
   * is false. A row whose weighting is 0 over the whole band has no value
   * either, though `covered` is true. A design with more than one
   * environment is computed in environment 1, its own media and substrate,
   * unless `env` names another.
   *
   * @param [options]
   * @param [options.start=300] The first wavelength of the spectrum, nm.
   * @param [options.end=2500] The last wavelength, nm, above `start`.
   * @param [options.step=0.5] The wavelength step, nm.
   * @param [options.angle=0] The angle of incidence, degrees in the incident medium, 0 up to but not including 90.
   * @param [options.pol='avg'] The polarization: `'avg'`, unpolarized, `'s'` or `'p'`.
   * @param [options.custom=[]] Rows of your own, each `{ key, quantity, source, detector, band }`: `key` its name, which no other row has; `quantity` `'T'`, `'R'` or `'A'`; `source` `{ id }` with an id of `'D65'`, `'D50'`, `'A'`, `'AM1.5G'`, `'E'`, `'blackbody'` with `T`, its temperature in K, or `'custom'` with `table`, its `[nm, value]` rows, at least two at different wavelengths; `detector` `{ id }` with an id of `'photopic'`, `'flat'` or `'custom'` with its `table`; `band` `[start, end]` in nm, which the weighting's own range narrows. Left out: `'T'`, D65, photopic and 380-780 nm; a blackbody's T 5778 K.
   * @param [options.side] `'front'`, `'back'` or `'total'`, the whole part. Without it, what the design is scored on.
   * @param [options.env] The environment computed, by its number from 1 or its id, whether it is on or off; or `'all'` for one table per environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns An Integrals; with `env: 'all'`, an array of them, one per environment, each with its `environment`.
   * @throws an option it does not take, a range that is not one, an angle outside 0 to 90, a polarization or side it does not have, more than a million wavelengths, a custom row with a field it does not have or cannot use, a key another row has, a design that names a material that resolves to nothing, or an environment the design does not have
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('HL');
   * const iv = design.integrals({ custom: [{ key: 'T3000K', source: { id: 'blackbody', T: 3000 }, band: [400, 700] }] });
   * console.log('Tvis', iv.get('Tvis').value.toFixed(4), 'T3000K', iv.get('T3000K').value.toFixed(4));
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const one of design.integrals({ env: 'all' })) console.log(one.environment.number, one.environment.name, 'Rvis', one.get('Rvis').value.toFixed(4));
   */
  integrals(options) {
    const answer = worded({ method: "integrals", call: "integrals" }, () => integrals(this._data, options));
    return madeIn(this._data, options?.env, answer, (found, environment) => new Integrals(found, environment));
  }
  /**
   * Ψ and Δ of one coated side against wavelength, at one angle of
   * incidence or several, as the Ellipsometry window's spectral sweep
   * computes them, from ρ = r_p / r_s = tan Ψ · exp(i Δ). It is computed on
   * the front, or on the back of a design coated on the back alone, unless
   * `side` is given; a side with no layers gives its bare surface. The
   * design's cone of incidence is not used, as the window does not use it.
   * A design with more than one environment is computed in environment 1,
   * its own media and substrate, unless `env` names another.
   *
   * @param [start=400] The first wavelength, nm.
   * @param [end=800] The last wavelength, nm, above `start`.
   * @param [options]
   * @param [options.step=0.5] The wavelength step, nm.
   * @param [options.angles=[65]] The angles of incidence, degrees in the medium light comes from, each 0 up to but not including 90.
   * @param [options.side] `'front'` or `'back'`. Without it, the back of a design coated on the back alone and the front of any other.
   * @param [options.deltaConvention='azzam'] The sign of Δ: `'azzam'`, the Azzam-Bashara sign an ellipsometer writes, or `'reversed'`, 360 degrees minus that. Ψ is the same in both.
   * @param [options.env] The environment computed, by its number from 1 or its id, whether it is on or off; or `'all'` for one sweep per environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns An Ellipsometry; with `env: 'all'`, an array of them, one per environment, each with its `environment`.
   * @throws an option it does not take, a range that is not one, an angle outside 0 to 90, a side other than `'front'` or `'back'`, a convention other than `'azzam'` or `'reversed'`, more than a million points (wavelengths times angles), a design that names a material that resolves to nothing, or an environment the design does not have
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const e = design.ellipsometry(400, 800, { step: 1, angles: [55, 70] });
   * console.log(e.mode, 'Psi at 55 degrees from', Math.min(...e.psi).toFixed(2), 'to', Math.max(...e.psi).toFixed(2));
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const one of design.ellipsometry(400, 800, { step: 1, env: 'all' })) console.log(one.environment.number, one.environment.name, 'mean Psi', one.psi.mean().toFixed(2));
   */
  ellipsometry(...args) {
    const [[start, end], options] = trailingOptions("ellipsometry", args, ["start", "end"]);
    const words = { method: "ellipsometry", call: "ellipsometry", hidden: ["from", "to"] };
    const given = checkOptions("ellipsometry", options, ["step", "angles", "side", "deltaConvention", "env"]);
    const answer = worded(words, () => ellipsometry(this._data, defined({ ...given, from: start, to: end })));
    return madeIn(this._data, given.env, answer, (found, environment) => new Ellipsometry(found, environment)._named(this.name));
  }
  /**
   * Ψ and Δ of one coated side against angle of incidence at one
   * wavelength, as the Ellipsometry window's angular sweep computes them.
   * The angles run from `start` by `step`, each rounded to 0.001 degree, to
   * `end`. It is computed on the front, or on the back of a design coated on
   * the back alone, unless `side` is given; a side with no layers gives its
   * bare surface. The design's cone of incidence is not used, as the window
   * does not use it. A design with more than one environment is computed in
   * environment 1, its own media and substrate, unless `env` names another.
   *
   * @param [wavelength] The wavelength, nm. Without it, the design's reference wavelength.
   * @param [start=45] The first angle of incidence, degrees in the medium light comes from, 0 or more.
   * @param [end=80] The last angle, degrees, above `start` and at most 89.5.
   * @param [options]
   * @param [options.step=0.5] The angle step, degrees, from 0.05 up to the span, `end` minus `start`.
   * @param [options.side] `'front'` or `'back'`. Without it, the back of a design coated on the back alone and the front of any other.
   * @param [options.deltaConvention='azzam'] The sign of Δ: `'azzam'`, the Azzam-Bashara sign an ellipsometer writes, or `'reversed'`, 360 degrees minus that. Ψ is the same in both.
   * @param [options.env] The environment computed, by its number from 1 or its id, whether it is on or off; or `'all'` for one sweep per environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns An Ellipsometry; with `env: 'all'`, an array of them, one per environment, each with its `environment`.
   * @throws an option it does not take, a wavelength of 0 or less, angles that are not a range from 0 to 89.5, a step below 0.05 degrees or above the span, a side other than `'front'` or `'back'`, a convention other than `'azzam'` or `'reversed'`, a design that names a material that resolves to nothing, or an environment the design does not have
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^3 H');
   * const e = design.ellipsometryVsAngle(633, 45, 80, { step: 0.5 });
   * console.log('lowest Psi', e.psi.min().toFixed(3), 'at', e.psi.angle[e.psi.indexOf(e.psi.min())], 'degrees');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const one of design.ellipsometryVsAngle(633, 45, 80, { env: 'all' })) console.log(one.environment.number, one.environment.name, 'lowest Psi', one.psi.min().toFixed(3));
   */
  ellipsometryVsAngle(...args) {
    const [[wavelength, start, end], options] = trailingOptions("ellipsometryVsAngle", args, ["wavelength", "start", "end"]);
    const words = { method: "ellipsometryVsAngle", call: "ellipsometryVsAngle", hidden: ["wavelength", "angleStart", "angleEnd"], names: { angleStep: "step" } };
    const { step, ...given } = checkOptions("ellipsometryVsAngle", options, ["step", "side", "deltaConvention", "env"]);
    const answer = worded(words, () => ellipsometryVsAngle(this._data, defined({ ...given, wavelength, angleStart: start, angleEnd: end, angleStep: step })));
    return madeIn(this._data, given.env, answer, (found, environment) => new Ellipsometry(found, environment));
  }
  /**
   * Phase, group delay, GDD, TOD and CDC of the design's reflected or
   * transmitted light against wavelength, as the Group Delay / GDD window
   * computes them. They are computed on the front, or on the back of a
   * design coated on the back alone, unless `side` is given; a side with no
   * layers gives its bare surface. `side: 'total'`, with `response: 'T'`
   * alone, is the whole part as Pulse Analysis computes it: the front
   * coating, one pass through the substrate and the back coating. The
   * design's cone of incidence is not used, as the window does not use it.
   * A design with more than one environment is computed in environment 1,
   * its own media and substrate, unless `env` names another.
   *
   * GD, GDD and TOD are analytic values at each wavelength, so they do not
   * depend on the grid. The phase is unwrapped along the grid, so on a
   * uniform grid it can land 2π off across a resonance narrower than the
   * step. On the whole part the substrate's own phase, −2π n d cosθ / λ, n,
   * d and θ its index, thickness and the angle in it, is added as it is, so
   * only the coatings' phase is unwrapped. `step: 'auto'` gives the window's
   * own grid, which adds points at reflection minima and table knots, so a
   * mean over it leans toward the spikes there.
   *
   * @param [start=400] The first wavelength, nm.
   * @param [end=800] The last wavelength, nm, above `start`.
   * @param [options]
   * @param [options.step=0.5] The wavelength step, nm, or `'auto'`, the window's own grid.
   * @param [options.angle=0] The angle of incidence, degrees in the medium light comes from, 0 up to but not including 90.
   * @param [options.pol='avg'] The polarization: `'avg'`, `'s'` or `'p'`.
   * @param [options.response='R'] The light whose phase is taken: `'R'`, reflected, or `'T'`, transmitted.
   * @param [options.side] `'front'`, `'back'`, or with `response: 'T'` `'total'`, the whole part. Without it, the back of a design coated on the back alone and the front of any other.
   * @param [options.reference] A wavelength, nm: the phase is then 0 at the sample nearest it, as the window plots it; when that sample has no value, the phase stays absolute and `reference` is `null`. Without it, the phase is absolute.
   * @param [options.env] The environment computed, by its number from 1 or its id, whether it is on or off; or `'all'` for one set of curves per environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns A GroupDelay; with `env: 'all'`, an array of them, one per environment, each with its `environment`.
   * @throws an option it does not take, a range that is not one, a step that is not a positive number or `'auto'`, an angle outside 0 to 90, a polarization, response or side it does not have, `'total'` with `response: 'R'`, a reference that is not a wavelength above 0, more than a million wavelengths, a design that names a material that resolves to nothing, or an environment the design does not have
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * const g = design.groupDelay(500, 600, { step: 1 });
   * console.log(g.mode, 'GDD from 520 to 580 nm:', g.gdd.min(520, 580).toFixed(3), 'to', g.gdd.max(520, 580).toFixed(3), 'fs²');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const one of design.groupDelay(500, 600, { step: 1, env: 'all' })) console.log(one.environment.number, one.environment.name, 'mean GD from 540 to 560 nm', one.gd.mean(540, 560).toFixed(3), 'fs');
   */
  groupDelay(...args) {
    const [[start, end], options] = trailingOptions("groupDelay", args, ["start", "end"]);
    const words = { method: "groupDelay", call: "groupDelay", hidden: ["from", "to"] };
    const given = checkOptions("groupDelay", options, ["step", "angle", "pol", "response", "side", "reference", "env"]);
    const answer = worded(words, () => groupDelay(this._data, defined({ ...given, from: start, to: end })));
    return madeIn(this._data, given.env, answer, (found, environment) => new GroupDelay(found, environment));
  }
  /**
   * Sets the spectrum the design holds for Pulse Analysis, as the window's
   * Load file… and Apply set it: a text table read as the curve editor
   * reads it, its wavelength column in the unit its heading names, or rows
   * given. Each row is a wavelength, an intensity and, when a third column
   * is given, the spectral phase in rad; against wavelength the intensity
   * is read as per unit wavelength, as a spectrometer records it. The rows
   * are kept in the units given, in rising order, and the design saves
   * them. pulse() with `source: 'design'` reads them, its centre then their
   * centroid, where the window's Apply moves its centre.
   *
   * @param fileOrRows The path of a text table, by its full path, or rows `[wavelength nm, intensity]` or `[wavelength nm, intensity, phase rad]`.
   * @throws a file that cannot be read or holds no wavelength and intensity columns, a row that is not two or three numbers, fewer than two rows with a wavelength above 0 and an intensity not below 0, no row with an intensity above 0, or a phase on some rows and not on others
   * @example
   * const rows = [];
   * for (let w = 760; w <= 840; w += 2) rows.push([w, Math.exp(-(((w - 800) / 20) ** 2))]);
   * const design = tf.newDesign('Mirror', { reference: 800 });
   * design.stack('(HL)^8 H');
   * design.setPulseSpectrum(rows);
   * console.log('centre', design.pulse({ source: 'design' }).centre, 'nm');
   */
  setPulseSpectrum(fileOrRows) {
    this._data = worded({ method: "setPulseSpectrum", call: "setPulseSpectrum" }, () => setPulseSpectrum(this._data, fileOrRows));
  }
  /**
   * A pulse's passage through the design, in time and in its spectrum, as
   * the Pulse Analysis window computes it: the pulse is reflected off or
   * transmitted through one coated side, or through the whole part, the
   * front coating, one pass through the substrate and the back coating,
   * the first pulse to come out of it; `passes` bounces or passes in a
   * row. Its spectrum is a Gaussian, sech² or super-Gaussian about the
   * centre wavelength, or with `source: 'design'` the spectrum the design
   * holds (setPulseSpectrum()), with the chirp of `gdd` and `tod` on top.
   * The design's cone of incidence is not used, as the window does not use
   * it. Without options, the window's opening settings, on the side the
   * PR, GD, GDD and TOD merit rows score: the back of a design coated on
   * the back alone and the front of any other. The window opens on the
   * front unless only the back holds layers, so with one side empty the two
   * can differ; a side with no layers gives its bare surface. A design with
   * more than one environment is computed in environment 1, its own media,
   * substrate and layers, unless `env` names another.
   *
   * @param [options]
   * @param [options.source='model'] `'model'`, the spectrum of `shape`, or `'design'`, the spectrum the design holds.
   * @param [options.shape='gaussian'] `'gaussian'` or `'sech2'`, a pulse of `duration`, or `'superGaussian'`, a spectrum of `bandwidth` and `order`.
   * @param [options.centre] The centre wavelength, nm, the carrier the chirp is taken about. Without it, 800 nm; with `source: 'design'`, the spectrum's centroid in frequency to the hundredth of a nanometre, as Apply sets it.
   * @param [options.duration=10] The intensity FWHM of the transform-limited pulse, fs, for `'gaussian'` and `'sech2'`.
   * @param [options.bandwidth=100] The intensity FWHM of the spectrum, nm, for `'superGaussian'`.
   * @param [options.order=2] The super-Gaussian's order, above 0; 2 is a Gaussian, and a higher order flattens the top of the spectrum.
   * @param [options.gdd=0] The input's own GDD, fs², about the centre wavelength.
   * @param [options.tod=0] The input's own TOD, fs³, about the centre wavelength.
   * @param [options.side] `'front'`, `'back'`, or with `response: 'T'` `'total'`, the whole part. Without it, the back of a design coated on the back alone and the front of any other.
   * @param [options.response='R'] `'R'`, the reflected pulse, or `'T'`, the transmitted one.
   * @param [options.pol='avg'] The polarization: `'avg'`, `'s'` or `'p'`.
   * @param [options.angle=0] The angle of incidence, degrees in the medium light comes from, 0 up to but not including 90.
   * @param [options.passes=1] The bounces off the coating, or passes through it, a whole number.
   * @param [options.env] The environment computed, by its number from 1 or its id, whether it is on or off; or `'all'` for the pulse in each environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns A Pulse; with `env: 'all'`, an array of them, one per environment, each with its `environment`.
   * @throws an option it does not take or a value an option cannot take, `'total'` with `response: 'R'`, `source: 'design'` on a design that holds no spectrum with light in it, a design that names a material that resolves to nothing, a pulse too short for its centre wavelength, a response that cannot be computed across the spectrum, no light out of the part, or an environment the design does not have
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^8 H');
   * const p = design.pulse({ centre: 550, duration: 20, passes: 2 });
   * console.log('output FWHM', p.metrics.outputFwhm.toFixed(2), 'fs, peak', (100 * p.metrics.peakVsFlp).toFixed(1), '% of the Fourier-limited pulse');
   * design.environments.add({ name: 'Dome edge', thicknessFactors: { TiO2: 0.98, SiO2: 0.98 } });
   * for (const one of design.pulse({ centre: 550, duration: 20, env: 'all' })) console.log(one.environment.number, one.environment.name, 'output FWHM', one.metrics.outputFwhm.toFixed(2), 'fs');
   */
  pulse(options) {
    const given = optionsOf("pulse", options);
    const answer = worded({ method: "pulse", call: "pulseAnalysis" }, () => pulseAnalysis(this._data, given));
    return madeIn(this._data, given.env, answer, (found, environment) => new Pulse(found, environment));
  }
  /**
   * The spectrum a monitor in the chamber reads after each layer of one
   * side, as the Process Exporter window computes its finished-layer
   * curves: the layers deposited from the substrate out, an empty layer
   * left out, the piece read in air. On the part the other side stays bare
   * or carries its whole coating for the run; on witness chips each chip is
   * a run of its own from bare chip glass, each layer `witnessRatio` times
   * its thickness on the part. The design's cone of incidence is not used.
   *
   * @param [start=400] The first wavelength, nm.
   * @param [end=1100] The last wavelength, nm, above `start`.
   * @param [options]
   * @param [options.step=0.5] The wavelength step, nm.
   * @param [options.side] `'front'` or `'back'`, the side deposited. Without it, the front, or the back of a design coated on the back alone.
   * @param [options.otherSide='bare'] `'bare'` or `'coated'`: the other side of the part, without or with its coating. Not used on chips.
   * @param [options.quantity='T'] `'T'` or `'R'`, what the monitor reads.
   * @param [options.angle=0] The angle of incidence, degrees in air, 0 up to but not including 90.
   * @param [options.pol='avg'] `'avg'`, `'s'` or `'p'`.
   * @param [options.chips] On witness chips, `{ layersPerChip, plan, glass, witnessRatio }`, each optional: `plan` a chip number for each layer of the side from the substrate out, empty layers included, in place of `layersPerChip` layers to a chip (3 without either); `glass` the chip glass by id, the substrate without it; `witnessRatio` the witness thickness over the part's, from 0.05 to 10, 1 without it. Without it, the part.
   * @returns An object: `mode`, the side deposited; `quantity`; `wavelength` (nm); `bare`, the spectrum before the first layer; and `steps`, one per layer deposited, each `{ step, layer, material, thickness, chip, values }`: step from 1, layer its Design Editor number from 1 next to the substrate, material by id, thickness on the piece read in nm, chip its chip number or null on the part, values the spectrum when it is finished, fractions of 1.
   * @throws an option it does not take or a value an option cannot take, a range that is not one, more than a million wavelengths, a chip plan whose length is not the side's layer count, a chip glass that resolves to nothing, or a design that names a material that resolves to nothing
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('H L');
   * const run = design.processSteps(400, 800, { step: 5 });
   * const at = run.wavelength.indexOf(550);
   * for (const s of run.steps) console.log('step', s.step, s.material, 'T at 550 nm', s.values[at].toFixed(4));
   */
  processSteps(...args) {
    const [[start, end], options] = trailingOptions("processSteps", args, ["start", "end"]);
    const words = { method: "processSteps", call: "processSteps", hidden: ["from", "to"] };
    const given = checkOptions("processSteps", options, ["step", "side", "otherSide", "quantity", "angle", "pol", "chips"]);
    return worded(words, () => processSteps(this._data, defined({ ...given, from: start, to: end })));
  }
  /**
   * Writes the files the Process Exporter window's Save writes for a run
   * into a folder: one .res file a step (01.res, 02.res, ...), or CSV or
   * text files, one a step or one table a run, each spectrum as
   * processSteps() computes it. On witness chips each chip's files go in a
   * folder of its own inside it. A file of the same name already there is
   * replaced, as Save replaces it.
   *
   * @param folder The folder the files go in, which must be there.
   * @param [start=400] The first wavelength written, nm.
   * @param [end=1100] The last wavelength written, nm, above `start`.
   * @param [options] processSteps()'s options, and these.
   * @param [options.format='res'] `'res'`, `'csv'` or `'txt'`. A .res file has one layout, which the options below do not change.
   * @param [options.files='step'] `'step'`, one file a step, or `'table'`, one file a run with a column a step.
   * @param [options.header='layers'] `'layers'`, the .res header with its layer table; `'conditions'`, the lines Measured Spectra's import reads back; or `'none'`.
   * @param [options.delimiter=','] `','`, `';'`, a tab or a space.
   * @param [options.scale='percent'] `'percent'` or `'fraction'`.
   * @param [options.decimals=5] The decimals of each value, a whole number from 0 to 12.
   * @param [options.decimalMark='.'] `'.'` or `','`; a comma takes a delimiter other than a comma.
   * @returns The paths of the files written, in run order.
   * @throws what processSteps() throws, an output option or value it does not take, a folder that is not there, or a side with no layers to deposit
   * @example
   * const fs = require('fs'), path = require('path'), os = require('os');
   * const design = tf.newDesign('AR');
   * design.stack('H L');
   * const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'process-'));
   * console.log(design.exportProcess(folder, 400, 800, { step: 1 }));
   */
  exportProcess(folder, ...args) {
    const [[start, end], options] = trailingOptions("exportProcess", args, ["start", "end"]);
    const words = { method: "exportProcess", call: "exportProcess", hidden: ["from", "to"] };
    const given = checkOptions("exportProcess", options, [
      "step",
      "side",
      "otherSide",
      "quantity",
      "angle",
      "pol",
      "chips",
      "format",
      "files",
      "header",
      "delimiter",
      "scale",
      "decimals",
      "decimalMark"
    ]);
    return worded(words, () => exportProcess(this._data, folder, defined({ ...given, from: start, to: end })));
  }
  /**
   * Whether each layer of one side can be stopped on an optical monitor, as
   * the Monitor Worksheet window works it out: the layers deposited from
   * the substrate out on witness chips, each chip a short coating of its own
   * from bare chip glass, read in air, each layer `witnessRatio` times its
   * thickness on the part. Each row gives the signal at its chip's
   * wavelength when the layer is cut, the turning points in it, the swing
   * there is to stop on and the thickness a signal error of the monitor's
   * own size costs, flagged past `maxTerminationErrPct` of the layer. Every
   * layer is a row, an empty one included. The chip plan is
   * processSteps()'s `chips`: processSteps() given the same `chips` gives
   * the Process Exporter's spectra of these chips, and needs them given,
   * `{}` for 3 layers to a chip, as without `chips` it runs on the part. A
   * plan given here does not reach the window or the Report. The design's
   * cone of incidence is not used.
   *
   * @param [options]
   * @param [options.side] `'front'` or `'back'`, the side deposited. Without it, the front, or the back of a design coated on the back alone; the window has the front alone.
   * @param [options.quantity='T'] `'T'` or `'R'`, what the monitor reads.
   * @param [options.angle=0] The angle of incidence on the chip, degrees in air, 0 up to but not including 90.
   * @param [options.pol='avg'] `'avg'`, `'s'` or `'p'`.
   * @param [options.chips] The chip plan, `{ layersPerChip, plan, glass, witnessRatio }`, each optional: `plan` a chip number for each layer of the side from the substrate out, empty layers included, in place of `layersPerChip` layers to a chip (3 without either); `glass` the chip glass by id, the substrate without it; `witnessRatio` the witness thickness over the part's, from 0.05 to 10, 1 without it.
   * @param [options.wavelengths] The monitor wavelengths, nm: `'auto'`, the window's Auto button, each chip at the reference wavelength or one of 25 from 0.7 to 1.3 times it, whichever its worst layer stops most closely at, to the whole nm; a number, every chip there, as Set all does; or a list of one for each layer of the side from the substrate out, empty layers included, a chip read at the one given for its first layer. Without it, every chip at the design's reference wavelength.
   * @param [options.signalErrorPct=0.3] The monitor's signal error, % of the reading, from 0.001 to 50.
   * @param [options.noiseFloorPct=0.1] The monitor's noise floor, % of full scale, from 0 to 10.
   * @param [options.maxTerminationErrPct=1] The termination error a layer is flagged past, % of its thickness, from 0.01 to 100.
   * @returns An object: `mode`, the side deposited; `rows`, one per layer in deposition order; `chips`, one per chip in the order it enters the run, each `{ chip, wavelength, initialLevel, steps }`, its wavelength in nm, its bare reading and the steps on it; and `runLength`, the run's optical thickness on the witnesses in quarter waves at the reference wavelength, the length of the window's chart. Each row is `{ step, layer, chip, onChip, material, wavelength, thickness, signal, turningPoints, amplitude, swingIn, swingOut, cutoffRatio, terminationError, crystal, initialLevel, poor, strategy, curve }`: step from 1; layer its Design Editor number from 1 next to the substrate, the same as step; chip its chip number and onChip its place on that chip from 1; material by id; wavelength the chip's, nm; thickness the witness's, nm; signal the reading when the layer is cut, a fraction of 1 (the window shows %); turningPoints how many lie inside the layer; amplitude the swing from the reading the cut is taken against, the last turning point at or before the cut on the chip or else the chip's bare reading, to the next turning point, null with none after the cut; swingIn and swingOut the swing from that reading to the layer's start and to the cut, fractions of 1; cutoffRatio swingOut over amplitude, or null; terminationError the thickness a signal error of the monitor's own size leaves, nm, null for a layer cut on time and Infinity where the signal has no slope or turn to read; crystal the part's thickness, nm, which a quartz monitor runs to (the window shows kÅ); initialLevel the chip's bare reading on its first layer, null on the others; poor true when the layer has no turning point after its cut or its termination error is past the budget; strategy `'turning'`, `'level'` or `'time'`, how the layer is cut; curve `{ thickness, signal }`, the reading against the layer's own thickness on the chip, nm, from 0 to 1.35 quarter waves of the layer past the cut, beyond the next turning point where there is one.
   * @throws an option it does not take or a value an option cannot take, a chip plan or a list of wavelengths whose length is not the side's layer count, a chip glass that resolves to nothing, a design that names a material that resolves to nothing, or a material with no refractive index at the reference wavelength or at a chip's wavelength, named by id
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('H L H L');
   * const sheet = design.monitorWorksheet({ chips: { layersPerChip: 2 }, wavelengths: 'auto' });
   * for (const r of sheet.rows) console.log('step', r.step, 'chip', r.chip, 'at', r.wavelength, 'nm: error', r.terminationError?.toFixed(2), 'nm', r.poor ? 'flagged' : '');
   */
  monitorWorksheet(options) {
    return worded({ method: "monitorWorksheet", call: "monitorWorksheet" }, () => monitorWorksheet(this._data, optionsOf("monitorWorksheet", options)));
  }
  /**
   * Puts the layers of a COAT record of a Zemax OpticStudio COATING.DAT
   * file on one side of the design, as the Zemax Coatings window's Import
   * to front coating puts them on the front: a relative thickness converted
   * at `wavelength` with the index the file gives. A COAT lists its layers
   * from the incident medium, so on the back they go in reversed. The
   * side's layers are replaced; the media and the substrate stay the
   * design's. Each layer's material takes the id an import in the app gives
   * it, in the catalog of the file, and the design carries its definition,
   * so it computes and saves with it: nothing is written to a catalog. On a
   * computer where the app imported the file before, the ids are that
   * catalog's and the materials it holds are used, edits included;
   * otherwise each import draws a new random part of the catalog id, as a
   * first import does.
   *
   * @param path The file, by its full path. A relative path is taken as `tf.openDesign()` takes it.
   * @param [options]
   * @param [options.coating] The COAT record, by its name or its place among the file's coatings from 0; without it, the first stack of layers.
   * @param [options.wavelength=550] λ₀, nm, at which a thickness the file gives in waves is converted to nm.
   * @param [options.side] `'front'` or `'back'`; without it, the front, or the back of a design coated on the back alone.
   * @returns The layers left out, each with why: a material the file does not define, or a relative thickness whose material it gives no index for.
   * @throws a file that cannot be read or holds neither a MATE record nor a coating, a coating the file does not hold or one that is not a stack of layers, one none of whose layers converts, a side the Design Editor does not let you edit, an option it does not take or a value an option cannot take
   * @example
   * const file = require('path').join(require('os').homedir(), `COATING-${Date.now()}.DAT`);
   * require('fs').writeFileSync(file, 'MATE MGF2\n0.4 1.39 0\n0.8 1.38 0\nMATE AL2O3\n0.4 1.68 0\n0.8 1.66 0\nCOAT AR\nMGF2 0.25 0\nAL2O3 0.25 0\n');
   * const design = tf.newDesign('AR');
   * console.log(design.importZemaxCoating(file));
   * for (const layer of design.layers) console.log(layer.material, layer.thickness.toFixed(2), 'nm');
   */
  importZemaxCoating(path, options) {
    const { design, warnings } = worded({ method: "importZemaxCoating", call: "importZemaxCoating" }, () => importZemaxCoating(this._data, path, options));
    this._data = design;
    return warnings;
  }
  /**
   * Puts the layers of a CODE V coating file, a .seq or a .mul, on one side
   * of the design, as the CODE V Coatings window's Import to front coating
   * and Import to back coating put them: physical thickness in nm, a layer
   * of code 100 locked. The file lists its layers from the incident medium,
   * so on the back they go in reversed. The side's layers are replaced; the
   * media and the substrate stay the design's, and the file's INC and SUB
   * are not taken. The materials are carried in the design under the ids an
   * import in the app gives them, as importZemaxCoating() carries them.
   *
   * @param path The file, by its full path; a name ending in .mul is read as a saved .mul, any other as commands. A relative path is taken as `tf.openDesign()` takes it.
   * @param [options]
   * @param [options.side] `'front'` or `'back'`; without it, the front, or the back of a design coated on the back alone.
   * @returns What the reader and the conversion noted, as tf.readCodevCoating() and the window's report give it.
   * @throws a file that cannot be read, or that does not enter a stack the reader can read, a side the Design Editor does not let you edit, an option it does not take or a value an option cannot take
   * @example
   * const file = require('path').join(require('os').homedir(), `ar-${Date.now()}.seq`);
   * require('fs').writeFileSync(file, "MUL\nMDA\nPHT Y\nTIT 'AR'\nWLG 400 700 50\nREF 550\nCOA 99.6 100 1.38\nCOA 59.8 0 2.3\nSUB 1.52\nEND\nMEX\n");
   * const design = tf.newDesign('AR');
   * console.log(design.importCodevCoating(file));
   * for (const layer of design.layers) console.log(layer.material, layer.thickness, 'nm', layer.locked ? 'locked' : '');
   */
  importCodevCoating(path, options) {
    const { design, warnings } = worded({ method: "importCodevCoating", call: "importCodevCoating" }, () => importCodevCoating(this._data, path, options));
    this._data = design;
    return warnings;
  }
  /**
   * The spectrum of the design with graded interlayers at its interfaces,
   * against the design as it stands, as the Inhomogeneities window computes
   * it: each interlayer is put in between the two materials that meet at
   * its interface, adding its thickness to the coating, and is cut into
   * slices of one index each, the share of the second material rising along
   * its profile, n and k mixed in proportion. What it is computed on
   * follows the design's `sides` and `scoreOn`, as a spectrum does, unless
   * `side` is given, and a design under a cone of incidence is averaged over
   * its cone, as the window averages it. A side with no layers has no
   * interface, and gives its bare surface.
   *
   * Interface k of a side is the top of its layer k, numbered from the
   * substrate as `layers` numbers them: 0 is the substrate's surface and N,
   * on a side of N layers, the surface that meets the medium. A layer of
   * 0 nm keeps its number and its interfaces. On the front the grading runs
   * from the material farther from the substrate to the nearer one, and on
   * the back from the nearer to the farther, as the window grades them; a
   * linear or sigmoid profile reads the same either way. When the design has
   * a specification, `specification` is its verdict with the interlayers
   * in, as the badge under the window's chart reads it. A design with more
   * than one environment is computed in environment 1, its own media,
   * substrate and layers, unless `env` names another; the verdict judges
   * every environment that is on.
   *
   * @param [options]
   * @param [options.interlayers=[]] One row per interlayer, each `{ side, interface, thickness, profile, slices }`: `side` `'front'` or `'back'`, the side computed, or the coated side on a whole part coated on one side, and given on each row of a whole part coated on both sides; `interface` from 0, the substrate's surface, to the side's layer count; `thickness` in nm, 0 or more, 5 when left out; `profile` `'linear'`, `'parabolic'`, `'invParabolic'`, `'exponential'` or `'sigmoid'`, `'linear'` when left out; `slices` a whole number, 2 or more, 10 when left out. One row to an interface.
   * @param [options.start=400] The first wavelength, nm.
   * @param [options.end=800] The last wavelength, nm, above `start`.
   * @param [options.step=0.5] The wavelength step, nm.
   * @param [options.angle=0] The angle of incidence, degrees in the incident medium, 0 up to but not including 90.
   * @param [options.side] `'front'`, `'back'` or `'total'`, the whole part. Without it, what the design is scored on.
   * @param [options.env] The environment computed, by its number from 1 or its id, whether it is on or off; or `'all'` for the spectra of each environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns An Inhomogeneities; with `env: 'all'`, an array of them, one per environment, each with its `environment`.
   * @throws an option it does not take, a range that is not one, an angle outside 0 to 90, a side it does not have, more than a million wavelengths, a row with a field it does not have, a row for a side not computed or with no side on a whole part coated on both sides, an interface the side does not have or one another row names, a thickness below 0, a profile it does not have, slices that are not a whole number of 2 or more, a design that names a material that resolves to nothing, or an environment the design does not have
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const r = design.inhomogeneities({ interlayers: [{ interface: 4, thickness: 3, profile: 'sigmoid' }], start: 450, end: 650, step: 1 });
   * console.log(r.interlayers[0].materials.join(' to '), 'adds', r.addedThickness, 'nm; R at 550 nm', r.homogeneous.R.at(550).toFixed(5), 'becomes', r.graded.R.at(550).toFixed(5));
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * const wet = design.inhomogeneities({ interlayers: [{ interface: 4, thickness: 3, profile: 'sigmoid' }], start: 450, end: 650, step: 1, env: 2 });
   * console.log(wet.environment.name, 'R at 550 nm', wet.homogeneous.R.at(550).toFixed(5), 'becomes', wet.graded.R.at(550).toFixed(5));
   */
  inhomogeneities(options) {
    const answer = worded({ method: "inhomogeneities", call: "inhomogeneities" }, () => inhomogeneities(this._data, options));
    return madeIn(this._data, options?.env, answer, (found, environment) => new Inhomogeneities(found, environment));
  }
  /**
   * The specular R and T of the design with rough interfaces, against the
   * smooth design, as the Roughness / Scattering window computes them: each
   * rough interface becomes a transition layer 2σ thick, σ the rms
   * roughness. Short range is a graded layer whose n and k run in a
   * straight line from one material to the other, and loses no light; long
   * range is one layer whose extinction coefficient stands for the light
   * scattered out of the specular beams, derived for one surface at normal
   * incidence, so at an angle, under a cone or in a multilayer it is an
   * estimate. What it is computed on follows the design's `sides` and
   * `scoreOn`, as a spectrum does, unless `side` is given, and a design
   * under a cone of incidence is averaged over its cone, as the window
   * averages it.
   *
   * Interface k of a side is the top of its layer k, numbered from the
   * substrate as `layers` numbers them: 0 is the substrate's surface and N,
   * on a side of N layers, the surface that meets the medium. A side with
   * no layers, or none thicker than 0 nm, has no interface, and gives its
   * bare surface, on its own or on the whole part. A transition layer
   * takes its thickness out of the layer beneath its interface, and the
   * substrate is not thinned; a layer thinner than 2σ is set to 0 nm and
   * listed in `thinned`. A layer of 0 nm is not in the coating: the σ set
   * on its top is not used, and the layer beneath it meets the next layer
   * there is, at the interface on top of the layer beneath. A design with
   * more than one environment is computed in environment 1, its own media,
   * substrate and layers, unless `env` names another.
   *
   * @param [options]
   * @param [options.sigma=1] The rms roughness of every interface, nm, 0 or more.
   * @param [options.range='long'] The kind of roughness of every interface: `'short'` or `'long'`.
   * @param [options.interfaces=[]] The interfaces that differ from `sigma` and `range`, one row each, `{ side, interface, sigma, range }`, as the per-interface editor sets them: `side` `'front'` or `'back'`, the side computed, or the coated side on a whole part coated on one side, and given on each row of a whole part coated on both sides; `interface` from 0, the substrate's surface, to the side's layer count; `sigma` and `range` as above, the call's own when left out. One row to an interface. One rough interface alone is `sigma: 0` with that interface listed.
   * @param [options.start=400] The first wavelength, nm.
   * @param [options.end=800] The last wavelength, nm, above `start`.
   * @param [options.step=0.5] The wavelength step, nm.
   * @param [options.angle=0] The angle of incidence, degrees in the incident medium, 0 up to but not including 90.
   * @param [options.side] `'front'`, `'back'` or `'total'`, the whole part. Without it, what the design is scored on.
   * @param [options.env] The environment computed, by its number from 1 or its id, whether it is on or off; or `'all'` for the spectra of each environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns A Roughness; with `env: 'all'`, an array of them, one per environment, each with its `environment`.
   * @throws an option it does not take, a range that is not one, an angle outside 0 to 90, a side it does not have, more than a million wavelengths, a σ below 0 or a kind other than `'short'` or `'long'`, a row with a field it does not have, a row for a side not computed or with no side on a whole part coated on both sides, an interface the side does not have or one another row names, a design that names a material that resolves to nothing, or an environment the design does not have
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * const r = design.roughness({ sigma: 0, interfaces: [{ interface: 9, sigma: 3 }], start: 400, end: 700, step: 1 });
   * console.log('R at 550 nm', r.smooth.R.at(550).toFixed(5), 'becomes', r.rough.R.at(550).toFixed(5), '; loss', (r.loss.at(550) * 1e6).toFixed(1), 'ppm');
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const one of design.roughness({ sigma: 2, start: 400, end: 700, step: 1, env: 'all' })) console.log(one.environment.number, one.environment.name, 'loss at 550 nm', (one.loss.at(550) * 1e6).toFixed(1), 'ppm');
   */
  roughness(options) {
    const answer = worded({ method: "roughness", call: "roughness" }, () => roughness(this._data, options));
    return madeIn(this._data, options?.env, answer, (found, environment) => new Roughness(found, environment));
  }
  /**
   * The stress each film carries and what the coating does to the part, as
   * the Stress window computes them from the constants on the materials'
   * Mechanical tab, `stressTemperature`, `depositionTemperature` and the
   * substrate's thickness and diameter. A film's stress is tensile
   * positive, and the force is Σ σ·d, the quantity the `STR` merit row
   * reads. The coatings that count follow the design's `sides` and
   * `scoreOn`, as the window and the `STR` row count them. With coatings on
   * both faces the force is F_front − F_back; a coating on one face alone
   * reads the same on the back as on the front. A film whose material
   * states no stress counts as carrying none in the force and the edge
   * shear, as in the `STR` row; its strain energy, the delamination factor
   * of it and of every film below it, the total strain energy and the
   * cracking parameter are null. With the temperatures set, a missing
   * thermal constant does not leave a film's stress null: the stress leaves out
   * the terms that need it, as the `STR` row does. A film whose material
   * states no reference temperature has its intrinsic stress read as that
   * of a film deposited at the deposition temperature, so only the
   * expansion mismatch is added to it; one that states no Young's modulus,
   * Poisson's ratio or expansion coefficient carries its intrinsic stress
   * alone; and a substrate that states no expansion coefficient adds no
   * expansion mismatch to any film. Beyond the stress, a constant a
   * material does not state leaves the quantities that need it null, and
   * `missing` names it. The built-in materials state no constants, so a
   * design of them reads a force of 0. A design with more than one
   * environment is computed in environment 1, its own substrate and layers,
   * unless `env` names another: there the films are the layers as that
   * environment deposits them, on its substrate, and at a temperature of
   * its own the stress temperature moves by its change from environment 1's.
   *
   * @param [options]
   * @param [options.env] The environment computed, by its number from 1 or its id, whether it is on or off; or `'all'` for the stress of each environment that is on, environment 1 when none is. Without it, environment 1.
   * @returns A Stress; with `env: 'all'`, an array of them, one per environment, each with its `environment`.
   * @throws an option it does not take, a design that names a material that resolves to nothing, or an environment the design does not have
   * @example
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.depositionTemperature = 250;
   * design.substrate.diameter = 25.4;
   * const s = design.stress();
   * console.log(s.mode, 'force', s.whole.force, 'N/m;', s.films.length, 'films;', s.missing.length, 'materials missing constants');
   * design.environments.add({ name: 'Dome edge', thicknessFactors: { TiO2: 0.95, SiO2: 0.97 } });
   * for (const one of design.stress({ env: 'all' })) console.log(one.environment.number, one.environment.name, one.films[0].thickness.toFixed(2), 'nm');
   */
  stress(options) {
    const answer = worded({ method: "stress", call: "stress" }, () => stress(this._data, options));
    return madeIn(this._data, options?.env, answer, (found, environment) => new Stress(found, environment));
  }
  /**
   * Refines the layer thicknesses against the merit function, as the
   * Refinement window does; no layer is added or taken out. The design then
   * holds the refined layers, or, when the run is stopped, the layers it
   * had. The layers it moves follow the design's `sides`.
   *
   * @param [options]
   * @param [options.method='dls'] The method: an id from the API Reference's table of refine methods, such as `'dls'`, `'cg'` or `'de'`; `'all'` for each of them in turn; or a list of ids tried one by one from the same start, keeping the best. The Refinement window opens with `'sqp'` until you pick another method in it.
   * @param [options.maxIter] Maximum cycles per method and per DLS restart. Omit for automatic convergence with one method or the comparison budgets with several methods.
   * @param [options.nRestarts] The restarts of a multi-start method.
   * @param [options.perturbPct] How far a multi-start method moves each thickness at a restart, %.
   * @param [options.seed] The number the random draws of a method that makes them start from, a whole number from 1 to 2^32 - 1; the same seed, design and settings repeat the run. Without it, a fresh one, which the result reports.
   * @param [options.threads] Maximum native workers for optical samples, DE candidates and DLS restarts. Omit to use the available CPUs.
   * @param [options.progress] A function called with a Progress each time the run reports. An error it throws ends the run, which then rejects with it, the design as it was.
   * @param [options.stop] An AbortSignal; aborting its AbortController ends the run, which then leaves the design as it was.
   * @returns A promise of a RunResult.
   * @throws a design with no merit function, a method or setting the run does not know, or a value it cannot take
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * const run = await design.refine({ method: 'dls', maxIter: 50, progress: p => console.log(p.iteration, p.merit) });
   * console.log(run.merit, run.stopReason);
   */
  async refine(options) {
    const { method = "dls", progress, stop, ...settings } = optionsOf("refine", options);
    const control = hooksFor(progress, stop, () => runHooks("refine"));
    return this._run("refine", refine, { ...settings, method }, control);
  }
  /**
   * Grows or restructures the design against its merit function with a
   * synthesis method, inserting materials from a pool, as the method's
   * window does. The design then holds the run's answer, or, when the run is
   * stopped, the layers it had. Each method's settings, with their
   * defaults, are in the API Reference under synthesize; a setting left out
   * takes its default.
   *
   * On a design with more than one environment the run scores every
   * environment that is on, each with its own media, substrate, layers,
   * cone, other side and temperature, as design.merit.value does. A floor
   * taken from an MNT row is the row's target divided by the smallest
   * factor below 1 by which an environment it is scored in scales the
   * layers of a material of the layers or the pool, its thickness factor
   * times the change its temperature makes, and a ceiling taken from an MXT
   * row the target divided by the largest factor above 1.
   *
   * @param method `'needle'`, `'ge'` (Gradual Evolution) or `'structural'`.
   * @param pool The materials the run may insert, by id, none twice.
   * @param [options]
   * @param [options.maxLayers] The most layers the design may grow to.
   * @param [options.targetMF] The merit at which the run stops.
   * @param [options.refineIter] The refinement steps after each insertion.
   * @param [options.threads] How many candidates are refined as one batch; the answer depends on it.
   * @param [options.seed] Structural: the number its random draws start from.
   * @param [options.dMin] Any other setting of the method, such as `dMin`.
   * @param [options.progress] A function called with a Progress each time the run reports. An error it throws ends the run, which then rejects with it, the design as it was.
   * @param [options.stop] An AbortSignal; aborting its AbortController ends the run, which then leaves the design as it was.
   * @returns A promise of a RunResult.
   * @throws a design with no merit function, a method or setting the run does not know, a value it cannot take, or a pool material id that resolves to nothing
   * @example
   * const design = tf.newDesign('AR');
   * design.layers.append('SiO2', 100);
   * design.merit.add('RAV', 420, 680, { target: 0 });
   * const run = await design.synthesize('needle', ['TiO2', 'SiO2'], { maxLayers: 12 });
   * console.log(run.stopReason, design.layers.length, 'layers, merit', run.merit);
   */
  async synthesize(method, pool, options) {
    const { progress, stop, ...settings } = optionsOf("synthesize", options);
    const control = hooksFor(progress, stop, () => runHooks(method));
    return this._run("synthesize", synthesize, { method, pool, settings }, control);
  }
  /**
   * Monte Carlo trials of the design with random layer errors, as the Monte
   * Carlo window runs them: the spread of one quantity over a range of
   * wavelengths, computed on what the design's `sides` and `scoreOn` say.
   * With the design's specification, the share of trials that meet it is
   * counted too. A design with more than one environment is computed in
   * environment 1, its own media and substrate, unless `env` names another;
   * each environment sees every trial's coating with its own media,
   * substrate, thickness factors and material swaps, and a trial meets the
   * specification when every enabled check passes in every environment it
   * is judged in. The design is not changed.
   *
   * @param start The first wavelength, nm.
   * @param end The last wavelength, nm, above `start`.
   * @param [options]
   * @param [options.runs=100] How many trials.
   * @param [options.threads] Maximum parallel trial workers. Default: up to 16 available CPU threads.
   * @param [options.step=1] The wavelength step, nm.
   * @param [options.quantity='R'] `'R'`, `'T'` or `'A'`.
   * @param [options.angle=0] The angle of incidence, degrees in the incident medium.
   * @param [options.polarization='avg'] `'avg'`, `'s'` or `'p'`.
   * @param [options.thicknessRelPct=1] The thickness error, % of each layer.
   * @param [options.thicknessAbsNm=0] A thickness error in nm added to every layer's.
   * @param [options.indexRe=0] The error on n, an absolute amount: one standard deviation with `'gaussian'`, a bound with `'uniform'` and `'truncated'`.
   * @param [options.indexIm=0] The error on k, an amount as `indexRe` is on n; k does not go below 0.
   * @param [options.distribution='gaussian'] `'gaussian'`, `'uniform'` or `'truncated'` (a bound at three standard deviations).
   * @param [options.seed] The number the draws start from, a whole number from 1 to 2^32 - 1; the same seed and settings repeat the run. Without it, a fresh one, which the result reports.
   * @param [options.progress] A function called with a Progress (`trial` and `total`) as the trials go. An error it throws ends the run, which then rejects with it.
   * @param [options.stop] An AbortSignal; aborting its AbortController ends the run, which then answers with the trials it made.
   * @param [options.env] The environment whose spread is computed, by its number from 1 or its id, whether it is on or off; or `'all'` for one spread per environment that is on, environment 1 when none is, all from the same trials. Without it, environment 1.
   * @returns A promise of a MonteCarlo; with `env: 'all'`, of an array of them, one per environment, each with its `environment`.
   * @throws an environment computed with no layer the trials can change on the side it is scored on, a setting it does not take, a value outside its range, a design that names a material that resolves to nothing, or an environment the design does not have
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * const mc = await design.monteCarlo(400, 700, { runs: 50, step: 5, thicknessRelPct: 2, seed: 1 });
   * console.log('Largest spread of R:', Math.max(...mc.stdev));
   * design.environments.add({ name: 'Under water', incidentMedium: 'H2O' });
   * for (const one of await design.monteCarlo(400, 700, { runs: 50, step: 5, seed: 1, env: 'all' })) console.log(one.environment.number, one.environment.name, Math.max(...one.stdev));
   */
  async monteCarlo(start, end, options) {
    const { progress, stop, ...settings } = optionsOf("monteCarlo", options);
    const control = hooksFor(progress, stop, () => ["onProgress"]);
    const mode = resolveEvalMode(this._data);
    const scored = (environment) => environment ? environmentMode(this._data, environment.id, mode) : mode;
    const words = { method: "monteCarlo", call: "monteCarlo", hidden: ["from", "to"], extra: ["progress", "stop"] };
    const run = () => worded(words, () => monteCarlo(this._data, { ...defined(settings), from: start, to: end }, control.hooks));
    return madeIn(this._data, settings.env, await ended(control, run), (found, environment) => new MonteCarlo(found, scored(environment), mode, environment));
  }
  /** Draw and retain the trials once for spectrum, electric field and group delay analyses. */
  async sampleMonteCarlo(options) {
    const { progress, stop, ...settings } = optionsOf("sampleMonteCarlo", options);
    const control = hooksFor(progress, stop, () => ["onProgress"]);
    const words = { method: "sampleMonteCarlo", call: "sampleMonteCarlo", extra: ["progress", "stop"] };
    const sampled = await ended(control, () => worded(words, () => sampleMonteCarlo(this._data, defined(settings), control.hooks)));
    return new MonteCarloRun(sampled);
  }
  /**
   * How much the merit moves when each layer's thickness is off, as the
   * Layer Sensitivity window ranks the layers: each layer is made thicker
   * and thinner by a step, and the mean change of the merit is its score.
   * The merit here leaves out the MNT and MXT rows. On a design with more
   * than one environment the step is made on the recipe thickness and seen
   * in an environment as f·(d ± step), f the thickness factor of the
   * layer's material there times the change the environment's temperature
   * makes.
   *
   * @param [options]
   * @param [options.step='nm'] How the step is given: `'nm'`, `deltaNm` for every layer, or `'percent'`, `relPct` % of each layer.
   * @param [options.deltaNm=1] The step, nm, with step `'nm'`.
   * @param [options.relPct=1] The step, % of each layer, with step `'percent'`.
   * @param [options.includeLocked=false] `true` scores the locked layers too.
   * @param [options.env] The environment whose merit is probed, by its number from 1 or its id, whether it is on or off: the rows scored there, on the design it computes; or `'all'`, the merit over every environment that is on, √((1/N) Σ MF_k²). Without it, environment 1.
   * @returns A LayerSensitivity.
   * @throws a design with no merit function, a step other than `'nm'` or `'percent'`, a value a setting cannot take, or an environment the design does not have
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * for (const row of design.layerSensitivity({ deltaNm: 2 }).rows) console.log(row.side, row.number, row.material, row.sensitivity);
   * design.environments.add({ name: 'Dome edge', thicknessFactors: { TiO2: 0.95 } });
   * console.log('merit over both environments:', design.layerSensitivity({ deltaNm: 2, env: 'all' }).merit);
   */
  layerSensitivity(options) {
    const { step = "nm", ...others } = checkOptions("layerSensitivity", options, ["step", "deltaNm", "relPct", "includeLocked", "env"]);
    requireValue("layerSensitivity", "step", step, (kind) => Object.hasOwn(STEPS, kind), "'nm' or 'percent'");
    const ranked = worded(
      { method: "layerSensitivity", call: "layerSensitivity" },
      () => layerSensitivity(this._data, { ...others, mode: STEPS[step] })
    );
    return new LayerSensitivity(ranked, (this._data.frontLayers || []).length, resolveEvalMode(this._data));
  }
  /**
   * A copy of the design, which changes apart from it.
   *
   * @returns A Design.
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * design.merit.add('RAV', 450, 650, { target: 0 });
   * const before = design.copy();
   * await design.refine({ method: 'dls', maxIter: 20 });
   * console.log('Merit', before.merit.value, 'before,', design.merit.value, 'after');
   */
  copy() {
    return new _Design(JSON.parse(JSON.stringify(this._data)));
  }
  /**
   * Writes the design to a .tfs file as TFStudio saves it, with the
   * materials it uses that are not built in carried inside the file.
   *
   * @param path The file to write, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @param [options]
   * @param [options.overwrite=false] `true` writes over a file that is there.
   * @throws a file that is there, without `overwrite: true`
   * @example
   * const file = require('path').join(require('os').homedir(), `mirror-${Date.now()}.tfs`);
   * const design = tf.newDesign('Mirror');
   * design.stack('(HL)^4 H');
   * design.save(file);
   * console.log('Saved', file);
   */
  save(path, options) {
    worded({ method: "save", call: "saveDesign" }, () => saveDesign(this._data, path, options));
  }
  _setup(options) {
    this._data = worded({ call: "setDesignSetup", names: SETUP_NAMES }, () => setDesignSetup(this._data, options));
  }
  // Makes the run `run` with `request` for the method `method`, and returns
  // how it ended. The design then holds the run's answer, unless the run was
  // stopped or the progress function threw, which leave it as it was.
  async _run(method, run, request, control) {
    const mode = resolveEvalMode(this._data);
    const answer = await ended(control, () => worded({ method, call: method, extra: ["progress", "stop"] }, () => run(this._data, request, control.hooks)));
    if (answer.result.stopReason !== "stopped") this._data = answer.design;
    return new RunResult(answer.result, mode);
  }
  // What console.log prints for a design.
  [inspect18.custom]() {
    return `<Design '${this.name}' on ${this.substrate.material}: ${this.layers.length} front layers, ${this.backLayers.length} back layers, sides ${this.sides}>`;
  }
};

// src/api/objects/studio.js
import { inspect as inspect20 } from "node:util";

// src/api/objects/materialDispersion.js
import fs12 from "node:fs";
import { inspect as inspect19 } from "node:util";

// src/utils/materials/materialDispersionSpectrum.js
var CDC_SIGNIFICANT_FIGURES = 5;
function materialDispersionColumns(text, lambdaAxis, outsideLabel, outside) {
  return [
    { key: "lambda", label: lambdaAxis, align: "left", fmt: (value) => value.toFixed(2) },
    ...outside ? [{ key: "outside", label: outsideLabel, align: "left", fmt: (value) => value || "" }] : [],
    { key: "phase", label: text.phaseAxis, fmt: (value) => value.toFixed(2) },
    { key: "gd", label: text.gdAxis, fmt: (value) => value.toFixed(3) },
    { key: "gdd", label: text.gddAxis, fmt: (value) => value.toFixed(3) },
    {
      key: "cdc",
      label: text.cdcAxis,
      fmt: (value) => Number.isFinite(value) ? toSignificantFigures(value, CDC_SIGNIFICANT_FIGURES) : ""
    },
    { key: "tod", label: text.todAxis, fmt: (value) => value.toFixed(3) },
    { key: "groupIndex", label: "n\u1D67", fmt: (value) => value.toFixed(6) }
  ];
}

// src/api/objects/materialDispersion.js
var CURVES2 = ["phase", "gd", "gdd", "cdc", "tod", "groupIndex"];
function cell8(value) {
  if (value == null) return "";
  return typeof value === "number" ? String(value) : String(value).replace(/,/g, ";");
}
var MaterialDispersion = class {
  constructor(result) {
    this._result = result;
    this._curves = Object.fromEntries(CURVES2.map((key) => [key, curveOf(result[key], result.wavelength)]));
  }
  /**
   * The slab's thickness, mm.
   *
   * @example
   * console.log(tf.materials.get('BK7').dispersion().thickness, 'mm');
   */
  get thickness() {
    return this._result.thickness;
  }
  /**
   * The wavelengths, nm: the window's grid, with a sample on each table
   * knot in range.
   *
   * @example
   * console.log(tf.materials.get('BK7').dispersion(700, 900).wavelength.length, 'wavelengths');
   */
  get wavelength() {
    return this._result.wavelength;
  }
  /**
   * The phase φ = −(d/c)·ω·n, degrees, a Curve.
   *
   * @example
   * const d = tf.materials.get('BK7').dispersion(700, 900);
   * console.log('phase from', d.phase.min().toFixed(0), 'to', d.phase.max().toFixed(0), 'degrees');
   */
  get phase() {
    return this._curves.phase;
  }
  /**
   * The group delay, fs, a Curve.
   *
   * @example
   * const d = tf.materials.get('BK7').dispersion(700, 900);
   * console.log('GD of 1 mm of BK7 at 800 nm:', d.gd[d.wavelength.indexOf(800)].toFixed(1), 'fs');
   */
  get gd() {
    return this._curves.gd;
  }
  /**
   * The GDD, fs², a Curve.
   *
   * @example
   * const d = tf.materials.get('BK7').dispersion(700, 900);
   * console.log('GDD of 1 mm of BK7 at 800 nm:', d.gdd[d.wavelength.indexOf(800)].toFixed(2), 'fs²');
   */
  get gdd() {
    return this._curves.gdd;
  }
  /**
   * The CDC, GDD · 2πc/λ², fs/nm, a Curve, with the sign of GDD; the
   * slope of group delay against wavelength, dGD/dλ, is its negative.
   *
   * @example
   * const d = tf.materials.get('BK7').dispersion(700, 900);
   * console.log('CDC of 1 mm of BK7 at 800 nm:', d.cdc[d.wavelength.indexOf(800)].toFixed(4), 'fs/nm');
   */
  get cdc() {
    return this._curves.cdc;
  }
  /**
   * The TOD, fs³, a Curve.
   *
   * @example
   * const d = tf.materials.get('BK7').dispersion(700, 900);
   * console.log('TOD of 1 mm of BK7 at 800 nm:', d.tod[d.wavelength.indexOf(800)].toFixed(2), 'fs³');
   */
  get tod() {
    return this._curves.tod;
  }
  /**
   * The group index n − λ·dn/dλ, a Curve.
   *
   * @example
   * const d = tf.materials.get('BK7').dispersion(700, 900);
   * console.log('group index of BK7 at 800 nm:', d.groupIndex[d.wavelength.indexOf(800)].toFixed(5));
   */
  get groupIndex() {
    return this._curves.groupIndex;
  }
  /**
   * For each wavelength, the material's name where its value was taken
   * outside the material's data, held at the edge or extrapolated, or
   * `null`.
   *
   * @example
   * const d = tf.materials.get('TiO2').dispersion(300, 1100);
   * console.log(d.outside.filter(Boolean).length, 'wavelengths outside the data');
   */
  get outside() {
    return this._result.outside;
  }
  /**
   * The wavelengths with no value, an array of
   * `{ wavelength, reason, maximumThickness }`. `reason` says why: most
   * often the slab absorbs the light there to an optical depth above 50,
   * and `maximumThickness`, mm, is then the thickness up to which it would
   * have one; it is `null` when no thickness gives one, as where the
   * material's model has no third derivative. The curves are NaN there.
   * Empty when every wavelength has one.
   *
   * @example
   * const d = tf.materials.get('Si').dispersion(400, 1100, { thickness: 1 });
   * console.log(d.masked.length, 'wavelengths with no value; the first', d.masked[0]);
   */
  get masked() {
    return this._result.masked;
  }
  /**
   * The table knots that are wavelengths of the grid, an array of
   * `{ wavelength, gd, gdd, tod, cdc }`, each quantity a pair
   * `[left, right]` of its values on the two sides of the knot; the value
   * the curves hold at that wavelength reads the material averaged across
   * the knot. None is read when the knots are dense against the grid, more
   * than one per 8 points.
   *
   * @example
   * for (const knot of tf.materials.get('TiO2').dispersion().knots.slice(0, 3)) console.log(knot.wavelength, 'nm: GDD', knot.gdd[0].toFixed(3), 'and', knot.gdd[1].toFixed(3), 'fs²');
   */
  get knots() {
    return this._result.knots;
  }
  /**
   * The models the material's n and k come from, as the window names
   * them.
   *
   * @example
   * console.log(tf.materials.get('BK7').dispersion().model);
   */
  get model() {
    return this._result.model;
  }
  /**
   * Writes the curves to a CSV file as the window's Copy CSV writes its
   * table: λ (nm), then Outside data where a value was taken outside the
   * material's data, then Phase φ (°), Group Delay (fs), GDD (fs²),
   * CDC (fs/nm), TOD (fs³) and nᵧ, the group index. A file that is there is
   * written over.
   *
   * @param path The file to write, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @example
   * const file = require('path').join(require('os').homedir(), `bk7-dispersion-${Date.now()}.csv`);
   * tf.materials.get('BK7').dispersion(700, 900).saveCsv(file);
   * console.log('Wrote', file);
   */
  saveCsv(path) {
    const result = this._result;
    const columns = materialDispersionColumns(en_default.gdgdd, en_default.spectralAxis.lambdaShort, en_default.materialRange.outsideColumn, result.outside.some(Boolean));
    const rows = result.wavelength.map((lambda, i) => ({
      lambda,
      outside: result.outside[i] ?? "",
      ...Object.fromEntries(CURVES2.map((key) => [key, result[key][i]]))
    }));
    const lines = [columns.map((column) => column.label), ...rows.map((row) => columns.map((column) => cell8(row[column.key])))];
    fs12.writeFileSync(path, lines.map((line) => line.join(",")).join("\n"), "utf8");
  }
  // What console.log prints for the curves.
  [inspect19.custom]() {
    const { id, thickness, wavelength } = this._result;
    return `<MaterialDispersion ${id}, ${thickness} mm, from ${wavelength[0]} to ${wavelength[wavelength.length - 1]} nm, ${wavelength.length} points>`;
  }
};

// src/api/objects/studio.js
var BUILTIN = "builtin:";
var RANGE_NAMES = { from: "start", to: "end" };
function rangeOptions(method, options, known) {
  const { start, end, ...given } = checkOptions(method, options, [...known, "start", "end"]);
  return { ...given, ...defined({ from: start, to: end }) };
}
var Material = class {
  constructor(found) {
    this._found = found;
  }
  /**
   * The id designs name the material by: a built-in material's short id,
   * such as `TiO2`, which can differ from its name, such as
   * `TiO2 (anatase)`; or `catalog:key` for a material of another catalog. A
   * design may also hold a built-in material as `builtin:TiO2`, the form
   * the Design Editor and stack() write, which tf.materials takes too.
   *
   * @example
   * const design = tf.newDesign('AR');
   * design.layers.append(tf.materials.get('MgF2').id, 95);
   * console.log(design.layers[1].material);
   */
  get id() {
    return this._found.id;
  }
  /**
   * The name the app shows.
   *
   * @example
   * console.log(tf.materials.get('TiO2').name);
   */
  get name() {
    return this._found.name;
  }
  /**
   * The catalog the material is in, `'builtin'` for a built-in one.
   *
   * @example
   * console.log(tf.materials.get('TiO2').catalog);
   */
  get catalog() {
    return this._found.catalog;
  }
  /**
   * n and k of the material, as the Material Dispersion window shows them;
   * outside the range its data cover they are held at the edge value or
   * extrapolated.
   *
   * @param wavelengths One wavelength, nm, or several.
   * @returns `[n, k]` for one wavelength; for several, `[ns, ks]`, an array of n and an array of k, one of each per wavelength.
   * @throws a wavelength of 0 or less
   * @example
   * const [n, k] = tf.materials.get('TiO2').nk(550);
   * const [ns, ks] = tf.materials.get('TiO2').nk([400, 550, 700]);
   * console.log(n, k, ns, ks);
   */
  nk(wavelengths) {
    const one = typeof wavelengths === "number";
    const { nk } = worded({ method: "nk", call: "materialNK" }, () => materialNK(this.id, one ? [wavelengths] : wavelengths));
    const n = nk.map((point) => point.n), k = nk.map((point) => point.k);
    return one ? [n[0], k[0]] : [n, k];
  }
  /**
   * The range of wavelengths the material's data cover, `[first, last]` in
   * nm, or null when it states none, as a formula with no stated range.
   *
   * @example
   * console.log('TiO2 has data from', tf.materials.get('TiO2').range);
   */
  get range() {
    return materialNK(this.id, [550]).rangeNm;
  }
  /**
   * Phase, group delay, GDD, CDC and TOD of light through a slab of the
   * material, and its group index, against wavelength, as the Material
   * Dispersion window computes them: φ = −(d/c)·ω·n of the slab of
   * thickness d and its derivatives against ω, from the material's formula
   * or its table read as the app reads it, so the values are analytic at
   * each wavelength and the phase is absolute. The wavelengths are the
   * window's, 2000 steps over the range and never finer than 0.2 nm, with
   * a sample on each table knot in range. Light the slab absorbs to an
   * optical depth above 50 leaves no value.
   *
   * @param [start=400] The first wavelength, nm.
   * @param [end=1100] The last wavelength, nm, above `start`.
   * @param [options]
   * @param [options.thickness=1] The slab's thickness, mm, from 1e-9 (1 pm) to 100000 (100 m).
   * @returns A MaterialDispersion.
   * @throws an option it does not take, a range that is not one, or a thickness outside 1e-9 to 100000 mm
   * @example
   * const d = tf.materials.get('BK7').dispersion(700, 900, { thickness: 2 });
   * console.log('2 mm of BK7: GDD from', d.gdd.min().toFixed(1), 'to', d.gdd.max().toFixed(1), 'fs²');
   */
  dispersion(...args) {
    const [[start, end], options] = trailingOptions("dispersion", args, ["start", "end"]);
    const words = { method: "dispersion", call: "materialDispersion", hidden: ["from", "to"] };
    const given = checkOptions("dispersion", options, ["thickness"]);
    return new MaterialDispersion(worded(words, () => materialDispersion(this.id, defined({ ...given, from: start, to: end }))));
  }
  // What console.log prints for a material.
  [inspect20.custom]() {
    return `<Material ${this.id} (${this.name}, ${this.catalog})>`;
  }
};
var Materials = class {
  /**
   * The material with this id, or else with this name. A built-in
   * material's id may be given as `builtin:TiO2`, as a layer's material can
   * hold it.
   *
   * @param idOrName The material's id, or its name.
   * @returns A Material.
   * @throws no material with this id or name, or several with this name and none with this id
   * @example
   * console.log(tf.materials.get('TiO2'));
   */
  get(idOrName) {
    const id = typeof idOrName === "string" && idOrName.startsWith(BUILTIN) ? idOrName.slice(BUILTIN.length) : idOrName;
    const found = findMaterials(id);
    const byId = found.filter((m) => m.id === id);
    const exact = byId.length ? byId : found.filter((m) => m.name === idOrName);
    if (exact.length === 1) return new Material(exact[0]);
    if (exact.length) {
      throw new Error(`materials: ${exact.length} materials are named '${idOrName}': take one by its id, ${exact.map((m) => m.id).join(", ")}`);
    }
    throw new Error(`materials: no material has the id or name '${idOrName}'; tf.materials.find('${idOrName}') lists those whose id or name holds it`);
  }
  /**
   * The materials whose id or name holds `text`, in upper or lower case.
   *
   * @param [text=''] The text to look for; empty finds every material.
   * @returns The materials found, each a Material.
   * @example
   * for (const m of tf.materials.find('TiO2')) console.log(m.id, m.catalog);
   */
  find(text = "") {
    return findMaterials(text).map((found) => new Material(found));
  }
  // What console.log prints for the materials.
  [inspect20.custom]() {
    return "<Materials: tf.materials.get(id or name), tf.materials.find(text)>";
  }
};
var TFStudio = class {
  /**
   * In the Script Console, the design open in the app when the script
   * started, a Design, or null when none was open; null in a program. When
   * the script ends, the design left here, whether `tf.design` was changed
   * in place or set to another Design, is applied to the open design as one
   * step Undo takes back, if that design has not changed meanwhile. The open design keeps
   * its name, which is its file's, so nothing is applied when the design
   * holds what it started with but for its name.
   *
   * @example
   * if (tf.design) console.log('The open design is', tf.design.name, 'with', tf.design.layers.length, 'front layers');
   * else console.log('No design is open');
   */
  design = null;
  constructor(info) {
    this._info = info;
    this._materials = new Materials();
  }
  /**
   * What starting TFStudio found, an object: `wasm`, `true` when the
   * WebAssembly kernel loaded, `dataDir`, the data folder whose catalogs
   * it read, or null, and `unreadable`, the catalog files it could not
   * read.
   *
   * @example
   * console.log(tf.info.wasm, tf.info.dataDir);
   */
  get info() {
    return this._info;
  }
  /**
   * The materials of TFStudio's catalogs, a Materials.
   *
   * @example
   * const [n, k] = tf.materials.get('TiO2').nk(550);
   * console.log(n, k);
   */
  get materials() {
    return this._materials;
  }
  /**
   * A new design as the app makes one: a bare substrate in air, with no
   * layers, coated on the front and scored on its coated side.
   *
   * @param [name='New Design'] The design's name.
   * @param [options]
   * @param [options.substrate='BK7'] The substrate material, by id.
   * @param [options.reference=550] The reference wavelength, nm, at which stack formulas count quarter waves.
   * @returns A Design.
   * @throws a material id that resolves to nothing, or a reference wavelength of 0 or less
   * @example
   * const design = tf.newDesign('Mirror 550', { substrate: 'BK7', reference: 550 });
   * console.log(design);
   */
  newDesign(...args) {
    const [[name = "New Design"], options] = trailingOptions("newDesign", args, ["name"]);
    const { substrate = "BK7", reference = 550 } = checkOptions("newDesign", options, ["substrate", "reference"]);
    const words = { method: "newDesign", call: "newDesign", names: { referenceWavelength: "reference" } };
    return new Design(worded(words, () => newDesign({ name, substrate, referenceWavelength: reference })));
  }
  /**
   * A design read from a .tfs file, as File > Open reads it, with the same
   * checks and repairs.
   *
   * @param path The file, by its full path. A relative path is taken from the folder the program was started from: in the Script Console, the folder TFStudio was started from, often its install folder.
   * @returns A Design.
   * @throws a file that cannot be read or does not hold a usable design
   * @example
   * const file = require('path').join(require('os').homedir(), `mirror-${Date.now()}.tfs`);
   * const mirror = tf.newDesign('Mirror');
   * mirror.stack('(HL)^4 H');
   * mirror.save(file);
   * const design = tf.openDesign(file);
   * console.log(design.name, design.layers.length, 'layers, from', file);
   */
  openDesign(path) {
    return new Design(openDesign(path));
  }
  /**
   * How the colour `b` differs from the colour `a`, both as `design.color()`
   * gives them, as the Differences view of the Color Evaluation window gives
   * it: ΔL*, Δa* and Δb*, each b less a; ΔE*ab, the distance between the two
   * in CIE L*a*b*; and ΔE00, CIEDE2000. L*a*b* is relative to the
   * illuminant's white as the observer sees it, so two colours are compared
   * only under one illuminant and one observer. The angle, polarization,
   * side, design and whether each is R or T may differ: a colour against
   * the same one at another angle is how far it shifts.
   *
   * @param a The colour compared against, a Color.
   * @param b The colour compared, a Color.
   * @returns An object: `dL`, `da` and `db`, ΔL*, Δa* and Δb*, each b less a; `dEab`, ΔE*ab, √(ΔL*² + Δa*² + Δb*²); and `dE00`, ΔE00, the CIEDE2000 difference with kL, kC and kH of 1.
   * @throws an a or b that is not a Color, such as the array `env: 'all'` gives
   * @throws two colours under different illuminants or observers
   * @example
   * const design = tf.newDesign('AR');
   * design.stack('(HL)^2');
   * const shift = tf.colorDifference(design.color({ angle: 0 }), design.color({ angle: 45 }));
   * console.log('ΔL*', shift.dL.toFixed(2), 'ΔE*ab', shift.dEab.toFixed(2), 'ΔE00', shift.dE00.toFixed(2));
   */
  colorDifference(a, b) {
    for (const [name, colour] of [["a", a], ["b", b]]) {
      if (!(colour instanceof Color)) {
        throw new Error(`colorDifference: ${name} is a Color, as design.color() gives one; with env 'all' it gives an array of them`);
      }
    }
    return worded({ method: "colorDifference", call: "colorDifference" }, () => colorDifference(a._colour, b._colour));
  }
  /**
   * Reads a spectrum file as the Measured Spectra window's import reads it:
   * a CSV or text table, one curve per column after the wavelength column,
   * or a JCAMP-DX file, one curve per spectrum, each what the window would
   * add to a design. The options take the place of the import panel's
   * settings, which ask only what the file leaves unsaid: an angle or a
   * polarization the file states, in its header lines or in a column's
   * heading, is kept, as in the window.
   *
   * @param path The file, by its full path. A relative path is taken as `openDesign` takes it.
   * @param [options]
   * @param [options.angle] The angle of incidence, degrees, for the curves whose file states none; 0 where neither does.
   * @param [options.pol] `'avg'`, `'s'` or `'p'`, for the curves whose file states none; `'avg'` where neither does. A column headed with its polarization, such as Rs, keeps it, and an A column headed with none is `'avg'`.
   * @param [options.quantity] For a table, `'T'`, `'R'` or `'A'` for every column; without it, what each column's heading says, and T where it says none.
   * @param [options.scale] For a table, how every column's values are written: `'fraction'`, `'percent'` or `'absorbance'`; without it, what the import makes of each column.
   * @param [options.xUnit] For a table, the unit of its wavelength column: `'nm'`, `'um'`, `'cm-1'` or `'eV'`; without it, what the import makes of it.
   * @returns An object: `format`, `'table'` or `'jcamp'`; `fileName`; `xUnit`, the unit a table's wavelengths were read in, or null; `skippedRows`, lines of a table that held no row; and `curves`, each `{ name, quantity, angle, pol, wavelength, values }`, the wavelengths in nm rising and R, T and A as fractions of 1, which `design.compareMeasured()` takes.
   * @throws a file that cannot be read or holds no spectrum the import reads, an option it does not take or a value an option cannot take, or for a JCAMP-DX file an option other than angle and pol
   * @example
   * const file = require('path').join(require('os').homedir(), `scan-${Date.now()}.csv`);
   * require('fs').writeFileSync(file, 'Wavelength (nm),%R\n450,2.1\n550,0.9\n650,1.8\n');
   * const [scan] = tf.readSpectrumFile(file).curves;
   * console.log(scan.name, scan.quantity, scan.wavelength, scan.values);
   */
  readSpectrumFile(path, options) {
    return worded({ method: "readSpectrumFile", call: "readSpectrumFile" }, () => readSpectrumFile(path, options));
  }
  /**
   * Reads an ellipsometer file as the Measured Ellipsometry window's import
   * reads it: a table of a wavelength column and columns of Ψ and Δ in
   * degrees, each column typed as the window types it, the curves the
   * window's Add all adds. The options take the place of the import panel's
   * settings: an angle the file states, in its header lines or in a
   * column's heading, is kept, as in the window, and the side its header
   * states fills the panel, which `side` replaces.
   *
   * @param path The file, by its full path. A relative path is taken as `openDesign` takes it.
   * @param [options]
   * @param [options.angle] The angle of incidence, degrees, for the columns whose file states none; 70 where neither does.
   * @param [options.side] `'front'` or `'back'`, the side measured; without it, the side the file's header states, or `'front'`.
   * @param [options.deltaConvention='azzam'] The sign the file writes Δ in: `'azzam'` or `'reversed'`, 360 degrees less it.
   * @param [options.xUnit] The unit of the wavelength column: `'nm'`, `'um'`, `'cm-1'` or `'eV'`; without it, what the import makes of it.
   * @param [options.quantities] Each column's type, in the file's order: `'PSI'`, `'DEL'`, or null for the type the import gives it; a column with no type is left out.
   * @returns An object: `fileName`; `xUnit`, the unit the wavelengths were read in; `skippedRows`, lines that held no row; and `curves`, each `{ name, quantity, angle, side, deltaConvention, cosDelta, wavelength, values }`: quantity `'PSI'` or `'DEL'`, deltaConvention null for Ψ, cosDelta true for a Δ that looks like cos Δ, the wavelengths in nm rising and the values in degrees, which `design.addMeasuredCurves()` and `design.compareMeasured()` take.
   * @throws a file that cannot be read or holds no table of numbers, an option it does not take or a value an option cannot take
   * @example
   * const file = require('path').join(require('os').homedir(), `witness-${Date.now()}.csv`);
   * require('fs').writeFileSync(file, '# AOI 65 deg, front side\nWavelength (nm),Psi (deg),Delta (deg)\n500,24.9,242.6\n600,20.7,218.4\n');
   * const [psi, delta] = tf.readEllipsometryFile(file).curves;
   * console.log(psi.angle, psi.values, delta.values);
   */
  readEllipsometryFile(path, options) {
    return worded({ method: "readEllipsometryFile", call: "readEllipsometryFile" }, () => readEllipsometryFile(path, options));
  }
  /**
   * Writes measured curves a design holds to a file as the Export tab
   * writes them: Measured Spectra's for R, T and A, as CSV, its condition
   * lines above the columns, or as JCAMP-DX; Measured Ellipsometry's for Ψ
   * and Δ, as CSV in degrees. Without options, the window's factory format:
   * CSV, nm, R, T and A in percent.
   *
   * @param design The design, a Design.
   * @param path The file to write, by its full path. A relative path is taken as `openDesign` takes it.
   * @param [options]
   * @param [options.curves] The names of the curves written, all R, T and A or all Ψ and Δ. Without it, every R, T and A curve the design holds, or its Ψ and Δ when it holds none.
   * @param [options.format='csv'] `'csv'`, or `'jcamp'` for JCAMP-DX, which R, T and A take.
   * @param [options.xUnit='nm'] The unit of the wavelength column: `'nm'`, `'um'` or `'cm-1'` for R, T and A, `'nm'`, `'um'` or `'eV'` for Ψ and Δ.
   * @param [options.scale='percent'] For R, T and A, `'percent'` or `'fraction'`.
   * @param [options.overwrite=false] Write over a file that is already there.
   * @throws a design that is not a Design or holds no measured curve, a name of a curve it does not hold, curves of both kinds, an option it does not take or a value an option cannot take, or a file that is already there, without `overwrite`
   * @example
   * const file = require('path').join(require('os').homedir(), `bench-${Date.now()}.csv`);
   * const design = tf.newDesign('AR');
   * design.addMeasuredCurves({ name: 'Bench R', quantity: 'R', angle: 8, wavelength: [450, 550, 650], values: [0.021, 0.009, 0.018] });
   * tf.exportMeasuredCurves(design, file, { scale: 'fraction' });
   * console.log(require('fs').readFileSync(file, 'utf8'));
   */
  exportMeasuredCurves(design, path, options) {
    if (!(design instanceof Design)) throw new Error("exportMeasuredCurves: design is a Design, as tf.newDesign() or tf.openDesign() gives one");
    worded({ method: "exportMeasuredCurves", call: "exportMeasuredCurves" }, () => exportMeasuredCurves(design._data, path, options));
  }
  /**
   * Writes one side of a design to a Zemax OpticStudio COATING.DAT file as
   * the Zemax Coatings window's Export tab writes it: a MATE record for
   * each material, n and k sampled every `step` nm from `start` to `end`
   * and written in µm with the imaginary index as -k, then one COAT record
   * of the side's layers, from the incident medium side. The back is
   * written from the exit medium to the substrate, so on either face the
   * file means air to glass.
   *
   * @param design The design, a Design.
   * @param path The file to write, by its full path. A relative path is taken as `openDesign` takes it.
   * @param [options]
   * @param [options.name='TFSTUDIO_DESIGN'] The name of the COAT record, written in capitals, every character but letters, digits, `_` and `.` as `_`, and cut to 32 characters.
   * @param [options.thickness='absolute'] `'absolute'`, each layer's physical thickness in µm; or `'relative'`, its optical thickness in waves of `wavelength`.
   * @param [options.wavelength=550] λ₀, nm, for relative thicknesses.
   * @param [options.start=400] The first wavelength of the MATE records, nm.
   * @param [options.end=800] The last wavelength of the MATE records, nm, above `start`.
   * @param [options.step=25] The step of the MATE records, nm.
   * @param [options.scope='used'] `'used'`, the materials the design uses, its media and substrate included; or `'all'`, every material of the catalogs here as well.
   * @param [options.side] `'front'` or `'back'`; without it, the front, or the back of a design coated on the back alone.
   * @param [options.overwrite=false] Write over a file that is already there.
   * @throws a design that is not a Design, a side with no layers, an option it does not take or a value an option cannot take, a start and end that are not a range, a file that is already there, without `overwrite`, or a design that names a material that resolves to nothing
   * @example
   * const file = require('path').join(require('os').homedir(), `COATING-${Date.now()}.DAT`);
   * const design = tf.newDesign('AR');
   * design.stack('0.5H L');
   * tf.saveZemaxCoating(design, file, { name: 'AR', thickness: 'relative' });
   * const text = require('fs').readFileSync(file, 'utf8');
   * console.log(text.slice(text.indexOf('COAT')));
   */
  saveZemaxCoating(design, path, options) {
    if (!(design instanceof Design)) throw new Error("saveZemaxCoating: design is a Design, as tf.newDesign() or tf.openDesign() gives one");
    const given = rangeOptions("saveZemaxCoating", options, ["name", "thickness", "wavelength", "step", "scope", "side", "overwrite"]);
    worded({ method: "saveZemaxCoating", call: "saveZemaxCoating", names: RANGE_NAMES }, () => saveZemaxCoating(design._data, path, given));
  }
  /**
   * Reads a Zemax OpticStudio COATING.DAT file as the Zemax Coatings
   * window lists it: its MATE records, as the Materials tab lists them,
   * and its coatings, as the Coatings tab lists them, a relative thickness
   * given in nm at `wavelength`. Nothing is written to a catalog.
   *
   * @param path The file, by its full path. A relative path is taken as `openDesign` takes it.
   * @param [options]
   * @param [options.wavelength=550] λ₀, nm, at which a thickness the file gives in waves is converted to nm.
   * @returns An object: `fileName`; `materials`, each MATE record `{ name, repeat, importedAs, wavelength, n, k }`, repeat `{ index, count }` for a name the file defines more than once and null otherwise, importedAs the name an import gives it, wavelengths in nm rising and k 0 or more; and `coatings`, each COAT `{ name, type, layers }`, type `'stack'` for a stack of layers, the only kind that imports, or `'ideal'`, `'table'` or `'encrypted'`, and layers null but for a stack, each `{ material, thickness, fileThickness, mode }`, thickness in nm (null for a relative thickness whose material the file gives no index for), fileThickness as the file writes it, mode `'absolute'` or `'relative'`.
   * @throws a file that cannot be read or holds neither a MATE record nor a coating, an option it does not take or a value an option cannot take
   * @example
   * const file = require('path').join(require('os').homedir(), `COATING-${Date.now()}.DAT`);
   * require('fs').writeFileSync(file, 'MATE MGF2\n0.4 1.39 0\n0.8 1.38 0\nMATE AL2O3\n0.4 1.68 0\n0.8 1.66 0\nCOAT AR\nMGF2 0.25 0\nAL2O3 0.25 0\n');
   * const read = tf.readZemaxCoating(file);
   * for (const layer of read.coatings[0].layers) console.log(layer.material, layer.thickness.toFixed(2), 'nm');
   */
  readZemaxCoating(path, options) {
    return worded({ method: "readZemaxCoating", call: "readZemaxCoating" }, () => readZemaxCoating(path, options));
  }
  /**
   * Writes one side of a design to a CODE V .seq command file as the CODE V
   * Coatings window's Export tab writes it: the commands that enter the
   * stack in the MULTILAYER option, thicknesses in nm from the incident
   * medium side, layers of zero thickness left out, a MIC table of each
   * material's n and k at up to 21 of the analysis wavelengths, and SAV,
   * which has CODE V save it as a .mul. The back is written from the exit
   * medium to the substrate.
   *
   * @param design The design, a Design.
   * @param path The file to write, by its full path. A relative path is taken as `openDesign` takes it.
   * @param [options]
   * @param [options.title] TIT, the stack's title, cut to 80 characters, single quotes left out; without it, the design's name.
   * @param [options.saveName] The name SAV saves the .mul under, each run of characters but letters, digits, `_` and `-` written as one `_`; without it, the design's name.
   * @param [options.start=400] The first analysis wavelength, nm.
   * @param [options.end=800] The last analysis wavelength, nm, above `start`.
   * @param [options.step=10] The step of the analysis wavelengths, nm; CODE V takes 100 of them at most.
   * @param [options.angles=[0]] ANG, the angles of incidence in degrees, 0 or more and below 90; CODE V takes 5 at most.
   * @param [options.wavelength] REF, the reference wavelength, nm; without it, the design's reference wavelength.
   * @param [options.side] `'front'` or `'back'`; without it, the front, or the back of a design coated on the back alone.
   * @param [options.overwrite=false] Write over a file that is already there.
   * @returns What the writer noted, as the window lists it under the text: a material sampled on fewer wavelengths than it has, or an absorbing medium written without its k.
   * @throws a design that is not a Design, a side with no layers, a stack past a limit of the MUL option (1000 layers, 100 wavelengths, 5 angles), an option it does not take or a value an option cannot take, a start and end that are not a range, a file that is already there, without `overwrite`, or a design that names a material that resolves to nothing
   * @example
   * const file = require('path').join(require('os').homedir(), `ar-${Date.now()}.seq`);
   * const design = tf.newDesign('AR');
   * design.stack('0.5H L');
   * console.log(tf.saveCodevCoating(design, file, { angles: [0, 45] }));
   * console.log(require('fs').readFileSync(file, 'utf8').split('\n').filter(line => /^(COA|SUB|SAV)/.test(line.trim())).join('\n'));
   */
  saveCodevCoating(design, path, options) {
    if (!(design instanceof Design)) throw new Error("saveCodevCoating: design is a Design, as tf.newDesign() or tf.openDesign() gives one");
    const given = rangeOptions("saveCodevCoating", options, ["title", "saveName", "step", "angles", "wavelength", "side", "overwrite"]);
    return worded({ method: "saveCodevCoating", call: "saveCodevCoating", names: RANGE_NAMES }, () => saveCodevCoating(design._data, path, given));
  }
  /**
   * Reads a CODE V coating file, a .seq command file or a .mul CODE V
   * saved, as the CODE V Coatings window's Import tab shows it: what the
   * stack sets around its layers, and its layers from the incident medium
   * side, a thickness the file gives in waves of REF given in nm. Nothing
   * is written to a catalog.
   *
   * @param path The file, by its full path; a name ending in .mul is read as a saved .mul, any other as commands. A relative path is taken as `openDesign` takes it.
   * @returns An object: `fileName`; `title`; `reference`, REF in nm; `wavelengths`, the analysis wavelengths in nm; `angles`, in degrees; `incident` and `substrate`, each `{ label, n, k }`, a MIC material by its label with n and k null, or a constant index with label null; `layers`, each `{ index, thickness, code, locked }`, index as for `incident`, thickness in nm, code its COA code (100 frozen, 0 free, 1 to 99 coupled) and locked whether it is 100; and `warnings`, what the reader noted.
   * @throws a file that cannot be read, or that does not enter a stack the reader can read, with what stopped it
   * @example
   * const file = require('path').join(require('os').homedir(), `ar-${Date.now()}.seq`);
   * require('fs').writeFileSync(file, "MUL\nMDA\nPHT Y\nTIT 'AR'\nWLG 400 700 50\nREF 550\nCOA 99.6 100 1.38\nCOA 59.8 0 2.3\nSUB 1.52\nEND\nMEX\n");
   * const read = tf.readCodevCoating(file);
   * for (const layer of read.layers) console.log('n', layer.index.n, layer.thickness, 'nm', layer.locked ? 'locked' : '');
   */
  readCodevCoating(path) {
    return worded({ method: "readCodevCoating", call: "readCodevCoating" }, () => readCodevCoating(path));
  }
  // What console.log prints for tf.
  [inspect20.custom]() {
    return "<TFStudio: tf.design, tf.materials, tf.newDesign(), tf.openDesign(), tf.readSpectrumFile(), tf.readEllipsometryFile()>";
  }
};
export {
  Design,
  TFStudio
};
