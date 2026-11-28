import { paletteColors } from '../../../../constants/analysisDefaults.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { BASE_ENVIRONMENT } from '../../../../utils/environments/environments.js';
import { curveNumber, makeDefaultCurve } from '../../../../utils/physics/plotQuantities.js';
import { editCurve } from './curveEdits.js';
import { curveIn } from './environmentField.js';
import { quantityOptionLabel } from './quantityLabels.js';
import { curvesToCompute, mergeCurveResults, shownCurveResults } from './curveResults.js';
import { plotEngineSession } from './sessionState.js';
import { useWindowSession } from '../../windowSession.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';
import type { Curve } from './curveEdits.js';
import type { CurveResult, Kept } from './curveResults.js';

declare const React: typeof import('react');
type Session = { curves: Curve[]; curveResults: Kept | null; curvesStoppedFor: { design: SavedDesign; requestKey: string } | null };
type SetField = <K extends keyof Session>(key: K, value: Session[K] | ((current: Session[K]) => Session[K])) => void;
type CurveSetter = (next: Curve[] | ((current: Curve[]) => Curve[])) => void;

const { useMemo, useCallback, useEffect } = React;

// A new curve for the design's evaluation mode, named by `nameCurve` from
// t.plotEngine.
function newCurve(evalMode: string, palette: string[], nameCurve: (quantity: string, n: number) => string): Curve {
    return makeDefaultCurve({ ...{ surfaceMode: evalMode || 'front' }, palette, nameCurve }) as Curve;
}

// The curve list from the session, standing in a default curve while the
// design has no list of its own yet. The first edit starts from that same
// curve, so it lands on the curve the window shows.
function useStoredCurves(session: Session, setField: SetField, evalMode: string, palette: string[], nameCurve: (quantity: string, n: number) => string): [Curve[], CurveSetter] {
    const empty = session.curves.length === 0;
    // Memoised so the default is one stable curve rather than a new one per
    // render, which would compute every curve again on every render.
    const standIn = useMemo(
        () => (empty ? newCurve(evalMode, palette, nameCurve) : null),
        [empty, evalMode, palette, nameCurve],
    );
    const curves = useMemo(() => (empty ? [standIn!] : session.curves), [empty, standIn, session.curves]);
    const setCurves = useCallback((next: Curve[] | ((current: Curve[]) => Curve[])) => {
        setField('curves', current => {
            const base = current.length ? current : [standIn!];
            return typeof next === 'function' ? next(base) : next;
        });
    }, [setField, standIn]);
    return [curves, setCurves];
}

const hasLayers = (design: SavedDesign) => Boolean(design?.frontLayers?.length || design?.backLayers?.length);

// The curves as they are computed on `design`, the design they are computed
// for (environmentField.js curveIn), the list kept itself where none changes,
// as on a design without environments.
function useComputedCurves(curves: Curve[], design: SavedDesign, currentId: string) {
    return useMemo(() => {
        const computed = curves.map(curve => curveIn(curve, design, currentId));
        return computed.every((curve, i) => curve === curves[i]) ? curves : computed;
    }, [curves, design, currentId]);
}

