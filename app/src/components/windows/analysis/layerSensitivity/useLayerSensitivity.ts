import { useDesign } from '../../../../state/DesignContext.js';
import { resolveColor } from '../../../../utils/materials/catalogManager.js';
import { designMaterialLookup } from '../../../../utils/materials/designMaterials.js';
import { useMeritValues, MERIT_ONLY } from '../../optimization/useMeritValues.js';
import {
    buildSensitivityViewModel,
    buildSpecDesigns,
    hasSensitivityLayers,
} from './viewModel.js';
import { layerSensitivitySession } from './sessionState.js';
import { useWindowSession } from '../../windowSession.js';
import { useRetainedResult } from '../useRetainedResult.js';
import { useEnvironmentChoice } from '../chrome/environmentChoice.js';
import type { SetStateAction } from 'react';
import type { LayerSensitivityView } from '../../../../backend/types/LayerSensitivityView.js';
import type { SavedDesign, SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type { MeritReading } from '../../optimization/useMeritValues.js';
import type { SensitivitySession } from './sessionState.js';

declare const React: typeof import('react');
const { useMemo } = React;
type SensitivityOptions = Pick<SensitivitySession, 'mode' | 'relPct' | 'absDeltaNm' | 'includeLocked'> & { env?: string };
type Ranking = Omit<LayerSensitivityView, 'surfaceMode'> & { surfaceMode?: string; error?: string | null };
type DisplayedRanking = Ranking & { busy?: boolean; failed?: boolean; mfProvisional?: boolean; noOperands?: boolean };
type Request = { design: Parameters<typeof MERIT_ONLY.payload>[0]; operands: SavedMeritOperand[]; options: SensitivityOptions };
const NO_OPERANDS: SavedMeritOperand[] = [];
const NO_ROWS: Ranking = Object.freeze({ rows: [], mf0: null });

/**
 * The merit the ranking probes, as computeLayerSensitivity's `env` takes it:
 * none on a design without environments, 'all' under All, the merit over every
 * environment that is on, and otherwise the id of the environment shown, whose
 * own merit is probed.
 */
export function probedEnvironment(environment: ReturnType<typeof useEnvironmentChoice>) {
    if (!environment.shown) return null;
    return environment.every ? 'all' : environment.views[0]!.id;
}

function buildMaterialColorMap(design: SavedDesign) {
    const resolveMaterial = designMaterialLookup(design);
    const map: Record<string, string> = {};
    for (const layer of [...(design?.frontLayers || []), ...(design?.backLayers || [])]) {
        if (layer.material && !map[layer.material]) {
            map[layer.material] = resolveColor(resolveMaterial(layer.material));
        }
    }
    return map;
}

// The ranking read as useMeritValues reads merit rows, from the backend's
// layerSensitivity.
function sensitivityReading(options: SensitivityOptions): MeritReading<Ranking, LayerSensitivityView, Request> {
    return {
        ...MERIT_ONLY,
        none: NO_ROWS,
        operation: 'layerSensitivity',
        payload: (design, operands) => ({ design, operands, options }),
        received: ranking => ranking,
    };
}

/**
 * The ranking of `design`'s layers by how far `operands`' merit moves under
 * the perturbation `options` describe, read as the merit tables read their
 * rows (useMeritValues): from the backend, at the rows' own Steps unless
 * `hold` is on, `busy` while it works and `failed` when it could not.
 */
export function useSensitivityRanking(design: SavedDesign | null, operands: SavedMeritOperand[], options: SensitivityOptions, hold: boolean) {
    const reading = useMemo(() => sensitivityReading(options), [options]);
    return useMeritValues(design, operands, hold, reading);
}

export function useLayerSensitivity() {
    const { design, isOptimizing } = useDesign();
    const [session, setField] = useWindowSession(layerSensitivitySession, design);
    const { mode, relPct, absDeltaNm, includeLocked, scale, showChart } = session;
    const setMode = (value: string) => setField('mode', value);
    const setRelPct = (value: number | null) => setField('relPct', value!);
    const setAbsDeltaNm = (value: number | null) => setField('absDeltaNm', value!);
    const setIncludeLocked = (value: boolean) => setField('includeLocked', value);
    const setScale = (value: string) => setField('scale', value);
    const setShowChart = (value: SetStateAction<boolean>) => setField('showChart', value);
    const operands = design?.meritOperands || NO_OPERANDS;
    const sensHasLayers = hasSensitivityLayers(design);
    const environment = useEnvironmentChoice(design, { overlay: true });
    const env = probedEnvironment(environment);

    const options = useMemo(
        () => ({ mode, relPct, absDeltaNm, includeLocked, ...(env ? { env } : {}) }),
        [mode, relPct, absDeltaNm, includeLocked, env]);
    const ranking = useSensitivityRanking(sensHasLayers ? design : null, operands, options, isOptimizing);
    const pending = ranking.busy || !!ranking.awaitingFirst;
    const viewKey = useMemo(() => ({ design, env }), [design, env]);
    const displayed = useRetainedResult(viewKey, pending ? NO_ROWS : ranking, pending);
    let result: DisplayedRanking | null = null;
    if (sensHasLayers) result = operands.length ? displayed : { rows: [], mf0: 0, noOperands: true };

    const matColorMap = useMemo(() => buildMaterialColorMap(design), [design]);
    const specDesigns = useMemo(
        () => buildSpecDesigns(design, mode, relPct, absDeltaNm),
        [design, mode, relPct, absDeltaNm],
    );
    const viewModel = buildSensitivityViewModel(design, result);

    return {
        design, operands, sensHasLayers, result, error: result?.error || null,
        provisional: !!result?.mfProvisional, busy: pending, failed: !!result?.failed,
        matColorMap, specDesigns, ...viewModel, environment,
        mode, setMode, relPct, setRelPct, absDeltaNm, setAbsDeltaNm,
        includeLocked, setIncludeLocked, scale, setScale,
        showChart, setShowChart,
    };
}
