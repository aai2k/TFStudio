/**
 * What the backend is asked for a Monte Carlo run and for the curve of one of its trials. The
 * draws, the spectra, the specification's checks and the statistics are all the backend's
 * (`monteCarloRun`, `trialCurve`); this module only writes the request: the design with the
 * materials it carries, the grid, the settings of the errors, and on a design with environments
 * each environment as the design's own fields turn it (its design, the factor each layer is
 * thickened by there, the mode it is scored in).
 */

import { embedDesignMaterials, designMaterialLookup } from '../../materials/designMaterials.js';
import {
    BASE_ENVIRONMENT, environmentById, environmentDesign, environmentLayerFactors, environmentsInAll,
    environmentsOf, hasEnvironments, isEnvironmentOn,
} from '../../environments/environments.js';
import { resolveEvalMode } from '../evalMode.js';
type Design = NonNullable<Parameters<typeof embedDesignMaterials>[0]> & { mfEvalMode?: string; qualifiers?: Qualifier[] | null };
type Qualifier = { env?: string | null; [key: string]: unknown };
type Grid = { lambdaStart?: number; lambdaEnd?: number; lambdaStep?: number; theta?: number | null; polarization?: string | null };
type Settings = { evalMode?: string; qualifiers?: Qualifier[] | null; environments?: string[]; [key: string]: unknown };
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
function environmentsRequest(design: Design, ids: string[] | undefined, evalMode: string, qualifiers: Qualifier[], resolveMat: Resolver) {
    const spreads = ids?.length ? ids : [BASE_ENVIRONMENT];
    const judged = environmentsInAll(design);
    const judgedIds = judged.map(({ env }) => env.id);
    const judging = (q: Qualifier) => (q.env == null ? judged : judged.filter(({ env }) => env.id === q.env && isEnvironmentOn(env)));
    return {
        list: [...new Set([...spreads, ...judgedIds])].map(id => environmentInput(design, id, evalMode, resolveMat)),
        spreads,
        judged: judgedIds,
        qualifierEnvironments: qualifiers.map(q => judging(q).map(({ env }) => env.id)),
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
 * `recordTrials` and, on a design with environments, `environments`, the ids whose spread is
 * computed.
 */
export function monteCarloRequest<T>(design: T, params: unknown, options: unknown) {
    const { environments: ids, ...settings } = options as Settings;
    const embedded = embedDesignMaterials(design as T & Design);
    const qualifiers = settings.qualifiers || (design as Design).qualifiers || [];
    return {
        design: embedded,
        params: gridOf(params as Grid),
        options: { ...settings, qualifiers },
        environments: hasEnvironments(embedded)
            ? environmentsRequest(embedded, ids, settings.evalMode ?? 'front', qualifiers, designMaterialLookup(embedded))
            : null,
    };
}

/**
 * The request for the curve of the trial `record` holds, in environment `environment` (a run's
 * id, environment 1 by default), `evalMode` being environment 1's mode.
 */
export function trialCurveRequest<T>(design: T, params: unknown, { char, evalMode, record, environment: id = BASE_ENVIRONMENT }: { char: unknown; evalMode: unknown; record: unknown; environment?: string }) {
    const embedded = embedDesignMaterials(design as T & Design);
    return {
        design: embedded,
        params: gridOf(params as Grid),
        options: { char, evalMode },
        record,
        environment: id === BASE_ENVIRONMENT ? null : environmentInput(embedded, id, evalMode as string, designMaterialLookup(embedded)),
    };
}
