/**
 * Factory display defaults for the analysis windows.
 *
 * This registry is the single source for the curve colours the analysis plots
 * draw with, and for the ranges a window starts from. Settings renders itself
 * from it — a new window becomes an entry here, not new UI code — and each
 * window resolves its own entry at mount through utils/analysisSettings.js.
 *
 * Every value here is the factory default, i.e. exactly what the window drew
 * before the setting existed. Changing one changes the shipped appearance.
 *
 * Not covered here, deliberately:
 *   • Theme fallbacks (`c.panel || '#252526'`) — those follow the colour theme.
 *   • Material-derived colours (matColorMap in the E-field, Layer Sensitivity,
 *     Layer Thicknesses and Refractive Index Profiler plots) — those come from
 *     the material definitions and must keep agreeing with the Material Editor.
 *
 * `shared` is not a window. It holds the spectral range that seeds the
 * session-wide evaluation parameters (state/DesignContext.js), which every
 * analysis window reads.
 */
import { SPECTRAL_UNIT_IDS, switchSpectralUnit } from '../utils/physics/spectralAxis.js';
import { COLORSCALES } from '../utils/physics/colorscales.js';
import { detectCores } from '../utils/synthesis/synthesisConfig/threads.js';

export { SPECTRAL_UNIT_IDS };

/**
 * Some windows colour by rotation rather than by named curve — Plot Engine
 * hands each new curve the next colour, the Admittance Diagram does the same
 * per distinct material in the stack. Those palettes are stored as numbered
 * keys (`series1`…, `mat1`…) so Settings can render one swatch per slot, and
 * read back as an ordered array through `paletteColors`.
 */
const PALETTE_SIZE = 10;

function palette(prefix: string, hexes: string[]) {
  return Object.fromEntries(hexes.map((hex, i) => [`${prefix}${i + 1}`, hex]));
}

/** Rotation-ordered colour array for a numbered palette. */
export function paletteColors(colors: Record<string, string>, prefix: string, size = PALETTE_SIZE) {
  return Array.from({ length: size }, (_, i) => colors[`${prefix}${i + 1}`]!);
}

/**
 * The colours of a window that draws several environments of a design at
 * once: environment n in colour n, cycling after the tenth. Each such window
 * holds them as its own `env1`…`env10`. Settings shows them under Palette, or
 * under Environment palette in a window that has a palette of its own besides,
 * such as the Admittance Diagram's material colours.
 */
export const ENVIRONMENT_COLORS = [
  '#ef5350', '#ffa726', '#ab47bc', '#26a69a', '#66bb6a',
  '#ec407a', '#42a5f5', '#8d6e63', '#5c6bc0', '#78909c',
];

/** The colour of environment `number` (from 1) in a window's colours `colors`. */
export function environmentColor(colors: Record<string, string>, number: number) {
  return colors[`env${((number - 1) % ENVIRONMENT_COLORS.length) + 1}`]!;
}

// Ranges and geometry a window shares with the others, spelled out here rather
// than repeated per window so a bound cannot drift between two windows that
// enter the same quantity.
//
// A number spec takes `min` and `max`, or `positive` for a quantity whose only
// bound is zero: a wavelength, in nm, and a wavelength step. Nothing in the
// physics limits either, so neither has an upper bound.
const LAMBDA = { positive: true, step: 10 };
const AOI = { def: 0, min: 0, max: 89, step: 1 };
// Several angles at once, entered with Optical Evaluation's angle chips, which
// hold up to six, in 0.1° steps up to 89.9°, the last step short of grazing
// incidence.
const AOI_LIST = { def: [0], min: 0, max: 89.9, maxLength: 6 };
const POL = { def: 'avg', options: ['avg', 's', 'p'], labelsAt: 'settings.analysis.polarizations' };
const FIELD_VALUES = {
  pol: POL,
  // The default is the amplitude in V/m for 1 W/m² incident.
  quantity: {
    def: 'amplitude', options: ['amplitude', 'fractionSquared', 'absoluteSquared'],
    labelsAt: 'eField.quantities',
  },
  component: {
    def: 'total', options: ['total', 'tangential', 'normal'],
    labelsAt: 'eField.components',
  },
};
const SIDE = { def: 'front', options: ['front', 'back'], labelsAt: 'settings.analysis.sides' };

