import { useDesign } from '../../../../state/DesignContext.js';
import { resolveColor } from '../../../../utils/materials/catalogManager.js';
import { designMaterialLookup } from '../../../../utils/materials/designMaterials.js';
import { useCatalogRevision } from '../../../../utils/materials/useCatalogRevision.js';
import { assignChips } from '../../../../utils/monitoring/monoSim.ts';
import { depositedAsFront } from '../../../../utils/monitoring/depositedSide.ts';
import { matName } from '../wizardShared.ts';
import { usableChipGlass } from './chipGlass.js';
import { monitorWorksheetSession } from './sessionState.js';
import { useWindowSession } from '../../windowSession.js';
import { evaluateOnAnalysisWorker, useAnalysisEvaluation } from '../../analysis/useAnalysisEvaluation.js';

import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { MonitorWorksheetRow } from './worksheetRows.js';
declare const React: typeof import('react');
type Worksheet = { rows: MonitorWorksheetRow[]; chips: object[]; xEnd: number; error?: Error | null };
const { useCallback, useMemo } = React;

const EMPTY: Worksheet = { rows: [], chips: [], xEnd: 0 };

// A plan entered by hand is only meaningful while it still has one entry per
// deposited layer; after the stack is edited it is dropped and the chip size
// takes over again. The Process Exporter reads the same plan with this rule.
export function planForSteps(plan: number[] | null | undefined, stepCount: number) {
    return Array.isArray(plan) && plan.length === stepCount ? plan : null;
}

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

export function useMonitorWorksheet() {
    const { design } = useDesign();
    const [session, setField, patch] = useWindowSession(monitorWorksheetSession, design);
    // The run deposits the back of a design coated on the back alone.
    const deposited = useMemo(() => depositedAsFront(design), [design]);
    const stepCount = deposited?.frontLayers?.length || 0;
    // The chip glass is not a design material, so an edit to its catalog
    // reaches this window only through the catalog revision.
    const catalogRevision = useCatalogRevision();
    const resolveMat = useMemo(() => designMaterialLookup(design), [design, catalogRevision]);
    const chipGlass = useMemo(
        () => usableChipGlass(design, session.chipMaterial),
        [design, session.chipMaterial, catalogRevision]);

    const chipByStep = useMemo(
        () => planForSteps(session.chipByStep, stepCount) || assignChips(stepCount, session.layersPerChip),
        [session.chipByStep, session.layersPerChip, stepCount]);
    const lambdaByStep = useMemo(
        () => planForSteps(session.lambdaByStep, stepCount),
        [session.lambdaByStep, stepCount]);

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
    }), [session.char, session.theta, session.polarization, chipGlass.chipMaterial,
         session.witnessRatio, session.signalErrorPct, session.absSignalErrorPct,
         session.maxTerminationErrPct, chipByStep, lambdaByStep]);

    const request = useMemo(
        () => (deposited?.frontLayers?.length ? { design: deposited, options } : null),
        [deposited, options]);
    const evaluated = useAnalysisEvaluation(!!request, 'monitorWorksheet', request);
    const result = useMemo(() => worksheetOf(evaluated), [evaluated]);
    const materials = useMemo(() => materialMaps(deposited, resolveMat), [deposited, resolveMat]);

    // Changing the chip size re-plans the whole run, which is the point of the
    // control; a wavelength entered by hand is kept.
    const setLayersPerChip = useCallback((value: number) => {
        patch({ layersPerChip: value, chipByStep: null });
    }, [patch]);

    const setChipForStep = useCallback((step: number, chip: number) => {
        const next = chipByStep.slice();
        next[step - 1] = Math.max(1, Math.round(chip) || 1);
        setField('chipByStep', next);
    }, [chipByStep, setField]);

    // Every layer on a chip is monitored at one wavelength, so typing one into
    // any row moves the whole chip rather than being dropped on rebuild.
    const setLambdaForStep = useCallback((step: number, lambda: number) => {
        const next = (lambdaByStep || result.rows.map(row => row.lambda)).slice();
        const chip = chipByStep[step - 1];
        chipByStep.forEach((own, index) => { if (own === chip) next[index] = lambda; });
        setField('lambdaByStep', next);
    }, [chipByStep, lambdaByStep, result.rows, setField]);

    // With no index at the reference wavelength the run axis cannot be laid
    // out, so there is nothing to pick from; the worksheet already says why.
    const autoLambda = useCallback(async () => {
        const answer = await evaluateOnAnalysisWorker('autoChipLambdas', { design: deposited, options }) as { lambdas?: number[] };
        if (answer.lambdas) setField('lambdaByStep', answer.lambdas);
    }, [deposited, options, setField]);

    const bulkLambda = session.bulkLambda ?? (design?.referenceWavelength || 550);
    const setBulkLambda = useCallback((value: number | null) => setField('bulkLambda', value), [setField]);
    const applyLambdaToAll = useCallback(() => {
        if (bulkLambda > 0) setField('lambdaByStep', new Array(stepCount).fill(bulkLambda));
    }, [bulkLambda, stepCount, setField]);

    const resetPlan = useCallback(() => {
        patch({ chipByStep: null, lambdaByStep: null });
    }, [patch]);

    return {
        design, stepCount, resolveMat,
        matColorMap: materials.colors, matNames: materials.names,
        rows: result.rows, xEnd: result.xEnd,
        error: result.error || null,
        chipGlassMissing: chipGlass.missing,
        poorCount: result.rows.filter(row => row.poor).length,
        session, setField,
        setLayersPerChip, setChipForStep, setLambdaForStep, autoLambda, resetPlan,
        bulkLambda, setBulkLambda, applyLambdaToAll,
        planned: !!(session.chipByStep || session.lambdaByStep),
    };
}
