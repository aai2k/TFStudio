import type { SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';
type Operand = SavedMeritOperand;
type Id = string | number;
type Params = Parameters<typeof generateFilterOperands>[1];
type Common = NonNullable<Parameters<typeof generateFilterOperands>[2]>;
type Def = (typeof FILTER_TYPES)[string] & { fixedPol?: boolean };
type Words = typeof en['meritFunctionEditor']['wizard']['header'];
type Units = { nm: string };
type Format = { def: Def; params: Params; words: Words; units: Units; fieldKeys: Set<string> };
type HeaderOptions = Parameters<typeof limitsText>[0] & { tw: { header: Words; types: Record<string, { label: string }> }; typeId: string; params: Params; common: Common; units: Units; filterTypes?: Record<string, Def> };
type Wizard = HeaderOptions & { tw: { header: Words; types: Record<string, { label: string }> }; typeId: string; params: Params; common: Common; units: Units; filterTypes?: Record<string, Def>; ownRows?: { error?: string; rows: Operand[]; curves: object[]; heading: string }; aoi: number; aoiEnd: number; aoiSteps: number; pol: string; targetMode: string; stepNm: number };
import {
    DEFAULT_CONSTRAINT_LAST_LAYER, FILTER_TYPES, customTargetStatement, generateFilterOperands,
    makeOperand, makeConstraintOperand, makeDmfsOperand,
    isBandGridRow, isConstraint, isFractionalUnit, isMath, isRangeTarget, mathTargetInPercent,
    removeOperandsAndDependents, rowRangeDomain, takesStepFlag, targetDomain,
} from '../../../../utils/physics/optimizer.js';
import { parseNumberStrict } from '../../../../utils/misc/numberParsing.ts';
import { rowInEnvironment } from '../../../../utils/environments/environments.js';
import { limitRows, limitsText } from './wizardLimits.js';
import { takesEnvironment } from './mfTable/operandViewModel.js';

function hasField(ctx: Format, key: string) {
    return ctx.fieldKeys.has(key);
}

function formatRangeFields(ctx: Format) {
    const { params: p, units } = ctx;
    let text = `λ ${p.lamStart}–${p.lamEnd} ${units.nm}`;
    if (hasField(ctx, 'tStart')) {
        text += `, T ${p.tStart.toFixed(2)}`;
        if (p.tEnd != null) text += `→${p.tEnd.toFixed(2)}`;
    }
    if (hasField(ctx, 'rPct')) text += `, R=${p.rPct}%`;
    if (hasField(ctx, 'rsPct')) text += `, Rs=${p.rsPct}% / Rp=${p.rpPct}%`;
    return text;
}

function formatPassStopFields(ctx: Format) {
    const { def, params: p, words: w, units } = ctx;
    const stopFirst = hasField(ctx, 'stopStart') && def.fields[0]!.key === 'stopStart';
    return stopFirst
        ? `${w.stop} ${p.stopStart}–${p.stopEnd} ${units.nm}, ${w.pass} ${p.passStart}–${p.passEnd} ${units.nm}`
        : `${w.pass} ${p.passStart}–${p.passEnd} ${units.nm}, ${w.stop} ${p.stopStart}–${p.stopEnd} ${units.nm}`;
}

// A density is written as itself, OD ≥ 3, not as a statement about T.
const STATEMENT_UNITS: Record<string, string> = { pct: '%', dB: ' dB', OD: '' };
const COMPARISON_SYMBOLS: Record<string, string> = { le: '≤', ge: '≥', eq: '=' };
function formatCustomTarget({ params: p, units }: Format) {
    const { channel, unit, cmp } = customTargetStatement(p);
    const quantity = unit === 'OD' ? 'OD' : channel;
    return `${quantity} ${COMPARISON_SYMBOLS[cmp!]} ${p.valuePct}${STATEMENT_UNITS[unit!]}, λ ${p.lamStart}–${p.lamEnd} ${units.nm}`;
}

// The first entry whose key the type carries wins, so a three-band type has to
// be matched before the two-band one: a bandpass has a `passStart` of its own,
// and read as a plain pass-and-stop pair it would name a stop it does not have.
const FIELD_FORMATTERS: [string, (ctx: Format) => string][] = [
    ['channel', formatCustomTarget],
    ['lamStart', formatRangeFields],
    ['lam0', ({ params: p, units }) => `λ₀=${p.lam0} ${units.nm}`],
    ['lam3', ({ params: p, units }) => `λ=${p.lam1}/${p.lam2}/${p.lam3} ${units.nm}`],
    ['lam2', ({ params: p, units }) => `λ=${p.lam1}/${p.lam2} ${units.nm}`],
    ['lowStopStart', ({ params: p, words: w, units }) => `${w.stop} ${p.lowStopStart}–${p.lowStopEnd} | ${w.pass} ${p.passStart}–${p.passEnd} | ${w.stop} ${p.highStopStart}–${p.highStopEnd} ${units.nm}`],
    ['lowPassStart', ({ params: p, words: w, units }) => `${w.pass} ${p.lowPassStart}–${p.lowPassEnd} | ${w.stop} ${p.stopStart}–${p.stopEnd} | ${w.pass} ${p.highPassStart}–${p.highPassEnd} ${units.nm}`],
    ['passStart', formatPassStopFields],
];

function formatDmfsFields(def: Def, params: Params, words: Words, units: Units) {
    const ctx = { def, params, words, units, fieldKeys: new Set(def.fields.map(field => field.key)) };
    const entry = FIELD_FORMATTERS.find(([key]) => hasField(ctx, key));
    return entry ? entry[1](ctx) : '';
}

// The header is written in the UI language: `tw.header` holds its words and
// `units`, t.units, the wavelength unit; the symbols around them (λ, T, R, °)
// are the same in every language.
export function buildDmfsComment(options: HeaderOptions) {
    const { tw, typeId, params, common, units } = options;
    const words = tw.header;
    const def = (options.filterTypes?.[typeId] || FILTER_TYPES[typeId])!;
    const typeLabel = tw.types[typeId]?.label || typeId;
    const fieldText = formatDmfsFields(def, params, words, units);
    const aoiText = common.aoi === common.aoiEnd || common.aoiEnd == null
        ? `${words.aoi} ${common.aoi}°`
        : `${words.aoi} ${common.aoi}–${common.aoiEnd}° (${words.steps(common.aoiSteps)})`;
    // A type that sets polarization itself does not carry the wizard's choice.
    let text = def.fixedPol
        ? `${typeLabel}, ${fieldText}, ${aoiText}`
        : `${typeLabel}, ${fieldText}, ${aoiText}, ${words.pol(common.pol)}`;
    if (def.supportsTargetMode) {
        text += common.targetMode === 'discrete'
            ? `, ${words.discrete(common.stepNm)}`
            : `, ${words.continuous}`;
    }
    return text + limitsText(options);
}

// The header of a block of a type that builds its own rows: the type, then
// what the rows read, `heading`, such as the curve a curve type read, whose
// angle and polarization the rows take.
function ownRowsComment(options: Wizard, heading: string) {
    const typeLabel = options.tw.types[options.typeId]?.label || options.typeId;
    return `${typeLabel}, ${heading}${limitsText(options)}`;
}

/**
 * The block the wizard writes, and the curves it adds to the design. The rows
 * of a type that builds its own come in `options.ownRows`, { rows, curves,
 * heading } or { error }: a curve type's (curveWizardModel.js), built where
 * the design is at hand, and the Color preset's (colorTargetModel.js). When
 * they name an error the block is empty.
 */
export function buildWizardResult(options: Wizard) {
    const { ownRows } = options;
    if (ownRows?.error) return { block: [], curves: [], error: ownRows.error };
    const block = ownRows
        ? [makeDmfsOperand(ownRowsComment(options, ownRows.heading)), ...ownRows.rows]
        : filterTypeBlock(options);
    return { block: [...block, ...limitRows(options)], curves: ownRows?.curves || [], error: null };
}

export function buildWizardBlock(options: Wizard) {
    return buildWizardResult(options).block;
}

function filterTypeBlock(options: Wizard) {
    const {
        tw, typeId, params, pol, targetMode, units,
        minEnabled, minThick, maxEnabled, maxThick, totalEnabled, maxTotal,
    } = options;
    const common = {
        aoi: Number(options.aoi) || 0,
        aoiEnd: Number(options.aoiEnd) || 0,
        aoiSteps: Math.max(1, Math.round(options.aoiSteps)),
        pol,
        targetMode,
        stepNm: Number(options.stepNm) || 1,
    };
    const comment = buildDmfsComment({
        tw, typeId, params, common, units,
        minEnabled, minThick, maxEnabled, maxThick, totalEnabled, maxTotal,
    });
    return [makeDmfsOperand(comment), ...generateFilterOperands(typeId, params, common)];
}

export function wizardAppendRow(operandCount: number) {
    return (operandCount || 0) + 1;
}

export function wizardGenerationRows(startRow: number, blockLength: number) {
    const normalized = Math.max(1, Math.round(startRow));
    return { startRow: normalized, nextStartRow: normalized + blockLength };
}

/**
 * Build a table row of any operand type.
 *
 * A thickness constraint reads λ Start and λ End as a layer range, so it needs
 * different defaults from a spectral operand and cannot come out of makeOperand.
 * Its range covers layers the design does not have yet, because synthesis adds
 * them and a constraint written for today's layer count would silently stop
 * covering the stack it grows.
 */
export function makeRowOperand(spec?: Operand | null): Operand {
    const item = spec ?? { type: 'BLNK', comment: '' };
    if (!isConstraint(item.type)) return makeOperand(item) as Operand;
    return makeConstraintOperand({
        lambdaStart: 1, lambdaEnd: DEFAULT_CONSTRAINT_LAST_LAYER, ...item,
    } as Parameters<typeof makeConstraintOperand>[0]) as Operand;
}

/**
 * Change a row's operand type, keeping the fields that still mean the same thing
 * and reseeding the ones that do not.
 *
 * λ Start, λ End and the target are numbers whose meaning comes from the type.
 * Carried across a type change they are not merely unhelpful but wrong: a row
 * retyped from RAV to MNT would constrain layers 400 to 700 to be at least 0.99
 * nm thick, none of which the user asked for and all of which looks deliberate.
 * The flag goes when the new type takes none, so a row retyped back starts
 * from the default step, and so does a band row's Step 0, its automatic grid,
 * which a row that looks for a peak does not have. The environment a row is
 * scored in goes when the new type is scored nowhere, a comment or a
 * constant.
 */
// What a row's λ Start and λ End cells hold: wavelengths, or on a colour row
// its quantity and its illuminant and observer.
const RANGE_FIELDS = ['lambdaStart', 'lambdaEnd', 'color', 'illuminant', 'observer'];

export function retypeOperand(op: Operand, type: string) {
    const next: Operand = { ...op, id: op.id, type };
    if (rowRangeDomain(type) !== rowRangeDomain(op.type!)) RANGE_FIELDS.forEach(key => delete next[key]);
    if (targetDomain(type) !== targetDomain(op.type!)) delete next.target;
    if (!takesStepFlag(next as Parameters<typeof takesStepFlag>[0]) || (next.flag === 0 && !isBandGridRow(type))) delete next.flag;
    if (!takesEnvironment(next)) delete next.env;
    // A row that becomes DEL is a new DEL row and reads Δ as a new one does.
    if (type !== op.type) delete next.deltaConvention;
    return makeRowOperand(next);
}

export function editOperand(operands: Operand[], id: Id, key: string, value: unknown): Operand[] {
    return operands.map(op => {
        if (op.id !== id) return op;
        if (key === '_patch') return { ...op, ...(value as object) };
        if (key === 'type') return retypeOperand(op, value as string);
        if (key === 'env') return rowInEnvironment(op, value as string);
        if (key !== 'target') return { ...op, [key]: value };

        const target = parseNumberStrict(value);
        const operandsById = new Map(operands.map(item => [item.id, item]));
        const mathPercent = isMath(op.type) && mathTargetInPercent(op, operandsById as Parameters<typeof mathTargetInPercent>[1]);
        const percentTarget = isFractionalUnit(op.type) || (isMath(op.type) && mathPercent);
        const next: Operand = { ...op, target: percentTarget ? target / 100 : target };
        // A single number typed into a spectral target means a flat target: the
        // ramp end follows, or a row set to 100→100 would turn into 0→100.
        if (isRangeTarget(op.type)) next.targetEnd = next.target;
        return next;
    });
}

export function replaceOperandTail(operands: Operand[], block: Operand[], startRow?: number | null) {
    const pos = Math.max(0, Math.min((startRow ?? operands.length + 1) - 1, operands.length));
    return { operands: [...operands.slice(0, pos), ...block], selectedId: null };
}

// A row that already carries an id is complete, as a paste of copied rows
// gives it, and goes in as it is; anything else is built as a new row.
export function addOperands(operands: Operand[], data: Operand | Operand[] | null | undefined, atIndex?: number, createOperand: (item?: Operand | null) => Operand = makeRowOperand) {
    const list = Array.isArray(data) ? data : [data];
    const added = list.map(item => (item?.id ? item : createOperand(item ?? { type: 'BLNK', comment: '' })));
    if (added.length === 0) return null;
    const pos = atIndex == null ? operands.length : Math.max(0, Math.min(atIndex, operands.length));
    return {
        operands: [...operands.slice(0, pos), ...added, ...operands.slice(pos)],
        selectedId: added[added.length - 1]!.id,
    };
}

export function insertOperand(operands: Operand[], insertIndex: number, createOperand: (item?: Operand | null) => Operand = makeRowOperand) {
    const op = createOperand({ type: 'BLNK', comment: '' });
    const pos = Math.max(0, Math.min(insertIndex, operands.length));
    return {
        operands: [...operands.slice(0, pos), op, ...operands.slice(pos)],
        selectedId: op.id,
    };
}

export function duplicateOperands(operands: Operand[], ids: Id[] | Id, makeId = () => makeOperand().id) {
    const idSet = new Set(Array.isArray(ids) ? ids : [ids]);
    if (idSet.size === 0) return null;
    const result: Operand[] = [];
    let selectedId: string | null = null;
    for (const op of operands) {
        result.push(op);
        if (idSet.has(op.id!)) {
            const clone = { ...op, id: makeId(), enabled: op.enabled !== false };
            result.push(clone);
            selectedId = clone.id;
        }
    }
    return { operands: result, selectedId };
}

export function deleteOperands(operands: Operand[], ids: Id[]) {
    return { operands: removeOperandsAndDependents(operands, ids), selectedId: null };
}

export function moveOperand(operands: Operand[], selectedId: Id | null, direction: number) {
    const index = operands.findIndex(op => op.id === selectedId);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= operands.length) return operands;
    const moved = operands.slice();
    [moved[index], moved[nextIndex]] = [moved[nextIndex]!, moved[index]!];
    return moved;
}
