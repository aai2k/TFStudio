type ItRow = { lam_um: number; T: number; thick_mm: number };
type Glass = { id: string; name: string; formulaNum: number; formulaToken: string; nd: number; vd: number; excludeSub: boolean; status: number; coefficients: number[]; lambdaMin: number; lambdaMax: number; rangeDeclared: boolean; kTable: { lam_um: number; k: number }[]; density: number | null; comment: string; tce1?: number | null; tce2?: number | null; dPgF?: number | null; mechanical?: { youngsModulusGPa?: number; poissonsRatio?: number; linearExpansionPerK?: number | null }; interp?: string };
type Material = Omit<Glass, 'formulaToken'>;
type Rejected = { name: string; formula: string };
type ParserState = { catalogName: string; materials: Record<string, Material>; rejected: Rejected[]; cur: Glass | null; itData: ItRow[]; itDone: boolean };

/**
 * Zemax AGF (ASCII Glass Format) parser.
 *
 * Reference: OpticStudio User Manual 2026 R1, The Libraries Tab, "Description
 * of catalog data", p. 1416
 *
 * Format overview:
 *   CC <comment>         — catalog header comment
 *   NM <name> <formula> <MIL> <Nd> <Vd> <ExcludeSub> <status> <meltFreq>
 *   GC <glass comment>
 *   ED <TCE1> <TCE2> <density> <dPgF> <ignoreThermal>
 *   CD <c0> ... <c9>     — up to 10 dispersion coefficients
 *   TD <D0> <D1> <D2> <E0> <E1> <Ltk> <Temp>
 *   MD <E> <nu> <HK> <cp> <k>
 *   OD <relcost> <CR> <FR> <SR> <AR> <PR>
 *   LD <lam_min> <lam_max>   — micrometers
 *   IT <lam_um> <T> <thick_mm>  — repeating; lam=0 terminates block
 *   BD <lam_um> <K> <K11> <K12>  — repeating
 *
 * No END keyword — next NM line starts the next glass record.
 * Unknown mnemonics are silently skipped.
 */

import { isZemaxFormula } from './dispersionFormulas.js';
import { normalizeMechanical } from './mechanical.js';
import { TABULATED_INTERPOLATION } from './pchip.js';

/**
 * Derive extinction coefficient k from internal transmittance data (Beer–Lambert law).
 * T = exp(−4π k d / λ)  → k = −ln(T) λ / (4π d)
 *
 * @param {number} T          internal transmittance (0..1)
 * @param {number} lambda_um  wavelength in µm
 * @param {number} thick_mm   reference thickness in mm
 * @returns {number} extinction coefficient k (≥0)
 */
function kFromIT(T: number, lambda_um: number, thick_mm: number) {
    if (T <= 0 || thick_mm <= 0) return 0;
    if (T >= 1) return 0;
    // λ[mm] = lambda_um * 1e-3
    const lambda_mm = lambda_um * 1e-3;
    return -Math.log(T) * lambda_mm / (4 * Math.PI * thick_mm);
}

// Build a fresh glass record from an NM line.
// NM <name> <formula> <MIL> <Nd> <Vd> <ExcludeSub> <status> <meltFreq>
// The formula number is kept as written; commitGlass refuses a glass whose
// number is not one of the Zemax formulas this program evaluates.
function parseNM(tokens: string[]): Glass {
    return {
        id: tokens[1] || 'UNKNOWN',
        name: tokens[1] || 'UNKNOWN',
        formulaNum: Number(tokens[2]),
        formulaToken: tokens[2] ?? '',
        nd: parseFloat(tokens[4]!) || 0,       // tokens[3] = MIL# (ignore)
        vd: parseFloat(tokens[5]!) || 0,
        excludeSub: (parseInt(tokens[6]!, 10) || 0) === 1,
        status: parseInt(tokens[7]!, 10) || 0,  // 0=Standard,1=Preferred,2=Obsolete,3=Special,4=Melt
        coefficients: [],
        // Placeholder span until an LD record states the real one. Kept so
        // every reader of lambdaMin/lambdaMax has a value; rangeDeclared is
        // what distinguishes it from a range the file actually declares.
        lambdaMin: 0.3,
        lambdaMax: 2.5,
        rangeDeclared: false,
        kTable: [],
        density: null,
        comment: '',
    };
}

