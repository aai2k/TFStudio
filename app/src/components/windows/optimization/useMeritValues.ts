import { meritUnderCone } from '../../../utils/environments/environments.js';
import {
    provisionalRows, provisionalMerit, receivedDisplay,
} from '../../../utils/physics/meritDisplay.js';
import { defaultMeritRows } from './meritDisplay.js';
import { useAnalysisEvaluation } from '../analysis/useAnalysisEvaluation.js';
import type { SavedMeritOperand as Operand } from '../../../utils/io/newDesign.js';

declare const React: typeof import('react');

type Design = {
    id?: string | number | null;
    surfaceMode?: string | null;
    mfEvalMode?: string | null;
    cone?: unknown;
    environments?: unknown;
};
type MeritValues = { computed: (number | null)[]; errors: (string | null)[]; bandLevels: (number | null)[]; mf: number | null; omf: number | null };
type MeritDisplay = MeritValues & { chromas: (number | null)[]; shares: (number | null)[] };
type MeritRequest = { design: Design | null | undefined; operands: Operand[] };
export type MeritReading<Values extends object, Response, Request extends object> = {
    none: Values; operation: string; payload: (design: Design | null | undefined, operands: Operand[]) => Request;
    received(response: Response): Values;
    meritOnly: boolean;
};
type Shown<Values> = Values & { provisional: boolean[] | null; mfProvisional: boolean; busy: boolean; failed: boolean; awaitingFirst?: boolean };
type MeritRows = ReturnType<typeof useMeritRows>;
type Last<Values> = { shown: Shown<Values>; rows: MeritRows } | null;

const { useMemo, useRef } = React;

const NO_VALUES: MeritValues = Object.freeze({ computed: [], errors: [], bandLevels: [], mf: null, omf: null });

/**
 * How useMeritValues reads the rows: `operation` is the backend's evaluation and `payload` what
 * it is sent, `received` turns its answer into values, and `none` stands for no values.
 * `meritOnly` says that only the MF and OMF are shown, which a row without a weight leaves as
 * they are. The merit tables' reading samples band rows for the design's fringes, which the
 * backend does.
 */
const MERIT_TABLE: MeritReading<MeritValues, MeritDisplay, MeritRequest> = Object.freeze({
    none: NO_VALUES,
    operation: 'meritDisplay',
    payload: (design: Design | null | undefined, operands: Operand[]) => ({ design, operands }),
    received: receivedDisplay,
    meritOnly: false,
});

/** The merit tables' reading for a readout that shows only the MF and OMF. */
export const MERIT_ONLY = Object.freeze({ ...MERIT_TABLE, meritOnly: true });

/**
 * A reading of the MF and OMF that samples band rows for the fringes of `grid` whichever
 * design it evaluates, as a preview of an edit is scored on the grid of the design it edits.
 */
export function sampledOn(grid: Design) {
    return Object.freeze({
        ...MERIT_ONLY,
        payload: (design: Design | null | undefined, operands: Operand[]) => ({ design, operands, fringesOf: grid }),
    });
}

/**
 * The MF or OMF (`key`) of merit values as calcMF gives it: Infinity where a
 * row has no value, which the values carry as no merit at all.
 */
export function meritOrInfinity(values: Pick<MeritValues, 'errors' | 'mf' | 'omf'>, key: 'mf' | 'omf') {
    return values.errors.some(Boolean) ? Infinity : values[key];
}

// `values` as shown: `marks` says which rows were read at a default step where
// they have a Step of their own (provisionalRows), null for none, and
// `mfMarked` whether that reaches the MF and OMF.
function shown<Values extends object>(values: Values, marks: boolean[] | null = null, mfMarked = false, extra: { busy?: boolean; failed?: boolean } = {}): Shown<Values> {
    return { ...values, provisional: marks, mfProvisional: mfMarked, busy: false, failed: false, ...extra };
}

// Preview frames may change the layers, but the readings must still match
// the surface, beam, environments and operands shown in the editor.
export function useMeritRows(design: Design | null | undefined, operands: Operand[]) {
    const { id, surfaceMode, mfEvalMode, cone, environments } = design ?? {};
    const matches = React.useCallback((frame: Design) => {
        if (frame.id !== id || frame.surfaceMode !== surfaceMode || frame.mfEvalMode !== mfEvalMode) return false;
        return frame.cone === cone && frame.environments === environments;
    }, [id, surfaceMode, mfEvalMode, cone, environments]);
    return useMemo(() => ({ operands, matches }), [operands, matches]);
}

