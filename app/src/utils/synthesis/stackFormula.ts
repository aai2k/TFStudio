/**
 * Stack Formula — parse a compact symbolic coating description into a layer
 * stack, and emit a formula back from a design.
 *
 * Formula syntax (standard symbolic coating notation):
 *   • Layer materials are written by their abbreviations (symbols).
 *   • A numeric PREFIX coefficient is the layer's optical thickness in
 *     QUARTER-WAVE OPTICAL THICKNESS (QWOT) units; the factor 1 may be omitted.
 *         H 0.5L 2H L   →  QWOT = 1, 0.5, 2, 1
 *   • A repeated group is written  (…)^n :
 *         (H L)^4 H     →  9 layers  (HL repeated 4×, then one H)
 *   • "Start from substrate" toggles whether the sequence is read from the
 *     substrate side or from the ambient (incident) side.
 *   • Multi-character abbreviations must be separated by spaces.
 *     Single-character symbols may be written adjacently, and a whole-number
 *     coefficient may sit anywhere inside such a run:
 *         HL            →  H, L
 *         LHLHL6HLHLH   →  L H L H L 6H L H L H
 *
 * TFStudio extension: the formula may carry the media as
 *   <incident> | <layers> | <substrate>
 * e.g.  Air | (HL)^4 H | BK7 .  Either or both sides may be omitted (then the
 * design's current media are kept). 'Sub'/'Substrate' on the right keeps the
 * current substrate material; 'Glass' is an alias for BK7.
 *
 * QWOT → physical thickness:   d = coef · λ₀ / (4·n(λ₀))   (Macleod §3.1).
 * The conversion is exact and lossless in QWOT space, so any physical
 * thickness round-trips through `formulaOf` → `buildStackFromFormula` at a
 * fixed λ₀.
 *
 * This module is pure JS and Node-safe (no React / DOM); material lookups go
 * through catalogManager / materialDatabase, which are also Node-safe.
 */

import { getMaterialById, materialLabel, normalizeId } from '../materials/catalogManager.js';
import { getMaterial } from '../materials/materialDatabase.js';
import { designMaterialLookup } from '../materials/designMaterials.js';
import { MaterialHasNoIndexError } from '../materials/materialIndexAt.js';

type ErrorResult = { errorKey: string; errorArgs?: (string | number)[]; errorPos?: number };
type Ok<T> = T & { errorKey?: never };
type Token = { type: string; pos: number; value?: string | number; raw?: string };
type Atom = { coef: number; sym: string; pos: number };
type Side = { sym: string; pos: number };
type Context = { toks: Token[]; i: number };
type Resolvers = { resolveMatId: (sym: string) => string | null; getN: (id: string, lambda: number) => number };
type SymbolMap = Record<string, string>;
type Layer = { material: string; thickness?: number };
type Options = { text?: unknown; symbolMap?: SymbolMap; refLambda?: number; startFromSubstrate?: boolean; idSeed?: string; resolvers?: Resolvers; layers?: Layer[]; incident?: string | null; substrate?: string | null; compress?: boolean };
type ParseOk = { ok: true; atoms: Atom[]; incident: Side | null; exit: Side | null; hasSides: boolean };



// A failure travels as a code plus its arguments; the Stack Formula window turns
// it into text with t.stackFormula.errors. Keeping words out of the parser lets
// the same message read in the user's language.
const passError = (r: ErrorResult) => ({ errorKey: r.errorKey, errorArgs: r.errorArgs, errorPos: r.errorPos });

// ── Default symbol table ────────────────────────────────────────────────────
//
// H / L / M follow the filter-design convention (high / low / medium index).
// These are *defaults*; the UI lets the user reassign them and add symbols.
export const DEFAULT_SYMBOL_MAP = {
    H: 'builtin:TiO2',
    L: 'builtin:SiO2',
    M: 'builtin:Al2O3',
};

