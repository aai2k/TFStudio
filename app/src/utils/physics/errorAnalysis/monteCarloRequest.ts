/**
 * What the backend is asked for a Monte Carlo run and for the curve of one of its trials. The
 * draws, the spectra, the specification's checks and the statistics are all the backend's
 * (`monteCarloRun`, `trialCurve`); this module only writes the request: the design with the
 * materials it carries, the grid, the settings of the errors, and on a design with environments
 * each environment as the design's own fields turn it (its design, the factor each layer is
 * thickened by there, the mode it is scored in).
 */

import { embedDesignMaterials, designMaterialLookup, unresolvedMaterials } from '../../materials/designMaterials.js';
import {
    BASE_ENVIRONMENT, environmentById, environmentDesign, environmentLayerFactors, environmentsInAll,
    environmentsOf, hasEnvironments, isEnvironmentOn,
} from '../../environments/environments.js';
import { resolveEvalMode } from '../evalMode.js';
type Design = NonNullable<Parameters<typeof embedDesignMaterials>[0]> & { mfEvalMode?: string; qualifiers?: Qualifier[] | null };
type Qualifier = { env?: string | null; [key: string]: unknown };
type Grid = { lambdaStart?: number; lambdaEnd?: number; lambdaStep?: number; theta?: number | null; polarization?: string | null };
type Settings = {
    char?: string;
    evalMode?: string;
    qualifiers?: Qualifier[] | null;
    environments?: string[];
    samplesOnly?: boolean;
    threads?: number;
    perMaterialErrors?: boolean;
    keepOpticalThickness?: boolean;
    [key: string]: unknown;
};
type Resolver = ReturnType<typeof designMaterialLookup>;
const layerFactors = environmentLayerFactors as unknown as (design: Design, id: string, layers: NonNullable<Design['frontLayers']>, resolve: Resolver) => ReturnType<typeof environmentLayerFactors>;

// JS: src/utils/physics/errorAnalysis/mcConfig.js
// Environment `id` of `design` as a run lists it: `{ id, number, name }`.
function listed(design: Design, id: string) {
    const list = environmentsOf(design);
    const index = list.findIndex(env => env.id === id);
    if (index < 0) throw new Error(`This design has no environment ${id}.`);
    return { id, number: index + 1, name: list[index]!.name ?? null };
}

// JS: src/utils/physics/errorAnalysis/mcConfig.js
/**
 * The mode environment `id` of `design` is evaluated in, `evalMode` being environment 1's: that
 * mode for environment 1 and for any environment that keeps environment 1's other side; for one
 * that sets another, the mode the design is scored in with it.
 */
export function environmentMode(design: Design, id: string, evalMode: string) {
    const own = id === BASE_ENVIRONMENT ? null : environmentById(design, id)?.mfEvalMode;
    if (!own || own === (design.mfEvalMode || 'side')) return evalMode;
    return resolveEvalMode({ ...design, mfEvalMode: own });
}

// Environment `id` as the backend reads it. Environment 1 is the design itself and has no design
// of its own; another has the design it sees and the factor of each layer of each coating, which
// a trial's thickness is multiplied by there.
function environmentInput(design: Design, id: string, evalMode: string, resolveMat: Resolver) {
    const input = { ...listed(design, id), evalMode: environmentMode(design, id, evalMode) };
    if (id === BASE_ENVIRONMENT) return input;
    return {
        ...input,
        design: environmentDesign(design, id, resolveMat),
        frontFactors: layerFactors(design, id, design.frontLayers || [], resolveMat),
        backFactors: layerFactors(design, id, design.backLayers || [], resolveMat),
    };
}

