import { registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { createWindowSession } from '../../windowSession.js';
import type { Side } from '../../../../backend/types/Side.js';

type LayerPlan = { chipByStep: number[] | null; lambdaByStep: number[] | null };
const EMPTY_PLAN: LayerPlan = { chipByStep: null, lambdaByStep: null };

type WorksheetState = {
    colors: Record<string, string>;
    layersPerChip: number; witnessRatio: number; signalErrorPct: number;
    absSignalErrorPct: number; maxTerminationErrPct: number; layersInView: number;
    theta: number; char: string; polarization: string;
    side: Side; plans: Record<Side, LayerPlan>;
    bulkLambda: number | null; chipMaterial: string | null; splitSizes: number[];
};

// Each coating keeps its own chip assignments and monitoring wavelengths.
// Until a row is overridden, the chip size sets the assignments and the design
// reference wavelength sets the monitoring wavelength. Chip glass follows the
// design substrate until another material is picked.
//
// The rest is the monitor itself: what it measures, how accurately, and the
// termination error a layer is allowed. That is a property of the coater rather
// than of the design, so those are the keys the Save button writes, and the
// same ones Settings edits.
export const monitorWorksheetSession = createWindowSession(
    {
        ...sessionDefaults('monitorWorksheet'),
        side: 'front', plans: { front: EMPTY_PLAN, back: EMPTY_PLAN },
        bulkLambda: null, chipMaterial: null,
        splitSizes: [58, 42],
    } as WorksheetState,
    {
        id: 'monitorWorksheet',
        scope: 'design',
        // The Process Simulator runs the plan this window draws up and the
        // Report prints it, so all three are looking at one worksheet rather
        // than at a copy each.
        copies: 'shared',
        savable: registryKeys('monitorWorksheet') as (keyof WorksheetState)[],
        // The wavelength the Set-all field offers starts at the design's own
        // reference wavelength, which is where a monitor is usually pointed
        // before anything else is known. Only while the field has never been
        // used: a design switched away from and back keeps what was entered,
        // as its chip plan does.
        onDesignChange: (design: { id?: string | number | null; referenceWavelength?: number } | null | undefined, current) => (current.bulkLambda == null
            ? { bulkLambda: design?.referenceWavelength || 550 }
            : null),
    },
);

export function patchLayerPlan(plans: WorksheetState['plans'], side: Side, changes: Partial<LayerPlan>) {
    return { plans: { ...plans, [side]: { ...plans[side], ...changes } } };
}

// Manual assignments only apply while they have one entry per deposited layer.
export function planForSteps(plan: number[] | null | undefined, stepCount: number) {
    return Array.isArray(plan) && plan.length === stepCount ? plan : null;
}