function lambdaRange(from: number, to: number) {
  return {
    lambdaStart: { def: from, ...LAMBDA },
    lambdaEnd: { def: to, ...LAMBDA },
  };
}

/** Whether `value` is one a number spec allows. */
export function numberAllowed(spec: { positive?: boolean; min?: number; max?: number; integer?: boolean }, value: number) {
  if (!Number.isFinite(value)) return false;
  if (spec.integer && !Number.isInteger(value)) return false;
  if (spec.positive && value <= 0) return false;
  return value >= (spec.min ?? -Infinity) && value <= (spec.max ?? Infinity);
}

/**
 * An angle as an angle list keeps it, degrees: rounded to the 0.1° a chip
 * shows, or null when it is below the lists' lowest angle or rounds past their
 * highest. The top is checked after rounding, so 89.95° is refused rather than
 * taken as 90°, grazing incidence. Every list the registry declares is a list
 * of angles with these bounds.
 */
export function listAngle(value: unknown) {
  if (!Number.isFinite(value) || (value as number) < AOI_LIST.min) return null;
  const rounded = Math.round((value as number) * 10) / 10;
  return rounded <= AOI_LIST.max ? rounded : null;
}

/**
 * The shipped values for one window's scalar settings, as a session store's
 * defaults.
 *
 * A window's store and the Settings pane read the same declaration, so the
 * value Settings shows is the value the window starts from — there is no second
 * copy to fall out of step. Keys the registry cannot describe, such as a curve
 * map or a parameter sweep, stay in the store's own literal defaults.
 */
type Registry = { numbers?: Record<string, { def: number }>; enums?: Record<string, { def: string }>; booleans?: Record<string, boolean>; lists?: Record<string, { def: number[] }> };
type DefaultValues<T> = (T extends { numbers: infer N } ? { [K in keyof N]: number } : {}) & (T extends { enums: infer E } ? { [K in keyof E]: string } : {}) & (T extends { booleans: infer B } ? { [K in keyof B]: boolean } : {}) & (T extends { lists: infer L } ? { [K in keyof L]: number[] } : {});
export function sessionDefaults<K extends keyof typeof ANALYSIS_DEFAULTS>(windowId: K): DefaultValues<(typeof ANALYSIS_DEFAULTS)[K]>;
export function sessionDefaults(windowId: string): Record<string, number | string | boolean | number[]>;
export function sessionDefaults(windowId: string): Record<string, number | string | boolean | number[]> {
  const registry: Registry = (ANALYSIS_DEFAULTS as Record<string, Registry>)[windowId] || {};
  const out: Record<string, number | string | boolean | number[]> = {};
  for (const [key, spec] of Object.entries(registry.numbers || {})) out[key] = spec.def;
  for (const [key, spec] of Object.entries(registry.enums || {})) out[key] = spec.def;
  for (const [key, value] of Object.entries(registry.booleans || {})) out[key] = value;
  for (const [key, spec] of Object.entries(registry.lists || {})) out[key] = [...spec.def];
  return out;
}

/**
 * The keys the registry declares for one window, optionally narrowed.
 *
 * A window whose settings are split across two stores narrows each of them, so
 * between them they still cover exactly what the registry declares.
 */
export function registryKeys(windowId: string, only?: readonly string[]) {
  const keys = Object.keys(sessionDefaults(windowId));
  return only ? keys.filter(key => only.includes(key)) : keys;
}