// The environments of a run: those whose spread is computed (`ids`, environment 1 alone without
// them), those each trial is judged in (every one that is on), and for each check of the
// specification the ones that judge it.
function environmentsRequest(design: Design, resolveMat: Resolver, { ids, evalMode, qualifiers, samplesOnly }: {
    ids?: string[]; evalMode: string; qualifiers: Qualifier[]; samplesOnly?: boolean;
}) {
    const spreads = ids?.length ? ids : [BASE_ENVIRONMENT];
    const judged = environmentsInAll(design);
    const judgedIds = judged.map(({ env }) => env.id);
    const judging = (q: Qualifier) => (q.env == null ? judged : judged.filter(({ env }) => env.id === q.env && isEnvironmentOn(env)));
    const qualifierEnvironments = qualifiers.map(q => judging(q).map(({ env }) => env.id));
    const neededForChecks = new Set(qualifierEnvironments.flatMap((ids, index) => qualifiers[index]?.enabled === false ? [] : ids));
    const unavailable: { id: string; reason: string }[] = [];
    const list = [...new Set([...spreads, ...judgedIds])].flatMap(id => {
        try {
            return [environmentInput(design, id, evalMode, resolveMat)];
        } catch (error) {
            if (!samplesOnly || id === BASE_ENVIRONMENT || neededForChecks.has(id)) throw error;
            unavailable.push({ id, reason: error instanceof Error ? error.message : String(error) });
            return [];
        }
    });
    const available = new Set(list.map(env => env.id));
    return {
        list, spreads: spreads.filter(id => available.has(id)), judged: judgedIds.filter(id => available.has(id)),
        qualifierEnvironments: qualifierEnvironments.map(ids => ids.filter(id => available.has(id))),
        ...(unavailable.length ? { unavailable } : {}),
    };
}

const gridOf = (params: Grid) => ({
    lambdaStart: params.lambdaStart, lambdaEnd: params.lambdaEnd, lambdaStep: params.lambdaStep,
    theta: params.theta ?? 0, polarization: params.polarization ?? 'avg',
});

/**
 * The request for one run of `design` on the grid `params`, with the settings `options`: `char`,
 * `evalMode`, `nTrials`, `corridorSigma`, `seed`, `rmsAbsNm`, `rmsRelPct`, `rmsReN`, `rmsImN`,
 * `distribution`, `perMaterialErrors`, `keepOpticalThickness`, `evaluateSpec`, `qualifiers`,
 * `recordTrials`, `threads` and, on a design with environments, `environments`, the ids whose spread is
 * computed.
 */
export function monteCarloRequest<T>(design: T, params: unknown, options: unknown) {
    const { environments: ids, ...settings } = options as Settings;
    const portable = embedDesignMaterials(design as T & Design);
    const embedded = settings.samplesOnly && portable.materials
        ? { ...portable, materials: Object.fromEntries(Object.entries(portable.materials)
            .map(([id, material]) => [id, { ...material as object, frozen: true }])) }
        : portable;
    const qualifiers = settings.qualifiers || (design as Design).qualifiers || [];
    return {
        design: embedded,
        useEmbeddedMaterials: settings.samplesOnly || unresolvedMaterials(embedded).length === 0,
        params: gridOf(params as Grid),
        options: { ...settings, qualifiers },
        environments: hasEnvironments(embedded)
            ? environmentsRequest(embedded, designMaterialLookup(embedded), {
                ids, evalMode: settings.evalMode ?? 'front', qualifiers, samplesOnly: settings.samplesOnly,
            })
            : null,
    };
}

/**
 * The request for a trial curve uses the original run's design, grid and materialized environment.
 */
export function trialCurveRequest<T>(run: ReturnType<typeof monteCarloRequest<T>>, record: unknown, id = BASE_ENVIRONMENT) {
    return {
        design: run.design,
        useEmbeddedMaterials: run.useEmbeddedMaterials,
        params: run.params,
        options: { char: run.options.char, evalMode: run.options.evalMode },
        record,
        environment: id === BASE_ENVIRONMENT ? null : run.environments?.list.find(entry => entry.id === id),
    };
}
