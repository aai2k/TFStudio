/**
 * SpecVerdict — a compact, reusable PASS/FAIL readout of the design
 * Specification (qualifiers) evaluated against a *given* design (or a set of
 * designs, worst-case merged). Shown in the tolerance windows so the user can
 * immediately see whether the requirements still hold:
 *
 *   • Layer Sensitivity     — the design under a uniform ±Δd probe (worst case),
 *                             so the verdict tracks the probe magnitude.
 *   • Systematic Deviations — the deviated design (does the spec survive the bias?)
 *   • Inhomogeneities: the design with its interlayers inserted
 *
 * Pass `design` for a single design, or `designs` (array) for a worst-case
 * check: a qualifier "passes" only if it passes for EVERY design in the set.
 * `deviation` or `interlayers` is the recipe the design is judged with
 * (toleranceSpecInputs.js).
 *
 * The backend reads each check at its own Step. During a run without a cone
 * of incidence it reads the latest sample at the default steps.
 *
 * Renders an aggregate badge plus a chip per *failing* qualifier (all-pass just
 * shows the green badge); a tooltip lists every qualifier's value. Returns null
 * when the design has no qualifiers.
 *
 * Error Analysis uses its own per-trial *yield* readout instead (a distribution,
 * not a single design), so it does not use this component.
 */

import { aggregateVerdict, qualifierSummary, qualifierValueText } from '../utils/synthesis/qualifiers.js';
import { failureOf } from '../utils/environments/environmentSpecification.js';
import { environmentLabel } from './windows/design/environments/currentEnvironment.js';
import { useCoarseSpecification, useFineSpecification } from './windows/design/specification/useSpecificationResults.js';
import { coneIsActive, makeConeSpec } from '../utils/physics/optimizer.js';
import { DesignContext } from '../state/DesignContext.js';
import type { CSSProperties, ReactNode } from 'react';
import type { Palette } from '../constants/colorPalettes.js';
import type en from '../constants/locales/en.js';
import type { CheckResult } from '../utils/environments/environmentSpecification.js';
declare const React: typeof import('react');
type Qualifier = { id?: string | number; label?: string; kind?: string } & Record<string, unknown>;
type Design = { qualifiers?: Qualifier[] | null; [key: string]: unknown };
type Result = CheckResult & { provisional?: boolean };
type Merged = Result & { said: Result; provisional: boolean };
type Words = typeof en.specification;
type Colors = Pick<Palette, 'textDim' | 'success' | 'error'>;
type Props = { design?: Design | null; designs?: Design[] | null; deviation?: unknown; interlayers?: unknown; c: Colors; t: typeof en; label?: ReactNode; style?: CSSProperties };

const { createElement: h, useContext, useMemo } = React;

const pending = (quals: Qualifier[]): Result[] => quals.map(() => ({ value: null, pass: null }));

/**
 * Each design's Specification results, in the order of `designs`, from the
 * backend. `recipe` must keep its identity between renders.
 */
export function useSpecVerdictResults(designs: Design[], recipe: object): Result[][] {
    const quals = designs[0]?.qualifiers || [];
    const optimizing = !!useContext(DesignContext)?.isOptimizing;
    const underCone = designs.some(design => coneIsActive(makeConeSpec(design.cone)));
    const approximate = useCoarseSpecification(designs, optimizing && !underCone, recipe);
    const fine = useFineSpecification(designs, !optimizing, recipe);
    const none = useMemo(() => designs.map(() => pending(quals)), [designs, quals]);
    const answer = optimizing ? approximate : fine;
    return answer ? answer.map((results, i) => (results as Result[] | null) || none[i]!) : none;
}

// Merge per-qualifier as worst-case (pass only if it passes for all designs,
// e.g. both ±Δd perturbations). The value is the first design's; the summary
// speaks for the design that failed, when one did.
function mergeWorstCase(quals: Qualifier[], per: Result[][]): Merged[] {
    return quals.map((_q, i) => {
        const base = per[0]?.[i] || {};
        let pass = true, anyNull = false, failRef: Result | null = null, provisional = false;
        for (const res of per) {
            const r = res[i];
            if (r?.provisional) provisional = true;
            if (r?.pass === false) { pass = false; if (!failRef) failRef = r; }
            else if (r?.pass == null) anyNull = true;
        }
        return {
            ...base,
            pass: !pass ? false : (anyNull ? null : true),
            said: failRef || base,
            provisional,
        };
    });
}

