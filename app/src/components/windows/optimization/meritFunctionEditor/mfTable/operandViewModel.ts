import {
    isArgwave, isBlank, isColor, isConstant, isConstraint, isDmfs, isInequality, isIntegral,
    isLinearThickness, isMath, isMathPairRef, isMathSingleRef, isMinmax,
    isRangeTarget, isStress, isTotalThickness, isPhase, isWrappedAngle,
    isGroupDelayFlat, isFractionalUnit, isMeasuredCurve, isPPEF, logUnit,
    takesStepFlag, _normalizeDegrees,
} from '../../../../../utils/physics/optimizer.js';
import { colorFormat, isHueRow } from './colorRows.js';

type Row = { type: string; flag?: number | null };
type ValueRow = Row & { target: number; targetEnd?: number | null; quantity?: string | null; color?: string };
type Units = Record<string, string>;
type Column = { key: string; w: number; symbol?: string; tr?: string };
type Header = { lambdaStart: string; lambdaEnd: string };
type ColorFormat = { decimals: number; targetDecimals: number; unit?: string };
type DisplayMeta = { isCon: boolean; isTT: boolean; isStr: boolean; isArg: boolean; isMth: boolean; isConst: boolean; isPhs: boolean; isMeasured: boolean; isPpef: boolean; logUnit: string | null | undefined; phaseUnit: string; unitNames: Units; colorFormat: ColorFormat | null; mthPct: boolean; useFraction: boolean; cur: number | null; tgt: number; rawResidual: number | null; isRampRow: boolean; isRange: boolean; takesFlag: boolean };
const rowTakesStepFlag = (op: Row) => takesStepFlag(op as Parameters<typeof takesStepFlag>[0]);

// Display unit for a phase/field operand type: a degree sign, a key into
// t.units for the time units a language writes in its own script, or nothing
// for a dimensionless one.
const DEGREE_TYPES = new Set(['PSI', 'DEL', 'PR', 'PT', 'DPR', 'DPT']);
const PHASE_UNIT_KEYS: Record<string, string> = {
    GD: 'fs', GDT: 'fs', GDFLAT: 'fs', GDTFLAT: 'fs',
    GDD: 'fs2', GDDT: 'fs2', GDDFLAT: 'fs2', GDDTFLAT: 'fs2',
    TOD: 'fs3', TODT: 'fs3', TODFLAT: 'fs3', TODTFLAT: 'fs3',
};
function phaseUnit(type: string, units: Units) {
    if (DEGREE_TYPES.has(type)) return '°';
    return PHASE_UNIT_KEYS[type] ? units[PHASE_UNIT_KEYS[type]!] || '' : '';
}

const TYPE_COLORS: Record<string, number[]> = {
    T: [80, 150, 255], TS: [80, 150, 255], TP: [80, 150, 255], TAV: [80, 150, 255],
    TIW: [80, 150, 255], TCOL: [80, 150, 255], TMN: [80, 150, 255], TMX: [80, 150, 255], TGT: [80, 150, 255],
    TDB: [80, 150, 255], TDBMN: [80, 150, 255], TDBMX: [80, 150, 255], ODMN: [80, 150, 255],
    R: [50, 200, 100], RS: [50, 200, 100], RP: [50, 200, 100], RAV: [50, 200, 100],
    RIW: [50, 200, 100], RCOL: [50, 200, 100], RMN: [50, 200, 100], RMX: [50, 200, 100], RGT: [50, 200, 100],
    RDBMX: [50, 200, 100], PPEF: [80, 150, 255],
    A: [255, 130, 30], AS: [255, 130, 30], AP: [255, 130, 30], AAV: [255, 130, 30],
    AIW: [255, 130, 30], AMN: [255, 130, 30], AMX: [255, 130, 30], AGT: [255, 130, 30],
    TT: [180, 100, 255],
    OPGT: [140, 160, 200], OPLT: [140, 160, 200], OPVA: [140, 160, 200], ABSO: [140, 160, 200],
    ABGT: [140, 160, 200], ABLT: [140, 160, 200], DIFF: [140, 160, 200],
    SUMM: [140, 160, 200], PROD: [140, 160, 200], CONS: [140, 160, 200],
    MXWT: [230, 190, 80], MXWR: [230, 190, 80], MXWA: [230, 190, 80],
    MNWT: [230, 190, 80], MNWR: [230, 190, 80], MNWA: [230, 190, 80],
    PSI: [80, 200, 200], DEL: [80, 200, 200], TANPSI: [80, 200, 200], COSDEL: [80, 200, 200],
    PR: [160, 140, 230], PT: [160, 140, 230], DPR: [160, 140, 230], DPT: [160, 140, 230],
    GD: [110, 180, 220], GDT: [110, 180, 220], GDD: [110, 180, 220], GDDT: [110, 180, 220],
    TOD: [110, 180, 220], TODT: [110, 180, 220], GDFLAT: [110, 180, 220],
    GDTFLAT: [110, 180, 220], GDDFLAT: [110, 180, 220], GDDTFLAT: [110, 180, 220],
    TODFLAT: [110, 180, 220], TODTFLAT: [110, 180, 220],
    EFMX: [220, 120, 180],
    MCURVE: [230, 170, 70],
    MNT: [180, 100, 255], MXT: [180, 100, 255], STR: [180, 100, 255],
    BLNK: [140, 140, 140],
};