// The computation for the curves `pending` still needs, unless it was stopped.
// The payload follows the request rather than the curve objects, so
// recolouring a curve that is still being computed does not start it again.
function useCurveRequest(pending: Map<string, Curve>, design: SavedDesign, stoppedFor: Session['curvesStoppedFor']) {
    const requestKey = [...pending.keys()].join('\n');
    const stopped = Boolean(requestKey) && stoppedFor?.design === design && stoppedFor.requestKey === requestKey;
    const payload = useMemo(
        () => (requestKey && !stopped ? { design, curves: [...pending.values()] } : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [design, requestKey, stopped]);
    const evaluation = useAnalysisEvaluation<Record<string, CurveResult>>(Boolean(payload), 'plotCurves', payload);
    const answered = payload && evaluation.payload === payload ? evaluation : null;
    return { requestKey, stopped, payload, answered };
}

/**
 * The curves, kept in the window's session with the design they were computed
 * for, by the settings that decide them (curveResults.js). A tab switch or a
 * redock mounts the window afresh and shows them again rather than computing
 * them again; a curve recoloured or hidden is not computed at all, and an edit
 * computes the curves it changed.
 *
 * Stop ends a computation in the worker for the design and the curves it was
 * started for, and keeps it ended across a remount. Any change, or Compute,
 * runs it again.
 */
function useCurveCompute(curves: Curve[], design: SavedDesign, session: Session, setField: SetField) {
    const kept = session.curveResults;
    const pending = useMemo(
        () => (hasLayers(design)
            ? curvesToCompute(curves, kept?.design === design ? kept.byKey : null)
            : new Map()),
        [curves, design, kept]);
    const stoppedFor = session.curvesStoppedFor;
    const { requestKey, stopped, payload, answered } = useCurveRequest(pending, design, stoppedFor);
    // An answer is drawn in the render it arrives in, and kept from the next.
    const current = useMemo(
        () => (answered?.data ? mergeCurveResults(kept, design, payload!.curves, answered.data, curves) : kept),
        [answered, kept, design, payload, curves]);
    useEffect(() => {
        if (current !== kept) setField('curveResults', current);
    }, [current]); // eslint-disable-line react-hooks/exhaustive-deps
    const stoppedElsewhere = Boolean(stoppedFor) && !stopped;
    useEffect(() => {
        if (stoppedElsewhere) setField('curvesStoppedFor', null);
    }, [stoppedElsewhere, setField]);

    const busy = Boolean(payload) && !answered;
    const results = useMemo(
        () => shownCurveResults(curves, current, design, busy),
        [curves, current, design, busy]);
    return {
        results, busy, stopped,
        stop: () => setField('curvesStoppedFor', { design, requestKey }),
        resume: () => setField('curvesStoppedFor', null),
    };
}

// `t` names a new curve, and renames one still under its default name when an
// edit changes what it plots. `currentId` is the design's current environment,
// which a curve on Current is computed in; `computed` gives each curve as it is
// computed.
export function useCurvePlot(design: SavedDesign, evalMode: string, t: typeof en, currentId = BASE_ENVIRONMENT) {
    const pe = t.plotEngine;
    // Following the sampled design keeps an optimizer run from starting one
    // computation per progress message.
    const { design: liveDesign } = useLiveDesign();
    const configured = useAnalysisColors('plotEngine');
    const palette = useMemo(() => paletteColors(configured, 'series'), [configured]);
    const nameCurve = pe.curveName;
    const defaultName = useCallback(
        (curve: Curve) => pe.curveName(quantityOptionLabel(curve.y.quantity, curve.sweep, design, t), curveNumber(curve)),
        [pe, design, t]);
    const [stored, updateField] = useWindowSession(plotEngineSession, design);
    const session = stored as Session;
    const setField = updateField as SetField;
    const [curves, setCurves] = useStoredCurves(session, setField, evalMode, palette, nameCurve);
    const computed = useComputedCurves(curves, liveDesign, currentId);
    const compute = useCurveCompute(computed, liveDesign, session, setField);

    const addCurve = useCallback(() => {
        setCurves(prev => [...prev, newCurve(evalMode, palette, nameCurve)]);
    }, [setCurves, evalMode, palette, nameCurve]);
    const updateCurve = useCallback((id: string, patch: Partial<Curve>) => {
        setCurves(prev => prev.map(cv => (cv.id === id ? editCurve(cv, patch, design, defaultName) : cv)));
    }, [setCurves, design, defaultName]);
    const deleteCurve = useCallback((id: string) => {
        setCurves(prev => prev.filter(cv => cv.id !== id));
    }, [setCurves]);

    return { curves, computed, ...compute, addCurve, updateCurve, deleteCurve };
}