// Right-side keywords that mean "keep the current substrate" rather than a
// concrete material.
const SUBSTRATE_KEEP_WORDS = new Set(['sub', 'substrate']);
// Convenience aliases recognised even without an explicit symbol-map entry.
const MATERIAL_ALIASES: Record<string, string> = { Glass: 'builtin:BK7' };

// ── Material resolvers (injectable for tests) ───────────────────────────────

function defaultResolveMatId(sym: string) {
    if (!sym) return null;
    if (MATERIAL_ALIASES[sym]) return MATERIAL_ALIASES[sym];
    // Compound or legacy id known to the catalog?
    if (getMaterialById(sym)) return sym.includes(':') ? sym : normalizeId(sym);
    // Legacy builtin name in the materialDatabase map (e.g. 'BK7', 'Air')?
    const direct = getMaterial(sym);
    if (direct && direct.id === sym) return sym;
    return null;
}

function defaultGetN(matId: string, lambda0: number) {
    return designMaterialLookup(null)(matId).getNK(lambda0)[0];
}

const DEFAULT_RESOLVERS = { resolveMatId: defaultResolveMatId, getN: defaultGetN };

export function stackFormulaResolvers(design: Parameters<typeof designMaterialLookup>[0]) {
    const resolveMaterial = designMaterialLookup(design);
    return {
        resolveMatId: defaultResolveMatId,
        getN: (matId: string, lambda0: number) => resolveMaterial(matId).getNK(lambda0)[0],
    };
}

// ── Tokenizer ───────────────────────────────────────────────────────────────
//
// Tokens: '|', '(', ')', '^', number, identifier.
// Identifiers are a maximal run [A-Za-z][A-Za-z0-9_]* (so SiO2, Nb2O5, BK7,
// N-BK7 → split on '-' though; we keep '-' out, see note). Numbers start with a
// digit or a dot.

const TOK = { PIPE: '|', LP: '(', RP: ')', CARET: '^', NUM: 'num', ID: 'id' };

// Single-character punctuation tokens, mapped to their token type.
const PUNCT: Record<string, string> = { '|': TOK.PIPE, '(': TOK.LP, ')': TOK.RP, '^': TOK.CARET };