const kindName = (ts: Words, kind: string | undefined) => ts.kinds?.[kind as keyof typeof ts.kinds];
const qualifierName = (q: Qualifier, i: number, ts: Words) => q.label || kindName(ts, q.kind) || q.kind || `#${i + 1}`;
const provisionalMark = (r: Result | undefined) => (r?.provisional ? '≈ ' : '');
const passMark = (r: Result | undefined) => (r?.pass === true ? '✓' : r?.pass === false ? '✗' : '—');

// On a design with environments, a check that fails speaks for the
// environment that fails it (failureOf), named, since its own value, the first
// environment's, can pass. `r` is a merged result, `said` the design's result
// that failed. Without environments, what the badge always said.
function failedHere(r: Merged) {
    const { result, environment } = failureOf(r?.said);
    return environment ? { result, label: environmentLabel(environment as { name?: string; number: number }, environment.number) } : null;
}
function valueText(r: Merged, t: typeof en) {
    const failed = failedHere(r);
    if (!failed) return qualifierValueText(r, t.units);
    return `${qualifierValueText(failed.result, t.units)} (${failed.label})`;
}
function failureTip(r: Merged, t: typeof en, ts: Words) {
    const failed = failedHere(r);
    if (!failed) return qualifierSummary(r.said, ts.summaries, t.units) || qualifierValueText(r, t.units);
    const text = qualifierSummary(failed.result, ts.summaries, t.units) || qualifierValueText(failed.result, t.units);
    return `${ts.failingIn([failed.label])}: ${text}`;
}

// A chip of the badge, faded while its results are provisional.
function chip(txt: ReactNode, color: string, tip: string, key: string | number, provisional: boolean) {
    return h('span', {
        key, title: tip,
        style: {
            fontSize: 10, fontWeight: 600, color,
            padding: '1px 6px', borderRadius: 9,
            background: `${color}1a`, border: `1px solid ${color}55`,
            whiteSpace: 'nowrap', cursor: tip ? 'help' : 'default',
            opacity: provisional ? 0.6 : 1,
        }
    }, txt);
}

// The verdict chip and a chip per failing qualifier. A provisional result is
// marked ≈ and faded on its own chip and its line of the verdict's tooltip,
// which lists every qualifier; the verdict is marked while any result is.
function verdictChips({ qualifiers, results, verdict, c, t }: { qualifiers: Qualifier[]; results: Merged[]; verdict: ReturnType<typeof aggregateVerdict>; c: Colors; t: typeof en }) {
    const ts = (t && t.specification) || {};
    const { passing, total, allPass } = verdict;
    const col = total === 0 ? c.textDim : allPass ? c.success : c.error;
    const provisional = results.some(r => r.provisional);
    const fullTip = [
        ...(provisional ? [ts.provisionalTip] : []),
        ...qualifiers.map((q, i) => `${provisionalMark(results[i])}${passMark(results[i])} ${qualifierName(q, i, ts)}: ${valueText(results[i]!, t)}`),
    ].join('\n');
    const verdictText = allPass ? (ts.specPassBadge || 'Spec PASS') : `${total - passing}/${total} ${ts.failSuffix || 'fail'}`;
    const failChips = qualifiers
        .map((q, i) => ({ q, i, r: results[i] }))
        .filter(x => x.r?.pass === false)
        .map(x => chip(provisionalMark(x.r) + '✗ ' + qualifierName(x.q, x.i, ts), '#ef5350',
            failureTip(x.r!, t, ts), x.q.id || x.i, x.r!.provisional));
    return [chip((provisional ? '≈ ' : '') + verdictText, col, fullTip, 'verdict', provisional), ...failChips];
}

export function SpecVerdict({ design, designs, deviation, interlayers, c, t, label, style }: Props) {
    const list = useMemo(() => ((designs && designs.length) ? designs : (design ? [design] : [])), [design, designs]);
    const recipe = useMemo(() => ({
        ...(deviation ? { deviation } : {}),
        ...(interlayers ? { interlayers } : {}),
    }), [deviation, interlayers]);
    const qualifiers = list[0]?.qualifiers || [];
    const per = useSpecVerdictResults(list, recipe);
    const results = useMemo(() => mergeWorstCase(qualifiers, per), [qualifiers, per]);
    const verdict = useMemo(() => aggregateVerdict(results), [results]);

    if (!qualifiers.length) return null;

    return h('div', {
        style: { display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', ...(style || {}) }
    },
        label && h('span', { style: { fontSize: 11, color: c.textDim } }, label),
        ...verdictChips({ qualifiers, results, verdict, c, t }),
    );
}
