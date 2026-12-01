import { hasOwnStep } from '../../../../utils/synthesis/qualifiers.js';
import { OPTIMIZATION_PREVIEW_MS, useLiveDesign } from '../../../../state/useLiveDesign.js';
import { evaluateOnAnalysisWorker, useAnalysisEvaluation } from '../../analysis/useAnalysisEvaluation.js';
declare const React: typeof import('react');
type Qualifier = Record<string, unknown>;
type Result = { value: number | null; pass: boolean | null; provisional?: boolean; [key: string]: unknown };
type Design = { qualifiers?: Qualifier[] | null; [key: string]: unknown };
type Results = (Result[] | null)[];

const { useEffect, useMemo, useRef, useState } = React;

const pending = (qualifiers: Qualifier[]) => qualifiers.map(() => ({ value: null, pass: null }));

// The final pass reads every check at its own Step. Live results use default steps.
const OWN = Object.freeze({});
const COARSE = Object.freeze({ coarse: true });

// Results of the first pass, each marked provisional where its check has a
// Step of its own (hasOwnStep), which that pass does not read at: such a check
// can read otherwise than the row Generate MF writes for it until its own
// value arrives.
export function markProvisional(qualifiers: Qualifier[], results: Result[]) {
    return results.map((r, i) => (r && r.pass != null && hasOwnStep(qualifiers[i]) ? { ...r, provisional: true } : r));
}

// The last list of designs while `designs` holds the same ones in the same
// order, so a new array of the designs already evaluated asks for nothing new.
export function useSameDesigns<T>(designs: T[]) {
    const kept = useRef(designs);
    const same = kept.current.length === designs.length && kept.current.every((d, i) => d === designs[i]);
    if (!same) kept.current = designs;
    return kept.current;
}

/**
 * Each design's Specification results as `options` asks (evaluate.js), by
 * default every check at its own Step, worked out on the analysis worker, since
 * a fine Step can take a tenth of a second or more per check. `options` may
 * also carry the recipe a tolerance window judges its designs with, a
 * deviation or interlayers (analysis/toleranceSpecInputs.js). An array in the
 * order of `designs`, with null for a design that could not be evaluated; null
 * itself while the work is under way, or when `active` is off and no results
 * for these designs are held.
 */
export function useFineSpecification(list: Design[], active: boolean, options: object = OWN) {
    const designs = useSameDesigns(list);
    const payload = useMemo(() => ({ designs, ...options }), [designs, options]);
    const wanted = active && designs.some(d => (d.qualifiers?.length ?? 0) > 0);
    const fine = useAnalysisEvaluation<Results>(wanted, 'specification', payload);
    return fine.payload === payload ? fine.data : null;
}

function followSpecification(latest: () => Design[], options: object, report: (data: Results) => void) {
    let listening = true;
    let timer: ReturnType<typeof setTimeout>;
    let previous: Design[] | undefined;
    const evaluate = async () => {
        const designs = latest();
        if (designs !== previous) {
            previous = designs;
            try {
                const data = await evaluateOnAnalysisWorker('specification', { designs, ...options, ...COARSE }) as Results;
                if (listening) report(data);
            } catch { /* Wait for another sample. */ }
        }
        if (listening) timer = setTimeout(evaluate, OPTIMIZATION_PREVIEW_MS);
    };
    void evaluate();
    return () => { listening = false; clearTimeout(timer); };
}

/**
 * Keeps one evaluation in flight and takes the newest sample when it finishes.
 * A result can stay visible while the next sample is being evaluated, provided
 * it still belongs to the same designs and checks.
 */
export function useCoarseSpecification(list: Design[], active: boolean, options: object = OWN) {
    const designs = useSameDesigns(list);
    const ids = JSON.stringify(designs.map(design => design.id));
    const checks = useSameDesigns(designs.map(design => design.qualifiers));
    const scope = useMemo(() => ({ ids, checks, options }), [ids, checks, options]);
    const wanted = active && checks.some(rows => !!rows?.length);
    const latest = useRef(designs);
    latest.current = designs;
    const [answer, setAnswer] = useState<{ scope: typeof scope; data: Results } | null>(null);

    useEffect(() => wanted ? followSpecification(() => latest.current, options, data => setAnswer({
        scope, data: data.map((results, i) => results && markProvisional(checks[i] || [], results)),
    })) : undefined, [wanted, scope, checks, options]);

    return wanted && answer?.scope === scope ? answer.data : null;
}

export function useSpecificationResults(qualifiers: Qualifier[]) {
    const { design, preview } = useLiveDesign();
    const quick = useMemo(() => pending(qualifiers), [qualifiers]);
    const designs = useMemo(() => [{ ...design, qualifiers }], [design, qualifiers]);
    const coarse = useCoarseSpecification(designs, preview)?.[0];
    const fine = useFineSpecification(designs, !preview)?.[0];
    return (preview ? coarse : fine) || quick;
}
