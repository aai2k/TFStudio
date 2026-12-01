import { resolveColor } from '../../../../utils/materials/catalogManager.js';
import { designMaterialLookup } from '../../../../utils/materials/designMaterials.js';
import { useCatalogRevision } from '../../../../utils/materials/useCatalogRevision.js';
import { assignChips } from '../../../../utils/monitoring/monoSim.ts';
import { depositedAsFront } from '../../../../utils/monitoring/depositedSide.ts';
import { matName } from '../wizardShared.ts';
import { usableChipGlass } from './chipGlass.js';
import { monitorWorksheetSession, patchLayerPlan, planForSteps } from './sessionState.js';
import { useWindowSession } from '../../windowSession.js';
import { useReportWindowProgress } from '../../windowProgress.js';
import { offeredSides, resolveAvailableSide } from '../../analysis/availableSide.js';
import { evaluateOnAnalysisWorker, useAnalysisEvaluation } from '../../analysis/useAnalysisEvaluation.js';

import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { Side } from '../../../../backend/types/Side.js';
import type { MonitorWorksheetRow } from './worksheetRows.js';
declare const React: typeof import('react');
type Worksheet = { rows: MonitorWorksheetRow[]; chips: object[]; xEnd: number; error?: Error | null };
type Session = ReturnType<typeof monitorWorksheetSession.peek>;
const { useCallback, useLayoutEffect, useMemo, useRef, useState } = React;

const EMPTY: Worksheet = { rows: [], chips: [], xEnd: 0 };
const PLAN_INPUTS = ['layersPerChip', 'chipMaterial', 'char', 'theta', 'polarization',
    'witnessRatio', 'signalErrorPct', 'absSignalErrorPct', 'maxTerminationErrPct'] as const;

// Swatch colour and display name per material id the design deposits.
function materialMaps(design: SavedDesign | null | undefined, resolveMat: ReturnType<typeof designMaterialLookup>) {
    const colors: Record<string, string> = {};
    const names: Record<string, string> = {};
    for (const layer of design?.frontLayers || []) {
        if (layer.material && !colors[layer.material]) {
            colors[layer.material] = resolveColor(resolveMat(layer.material));
            names[layer.material] = matName(resolveMat, layer.material);
        }
    }
    return { colors, names };
}

// The worksheet the backend answered, or why there is none: a failed evaluation is an error
// with a message of its own, and a material with no index comes with the code the window words.
function worksheetOf(evaluated: { data: unknown; error?: string | null }): Worksheet {
    if (evaluated.data) return evaluated.data as Worksheet;
    return evaluated.error ? { ...EMPTY, error: new Error(evaluated.error) } : EMPTY;
}

// The search belongs to the side and plan that started it, even when another
// side is now visible. A new search or an edit supersedes it.
function useAutoLambda(design: SavedDesign, catalogRevision: number, request: { side: Side } | null,
    session: Session, updatePlan: (changes: Partial<Session['plans'][Side]>) => void) {
    const searches = useRef({ front: 0, back: 0 });
    const [pending, setPending] = useState(0);
    useReportWindowProgress(pending > 0 ? 'running' : null);
    useLayoutEffect(() => () => {
        searches.current.front++;
        searches.current.back++;
    }, [design, catalogRevision]);

    return useCallback(async () => {
        if (!request) return;
        const { side } = request;
        const search = ++searches.current[side];
        setPending(count => count + 1);
        try {
            const { lambdas } = await evaluateOnAnalysisWorker('autoChipLambdas', request) as { lambdas?: number[] };
            if (!lambdas || search !== searches.current[side]) return;
            const current = monitorWorksheetSession.peek(design);
            if (current.plans[side] !== session.plans[side] || PLAN_INPUTS.some(field => current[field] !== session[field])) return;
            updatePlan({ lambdaByStep: lambdas });
        } catch (error) {
            console.error('[Monitor Worksheet] Auto wavelength search failed', error);
        } finally {
            setPending(count => count - 1);
        }
    }, [request, design, session, updatePlan]);
}