const isDigit = (ch: string) => ch >= '0' && ch <= '9';
const isAlpha = (ch: string) => (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z');
const isAlnum = (ch: string) => isAlpha(ch) || isDigit(ch);
const isSpace = (ch: string) => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';

// Scan a number token starting at i (digits and dots). Returns { token, next }
// or { error, errorPos }.
function scanNumber(s: string, i: number): ErrorResult | Ok<{ token: Token; next: number }> {
    let j = i + 1;
    while (j < s.length && (isDigit(s[j]!) || s[j] === '.')) j++;
    const raw = s.slice(i, j);
    const val = parseFloat(raw);
    // Reject malformed numbers. parseFloat("1.2.3") silently returns 1.2
    // (dropping ".3"), so guard against more than one decimal point in the
    // consumed run in addition to the non-finite check.
    if (!isFinite(val) || (raw.match(/\./g) || []).length > 1) {
        return { errorKey: 'invalidNumber', errorArgs: [raw], errorPos: i };
    }
    return { token: { type: TOK.NUM, value: val, raw, pos: i }, next: j };
}

// Scan an identifier token starting at i ([A-Za-z][A-Za-z0-9_]*).
function scanIdent(s: string, i: number): Ok<{ token: Token; next: number }> {
    let j = i + 1;
    while (j < s.length && (isAlnum(s[j]!) || s[j] === '_')) j++;
    return { token: { type: TOK.ID, value: s.slice(i, j), pos: i }, next: j };
}

export function tokenizeStackFormula(text: unknown): ErrorResult | Ok<{ tokens: Token[] }> {
    const tokens: Token[] = [];
    const s = String(text ?? '');
    let i = 0;

    while (i < s.length) {
        const ch = s[i]!;
        if (isSpace(ch)) { i++; continue; }
        if (PUNCT[ch]) { tokens.push({ type: PUNCT[ch], pos: i }); i++; continue; }
        let scan = null;
        if (isDigit(ch) || ch === '.') scan = scanNumber(s, i);
        else if (isAlpha(ch)) scan = scanIdent(s, i);
        else return { errorKey: 'unexpectedChar', errorArgs: [ch], errorPos: i };
        if (scan.errorKey) return passError(scan);
        tokens.push((scan as Ok<{ token: Token; next: number }>).token);
        i = (scan as Ok<{ token: Token; next: number }>).next;
    }
    return { tokens };
}

// ── Parser ──────────────────────────────────────────────────────────────────
//
// Grammar (recursive descent):
//   Stack    := (Side '|')? Layers ('|' Side)?     -- 0 or 2 pipes
//   Side     := Identifier
//   Layers   := Group+
//   Group    := '(' Layers ')' '^' Integer  |  Atom
//   Atom     := Number? Identifier            -- coef is a QWOT multiplier
//
// Result atoms are FLAT (groups expanded) and symbol-agnostic: each atom is
// { coef, sym, pos } where `sym` is the raw identifier string. Single-char
// adjacency segmentation is deferred to `buildStackFromFormula` because it
// needs the symbol map.

// Tokenize, reject an empty stream, and split off the optional
// "incident | layers | substrate" side materials. Returns the layer token run
// plus the resolved sides, or { error, errorPos }.
function preflightFormula(text: unknown): ErrorResult | Ok<{ incident: Side | null; exit: Side | null; layerToks: Token[]; hasSides: boolean }> {
    const tk = tokenizeStackFormula(text);
    if (tk.errorKey) return passError(tk);
    const tokens = (tk as Ok<{ tokens: Token[] }>).tokens;
    if (tokens.length === 0) return { errorKey: 'empty', errorPos: 0 };

    // Split on top-level pipes (pipes never appear inside groups in this grammar).
    const pipeIdx: number[] = [];
    tokens.forEach((t, idx) => { if (t.type === TOK.PIPE) pipeIdx.push(idx); });
    if (pipeIdx.length !== 0 && pipeIdx.length !== 2) {
        const at = pipeIdx.length === 1 ? tokens[pipeIdx[0]!]!.pos : tokens[0]!.pos;
        return { errorKey: 'twoPipes', errorPos: at };
    }

    const hasSides = pipeIdx.length === 2;
    const sides = hasSides ? splitSides(tokens, pipeIdx) : {} as Ok<{ incident?: Side | null; exit?: Side | null; layerToks?: Token[] }>;
    if (sides.errorKey) return passError(sides);
    return { incident: null, exit: null, layerToks: tokens, hasSides, ...sides as Ok<{ incident?: Side | null; exit?: Side | null; layerToks?: Token[] }> };
}

export function parseStackFormula(text: unknown): ({ ok: false } & ErrorResult) | ParseOk {
    const pre = preflightFormula(text);
    if (pre.errorKey) return { ok: false, ...passError(pre) };
    const { incident, exit, layerToks, hasSides } = pre as Ok<{ incident: Side | null; exit: Side | null; layerToks: Token[]; hasSides: boolean }>;

    const ctx = { toks: layerToks, i: 0 };
    const atoms: Atom[] = [];
    const res = parseLayers(ctx, atoms, /*topLevel*/ true);
    if (res.errorKey) return { ok: false, ...passError(res) };
    if (atoms.length === 0) return { ok: false, errorKey: 'noLayers', errorPos: layerToks[0]?.pos ?? 0 };

    return {
        ok: true,
        atoms,                       // [{coef, sym, pos}]
        incident, exit,
        hasSides,
    };
}

// Split an "incident | layers | substrate" token stream into its three parts
// and parse the two side materials. Called only when exactly two pipes exist.
// Returns { incident, exit, layerToks } or { error, errorPos }.
function splitSides(tokens: Token[], pipeIdx: number[]): ErrorResult | Ok<{ incident: Side | null; exit: Side | null; layerToks: Token[] }> {
    const layerToks = tokens.slice(pipeIdx[0]! + 1, pipeIdx[1]);
    const lside = parseSide(tokens.slice(0, pipeIdx[0]));
    if (lside.errorKey) return passError(lside);
    const left = lside as Ok<{ sym: string | null; pos?: number }>;
    const rside = parseSide(tokens.slice(pipeIdx[1]! + 1));
    if (rside.errorKey) return passError(rside);
    const right = rside as Ok<{ sym: string | null; pos?: number }>;
    return {
        layerToks,
        incident: left.sym ? { sym: left.sym, pos: left.pos! } : null,
        exit:     right.sym ? { sym: right.sym, pos: right.pos! } : null,
    };
}

function parseSide(toks: Token[]): ErrorResult | Ok<{ sym: string | null; pos?: number }> {
    if (toks.length === 0) return { sym: null };   // empty side = keep current
    if (toks[0]!.type !== TOK.ID) return { errorKey: 'sideSymbol', errorPos: toks[0]!.pos };
    if (toks.length > 1) return { errorKey: 'tokenAfterSide', errorPos: toks[1]!.pos };
    return { sym: toks[0]!.value as string, pos: toks[0]!.pos };
}

function parseLayers(ctx: Context, out: Atom[], topLevel: boolean): ErrorResult | Ok<{ ok: true; produced: number }> {
    let produced = 0;
    while (ctx.i < ctx.toks.length) {
        const t = ctx.toks[ctx.i]!;
        if (t.type === TOK.RP) {
            if (topLevel) return { errorKey: 'unmatchedParen', errorPos: t.pos };
            return { ok: true, produced };
        }
        const g = parseGroup(ctx, out);
        if (g.errorKey) return g;
        produced += (g as Ok<{ ok: true; produced: number }>).produced;
    }
    if (!topLevel) return { errorKey: 'missingParen', errorPos: ctx.toks[ctx.toks.length - 1]?.pos ?? 0 };
    return { ok: true, produced };
}

function parseGroup(ctx: Context, out: Atom[]): ErrorResult | Ok<{ ok: true; produced: number }> {
    const t = ctx.toks[ctx.i]!;
    return t.type === TOK.LP ? parseRepeatGroup(ctx, out, t) : parseAtom(ctx, out, t);
}

// '^' Integer — consume the exponent suffix after a group's ')'. Returns { n }
// (a positive integer repeat count) or { error, errorPos }.
function parseRepeatCount(ctx: Context, t: Token): ErrorResult | Ok<{ n: number }> {
    if (ctx.toks[ctx.i]?.type !== TOK.CARET) return { errorKey: 'caretAfterGroup', errorPos: ctx.toks[ctx.i]?.pos ?? t.pos };
    ctx.i++; // consume '^'
    const nTok = ctx.toks[ctx.i];
    if (!nTok || nTok.type !== TOK.NUM) return { errorKey: 'repeatCount', errorPos: nTok?.pos ?? t.pos };
    const n = nTok.value as number;
    if (!(Number.isInteger(n) && n >= 1)) return { errorKey: 'repeatPositive', errorPos: nTok.pos };
    ctx.i++; // consume number
    return { n };
}

// '(' Layers ')' '^' Integer — parse a repeated group and expand it in place by
// duplicating the block produced between [start, out.length) (n−1) more times.
function parseRepeatGroup(ctx: Context, out: Atom[], t: Token): ErrorResult | Ok<{ ok: true; produced: number }> {
    ctx.i++; // consume '('
    const start = out.length;
    const inner = parseLayers(ctx, out, /*topLevel*/ false);
    if (inner.errorKey) return inner;
    // ctx.i now points at the matching ')'
    if (ctx.toks[ctx.i]?.type !== TOK.RP) return { errorKey: 'missingParen', errorPos: t.pos };
    ctx.i++; // consume ')'
    const cnt = parseRepeatCount(ctx, t);
    if (cnt.errorKey) return cnt;
    const n = (cnt as Ok<{ n: number }>).n;
    const block = out.slice(start);
    let produced = block.length;
    for (let r = 1; r < n; r++) {
        for (const a of block) out.push({ ...a });
        produced += block.length;
    }
    return { ok: true, produced };
}

// Atom := Number? Identifier — the coefficient (QWOT multiplier) binds to the
// following material symbol; a bare symbol implies coefficient 1.
function parseAtom(ctx: Context, out: Atom[], t: Token): ErrorResult | Ok<{ ok: true; produced: number }> {
    if (t.type === TOK.NUM) {
        const idx = ctx.i + 1;
        const idTok = ctx.toks[idx];
        if (!idTok || idTok.type !== TOK.ID)
            return { errorKey: 'symbolAfterCoefficient', errorPos: idTok?.pos ?? t.pos };
        out.push({ coef: t.value as number, sym: idTok.value as string, pos: t.pos });
        ctx.i = idx + 1;
        return { ok: true, produced: 1 };
    }
    if (t.type === TOK.ID) {
        out.push({ coef: 1, sym: t.value as string, pos: t.pos });
        ctx.i++;
        return { ok: true, produced: 1 };
    }
    return { errorKey: 'expectedLayer', errorPos: t.pos };
}

// ── Symbol resolution + single-char segmentation ────────────────────────────

// One group of a symbol run: an optional whole-number coefficient followed by a
// single letter ("6H", "L").
const RUN_GROUP = /(\d+)?([A-Za-z])/g;

// Split a run such as "LHLHL6HLHLH" into [{sym, coef}] groups. Every group's
// letter must be a single-char symbol and the groups must cover the whole run;
// otherwise null (a trailing digit, a digit before an unknown letter, ...).
function segmentRun(sym: string, singles: Set<string>) {
    const parts = [];
    let end = 0;
    for (const m of sym.matchAll(RUN_GROUP)) {
        if (m.index !== end || !singles.has(m[2]!)) return null;
        parts.push({ sym: m[2]!, coef: m[1] ? Number(m[1]) : 1 });
        end = m.index + m[0].length;
    }
    return end === sym.length ? parts : null;
}

/**
 * Resolve one atom's raw symbol to a list of {matId, coef} layer specs.
 * Tries: (1) symbol map, (2) direct material, (3) segmentation of a run of
 * single-char symbols, each optionally preceded by a whole-number coefficient
 * ("HL" → H, L; "LHLHL6HLHLH" → L H L H L 6H L H L H). The atom's own
 * coefficient binds to the FIRST resulting layer; the rest keep the coefficient
 * written inside the run, or 1.
 * Returns { specs } or { unknown: <substring that failed> }.
 */
export function resolveAtom(atom: Atom, symbolMap: SymbolMap, resolvers: Resolvers = DEFAULT_RESOLVERS) {
    const { sym, coef } = atom;
    // (1) symbol map
    if (Object.prototype.hasOwnProperty.call(symbolMap, sym)) {
        return { specs: [{ matId: symbolMap[sym], coef }] };
    }
    // (2) direct material (alias / catalog / legacy)
    const direct = resolvers.resolveMatId(sym);
    if (direct) return { specs: [{ matId: direct, coef }] };
    // (3) run of single-char symbols with optional inner coefficients
    const singles = new Set(Object.keys(symbolMap).filter(k => k.length === 1));
    if (sym.length > 1 && singles.size > 0) {
        const parts = segmentRun(sym, singles);
        if (parts) {
            return { specs: parts.map((p, k) => ({ matId: symbolMap[p.sym], coef: k === 0 ? coef : p.coef })) };
        }
    }
    return { unknown: sym };
}

/**
 * Collect the distinct raw symbols in the parsed atoms that DON'T resolve under
 * the given symbol map (so the UI can prompt the user to assign them). Symbols
 * that segment into known single-char symbols are considered resolved.
 */
export function collectUnknownSymbols(atoms: Atom[], symbolMap: SymbolMap, resolvers: Resolvers = DEFAULT_RESOLVERS) {
    const unknown = [];
    const seen = new Set();
    for (const a of atoms) {
        const r = resolveAtom(a, symbolMap, resolvers);
        if (r.unknown && !seen.has(r.unknown)) { seen.add(r.unknown); unknown.push(r.unknown); }
    }
    return unknown;
}

// ── Build a layer stack from a formula ──────────────────────────────────────

let _seq = 0;
function newLayerId(seed: string) { return `l-${seed}-${_seq++}`; }

/**
 * Compile a formula string into layers + media.
 *
 * opts:
 *   text                 — formula string
 *   symbolMap            — { sym: matId }
 *   refLambda            — λ₀ (nm) for QWOT→nm conversion
 *   startFromSubstrate   — if true the layer sequence is read substrate→ambient
 *                          and reversed into TFStudio's ambient→substrate order
 *   idSeed               — string seed for stable layer ids (tests/determinism)
 *   resolvers            — { resolveMatId, getN } (injectable; defaults provided)
 *
 * Returns:
 *   { ok, error?, errorPos?,
 *     layers: [{id, material, thickness, locked:false}],   // ambient→substrate
 *     incidentMaterial: matId|null,    // null = side omitted, keep current
 *     substrateMaterial: matId|null,   // null = omitted OR 'Sub' keep-current
 *     refLambda,
 *     unknownSymbols: [...] }
 */
// Resolve the optional incident / substrate side materials of a parsed formula.
// A null result means the side was omitted (or the substrate keyword 'Sub'),
// i.e. keep the design's current medium.
function resolveStackSides(parsed: ParseOk, symbolMap: SymbolMap, resolvers: Resolvers) {
    const unknown: Side[] = [];
    const sideMat = (side: Side | null) => {
        if (!side) return null;
        const matId = resolvers.resolveMatId(side.sym) || symbolMap[side.sym] || null;
        if (!matId) unknown.push(side);
        return matId;
    };
    const incidentMaterial = sideMat(parsed.incident);
    let substrateMaterial = null;
    if (parsed.exit && !SUBSTRATE_KEEP_WORDS.has(parsed.exit.sym.toLowerCase())) {
        substrateMaterial = sideMat(parsed.exit);
    }
    return { incidentMaterial, substrateMaterial, unknown };
}

export function buildStackFromFormula(opts: Options | null | undefined) {
    const {
        text,
        symbolMap = DEFAULT_SYMBOL_MAP,
        refLambda = 550,
        startFromSubstrate = false,
        idSeed = 'sf',
        resolvers = DEFAULT_RESOLVERS,
    } = opts || {};

    const parsed = parseStackFormula(text);
    if (!parsed.ok) return { ok: false, ...passError(parsed) };

    if (!(refLambda > 0)) return { ok: false, errorKey: 'refLambdaPositive', errorPos: 0 };

    // Resolve layer and boundary symbols before constructing any layers.
    const sides = resolveStackSides(parsed, symbolMap, resolvers);
    const unresolved = sides.unknown.map(side => ({ sym: side.sym, pos: side.pos }));
    for (const atom of parsed.atoms) {
        const resolved = resolveAtom(atom, symbolMap, resolvers);
        if (resolved.unknown) unresolved.push({ sym: resolved.unknown, pos: atom.pos });
    }
    unresolved.sort((a, b) => a.pos - b.pos);
    const unknownSymbols = [...new Set(unresolved.map(item => item.sym))];
    if (unknownSymbols.length > 0) {
        return {
            ok: false,
            errorKey: 'unknownSymbols',
            errorArgs: [unknownSymbols.join(', '), unknownSymbols.length],
            errorPos: unresolved[0]?.pos ?? 0,
            unknownSymbols,
        };
    }

    // Expand atoms → layer specs (segmentation), then to physical layers.
    const specs = [];
    for (const a of parsed.atoms) {
        const r = resolveAtom(a, symbolMap, resolvers);
        for (const sp of r.specs!) specs.push({ ...sp, pos: a.pos, n: resolvers.getN(sp.matId!, refLambda) });
    }

    // A material with no index at λ₀, past a pole of its formula, has no
    // quarter wave there. It is reported rather than built 0 nm thick.
    const unindexed = specs.find(sp => !(sp.n > 0));
    if (unindexed) {
        return {
            ok: false,
            errorKey: 'noIndex',
            errorArgs: [materialLabel(unindexed.matId!) || unindexed.matId, refLambda],
            errorPos: unindexed.pos,
        };
    }

    const layers = specs.map(sp => ({
        id: newLayerId(idSeed),
        material: sp.matId,
        thickness: sp.coef * refLambda / (4 * sp.n),     // quarter-wave physical thickness
        locked: false,
    }));

    // TFStudio stores frontLayers ambient→substrate (frontLayers[0] = outermost).
    // If the user wrote the formula starting at the substrate, reverse it.
    if (startFromSubstrate) layers.reverse();

    const { incidentMaterial, substrateMaterial } = sides;

    return { ok: true, layers, incidentMaterial, substrateMaterial, refLambda, unknownSymbols: [] };
}

// ── Auto-detect symbols from an existing stack ──────────────────────────────

/**
 * Map a design's distinct layer materials to clean H/L/M symbols ranked by
 * refractive index (highest → H, lowest → L), so a formula seeded from an
 * existing design is compact and readable instead of dumping raw material ids
 * as pseudo-symbols.
 *
 *   layers    — [{material, …}]
 *   refLambda — λ₀ (nm) at which to rank by n
 *   resolvers — { getN } (injectable)
 * Returns { symbolMap:{sym:matId}, id2sym:{matId:sym}, ranked:[matId…] }.
 */
export function autoSymbolMap(layers: Layer[] | null | undefined, refLambda = 550, resolvers: Resolvers = DEFAULT_RESOLVERS) {
    const ids: string[] = [];
    for (const l of (layers || [])) if (l.material && !ids.includes(l.material)) ids.push(l.material);
    const ranked = ids.slice().sort((a, b) => resolvers.getN(b, refLambda) - resolvers.getN(a, refLambda));
    const id2sym: Record<string, string> = {};
    const n = ranked.length;
    if (n === 1) {
        id2sym[ranked[0]!] = 'H';
    } else if (n === 2) {
        id2sym[ranked[0]!] = 'H'; id2sym[ranked[1]!] = 'L';
    } else if (n === 3) {
        id2sym[ranked[0]!] = 'H'; id2sym[ranked[1]!] = 'M'; id2sym[ranked[2]!] = 'L';
    } else if (n > 3) {
        const mids = ['M', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'J', 'K', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'];
        id2sym[ranked[0]!] = 'H';
        for (let i = 1; i < n - 1; i++) id2sym[ranked[i]!] = mids[i - 1] || `Z${i}`;
        id2sym[ranked[n - 1]!] = 'L';
    }
    const symbolMap: SymbolMap = {};
    for (const id of ranked) symbolMap[id2sym[id]!] = id;
    return { symbolMap, id2sym, ranked };
}

// ── Emitter: design → formula (best-effort round-trip) ──────────────────────

function fmtCoef(coef: number) {
    // Omit factor 1 (standard convention). Render near-integers as integers,
    // otherwise up to 6 decimals (trailing zeros trimmed) — keeps the QWOT→nm
    // round-trip accurate to ~1e-4 nm while staying human-readable.
    if (Math.abs(coef - 1) < 5e-7) return '';
    const r = Math.round(coef);
    if (Math.abs(coef - r) < 5e-7) return String(r);
    let s = coef.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
    return s;
}

// How many times the block [i, i+p) repeats consecutively at position i.
function countPeriodRepeats(tokenStrs: string[], i: number, p: number, n: number) {
    let count = 1;
    for (let base = i + p; base + p <= n; base += p) {
        let same = true;
        for (let q = 0; q < p; q++) {
            if (tokenStrs[i + q] !== tokenStrs[base + q]) { same = false; break; }
        }
        if (!same) break;
        count++;
    }
    return count;
}

// Pick the period at position i whose repeat covers the most tokens (ties broken
// toward the shorter period). Returns { period, count, coverage } or null.
function bestPeriodAt(tokenStrs: string[], i: number, n: number) {
    let best = null;
    const maxPeriod = Math.floor((n - i) / 2);
    for (let p = 1; p <= maxPeriod; p++) {
        const count = countPeriodRepeats(tokenStrs, i, p, n);
        if (count < 2) continue;
        const coverage = count * p;
        if (!best || coverage > best.coverage || (coverage === best.coverage && p < best.period)) {
            best = { period: p, count, coverage };
        }
    }
    return best;
}

/**
 * Greedy adjacent-repeat compression of rendered layer tokens into (…)^n.
 * Single level; picks at each position the period that covers the most tokens.
 */
function compressTokens(tokenStrs: string[]) {
    const out = [];
    const n = tokenStrs.length;
    let i = 0;
    while (i < n) {
        const best = bestPeriodAt(tokenStrs, i, n);
        if (best) {
            const block = tokenStrs.slice(i, i + best.period).join(' ');
            out.push(best.period > 1 ? `(${block})^${best.count}` : `${blockGroupSingle(tokenStrs[i]!)}^${best.count}`);
            i += best.coverage;
        } else {
            out.push(tokenStrs[i]);
            i++;
        }
    }
    return out;
}
function blockGroupSingle(tok: string) { return `(${tok})`; }

/**
 * Emit a stack formula from a design's layers (best-effort).
 *
 * opts:
 *   layers        — [{material, thickness}]  in ambient→substrate order
 *   refLambda     — λ₀ (nm)
 *   symbolMap     — { sym: matId } ; reverse-mapped so matId → sym
 *   incident      — incident material id (optional, emits left side)
 *   substrate     — substrate material id (optional, emits right side)
 *   startFromSubstrate — if true, list substrate→ambient
 *   resolvers     — { getN } (injectable)
 *   compress      — group repeats into (…)^n (default true)
 *
 * Throws MaterialHasNoIndexError for a layer whose material has no index at
 * λ₀: its thickness has no count of quarter waves there.
 */
export function formulaOf(opts: Options | null | undefined) {
    const {
        layers = [],
        refLambda = 550,
        symbolMap = DEFAULT_SYMBOL_MAP,
        incident = null,
        substrate = null,
        startFromSubstrate = false,
        resolvers = DEFAULT_RESOLVERS,
        compress = true,
    } = opts || {};

    // matId → symbol (prefer shortest symbol; fall back to material label).
    const rev: Record<string, string> = {};
    for (const [sym, matId] of Object.entries(symbolMap)) {
        if (!(matId in rev) || sym.length < rev[matId]!.length) rev[matId] = sym;
    }
    const symbolFor = (matId: string) => rev[matId] || materialLabel(matId) || matId;

    const seq = startFromSubstrate ? [...layers].reverse() : layers;
    const tokenStrs = seq.map(l => {
        const n = resolvers.getN(l.material, refLambda);
        if (!(n > 0)) throw new MaterialHasNoIndexError(l.material, refLambda);
        const coef = (4 * n * (l.thickness || 0)) / refLambda;
        return `${fmtCoef(coef)}${symbolFor(l.material)}`;
    });

    const body = (compress ? compressTokens(tokenStrs) : tokenStrs).join(' ');

    const left  = incident  ? `${symbolFor(incident)} | `  : '';
    const right = substrate ? ` | ${symbolFor(substrate)}` : '';
    return `${left}${body}${right}`;
}
