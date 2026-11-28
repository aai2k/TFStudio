/**
 * How a design's specification is judged over its environments
 * (environments.js).
 *
 * A check with `env` is judged in that environment alone, while it is on; a
 * check without `env` in every environment that is on, or in environment 1
 * when none is. In each environment it is judged on the design that
 * environment sees (environmentDesign). It passes when it passes in each
 * environment it is judged in; its value is the one in its own environment,
 * or for a check of every environment, the one in the first environment it
 * is judged in. A design without environments is judged on itself.
 *
 * The checks of one design are worked out by the backend (`check`, the analysis
 * `qualifierChecks`); which environments judge which check, and how the verdicts
 * combine, is worked out here.
 */
import { designMaterialLookup } from '../materials/designMaterials.js';
import { BASE_ENVIRONMENT, environmentDesign, environmentsInAll, hasEnvironments, isEnvironmentOn } from './environments.js';

type Design = NonNullable<Parameters<typeof designMaterialLookup>[0]>;
type Resolve = Parameters<typeof environmentDesign>[2];
type Qualifier = { enabled?: boolean; env?: string | null };
type Environment = { id: string; name?: string | null; enabled?: boolean };
type Judged = { env: Environment; number: number };
export type CheckResult = NonNullable<Parameters<typeof import('../synthesis/qualifiers/format.js').qualifierSummary>[0]> & {
    pass?: boolean | null;
    deviation?: number | null;
    environments?: EnvironmentResult[];
};
type EnvironmentResult = { number: number; id: string; name: string | null; result: CheckResult };

// A check of an environment that is off, or that the design no longer has:
// it is judged nowhere and counts in no verdict.
const NOWHERE = Object.freeze({ value: null, pass: null, deviation: null, unit: '', summaryKey: 'environmentOff' });

/**
 * The design environment `id` of `design` sees, and the material lookup it is
 * judged with: `resolveMat` where the caller gives one, otherwise the design's own.
 */
export function seenIn(design: Design, id: string, resolveMat: Resolve = null) {
    const seen = environmentDesign(design, id, resolveMat);
    return { design: seen, resolve: resolveMat ?? designMaterialLookup(seen) };
}

// The environments check `q` is judged in, of those `judged` lists.
const judgedFor = (q: Qualifier, judged: Judged[]) => (q.env == null ? judged : judged.filter(({ env }) => env.id === q.env && isEnvironmentOn(env)));

/**
 * The ids of the environments of `design`, a design with environments, an
 * enabled check of `qualifiers` is judged in, as evaluateSpecification judges
 * them.
 */
export function environmentsJudged(qualifiers: object[] | null | undefined, design: Design) {
    const judged = environmentsInAll(design) as Judged[];
    return new Set((qualifiers || []).filter(q => (q as Qualifier).enabled).flatMap(q => judgedFor(q as Qualifier, judged).map(({ env }) => env.id)));
}

/**
 * Each check of `qualifiers` judged on `design`, one result per check in
 * order, as the checks of one design come from the backend. Resolves when the
 * backend has answered for every environment.
 *
 * `inputsIn(id)` gives what environment `id` is judged on, `{ design }`: the
 * design that environment sees (seenIn by default). `check(design, qualifiers,
 * options)` gives the backend's result for each check on one design. On a design
 * with environments each result also carries `environments`, one `{ number, id,
 * name, result }` per environment the check is judged in, with its result there;
 * `pass` is true when it is true in each of them, and the rest of the result is
 * the first one's. A disabled check, and one of an environment that is off
 * (summaryKey 'environmentOff'), has `pass` null and no environment.
 *
 * @param {(id: string) => { design: object }} [inputsIn]
 */
export async function evaluateSpecification<D extends Design, Q extends object, O>(qualifiers: Q[] | null | undefined, design: D, options: O, check: (design: D, qualifiers: Q[], options: O) => Promise<unknown>, inputsIn: (id: string) => { design: unknown } = id => seenIn(design, id)) {
    const list = qualifiers || [];
    if (!hasEnvironments(design)) return check(inputsIn(BASE_ENVIRONMENT).design as D, list, options) as CheckResult[] | Promise<CheckResult[]>;
    const judged = environmentsInAll(design) as Judged[];
    const wanted = new Set(list.filter(q => (q as Qualifier).enabled).flatMap(q => judgedFor(q as Qualifier, judged).map(({ env }) => env.id)));
    const answers = new Map<string, CheckResult[]>();
    for (const { env } of judged) {
        if (wanted.has(env.id)) answers.set(env.id, await check(inputsIn(env.id).design as D, list, options) as CheckResult[]);
    }
    return list.map((q, i) => {
        if (!(q as Qualifier).enabled) return { value: null, pass: null, deviation: null, unit: '', summaryKey: 'disabled', environments: [] };
        const environments = judgedFor(q as Qualifier, judged).map(({ env, number }) => (
            { number, id: env.id, name: env.name ?? null, result: answers.get(env.id)![i]! }));
        if (environments.length === 0) return { ...NOWHERE, environments };
        return { ...environments[0]!.result, pass: environments.every(({ result }) => result.pass === true), environments };
    });
}

/**
 * What explains why check `result` (evaluateSpecification) fails. A check of
 * every environment carries the value of the first environment it is judged
 * in, which can pass while a later environment fails it: then its result in
 * the first environment that fails it, and that environment, `{ number, name
 * }`, so a summary of the failure speaks for it. Otherwise, a check whose
 * first environment fails it, one that passes, and every check of a design
 * without environments, the result itself and no environment.
 */
export function failureOf(input: object | null | undefined) {
    const result = input as CheckResult | null | undefined;
    const failed = result?.pass === false ? result.environments?.find(entry => entry.result.pass === false) : undefined;
    if (!failed || failed === result?.environments?.[0]) return { result, environment: null };
    return { result: failed.result, environment: { number: failed.number, name: failed.name } };
}