export function useMonitorWorksheet(design: SavedDesign) {
    const [session, setField, patch] = useWindowSession(monitorWorksheetSession, design);
    const sideOffered = offeredSides(design);
    const side = resolveAvailableSide(session.side, sideOffered.front, sideOffered.back);
    const deposited = useMemo(() => depositedAsFront(design, side), [design, side]);
    const stepCount = deposited?.frontLayers?.length || 0;
    const layerPlan = session.plans[side];
    // The chip glass is not a design material, so an edit to its catalog
    // reaches this window only through the catalog revision.
    const catalogRevision = useCatalogRevision();
    const chipGlass = useMemo(
        () => usableChipGlass(design, session.chipMaterial),
        [design, session.chipMaterial, catalogRevision]);

    const chipByStep = useMemo(
        () => planForSteps(layerPlan.chipByStep, stepCount) || assignChips(stepCount, session.layersPerChip),
        [layerPlan.chipByStep, session.layersPerChip, stepCount]);
    const lambdaByStep = useMemo(
        () => planForSteps(layerPlan.lambdaByStep, stepCount),
        [layerPlan.lambdaByStep, stepCount]);

    const options = useMemo(() => ({
        char: session.char,
        theta: session.theta,
        pol: session.polarization,
        chipMaterial: chipGlass.chipMaterial,
        witnessRatio: session.witnessRatio,
        signalErrorPct: session.signalErrorPct,
        absSignalErrorPct: session.absSignalErrorPct,
        maxTerminationErrPct: session.maxTerminationErrPct,
        chipByStep,
        lambdaByStep,
    }), [session.char, session.theta, session.polarization, chipGlass,
         session.witnessRatio, session.signalErrorPct, session.absSignalErrorPct,
         session.maxTerminationErrPct, chipByStep, lambdaByStep]);

    const request = useMemo(
        () => (deposited?.frontLayers?.length ? { design: deposited, options, side } : null),
        [deposited, options, side]);
    const evaluated = useAnalysisEvaluation(!!request, 'monitorWorksheet', request);
    const updating = !!request && evaluated.payload !== request;
    const result = useMemo(() => request ? worksheetOf(evaluated) : EMPTY, [request, evaluated]);
    const shown = request && (evaluated.payload ?? request);
    const shownSide = shown?.side ?? side;
    const shownDesign = shown?.design;
    const resolveMat = useMemo(() => designMaterialLookup(shownDesign ?? design), [shownDesign, design, catalogRevision]);
    const materials = useMemo(() => materialMaps(shownDesign, resolveMat), [shownDesign, resolveMat]);

    const updatePlan = useCallback((changes: Partial<typeof layerPlan>) => {
        patch(current => patchLayerPlan(current.plans, side, changes));
    }, [patch, side]);

    // Changing the chip size re-plans the whole run, which is the point of the
    // control; a wavelength entered by hand is kept.
    const setLayersPerChip = useCallback((value: number) => {
        patch(current => ({
            ...patchLayerPlan(current.plans, side, { chipByStep: null }), layersPerChip: value,
        }));
    }, [patch, side]);

    const setChipForStep = useCallback((step: number, chip: number) => {
        const next = chipByStep.slice();
        next[step - 1] = Math.max(1, Math.round(chip) || 1);
        updatePlan({ chipByStep: next });
    }, [chipByStep, updatePlan]);

    // Every layer on a chip is monitored at one wavelength, so typing one into
    // any row moves the whole chip rather than being dropped on rebuild.
    const setLambdaForStep = useCallback((step: number, lambda: number) => {
        const next = (lambdaByStep || result.rows.map(row => row.lambda)).slice();
        const chip = chipByStep[step - 1];
        chipByStep.forEach((own, index) => { if (own === chip) next[index] = lambda; });
        updatePlan({ lambdaByStep: next });
    }, [chipByStep, lambdaByStep, result.rows, updatePlan]);

    const autoLambda = useAutoLambda(design, catalogRevision, request, session, updatePlan);

    const bulkLambda = session.bulkLambda ?? (design?.referenceWavelength || 550);
    const setBulkLambda = useCallback((value: number | null) => setField('bulkLambda', value), [setField]);
    const applyLambdaToAll = useCallback(() => {
        if (bulkLambda > 0) updatePlan({ lambdaByStep: new Array(stepCount).fill(bulkLambda) });
    }, [bulkLambda, stepCount, updatePlan]);

    const resetPlan = useCallback(() => {
        updatePlan({ chipByStep: null, lambdaByStep: null });
    }, [updatePlan]);

    return {
        design, stepCount, side, sideOffered, resolveMat, shownSide, updating,
        matColorMap: materials.colors, matNames: materials.names,
        rows: result.rows, xEnd: result.xEnd,
        error: result.error || null,
        chipMaterial: chipGlass.chipMaterial, chipGlassMissing: chipGlass.missing,
        poorCount: result.rows.filter(row => row.poor).length,
        session, setField,
        setLayersPerChip, setChipForStep, setLambdaForStep, autoLambda, resetPlan,
        bulkLambda, setBulkLambda, applyLambdaToAll,
        planned: !!(layerPlan.chipByStep || layerPlan.lambdaByStep),
    };
}
