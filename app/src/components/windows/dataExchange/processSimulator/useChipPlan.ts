import type { useDesign } from '../../../../state/DesignContext.js';
import type { Side } from '../../../../backend/types/Side.js';
declare const React: typeof import('react');
type Design = ReturnType<typeof useDesign>['design'];

import { assignChips } from '../../../../utils/monitoring/monoSim.ts';
import { useCatalogRevision } from '../../../../utils/materials/useCatalogRevision.js';
import { usableChipGlass } from '../../simulation/monitorWorksheet/chipGlass.js';
import { monitorWorksheetSession, patchLayerPlan, planForSteps } from '../../simulation/monitorWorksheet/sessionState.js';
import { useWindowSession } from '../../windowSession.js';

const { useCallback, useMemo } = React;

/**
 * The witness chip plan of the run, shared with the Monitor Worksheet: the
 * same store, so a chip number, a chip glass or a witness ratio entered in
 * either window is what the other one shows.
 *
 * Assignments are indexed over the run's side, including zero-thickness layers.
 * After a change in layer count the plan falls back to division by chip size.
 * `plan` is null while `enabled` is off, so the part is modelled instead.
 * A chip glass that no longer resolves gives way to the design substrate in the
 * plan and is reported as `chipGlassMissing`.
 */
export function useChipPlan(design: Design, side: Side, enabled: boolean) {
    const [session, setField, patch] = useWindowSession(monitorWorksheetSession, design);
    const stepCount = (side === 'front' ? design.frontLayers : design.backLayers)?.length ?? 0;
    const plannedChips = session.plans[side].chipByStep;
    const catalogRevision = useCatalogRevision();
    const chipGlass = useMemo(
        () => usableChipGlass(design, session.chipMaterial),
        [design, session.chipMaterial, catalogRevision]);

    const chipByStep = useMemo(
        () => planForSteps(plannedChips, stepCount) || assignChips(stepCount, session.layersPerChip),
        [plannedChips, session.layersPerChip, stepCount]);

    // `step` is the layer's deposition index over the whole side, 0-based.
    const setChipForStep = useCallback((step: number, chip: number) => {
        const next = chipByStep.slice();
        next[step] = Math.max(1, Math.round(chip) || 1);
        patch(current => patchLayerPlan(current.plans, side, { chipByStep: next }));
    }, [chipByStep, patch, side]);

    // Changing the chip size re-plans the whole run, as it does in the worksheet.
    const setLayersPerChip = useCallback((value: number) => {
        patch(current => ({
            ...patchLayerPlan(current.plans, side, { chipByStep: null }), layersPerChip: value,
        }));
    }, [patch, side]);
    const setChipMaterial = useCallback((value: string | null) => setField('chipMaterial', value), [setField]);
    const setWitnessRatio = useCallback((value: number) => setField('witnessRatio', value), [setField]);

    // A new chipGlass object after a catalog edit makes a new plan, so the
    // deposition model built from it resolves the glass again.
    const plan = useMemo(() => (enabled ? {
        chipByStep,
        chipMaterial: chipGlass.chipMaterial,
        witnessRatio: session.witnessRatio,
    } : null), [enabled, chipByStep, chipGlass, session.witnessRatio]);

    return {
        plan,
        chipGlassMissing: enabled ? chipGlass.missing : null,
        layersPerChip: session.layersPerChip,
        chipMaterial: session.chipMaterial,
        witnessRatio: session.witnessRatio,
        setChipForStep, setLayersPerChip, setChipMaterial, setWitnessRatio,
    };
}