// Column widths are proportions, not pixels: the table fills whatever width it
// is given and shares it out in these ratios, down to a floor of TABLE_W where
// it starts to scroll instead. The numbers below are that floor in pixels, sized
// so the whole table still fits a half-width window at 125% display scaling with
// room for a vertical scrollbar.
//
// Type is the widest of the fixed-vocabulary columns because the longest operand
// names (GDDTFLAT, TODTFLAT) must read in full inside the picker, which spends
// about 25 px of the column on its padding and caret. The wavelength, layer,
// angle and weight columns hold at most a four-digit number, so the End and
// Weight columns are as wide as their headers. The flag holds one digit and is
// as wide as its widest header, the Russian Флаг. The rest are as wide as what
// they hold with 4 px either side: Pol "avg" and its list mark, Target a ramp
// "10.0→90.0", Current a wavelength "1234.56 nm", the share "100.0%".
// Column widths, and the t.meritFunctionEditor.cols key each header reads. The
// row number and the enabled tick are symbols and carry no key.
export const COLS: Column[] = [
    { key: 'num', w: 24, symbol: '#' },
    { key: 'enabled', w: 20, symbol: '✓' },
    { key: 'type', w: 80, tr: 'type' },
    { key: 'lambdaStart', w: 54, tr: 'lambdaLayer' },
    { key: 'lambdaEnd', w: 47, tr: 'endDefault' },
    { key: 'aoi', w: 44, tr: 'aoi' },
    { key: 'pol', w: 36, tr: 'pol' },
    { key: 'flag', w: 33, tr: 'flag' },
    { key: 'target', w: 58, tr: 'target' },
    { key: 'weight', w: 43, tr: 'weight' },
    { key: 'current', w: 66, tr: 'current' },
    { key: 'contribution', w: 46, tr: 'contribution' },
];

// On a design with more than one environment the Env column follows Type: the
// environment a row is scored in, All or one of them, as wide as a number and
// a short name.
const ENV_COLS = [...COLS.slice(0, 3), { key: 'env', w: 60, tr: 'env' }, ...COLS.slice(3)];

/** The table's columns: COLS, with the Env column after Type on a design with environments. */
export function tableColumns(withEnvironments: boolean) {
    return withEnvironments ? ENV_COLS : COLS;
}

/** Header text for a column. `cols` is t.meritFunctionEditor.cols. */
export const colLabel = (col: Column, cols: Record<string, string>) => col.symbol || cols[col.tr!];

const widthOf = (columns: Column[]) => columns.reduce((sum, col) => sum + col.w, 0);
const COLS_W = widthOf(COLS);

export const TABLE_W = COLS_W + 4;

/** The width below which a table of `columns` scrolls instead of shrinking, px. */
export function tableWidth(columns: Column[]) {
    return widthOf(columns) + 4;
}

