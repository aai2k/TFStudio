import { getMaterialById, materialLabel } from '../../../../utils/materials/catalogManager.js';
import { evaluateOnAnalysisWorker } from '../../analysis/useAnalysisEvaluation.js';
import { filterDesignCarrier } from '../../../../utils/filter/filterDesignBuild.js';

export type Candidate = { mirrors: number[]; spacers: number[]; mf: number; layers?: number; thicknessNm?: number };
export type WizardParams = {
    matH: string; matL: string; substrateMaterial: string; substrateThicknessMm: number; incidentMedium: string; exitMedium: string;
    lambda0_nm: number; passHalf_nm: number; stopHalf_nm: number; passLevel: number; stopLevel: number;
    cavities: number | null; spacerFilter: string; aoi: number; pol: string; oblique: boolean;
    seedMirror: number | null; seedSpacer: number | null; symMirrors: boolean; symCavities: boolean; restarts: number;
    clearHistoryOnStart: boolean; holdPassbandDeg: number; logAxis: boolean; candidateHistory: Candidate[];
    historyKey: string | null; searchRun: number; selected: Candidate | null; arMode: string; name: string;
};
export type Setup = { lossless?: boolean; withoutIndex?: 'h' | 'l' | 'substrate' | 'incident' | null };

// JS: src/components/windows/optimization/filterDesignWizard/model.js
/**
 * The angle in the incident medium the filter is being designed for, degrees.
 * Zero unless step 1 turned oblique incidence on.
 */
export function workingAoi(p: WizardParams) {
    return p.oblique && p.aoi > 0 ? p.aoi : 0;
}

// JS: src/components/windows/optimization/filterDesignWizard/model.js
/**
 * Signature of every design-defining input of the step-5 search, the
 * specification its merit is built from included. When it changes the
 * candidate history is for a different filter. The incident medium counts only
 * on an oblique design, where it sets the angle the merit is scored at.
 */
export function searchSignature(p: WizardParams, N: number, seedMirrors: number[], seedSpacer: number) {
    const aoi = workingAoi(p);
    return `${N}|${seedMirrors.join(',')}|${seedSpacer}|${p.matH}|${p.matL}|${p.substrateMaterial}`
        + `|${p.lambda0_nm}|${p.passHalf_nm}|${p.stopHalf_nm}|${p.passLevel}`
        + `|${aoi}|${p.pol}|${p.holdPassbandDeg}${aoi > 0 ? `|${p.incidentMedium}` : ''}`;
}

// JS: src/components/windows/optimization/filterDesignWizard/model.js
/**
 * Steepest angle of incidence the wizard will design or score at, degrees, the
 * bound the step-1 angle field already carries. Past 90° there is no angle of
 * incidence left, and sin folds back: 100° would be scored as 80° and 169° as
 * 11°, quietly shallower than the working angle it was measured from.
 */
const GRAZING = 89;

/**
 * The largest angle in the incident medium any design is scored at: the working
 * angle plus whatever the passband is asked to be held over, held to grazing. A
 * filter mounted at 45° and held over 10° has to survive 55°.
 */
export function heldAoi(p: WizardParams) {
    return Math.min(GRAZING, workingAoi(p) + Math.max(0, p.holdPassbandDeg || 0));
}

/**
 * The wizard's parameters as the backend reads them. The angles are angles at the finished
 * filter, in its incident medium; the backend converts them for the steps that design embedded
 * in the substrate.
 */
export function filterParams(p: WizardParams) {
    return {
        matH: p.matH, matL: p.matL, substrateMaterial: p.substrateMaterial, incidentMedium: p.incidentMedium,
        lambda0_nm: p.lambda0_nm, passHalf_nm: p.passHalf_nm, stopHalf_nm: p.stopHalf_nm,
        passLevel: p.passLevel, stopLevel: p.stopLevel,
        aoi: workingAoi(p), heldAoi: heldAoi(p), pol: p.pol,
    };
}

/** What every request of the wizard carries: the design that holds its materials, and its parameters. */
export function filterRequest(p: WizardParams) {
    return { design: filterDesignCarrier(p), params: filterParams(p) };
}

// Where `filterSetup` names the material that has no index at λ₀, in the wizard's fields.
const ROLE_FIELDS = { h: 'matH', l: 'matL', substrate: 'substrateMaterial', incident: 'incidentMedium' } as const;

/**
 * The first material the wizard computes with at λ₀ that has no index there,
 * past a pole of its formula, or null. Steps 3 to 6 build quarter waves of H
 * and L and design embedded in the substrate, with the incident medium last;
 * without an index none of that has a thickness, so step 2 stops here.
 */
export function materialWithoutIndex(p: WizardParams, setup: Setup | null | undefined) {
    return setup?.withoutIndex ? p[ROLE_FIELDS[setup.withoutIndex]] : null;
}

/**
 * The step-4 prototype expressed as a selectable candidate: the design Finish
 * builds when the user never runs the integer search. The same shape the search
 * returns, so steps 5 and 6 need no special case for it.
 */
export function prototypeCandidate(p: WizardParams, N: number, m: number, k: number) {
    return evaluateOnAnalysisWorker('filterPrototype', { ...filterRequest(p), cavities: N, mirror: m, spacer: k });
}

// ── Step-5 candidate history ───────────────────────────────────