// Mnemonic handlers that mutate the current glass record `cur` from a line's
// tokens. Only invoked while a glass is open (after an NM line).
const GLASS_HANDLERS: Record<string, (cur: Glass, tokens: string[]) => void> = {
    GC(cur, tokens) { cur.comment = tokens.slice(1).join(' ').trim(); },
    ED(cur, tokens) {
        cur.tce1 = parseFloat(tokens[1]!) * 1e-6 || null;
        cur.tce2 = parseFloat(tokens[2]!) * 1e-6 || null;
        cur.density = parseFloat(tokens[3]!) || null;
        cur.dPgF = parseFloat(tokens[4]!) || null;
    },
    // Mechanical data. Young's modulus is in GPa and Poisson's ratio is
    // dimensionless, which is how the material record stores them; the Knoop
    // hardness, specific heat and thermal conductivity that follow have no
    // reader here. A catalog with no value for a field writes a zero, and
    // neither a modulus of zero nor a glass that does not contract sideways
    // exists, so a zero is read as an empty field rather than a measurement.
    MD(cur, tokens) {
        const modulus = parseFloat(tokens[1]!);
        const poisson = parseFloat(tokens[2]!);
        cur.mechanical = {
            ...(modulus > 0 ? { youngsModulusGPa: modulus } : {}),
            ...(poisson !== 0 && poisson > -1 && poisson < 0.5 ? { poissonsRatio: poisson } : {}),
        };
    },
    CD(cur, tokens) {
        cur.coefficients = [];
        for (let i = 1; i <= 10 && i < tokens.length; i++) {
            cur.coefficients.push(parseFloat(tokens[i]!) || 0);
        }
        while (cur.coefficients.length < 10) cur.coefficients.push(0);   // pad with zeros
    },
    LD(cur, tokens) {
        const min = parseFloat(tokens[1]!);
        const max = parseFloat(tokens[2]!);
        cur.lambdaMin = min || 0.3;
        cur.lambdaMax = max || 2.5;
        // Only a well-formed LD record counts as a declaration; a malformed one
        // leaves the placeholder span in place and must not raise warnings.
        cur.rangeDeclared = Number.isFinite(min) && Number.isFinite(max) && max > min;
    },
};

// Consume one IT row into the transmittance accumulator. Returns true when the
// block terminator (lam ≤ 0) is reached, after which further IT rows are ignored.
function accumulateIT(itData: ItRow[], tokens: string[]) {
    const lam = parseFloat(tokens[1]!);
    if (!lam || lam <= 0) return true;
    const T = parseFloat(tokens[2]!);
    const thick = parseFloat(tokens[3]!);
    if (!isNaN(T) && !isNaN(thick) && thick > 0) {
        itData.push({ lam_um: lam, T: Math.min(1, Math.max(0, T)), thick_mm: thick });
    }
    return false;
}

// Internal transmittance a row printed as zero stands for, in the catalog's
// three decimals: half the last printed digit.
const OPAQUE_IT = 5e-4;

// The k-table of a glass from its IT rows. A zero row in the run that starts
// the data at the short-wave end, with transmittance printed after it, is the
// UV cut-off: the glass is opaque there, so k comes from OPAQUE_IT at that row's
// thickness. Any other zero row, such as the 1.06 um rows of the obsolete
// glasses, is a gap in the data and is left out.
function kTableFromIT(itData: ItRow[]) {
    const rows = [...itData].sort((a, b) => a.lam_um - b.lam_um);
    const firstTransmitting = rows.findIndex(pt => pt.T > 0);
    const kept: ItRow[] = [];
    rows.forEach((pt, i) => {
        if (pt.T > 0) kept.push(pt);
        else if (firstTransmitting > 0 && i < firstTransmitting) kept.push({ ...pt, T: OPAQUE_IT });
    });
    return kept.map(pt => ({ lam_um: pt.lam_um, k: kFromIT(pt.T, pt.lam_um, pt.thick_mm) }));
}

