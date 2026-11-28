import { useCatalogRevision } from '../../../../utils/materials/useCatalogRevision.js';
import { useDesign } from '../../../../state/DesignContext.js';
import { BASE_ENVIRONMENT, environmentById, environmentDesign } from '../../../../utils/environments/environments.js';
import { temperatureChange } from '../../../../utils/environments/environmentTemperature.js';
import { toSignificantFigures } from '../../../../utils/math/significantFigures.js';
import { useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import { colorMapOf, stressBlockWith } from './model.js';
import { stressViewSession } from './sessionState.js';
import { useWindowSession } from '../../windowSession.js';
import type { StressView } from '../../../../backend/types/StressView.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { SetStateAction } from 'react';

declare const React: typeof import('react');
type Design = SavedDesign & { stress?: { temperatureC?: number | null; depositionTemperatureC?: number | null }; substrate?: { material: string; thickness: number; diameterMm?: number | null } };

const { useMemo, useRef } = React;

const NONE_HELD = Object.freeze({ temperatureC: false, thicknessMm: false });

/**
 * The fields of the run and the part that environment `id` of `design`
 * computes with values of its own, which a number typed into the window could
 * not set: at another temperature its stress temperature, moved by the change,
 * once the design states a stress run (without one there is no temperature to
 * move); and its substrate thickness, when it sets one or its temperature
 * changes it. `shown` is the design that environment computes. Environment 1
 * holds none: its fields are the design's own.
 */
export function heldFields(design: Design, id: string, shown: Design) {
    if (id === BASE_ENVIRONMENT) return NONE_HELD;
    const env = environmentById(design, id) as Design & { temperatureC?: number | null };
    return {
        temperatureC: Boolean(design.stress) && temperatureChange(design, env) !== 0,
        thicknessMm: env.substrate?.thickness != null || shown.substrate?.thickness !== design.substrate?.thickness,
    };
}

// A field's value: the design's own as typed, or one the environment shown
// computes (heldFields) to five figures, as many as the field holds.
const fieldValue = (value: number | null | undefined, held: boolean) => (value == null || !held ? value ?? null : Number(toSignificantFigures(value, 5)));

/**
 * The window's state: the computed stress, and the four design fields the
 * dialog behind it asks for.
 *
 * The temperatures, the substrate thickness and its diameter are written back
 * to the design rather than kept here, so the same file prints the same table
 * anywhere and the STR merit operand scores against the same numbers. The
 * substrate thickness is the one the Design Editor already carries; editing it
 * here edits that.
 *
 * On a design with environments the stress is that of the environment the
 * droplist names, on what it is scored on, and the fields show the values it
 * computes with. A field it holds a value of its own for (heldFields) cannot
 * be edited while it is shown; the others are the design's own.
 */
export function useStressAnalysis() {
    const { design, updateDesign } = useDesign() as { design: Design; updateDesign: (changes: object) => void };
    const [view, setViewField] = useWindowSession(stressViewSession, design);
    const environment = useEnvironmentChoice(design);
    const { id, mode: evalMode, label } = environment.views[0]!;
    // Every number here comes off the materials rather than off the design, so
    // an edited constant has to reach the table without the design moving: an
    // environment at another temperature is built again from them too.
    const catalogRevision = useCatalogRevision();
    const shown: Design = useMemo(() => environmentDesign(design, id), [design, id, catalogRevision]);
    const request = useMemo(
        () => ({ design: shown, evalMode }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [shown, evalMode, catalogRevision],
    );
    const evaluated = useAnalysisEvaluation<StressView>(true, 'stressAnalysis', request);
    // The last answer stays up while the next is worked out, so an edit does not blank the table.
    const lastAnswer = useRef<StressView | null>(null);
    if (evaluated.data) lastAnswer.current = evaluated.data;
    else if (evaluated.error) lastAnswer.current = null;
    const answer = lastAnswer.current;
    const result = useMemo(
        () => (answer ? { ...answer, matColorMap: colorMapOf(shown, answer.rows) } : null),
        [answer, shown],
    );

    const setTemperature = (key: string, value: number | null) => updateDesign({
        stress: stressBlockWith(design?.stress, { [key]: value }),
    });
    const setSubstrate = (key: string, value: number | null) => updateDesign({
        substrate: { ...(design?.substrate || {}), [key]: value },
    });

    const held = heldFields(design, id, shown);

    return {
        design, evalMode, result, environment,
        held, heldBy: label,
        showWhole: view.showWhole,
        setShowWhole: (value: SetStateAction<boolean>) => setViewField('showWhole', value),
        showTable: view.showTable,
        setShowTable: (value: SetStateAction<boolean>) => setViewField('showTable', value),
        temperatureC: fieldValue(shown?.stress?.temperatureC, held.temperatureC),
        depositionTemperatureC: shown?.stress?.depositionTemperatureC ?? null,
        thicknessMm: fieldValue(shown?.substrate?.thickness, held.thicknessMm),
        diameterMm: shown?.substrate?.diameterMm ?? null,
        hasRun: !!shown?.stress,
        setTemperatureC: (value: number | null) => setTemperature('temperatureC', value),
        setDepositionTemperatureC: (value: number | null) => setTemperature('depositionTemperatureC', value),
        setThicknessMm: (value: number | null) => setSubstrate('thickness', value),
        setDiameterMm: (value: number | null) => setSubstrate('diameterMm', value),
    };
}