// JS: src/components/windows/optimization/filterDesignWizard/model.js
/** Identity of a candidate: the structure, which is what the user is choosing between. */
export function candidateKey(c: Candidate) {
    return `${c.mirrors.join(',')}|${c.spacers.join(',')}`;
}

// JS: src/components/windows/optimization/filterDesignWizard/model.js
/**
 * Merge a run's candidates into the history kept across runs, dropping
 * structures already in it and keeping the whole list sorted by merit. This is
 * what lets a user try a seed, try another, and compare the two.
 */
export function mergeCandidates(history: Candidate[], incoming: Candidate[] | null | undefined) {
    const seen = new Set(history.map(candidateKey));
    const merged = history.slice();
    for (const c of incoming || []) {
        const key = candidateKey(c);
        if (seen.has(key)) continue;
        seen.add(key); merged.push(c);
    }
    merged.sort((a, b) => a.mf - b.mf);
    return merged;
}

// ── Remembered settings ─────────────────────────────────────
// Reopening the wizard on its defaults means finding the same four materials in
// the catalogs again and retyping the same specification and working angle. All
// of it is carried over from the last time the wizard was used.
//
// Each key says what a stored value has to look like to be used. A value that
// fails is dropped, so a deleted material or a corrupted store leaves the wizard
// on its default rather than on something unusable.
const REMEMBERED: Record<string, 'material' | 'positive' | 'angle' | 'flag' | 'pol'> = {
    matH: 'material', matL: 'material', substrateMaterial: 'material', incidentMedium: 'material',
    lambda0_nm: 'positive', passHalf_nm: 'positive', stopHalf_nm: 'positive',
    passLevel: 'positive', stopLevel: 'positive',
    aoi: 'angle', holdPassbandDeg: 'angle',
    oblique: 'flag', pol: 'pol',
};

const VALID = {
    material: (v: unknown) => typeof v === 'string' && !!v,
    positive: (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0,
    angle: (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 90,
    flag: (v: unknown) => typeof v === 'boolean',
    pol: (v: unknown) => v === 's' || v === 'p' || v === 'avg',
};

const SETTINGS_KEY = 'filterDesign.settings';

function readStore(): Record<string, unknown> {
    try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        return (parsed && typeof parsed === 'object') ? parsed : {};
    } catch { return {}; }
}

/** The settings the wizard last used, ready to spread over the defaults. */
export function rememberedSettings(resolve = getMaterialById) {
    const stored = readStore();
    const out: Record<string, unknown> = {};
    for (const [key, kind] of Object.entries(REMEMBERED)) {
        if (!(key in stored) || !VALID[kind](stored[key])) continue;
        // A material id the catalogs no longer resolve is dropped, so a deleted
        // or renamed material leaves the wizard on its default rather than on a
        // broken picker.
        if (kind === 'material' && !resolve(stored[key] as string)) continue;
        out[key] = stored[key];
    }
    return out;
}

/** Record a setting for the next time the wizard opens. */
export function rememberSetting(key: string, value: unknown) {
    const kind = REMEMBERED[key];
    if (!kind || !VALID[kind](value)) return;
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...readStore(), [key]: value }));
    } catch { /* no localStorage: the setting simply is not remembered */ }
}

// ── Defaults ──────────────────────────────────────────────────────────────────
export const DEFAULTS: WizardParams = {
    matH: 'builtin:Nb2O5', matL: 'builtin:SiO2',
    substrateMaterial: 'builtin:BK7', substrateThicknessMm: 1.0,
    incidentMedium: 'builtin:Air', exitMedium: 'builtin:Air',
    lambda0_nm: 600,
    passHalf_nm: 1.5,          // Δλ @ passLevel
    stopHalf_nm: 4.5,          // Δλ @ stopLevel
    passLevel: 89.13,          // % (0.5 dB)
    stopLevel: 0.1,            // % (30 dB)
    cavities: null,            // null → auto
    // Step-4 row filter. The spacer material follows from m's parity, so this
    // picks which rows of the one table are offered: all, the even m (H
    // spacers) or the odd m (L spacers).
    spacerFilter: 'any',
    aoi: 0, pol: 'avg', oblique: false,
    // prototype selection (step 4)
    seedMirror: null, seedSpacer: null,
    // integer-search options (step 5)
    symMirrors: false, symCavities: false, restarts: 14,
    clearHistoryOnStart: true,
    // Degrees of extra tilt, on top of the working angle, the passband is held
    // over: above zero every design is scored a second time at working + this,
    // so one that comes apart with angle loses. 0 scores the working angle only.
    holdPassbandDeg: 0,
    // view setting, shared by every plot in the wizard
    logAxis: false,
    // Step-5 candidate history, the filter signature it was collected for, and
    // the run counter. They live in the wizard state, not in the step, because
    // step 5 unmounts whenever the user navigates away and the list is meant to
    // outlive that; the signature is what tells a remount whether the history
    // still belongs to the filter now being designed.
    candidateHistory: [], historyKey: null, searchRun: 0,
    // chosen candidate + AR (step 5/6)
    selected: null,            // { mirrors, spacers, mf, layers, thicknessNm }
    arMode: 'vcoat',
    name: 'Filter Design',
};

export function shapeFactor(p: WizardParams) { return p.passHalf_nm > 0 ? p.stopHalf_nm / p.passHalf_nm : 0; }

/** A medium by its material name, or by its id without the catalog prefix when no catalog has it. */
export function mediumName(id: string) {
    return getMaterialById(id)?.name || materialLabel(id);
}