/** A column's share of the table, so the rows span the window at any width. */
export function columnPercent(col: Column, columns = COLS) {
    return `${(col.w / widthOf(columns)) * 100}%`;
}
export const RANGE_AVG_TYPES = new Set(['TAV', 'RAV', 'AAV']);
export const RANGE_TARGET_TYPES = new Set(['TGT', 'RGT', 'AGT']);
const EDITABLE_KEYS = ['enabled', 'type', 'lambdaStart', 'lambdaEnd', 'aoi', 'pol', 'target', 'weight'];

// What the λ columns are headed for each operand family, as keys into
// t.meritFunctionEditor.cols. λ and the not-applicable dash are symbols and stay
// here; DASH is the empty column, not a word.
const DASH = '—';
const LAMBDA = 'λ';

/** What a cell with no value shows, in this table and beside it. */
export { DASH };
const HEADER_LABELS: [(op: Row) => boolean, Header][] = [
    [op => isMeasuredCurve(op.type), { lambdaStart: 'lamStart', lambdaEnd: 'lamEnd' }],
    [op => isBlank(op.type), { lambdaStart: 'comment', lambdaEnd: DASH }],
    [op => isLinearThickness(op.type), { lambdaStart: 'cmp', lambdaEnd: DASH }],
    [op => isConstraint(op.type), { lambdaStart: 'layer1', lambdaEnd: 'layer2' }],
    [op => isIntegral(op.type), { lambdaStart: 'integral', lambdaEnd: DASH }],
    [op => isColor(op.type), { lambdaStart: 'color', lambdaEnd: 'illObs' }],
    [op => isArgwave(op.type), { lambdaStart: 'lamStart', lambdaEnd: 'lamEnd' }],
    [op => isGroupDelayFlat(op.type), { lambdaStart: 'lamStart', lambdaEnd: 'lamEnd' }],
    [op => isPhase(op.type), { lambdaStart: LAMBDA, lambdaEnd: DASH }],
    [op => isMathSingleRef(op.type), { lambdaStart: 'refOp', lambdaEnd: DASH }],
    [op => isMathPairRef(op.type), { lambdaStart: 'refOp1', lambdaEnd: 'refOp2' }],
    [op => isConstant(op.type), { lambdaStart: DASH, lambdaEnd: DASH }],
    [op => isPPEF(op.type), { lambdaStart: 'curveRef', lambdaEnd: DASH }],
    [op => isMinmax(op.type) || RANGE_AVG_TYPES.has(op.type) || RANGE_TARGET_TYPES.has(op.type),
        { lambdaStart: 'lamStart', lambdaEnd: 'lamEnd' }],
];

const EDITABLE_COLS: [(op: Row) => boolean, string[]][] = [
    [op => isMeasuredCurve(op.type), ['enabled', 'weight']],
    [op => isDmfs(op.type), ['enabled']],
    // A comment row is never scored, so it has no on/off mark. Its Type can be
    // changed like any row's, which turns the row into an operand.
    [op => isBlank(op.type), ['type']],
    [op => isLinearThickness(op.type), ['enabled', 'type', 'lambdaStart', 'target', 'weight']],
    [op => isConstraint(op.type), ['enabled', 'type', 'lambdaStart', 'lambdaEnd', 'target', 'weight']],
    [op => isIntegral(op.type), ['enabled', 'type', 'lambdaStart', 'aoi', 'pol', 'target', 'weight']],
    [op => isColor(op.type), ['enabled', 'type', 'lambdaStart', 'lambdaEnd', 'aoi', 'pol', 'target', 'weight']],
    [op => isArgwave(op.type), ['enabled', 'type', 'lambdaStart', 'lambdaEnd', 'aoi', 'pol', 'target', 'weight']],
    [op => isGroupDelayFlat(op.type), ['enabled', 'type', 'lambdaStart', 'lambdaEnd', 'aoi', 'pol', 'target', 'weight']],
    [op => isPhase(op.type), ['enabled', 'type', 'lambdaStart', 'aoi', 'pol', 'target', 'weight']],
    [op => isMathSingleRef(op.type), ['enabled', 'type', 'lambdaStart', 'target', 'weight']],
    [op => isMathPairRef(op.type), ['enabled', 'type', 'lambdaStart', 'lambdaEnd', 'target', 'weight']],
    // A constant is never scored, so its weight changes nothing.
    [op => isConstant(op.type), ['enabled', 'type', 'target']],
    [op => isPPEF(op.type), ['enabled', 'type', 'lambdaStart', 'target', 'weight']],
];