// Under a cone: the backend's values. While a run is followed it reads the
// default steps, and the rows that then can read otherwise than at their own
// Steps are marked. While it works, the last values it gave stay as long as
// they are for the same design and rows; after a failure, nothing does.
function underCone<Values extends object>(s: { received: Values | null; failed: boolean; hold: boolean; marks: boolean[] | null; mfMarked: boolean; rows: MeritRows; none: Values }, last: { current: Last<Values> }) {
    if (s.received) {
        const coarse = s.hold && s.marks != null;
        last.current = { shown: shown(s.received, coarse ? s.marks : null, coarse && s.mfMarked), rows: s.rows };
        return last.current.shown;
    }
    if (s.failed) {
        last.current = null;
        return shown(s.none, null, false, { failed: true });
    }
    return last.current?.rows === s.rows ? { ...last.current.shown, busy: true } : shown(s.none, null, false, { busy: true });
}

/**
 * The values the merit tables of the Merit Function Editor and the Refinement
 * window show for `operands` on `design`: each row's value and error, the band
 * levels, and the MF and OMF, with `provisional` (one flag per row, or null)
 * and `mfProvisional` marking those read at a default step. `reading` reads
 * the rows another way for a readout outside the tables: on another design's
 * grid (sampledOn), or an evaluation of its own, such as Layer Sensitivity's.
 * The rows are given as the design holds them, not sampled yet.
 *
 * A row with a fine Step over a wide band takes seconds to evaluate, so the
 * rows are evaluated first at their default steps (atDefaultSteps), and again
 * at their own Steps, whose values replace the first ones when they are for the
 * design and rows still on screen. A row whose first value can differ from its
 * own (provisionalRows) is marked until then, and stays marked if the second
 * evaluation fails; the MF and OMF are marked when such a row has a weight. With
 * no enabled row of a Step of its own the first values are the final ones and
 * the second evaluation is not asked, nor for a reading of the MF and OMF
 * alone (`meritOnly`) when no such row has a weight.
 *
 * While `hold` is on (an optimizer run is being followed) the second evaluation
 * is not asked: a new design every quarter second would only cancel each one
 * before it ends. Under a cone of incidence every row averages many rays, so
 * the backend answers alone (underCone), at the default steps and with the same
 * rows marked while `hold` is on. `busy` is on while it works there, and
 * `failed` when it could not.
 */
export function useMeritValues(design: Design | null | undefined, operands: Operand[], hold: boolean, reading?: undefined): Shown<MeritValues>;
export function useMeritValues<Values extends object, Response, Request extends object>(design: Design | null | undefined, operands: Operand[], hold: boolean, reading: MeritReading<Values, Response, Request>): Shown<Values>;
export function useMeritValues<Values extends object, Response, Request extends object>(
    design: Design | null | undefined,
    operands: Operand[],
    hold: boolean,
    reading: MeritReading<Values | MeritValues, Response | MeritDisplay, Request | MeritRequest> = MERIT_TABLE,
) {
    const empty = !design || operands.length === 0;
    const cone = !empty && meritUnderCone(design);
    const marks = useMemo(() => provisionalRows(operands), [operands]);
    const mfMarked = useMemo(() => provisionalMerit(operands, marks), [operands, marks]);
    const rows = useMeritRows(design, operands);
    const coarse = defaultMeritRows(operands);

    // The first reading: the rows at their default steps.
    const firstPayload = useMemo(
        () => (empty || cone ? null : reading.payload(design, coarse)),
        [reading, design, coarse, empty, cone]);
    const first = useAnalysisEvaluation<Response | MeritDisplay>(!empty && !cone, reading.operation, firstPayload);
    const firstValues = useMemo(
        () => (first.data && first.payload === firstPayload ? reading.received(first.data) : null),
        [reading, first.data, first.payload, firstPayload]);
    const quick = firstValues || reading.none;
    const awaitingFirst = first.payload !== firstPayload;

    const changes = reading.meritOnly ? mfMarked : marks != null;
    const wanted = !empty && (cone || (changes && !hold));
    const sent = cone && hold ? coarse : operands;
    const payload = useMemo(
        () => (wanted ? reading.payload(design, sent) : null),
        [reading, wanted, design, sent]);
    const worker = useAnalysisEvaluation<Response | MeritDisplay>(wanted, reading.operation, payload);
    const current = wanted && worker.payload === payload;
    const answer = current ? worker.data : null;
    const received = useMemo(() => (answer ? reading.received(answer) : null), [reading, answer]);
    const failed = current && !!worker.error;

    const last = useRef<Last<Values | MeritValues>>(null);
    return useMemo(() => {
        if (cone) return underCone({ received, failed, hold, marks, mfMarked, rows, none: reading.none }, last);
        last.current = null;
        if (empty) return shown(reading.none);
        if (received) return shown(received);
        return { ...shown(quick, marks, mfMarked), awaitingFirst };
    }, [reading, empty, cone, received, failed, hold, marks, mfMarked, rows, quick, awaitingFirst]);
}