/** `sessionDefaults` narrowed to `keys`, or to everything outside them. */
export function pickDefaults(windowId: string, keys: readonly string[], { invert = false }: { invert?: boolean } = {}) {
  const all = sessionDefaults(windowId);
  const out: Record<string, number | string | boolean | number[]> = {};
  for (const [key, value] of Object.entries(all)) {
    if (keys.includes(key) !== invert) out[key] = value;
  }
  return out;
}

/**
 * Optical Evaluation's evaluation grid.
 *
 * These are its settings like any other, but they are held in DesignContext
 * rather than in the window, because the Spectrum Exchange window seeds its
 * export grid from them and would otherwise have to reach into a window that
 * may not be open.
 */
export const EVAL_PARAM_KEYS = [
  'lambdaStart', 'lambdaEnd', 'lambdaStep', 'wavenumberStep', 'spectralUnit', 'thetas',
];

// Optical Evaluation's shipped grid, in nm. Its step in cm⁻¹, THz and eV is the
// one that gives the same range as many points.
const EVAL_GRID = { lambdaStart: 400, lambdaEnd: 800, lambdaStep: 0.5 };
const EVAL_WAVENUMBER_STEP = switchSpectralUnit(EVAL_GRID, 'cm1').wavenumberStep as number;

export const ANALYSIS_DEFAULTS = {
  opticalEvaluation: {
    colors: {
      T:  '#2196f3', R:  '#ef5350', A:  '#66bb6a',
      Ts: '#64b5f6', Rs: '#ef9a9a', As: '#a5d6a7',
      Tp: '#1565c0', Rp: '#c62828', Ap: '#2e7d32',
      ...palette('env', ENVIRONMENT_COLORS),
    },
    // The spectral range is stored in nanometres because the physics engine
    // always works in vacuum wavelength, and the Settings fields convert it
    // through utils/physics/spectralAxis.js. The unit below also decides how
    // the points are spaced: evenly in wavelength for nm and µm, at
    // `lambdaStep` nm, and evenly in wavenumber for cm⁻¹, THz and eV, at
    // `wavenumberStep` cm⁻¹.
    numbers: {
      lambdaStart: { def: EVAL_GRID.lambdaStart, positive: true, step: 1 },
      lambdaEnd:   { def: EVAL_GRID.lambdaEnd, positive: true, step: 1 },
      lambdaStep:  { def: EVAL_GRID.lambdaStep, positive: true },
      wavenumberStep: { def: EVAL_WAVENUMBER_STEP, positive: true },
      // Match the bounds enforced by Optical Evaluation's own axis controls.
      yMin: { def: 0,   min: -10, max: 200, step: 5 },
      yMax: { def: 100, min: -10, max: 200, step: 5 },
    },
    enums: {
      spectralUnit: { def: 'nm', options: SPECTRAL_UNIT_IDS },
      // Whether T, R and A are read as percentages, as fractions of the
      // incident flux, or logarithmically in decibels or optical density. The
      // bounds above are always percentages; the window converts them for
      // display, as it does the spectral range.
      yScale: { def: 'percent', options: ['percent', 'fraction', 'dB', 'OD'] },
    },
    // This window draws one set of curves per angle. Entered as a list because
    // it is a list: a single number would lose the comparison it is for.
    lists: { thetas: AOI_LIST },
    booleans: { yAuto: false, showTargets: true, showMaterialBands: true, showTable: false },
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
      angleStep: { def: 1, min: 0.05, max: 45, step: 0.5 },
    },
    enums: {
      channel: { def: 'T', options: ['T', 'R', 'A'] },
      pol: POL,
      render: { def: 'heatmap', options: ['heatmap', 'surface'] },
      // The same colorscales the Plot Engine surface offers, so a map moved
      // between the two windows keeps its appearance.
      colorscale: { def: 'Turbo', options: COLORSCALES },
    },
    booleans: { showTable: false },
  },

  plotEngine: {
    // Handed to each new curve in turn.
    colors: palette('series', [
      '#4fc3f7', '#ef5350', '#66bb6a', '#ffb74d', '#ba68c8',
      '#81c784', '#ff8a65', '#7986cb', '#a1887f', '#90a4ae',
    ]),
  },

  colorEvaluation: {
    // The white point's cross and the outline of each coating point. Both sit
    // on the diagram's colour fill, which is the same in every theme, so they
    // are dark; the spectral locus, drawn against the plot, follows the theme.
    // Under All each environment's points are outlined in its own colour.
    colors: { whitePoint: '#111111', coating: '#111111', ...palette('env', ENVIRONMENT_COLORS) },
    numbers: {
      // Step of the spectrum the colour is integrated on, nm. A feature
      // narrower than the step is not seen, so it starts fine.
      step: { def: 0.5, positive: true, step: 1 },
      // A range of angles opens at 0 to 60°, the span most coatings are
      // specified over, every 10°. Its ends go as far as the angle chips do,
      // and the step down to the 0.1° the chips hold.
      angleStart: { def: 0, min: 0, max: AOI_LIST.max, step: 5 },
      angleEnd: { def: 60, min: 0, max: AOI_LIST.max, step: 5 },
      angleStep: { def: 10, min: 0.1, max: AOI_LIST.max, step: 1 },
    },
    // The colour at each angle is one point on the diagram, so a coating's
    // shift with angle reads as a path. Up to 91 angles, a range or a list: each
    // is one spectrum at the window's step, computed on the window's thread,
    // and 91 of them take 0.2 to 0.6 s for stacks of 12 to 48 layers, about
    // where dragging a layer starts to stall.
    lists: { thetas: { ...AOI_LIST, maxLength: 91 } },
    enums: {
      // The angles as typed one by one, or as a range in equal steps.
      angleMode: { def: 'list', options: ['list', 'range'], labelsAt: 'colorEval.angleModes' },
      characteristic: { def: 'R', options: ['R', 'T'] },
      pol: POL,
      observer: { def: '2', options: ['2', '10'] },
      illuminant: { def: 'D65', options: ['D65', 'D50', 'A', 'E'] },
      // How the colour patches are shown: the hue at full brightness, or as is,
      // scaled against a perfect white reflector. Full brightness to start with,
      // since a dim reflection, an antireflection coating's for one, shows near
      // black as is.
      exposure: { def: 'fit', options: ['fit', '1'], labelsAt: 'colorEval.exposures' },
    },
    // What the diagram draws besides the colour: wavelength labels along the
    // spectral locus, the white point, the Planckian locus, the triangle of
    // the sRGB primaries and the merit function's colour targets.
    booleans: {
      showTable: false, showWavelengths: true, showWhite: true, showPlanckian: false, showSrgb: false,
      showTargets: true,
    },
  },

  gdGddEvaluation: {
    // The curve, and under All each environment's curve in its own colour.
    colors: { curve: '#4fc3f7', ...palette('env', ENVIRONMENT_COLORS) },
    numbers: {
      lamStart: { def: 400, ...LAMBDA },
      lamEnd: { def: 800, ...LAMBDA },
      theta: AOI,
    },
    enums: {
      quantity: { def: 'gd', options: ['phase', 'gd', 'gdd', 'cdc', 'tod'] },
      target: { def: 'R', options: ['R', 'T'] },
      pol: POL,
    },
    // The manual Y bounds are not here: the window clears them whenever the
    // quantity changes, because a range in fs means nothing once the curve is
    // in fs³, so a saved pair would not survive to be used.
    booleans: { showRef: true, showTargets: true, showMaterialBands: true, showTable: false, yAuto: true },
  },

  pulseAnalysis: {
    // The Fourier-limited pulse and the input spectrum; the chirped input and
    // the GDD that undoes it; the output pulse and its spectrum; the response's
    // GDD on the spectrum view.
    colors: { flp: '#4fc3f7', input: '#9e9e9e', output: '#ffb74d', gdd: '#ef5350' },
    numbers: {
      centerWavelength: { def: 800, ...LAMBDA },
      // Transform-limited intensity FWHM of a Gaussian or sech² pulse, fs.
      duration: { def: 10, positive: true, step: 1 },
      // Spectral intensity FWHM of a super-Gaussian, nm.
      bandwidth: { def: 100, positive: true, step: 5 },
      theta: AOI,
    },
    enums: {
      shape: {
        def: 'gaussian', options: ['gaussian', 'sech2', 'superGaussian'],
        labelsAt: 'pulseAnalysis.shapes',
      },
      target: { def: 'R', options: ['R', 'T'] },
      pol: POL,
      domain: { def: 'time', options: ['time', 'spectrum'], labelsAt: 'pulseAnalysis.domains' },
      timeAxis: {
        def: 'removed', options: ['removed', 'absolute'],
        labelsAt: 'pulseAnalysis.timeAxes',
      },
    },
    booleans: { showMaterialBands: true, showTable: false },
  },

  materialDispersion: {
    colors: { curve: '#4fc3f7' },
    numbers: {
      // The bounds the window's own thickness field takes, 1 pm to 100 m.
      thicknessMm: { def: 1, min: 1e-9, max: 100000, step: 0.1 },
      start: { def: 400, ...LAMBDA },
      end: { def: 1100, ...LAMBDA },
    },
    enums: {
      thicknessUnit: { def: 'mm', options: ['nm', 'um', 'mm'] },
      quantity: { def: 'gdd', options: ['phase', 'gd', 'gdd', 'cdc', 'tod'] },
    },
    booleans: { showMaterialBands: true, showTable: false },
  },

  ellipsometryEvaluation: {
    // Ψ and Δ, and under All each environment's Ψ and Δ in its own colour.
    colors: { psi: '#4fc3f7', delta: '#ef5350', ...palette('env', ENVIRONMENT_COLORS) },
    numbers: {
      ...lambdaRange(400, 800),
      lambdaStep: { def: 0.5, positive: true, step: 0.5 },
      thetaDeg: { def: 65, min: 0, max: 89, step: 1 },
      // The angular scan runs to 89.5°, the limit its own fields take.
      angleStart: { def: 45, min: 0, max: 89.5, step: 1 },
      angleEnd: { def: 80, min: 0, max: 89.5, step: 1 },
      angleStep: { def: 0.5, min: 0.05, max: 45, step: 0.05 },
    },
    enums: {
      mode: { def: 'spectral', options: ['spectral', 'angular'] },
      deltaConvention: { def: 'azzam', options: ['azzam', 'reversed'] },
    },
    booleans: { showPsi: true, showDelta: true, showTable: false },
  },

  admittanceDiagram: {
    colors: {
      start: '#ffca28', end: '#66bb6a', target: '#ef5350',
      // One colour per distinct material in the stack, in order of first
      // appearance. Local to this window — the arcs are not tinted from the
      // material definitions the way the E-field and profile plots are.
      ...palette('mat', [
        '#4fc3f7', '#ef5350', '#66bb6a', '#ffca28', '#ab47bc',
        '#26c6da', '#ff7043', '#ec407a', '#78909c', '#8d6e63',
      ]),
      // Under All each environment's locus in its own colour instead.
      ...palette('env', ENVIRONMENT_COLORS),
    },
    numbers: { theta: { ...AOI, step: 0.5 } },
    enums: {
      view: { def: 'admittance', options: ['admittance', 'reflection'] },
      pol: POL,
      side: SIDE,
    },
    booleans: { showTable: false },
  },

  antireflectionLimit: {
    colors: { amotchkina: '#1e88e5', willey: '#fb8c00' },
    numbers: {
      ...lambdaRange(400, 700),
      n0: { def: 1, positive: true, step: 0.01 },
      ns: { def: 1.52, positive: true, step: 0.01 },
      nL: { def: 1.45, positive: true, step: 0.01 },
      nH: { def: 2.35, positive: true, step: 0.01 },
      b: { def: 3, min: 1, step: 0.1 },
      clusters: { def: 10, min: 1, max: 100000, integer: true, step: 1 },
    },
    booleans: { showTable: false },
  },

  tiltedAdmittances: {
    colors: { s: '#4fc3f7', p: '#ff9800' },
    numbers: {
      start: { def: 400, ...LAMBDA },
      end: { def: 700, ...LAMBDA },
      step: { def: 5, positive: true, step: 1 },
      // The largest representable angle below grazing incidence.
      angle: { def: 45, min: 0, max: 89.99999999999999, step: 1 },
    },
    enums: {
      normalization: { def: 'ordinary', options: ['ordinary', 'modified'], labelsAt: 'tiltedAdmittances.normalizations' },
      component: { def: 're', options: ['re', 'im'], labelsAt: 'tiltedAdmittances.components' },
    },
    booleans: { compare: false, showMaterialBands: true, showTable: false },
  },

  eFieldMap: {
    numbers: { ...lambdaRange(400, 800), lambdaStep: { def: 5, positive: true, step: 1 }, theta: AOI },
    enums: {
      ...FIELD_VALUES,
      render: { def: 'surface', options: ['heatmap', 'surface'] },
      colorscale: { def: 'Turbo', options: COLORSCALES },
    },
    booleans: { showTable: false },
  },

  eFieldEvaluation: {
    // Each polarization's curve, and under All each environment's in its own colour.
    colors: { avg: '#66bb6a', s: '#4fc3f7', p: '#ef5350', ...palette('env', ENVIRONMENT_COLORS) },
    numbers: { theta: AOI },
    enums: {
      ...FIELD_VALUES,
      // Depth read as physical distance or as optical distance, the running
      // sum of n·d. The dimensionless units are fixed at the design's
      // reference wavelength, the same λ₀ the Design Editor's thickness column
      // uses, so a peak can be traced to a row in the layer table.
      xUnit: {
        def: 'nm', options: ['nm', 'OT', 'QWOT', 'FWOT'],
        labelsAt: 'eField.xUnits',
      },
    },
    // The depth axis normally reads optical distance at the design's own
    // reference wavelength, so it and the layer table carry the same numbers.
    // Clearing this frees λ₀ to be typed, for reading a stack against a
    // wavelength it was not written in.
    booleans: { showTable: false, axisRefFromDesign: true },
  },

  refractiveIndexProfiler: {
    // n and k, and under All each environment's profile in its own colour.
    colors: { n: '#4fc3f7', k: '#ef5350', ...palette('env', ENVIRONMENT_COLORS) },
    // Both n and k on one plot, and the total profile across both sides, are
    // choices of this window alone, so it names its own labels for them.
    enums: {
      quantity: { def: 'n', options: ['n', 'k', 'both'], labelsAt: 'riProfile.quantities' },
      side: { ...SIDE, options: ['front', 'back', 'total'], labelsAt: 'riProfile' },
    },
    booleans: { showTable: false },
  },

  layerThicknesses: {
    // Bars are tinted per material; this is the fallback for a layer whose
    // material carries no colour.
    colors: { fallback: '#4fc3f7' },
    enums: {
      units: { def: 'nm', options: ['nm', 'OT', 'QWOT', 'FWOT'] },
      side: SIDE,
    },
    booleans: { showTable: false },
  },

  integralValues: {
    colors: {
      T: '#4fc3f7', R: '#ef5350', A: '#66bb6a',
      limits: '#ffd54f',
      min: '#ef5350', max: '#66bb6a',
      ...palette('env', ENVIRONMENT_COLORS),
    },
    // The band runs from the ultraviolet to the short-wave infrared because the
    // integrals include solar-weighted ones, which need the whole AM1.5 range.
    numbers: {
      ...lambdaRange(300, 2500),
      lambdaStep: { def: 0.5, positive: true, step: 0.5 },
      theta: AOI,
    },
    enums: { polarization: POL },
    booleans: { showTable: true },
  },

  layerSensitivity: {
    // Bars are tinted per material; this is the fallback for a layer whose
    // material carries no colour.
    colors: { fallback: '#4fc3f7' },
    numbers: {
      relPct: { def: 1.0, min: 0.01, max: 100, step: 0.1 },
      absDeltaNm: { def: 1.0, min: 0.001, max: 1000, step: 0.1 },
    },
    enums: {
      mode: { def: 'relative', options: ['relative', 'absolute'] },
      scale: { def: 'normalized', options: ['normalized', 'absolute'] },
    },
    booleans: { includeLocked: false, showChart: false },
  },

  monitorWorksheet: {
    colors: {
      // The part of each layer's curve the run actually traverses, the same
      // layer continued past its cut so the next turning point is visible, the
      // mark at each cut, and a layer whose termination error is out of budget.
      signal: '#4fc3f7', continuation: '#8a8a8a', cut: '#9aa0a8', poor: '#ef5350',
    },
    numbers: {
      // Two to four layers on a chip is the usual indirect-monitoring setup;
      // direct monitoring holds a whole run on one chip. A value beyond the
      // run length just means one chip for everything, so no tighter bound
      // exists to enforce.
      layersPerChip: { def: 3, min: 1, max: 10000, step: 1 },
      // Witness thickness / part thickness, the monitor-to-work ratio.
      witnessRatio: { def: 1, min: 0.05, max: 10, step: 0.01 },
      // The monitor's own signal error, as a percentage of the reading. Same
      // quantity and convention as the Monitoring Simulator's random error.
      signalErrorPct: { def: 0.3, min: 0.001, max: 50, step: 0.1 },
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
      theta: AOI,
    },
    enums: {
      char: { def: 'T', options: ['T', 'R'] },
      polarization: POL,
    },
  },

  errorAnalysis: {
    colors: { T: '#4fc3f7', R: '#ef5350', A: '#66bb6a' },
    numbers: {
      ...lambdaRange(400, 800),
      lambdaStep: { def: 0.5, positive: true, step: 0.5 },
      wavenumberStep: { def: 15.625, positive: true, step: 1 },
      theta: AOI,
      fieldTheta: AOI,
      delayTheta: AOI,
      delayStart: { def: 400, ...LAMBDA },
      delayEnd: { def: 800, ...LAMBDA },
      spectrumYMin: { def: 0, min: -10, max: 200, step: 5 },
      spectrumYMax: { def: 100, min: -10, max: 200, step: 5 },
      nTrials: { def: 200, min: 1, max: 100000, step: 50 },
      corridorSigma: { def: 1.0, min: 0.1, max: 10, step: 0.5 },
      rmsAbsNm: { def: 0, min: 0, max: 1000, step: 0.1 },
      rmsRelPct: { def: 1, min: 0, max: 100, step: 0.1 },
      rmsReN: { def: 0, min: 0, max: 2, step: 0.001 },
      rmsImN: { def: 0, min: 0, max: 2, step: 0.001 },
    },
    enums: {
      threads: {
        def: 'auto',
        labelsAt: 'errorAnalysis.threadChoices',
        get options() {
          const host = (globalThis as { electronAPI?: { nativeWindows?: boolean } }).electronAPI;
          return host?.nativeWindows === false
            ? ['auto']
            : ['auto', ...Array.from({ length: detectCores() }, (_, i) => String(i + 1))];
        },
      },
      char: { def: 'R', options: ['T', 'R', 'A'] },
      polarization: POL,
      viewKind: { def: 'spectrum', options: ['spectrum', 'field', 'delay'], labelsAt: 'errorAnalysis.views' },
      spectrumSide: { def: 'front', options: ['front', 'back', 'total'], labelsAt: 'errorAnalysis.sides' },
      spectrumYScale: { def: 'percent', options: ['percent', 'fraction', 'dB', 'OD'] },
      spectralUnit: { def: 'nm', options: SPECTRAL_UNIT_IDS },
      fieldSide: { def: 'front', options: ['front', 'back'], labelsAt: 'errorAnalysis.sides' },
      fieldPolarization: POL,
      fieldQuantity: { def: 'amplitude', options: ['amplitude', 'fractionSquared', 'absoluteSquared'], labelsAt: 'eField.quantities' },
      fieldComponent: { def: 'total', options: ['total', 'tangential', 'normal'], labelsAt: 'eField.components' },
      fieldXUnit: { def: 'nm', options: ['nm', 'OT', 'QWOT', 'FWOT'], labelsAt: 'eField.xUnits' },
      delaySide: { def: 'front', options: ['front', 'back'], labelsAt: 'errorAnalysis.sides' },
      delayPolarization: POL,
      delayResponse: { def: 'R', options: ['R', 'T'] },
      delayQuantity: { def: 'gd', options: ['phase', 'gd', 'gdd', 'cdc', 'tod'] },
      distribution: { def: 'gaussian', options: ['gaussian', 'uniform', 'truncated'] },
    },
    booleans: {
      fieldAxisFromDesign: true,
      delayShowReference: true,
      delayYAuto: true,
      spectrumYAuto: true,
      perMaterial: false, keepOPT: false, showEnvelope: false,
      showEditor: true, showTable: false,
    },
  },

  inhomogeneities: {
    colors: {
      T: '#4fc3f7', R: '#ef5350', A: '#66bb6a',
      Ts: '#81d4fa', Rs: '#ef9a9a', As: '#a5d6a7',
      Tp: '#0288d1', Rp: '#c62828', Ap: '#2e7d32',
    },
    numbers: {
      ...lambdaRange(400, 800),
      lambdaStep: { def: 0.5, positive: true, step: 0.5 },
      aoi: AOI,
    },
    booleans: { showEditor: true, showTable: false },
  },

  systematicDeviations: {
    colors: { T: '#4fc3f7', R: '#ef5350', A: '#66bb6a' },
    numbers: {
      ...lambdaRange(400, 800),
      lambdaStep: { def: 0.5, positive: true, step: 0.5 },
      aoi: { ...AOI, step: 5 },
    },
    enums: {
      mode: { def: 'single', options: ['single', 'sweep'] },
      channel: { def: 'all', options: ['all', 'T', 'R', 'A'] },
      sweepChannel: { def: 'T', options: ['T', 'R', 'A'] },
      pol: POL,
    },
    booleans: { showBaseline: true, showEditor: true, showTable: false },
  },

  stressAnalysis: {
    // Bars are tinted per material; this is the fallback for a layer whose
    // material carries no colour.
    colors: { fallback: '#4fc3f7' },
    booleans: { showWhole: true, showTable: false },
  },

  roughnessScattering: {
    colors: {
      R: '#ef5350', T: '#4fc3f7', tis: '#ffb74d',
      Ts: '#81d4fa', Rs: '#ef9a9a',
      Tp: '#0288d1', Rp: '#c62828',
    },
    numbers: {
      ...lambdaRange(400, 800),
      lambdaStep: { def: 0.5, positive: true, step: 0.5 },
      aoi: AOI,
    },
    enums: { units: { def: 'ppm', options: ['ppm', 'frac'] } },
    booleans: { showEditor: true, showTable: false },
  },

  // The Report window: what a new report opens with. 'app' as the language
  // means the language the app is running in; the codes are the locales the
  // app ships.
  report: {
    enums: {
      paper: { def: 'A4', options: ['A4', 'Letter'] },
      lang: { def: 'app', options: ['app', 'en', 'ru', 'zh', 'it'] },
    },
  },
};

// Rail order for the Settings pane. `shared` leads because its spectral range
// applies to every window below it.
export const ANALYSIS_WINDOW_IDS = Object.keys(ANALYSIS_DEFAULTS);