export function typeRgba(type: string, alpha: number) {
    const rgb = TYPE_COLORS[type];
    return rgb ? `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})` : null;
}

// Opacity of a row's type tint over the panel. 12% of a saturated colour on a
// white panel reads at about 1.1:1, so rows of different types look alike; 20%
// brings a light theme to the contrast the dark themes get from 12%.
export function rowTintAlpha(light: boolean) {
    return light ? 0.2 : 0.12;
}

/**
 * What the two λ columns and the flag column are headed for the operand in
 * focus. `cols` is t.meritFunctionEditor.cols; a symbol in HEADER_LABELS is not
 * a key there and passes straight through. The flag column reads Step on a row
 * whose flag sets its search step and a dash on a row that takes no flag.
 */
export function dynamicHeaderLabels(op: Row | null | undefined, cols: Record<string, string>) {
    if (!op || isDmfs(op.type)) return { lambdaStart: cols.lambdaLayer, lambdaEnd: cols.endDefault, flag: cols.flag };
    const hit = HEADER_LABELS.find(([test]) => test(op))?.[1] ?? { lambdaStart: LAMBDA, lambdaEnd: DASH };
    return {
        lambdaStart: cols[hit.lambdaStart] ?? hit.lambdaStart,
        lambdaEnd: cols[hit.lambdaEnd] ?? hit.lambdaEnd,
        flag: rowTakesStepFlag(op) ? cols.step : DASH,
    };
}

function baseEditableCols(op: Row) {
    const hit = EDITABLE_COLS.find(([test]) => test(op));
    if (hit) return hit[1];
    return EDITABLE_KEYS.filter(key => key !== 'lambdaEnd' || RANGE_AVG_TYPES.has(op.type)
        || RANGE_TARGET_TYPES.has(op.type) || isMinmax(op.type));
}

export function editableColsForRow(op: Row) {
    const cols = baseEditableCols(op);
    return rowTakesStepFlag(op) ? [...cols, 'flag'] : cols;
}

/**
 * Whether a row can be scored in one environment: a row the merit can score.
 * A header, a comment and a constant are scored nowhere.
 */
export function takesEnvironment(op: { type?: string | null }) {
    return !isDmfs(op.type) && !isBlank(op.type) && !isConstant(op.type);
}

/** Whether a row holds a value in column `colKey`, the Env column included. */
export function rowCarries(op: Row, colKey: string) {
    return colKey === 'env' ? takesEnvironment(op) : editableColsForRow(op).includes(colKey);
}

// Operands whose λ End column carries a wavelength, so the cell shows a value
// instead of a dash. Must stay in step with editableColsForRow and
// dynamicHeaderLabels: the flatness operands sample a band and own a λ End.
export function isRangeType(type: string) {
    if (isMeasuredCurve(type)) return true;
    if (RANGE_AVG_TYPES.has(type) || RANGE_TARGET_TYPES.has(type)) return true;
    return isMinmax(type) || isInequality(type) || isArgwave(type)
        || isGroupDelayFlat(type);
}

// The unit a row's numbers are in. A measured block scores in its channel's
// unit, degrees for Ψ/Δ, dB for T in dB and a fraction otherwise, which its
// type code does not name; a PPEF row is in dB.
function rowUnits(op: ValueRow, isMeasured: boolean, units: Units) {
    const unitType = isMeasured ? (op.quantity || 'R') : op.type;
    const isPhs = isPhase(unitType);
    return {
        unitType, isPhs,
        logUnit: isPPEF(op.type) ? 'dB' : logUnit(unitType),
        phaseUnit: isPhs ? phaseUnit(unitType, units) : '',
    };
}