// Finalize an open glass: derive its Beer–Lambert k-table from the accumulated
// IT rows (sorted by wavelength) and register it in the materials map.
//
// A glass whose formula number is missing, unparsable or not one of the Zemax
// formulas is not registered but listed in `rejected` with the number as
// written. Registering it would give it an index from some other formula, or
// none at all.
function commitGlass(open: Glass, itData: ItRow[], materials: Record<string, Material>, rejected: Rejected[]) {
    const { formulaToken, ...cur } = open;
    if (!isZemaxFormula(cur.formulaNum)) {
        rejected.push({ name: cur.name, formula: formulaToken });
        return;
    }
    cur.kTable = kTableFromIT(itData);
    if (cur.kTable.length) cur.interp = TABULATED_INTERPOLATION;
    // Three of the constants the stress model reads come out of an AGF file:
    // the modulus and Poisson's ratio of the MD line, and the -30/70 °C
    // expansion coefficient of the ED line. A glass used as a substrate
    // therefore arrives with everything the thermal stress and the curvature
    // need from it.
    const mechanical = normalizeMechanical({ ...cur.mechanical, linearExpansionPerK: cur.tce1 });
    if (mechanical) cur.mechanical = mechanical; else delete cur.mechanical;
    if (materials[cur.id]) {
        console.warn(`AGF: duplicate glass name "${cur.id}" — later definition overwrites the earlier one.`);
    }
    materials[cur.id] = cur;
}

// Apply one non-blank AGF line to the running parser state. `keepCatalogName`
// is true when the caller fixed the catalog id, so CC comments don't override it.
function consumeLine(state: ParserState, tokens: string[], keepCatalogName: boolean) {
    const mnem = tokens[0]!.toUpperCase();
    if (mnem === 'CC') {
        if (!keepCatalogName) state.catalogName = tokens.slice(1).join(' ').trim() || 'imported';
        return;
    }
    if (mnem === 'NM') {
        if (state.cur) commitGlass(state.cur, state.itData, state.materials, state.rejected);
        state.cur = parseNM(tokens);
        state.itData = [];
        state.itDone = false;
        return;
    }
    if (mnem === 'IT') {
        if (state.cur && !state.itDone) state.itDone = accumulateIT(state.itData, tokens);
        return;
    }
    // Glass-scoped fields (GC/ED/CD/LD); unknown/unused mnemonics skip silently.
    if (state.cur && GLASS_HANDLERS[mnem]) GLASS_HANDLERS[mnem]!(state.cur, tokens);
}

/**
 * Parse an AGF text string into a catalog object.
 *
 * `rejected` lists the glasses left out because their formula number is not a
 * Zemax formula this program evaluates, each with the number as the file
 * writes it. It is a report for the import, not part of the catalog.
 *
 * @param {string} text         raw AGF file contents
 * @param {string} [catalogId]  suggested catalog id (falls back to CC comment or 'imported')
 * @returns {{ id: string, name: string, materials: Object.<string, AGFMaterial>,
 *             rejected: Array<{ name: string, formula: string }> }}
 */
export function parseAGF(text: string, catalogId?: string) {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

    const state: ParserState = {
        catalogName: catalogId || 'imported',
        materials: {},
        rejected: [],
        cur: null,
        itData: [],       // [{lam_um, T, thick_mm}]
        itDone: false,
    };

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('!')) continue;
        consumeLine(state, line.split(/\s+/), !!catalogId);
    }

    if (state.cur) commitGlass(state.cur, state.itData, state.materials, state.rejected);

    return {
        id: catalogId || slugify(state.catalogName),
        name: state.catalogName,
        materials: state.materials,
        rejected: state.rejected,
    };
}

function slugify(s: string) {
    return s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'catalog';
}

/**
 * Validate that required fields are present and formula number is in range.
 * Returns an array of warning strings (empty = OK).
 */
export function validateAGFMaterial(mat: Pick<Material, 'id' | 'formulaNum' | 'coefficients'>) {
    const warnings = [];
    if (!mat.id) warnings.push('Missing glass name');
    if (!isZemaxFormula(mat.formulaNum)) warnings.push(`Unknown formula number ${mat.formulaNum}`);
    if (!mat.coefficients || mat.coefficients.length === 0) warnings.push('No dispersion coefficients');
    return warnings;
}