// A wrapped angle's residual is the shortest signed difference in
// -180°..180°, so it is taken from the merit function's own residual rather
// than recomputed here: the tooltip and the contribution share sit in the
// same cell and must not disagree at a wrap boundary. A colour row's hue
// misses by a hue difference taken the same short way, shown in degrees
// though the merit weighs it at the coating's chroma. Spectral-target and
// phase-flatness rows carry an RMS deviation as their evaluated value, rather
// than a signed current-minus-target difference. A constant is never scored
// and has none.
const RESIDUAL_DISPLAYS: [((op: ValueRow, isRampRow: boolean) => boolean), ((op: ValueRow, value: number, rawCur: number, tgt: number) => number)][] = [
    [(_op, isRampRow) => isRampRow, (_op, value) => value],
    [isHueRow, (_op, value, _rawCur, tgt) => _normalizeDegrees(value - tgt)],
    // The merit's own residual of such a row is its difference from the target taken the short
    // way round, which is what is shown.
    [op => isWrappedAngle(op.type), (op, _value, rawCur) => _normalizeDegrees(rawCur - op.target)],
];
function displayResidual(op: ValueRow, value: number | null, rawCur: number | null, tgt: number, isRampRow: boolean) {
    if (value == null || isConstant(op.type)) return null;
    const hit = RESIDUAL_DISPLAYS.find(([test]) => test(op, isRampRow));
    return hit ? hit[1](op, value, rawCur!, tgt) : value - tgt;
}

/** `unitNames` is t.units, the unit symbols in the UI language. */
export function rowDisplayMeta(op: ValueRow, rawCur: number | null, mathPercent: boolean, bandLevel: number | null = null, unitNames: Units = {}): DisplayMeta {
    const isMth = isMath(op.type);
    const isFlat = isGroupDelayFlat(op.type);
    const isMeasured = isMeasuredCurve(op.type);
    const units = rowUnits(op, isMeasured, unitNames);
    // Fraction-unit rows display value ×100 as a percent. Optical T/R/A carry a
    // fractional unit; a math row inherits percent only when its refs are optical.
    const useFraction = isFractionalUnit(units.unitType) || (isMth && mathPercent);
    const value = rawCur != null ? (useFraction ? rawCur * 100 : rawCur) : null;
    const isRampRow = isRangeTarget(op.type) || isMeasured || isFlat;
    const tgt = useFraction ? op.target * 100 : op.target;
    // A flatness operand's own value is an RMS deviation, which shares the
    // target's unit but not its meaning and goes to zero as the row is met.
    // Current shows the level the band actually reaches, so it can be read
    // against Target directly; the RMS remains available in the tooltip.
    const cur = isFlat && bandLevel != null ? bandLevel : value;
    return {
        isCon: isConstraint(op.type), isTT: isTotalThickness(op.type), isStr: isStress(op.type),
        isArg: isArgwave(op.type), isMth, isConst: isConstant(op.type),
        isPhs: units.isPhs, isMeasured, isPpef: isPPEF(op.type),
        logUnit: units.logUnit, phaseUnit: units.phaseUnit, unitNames,
        colorFormat: colorFormat(op, unitNames),
        mthPct: mathPercent, useFraction, cur, tgt,
        rawResidual: displayResidual(op, value, rawCur, tgt, isRampRow),
        isRampRow, isRange: isRangeType(op.type), takesFlag: rowTakesStepFlag(op),
    };
}

function withUnit(text: string, unit?: string | null) { return unit ? text + ' ' + unit : text; }

// A row's share of the weighted sum of squares the merit function is the root
// of. It is a share of MF², not of MF, because the terms are additive there and
// the square root is not linear; the header says so. Shares sum to 100% when MF
// is nonzero, so the column needs no per-type units or colour thresholds.
export function fmtContribution(fraction: number | null | undefined) {
    if (fraction == null) return '—';
    if (fraction === 0) return '0';
    if (fraction < 0.001) return '<0.1%';
    return (fraction * 100).toFixed(1) + '%';
}

// The bar is drawn behind the number inside the cell it already occupies, so it
// costs no width. Scaled to the largest share in the table rather than to 100%,
// so the ranking stays readable when every row holds only a few percent.
export function contributionBarWidth(fraction: number | null | undefined, largest: number) {
    if (!fraction || !(largest > 0)) return 0;
    return Math.max(0.02, fraction / largest);
}

// What the row is missing by, in its own units, for the contribution tooltip.
// The labels spell out the different residual meanings.
export function residualTooltip(meta: DisplayMeta, text: { residualSlack?: string; residualRms?: string; residualDifference?: string } = {}) {
    if (meta.rawResidual == null) return null;
    const shown = fmtResidual(meta.rawResidual, meta);
    if (meta.isCon) return `${text.residualSlack || 'Slack'} ${shown}`;
    if (meta.isRampRow) return `${text.residualRms || 'RMS deviation'} ${shown}`;
    return `${text.residualDifference || 'Current − target'}: ${shown}`;
}

// How a row's value prints: its unit and how many decimal places carry
// meaning. A math row is not here because it inherits the unit of the row it
// references, so it has no fixed scale of its own, and neither is a constant,
// a plain number.
const VALUE_FORMATS: [((meta: DisplayMeta) => unknown), ((meta: DisplayMeta) => { decimals: number; unit?: string | null } | null)][] = [
    [meta => meta.colorFormat, meta => meta.colorFormat],
    [meta => meta.logUnit, meta => ({ decimals: 3, unit: meta.logUnit })],
    [meta => meta.isPhs, meta => ({ decimals: 3, unit: meta.phaseUnit })],
    [meta => meta.isStr, meta => ({ decimals: 2, unit: meta.unitNames?.newtonPerM })],
    [meta => meta.isCon || meta.isTT || meta.isArg, meta => ({ decimals: 2, unit: meta.unitNames?.nm })],
];
function valueFormat(meta: DisplayMeta) {
    const hit = VALUE_FORMATS.find(([test]) => test(meta));
    return hit ? hit[1](meta)! : { decimals: 3, unit: '%' };
}

export function fmtCurrent(cur: number | null | undefined, meta: DisplayMeta) {
    if (cur == null) return '—';
    if (meta.isMth || meta.isConst) return cur.toPrecision(4);
    const { decimals, unit } = valueFormat(meta);
    return withUnit(cur.toFixed(decimals), unit);
}

export function fmtResidual(value: number | null | undefined, meta: DisplayMeta) {
    if (value == null) return '—';
    const sign = value >= 0 ? '+' : '';
    if (meta.isMth) return sign + value.toPrecision(3);
    const { decimals, unit } = valueFormat(meta);
    return withUnit(sign + value.toFixed(decimals), unit);
}

function rampTargetText(op: ValueRow) {
    const end = op.targetEnd != null ? op.targetEnd : op.target;
    return `${(op.target * 100).toFixed(1)}→${(end * 100).toFixed(1)}`;
}

// How a row's target prints, first match wins; a fraction prints in percent.
// A constant prints as a math row reading no unit does, as a plain number.
const TARGET_FORMATS: [((meta: DisplayMeta) => unknown), ((op: ValueRow, meta: DisplayMeta) => string)][] = [
    [meta => meta.colorFormat, (op, meta) => op.target.toFixed(meta.colorFormat!.targetDecimals)],
    [meta => meta.isMth || meta.isConst, (op, meta) => (meta.mthPct ? (op.target * 100).toFixed(2) : (op.target?.toPrecision?.(4) ?? '0'))],
    [meta => meta.logUnit && !meta.isRampRow, (op, meta) => withUnit(op.target.toFixed(2), meta.logUnit)],
    [meta => meta.isPhs, (op, meta) => withUnit(op.target.toFixed(2), meta.phaseUnit)],
    [meta => meta.isCon || meta.isTT || meta.isStr || meta.isArg, op => op.target.toFixed(2)],
    [meta => meta.isRampRow, rampTargetText],
];

export function fmtTargetDisplay(op: ValueRow, meta: DisplayMeta) {
    const hit = TARGET_FORMATS.find(([test]) => test(meta));
    return hit ? hit[1](op, meta) : (op.target * 100).toFixed(2);
}
