import { useDesign } from '../../../../state/DesignContext.js';
import {
    captureVariatorBaseline, buildBaseMaps, computeAnyVaried, collectUniqueMaterials,
    buildThicknessPatch, variatorRequest, variatorSpectrum, designFollowsSession,
} from './model.js';
import { variatorSliderSession, variatorViewSession } from './sessionState.js';
import { useWindowCopy, useWindowSession } from '../../windowSession.js';
import { useAnalysisEvaluation } from '../../analysis/useAnalysisEvaluation.js';

import type { SetStateAction } from 'react';
import type { SavedDesign, SavedLayer } from '../../../../utils/io/newDesign.js';
import type { Baseline, SliderSession } from './sessionState.js';
declare const React: typeof import('react');
type UpdateDesign = ReturnType<typeof useDesign>['updateDesign'];
type CopyId = ReturnType<typeof useWindowCopy>;
type SliderArgs = { design: SavedDesign; session: SliderSession; copyId: CopyId; written: Set<string> };
type Params = { lambdaStart: number; lambdaEnd: number; lambdaStep: number; theta: number; polarization: string };
const { useEffect, useRef, useMemo, useCallback } = React;

// Sliders that move the design. Only these put the session's undo step down;
// the n/k offsets act on the preview alone.
const THICKNESS_KEYS = ['dThkFront', 'dThkBack', 'dSubMm'];
const THICKNESSES_AT_ZERO = { dThkFront: {}, dThkBack: {}, dSubMm: 0 };

// A design's thicknesses as one comparable value.
function thicknessKey(design: SavedDesign) {
    const layers = (list: SavedLayer[]) => (list || []).map(l => `${l.id}:${l.thickness}`).join(',');
    return `${layers(design.frontLayers)}|${layers(design.backLayers)}|${design.substrate?.thickness}`;
}

// Starts the session again from the design as it is whenever the design stops
// holding what the sliders put there: on first open, after an undo, or after an
// edit in another window. The n/k offsets are kept; they are not in the design.
//
// It compares against the session rendered with the design. On a switch of
// design the store is read instead, since the rendered session still belongs
// to the old one. A design the sliders wrote themselves can arrive after they
// have moved on, and would then look like an edit from outside; `written`
// holds what they wrote since the design last matched them, so that one is let
// through and the next write brings the design up to date.
function useSessionReconcile({ design, session, patchSession, copyId, written }: SliderArgs & { patchSession: (value: Partial<SliderSession>) => void }) {
    const seenIdRef = useRef<string | null>(null);
    useEffect(() => {
        const switched = seenIdRef.current !== design.id;
        seenIdRef.current = design.id;
        const current = switched ? variatorSliderSession.read(design, copyId) : session;
        const follows = designFollowsSession(design, current);
        const ownWrite = !switched && written.has(thicknessKey(design));
        if (follows || !ownWrite) written.clear();
        if (follows || ownWrite) return;
        patchSession({ ...THICKNESSES_AT_ZERO, baseline: captureVariatorBaseline(design), checkpointed: false });
    }, [design]); // eslint-disable-line react-hooks/exhaustive-deps
}

// Pushes the thickness sliders onto the design as transient updates, once per
// move. Keyed on the sliders alone: a write keyed on the design as well would
// run again after every render and write the sliders back over an undo. A
// baseline the store has already replaced is not written; the render with the
// new one writes instead.
function useThicknessSync({ design, updateDesign, session, copyId, written }: SliderArgs & { updateDesign: UpdateDesign }) {
    const designRef = useRef(design);
    designRef.current = design;
    const updateRef = useRef(updateDesign);
    updateRef.current = updateDesign;
    const { baseline, dThkFront, dThkBack, dSubMm } = session;
    useEffect(() => {
        const current = designRef.current;
        if (variatorSliderSession.read(current, copyId).baseline !== baseline) return;
        const patch = buildThicknessPatch(current, baseline, dThkFront, dThkBack, dSubMm);
        if (!patch) return;
        written.add(thicknessKey({ ...current, ...patch }));
        updateRef.current(patch, { transient: true });
    }, [baseline, dThkFront, dThkBack, dSubMm]); // eslint-disable-line react-hooks/exhaustive-deps
}

// Slider state, relative to the session's baseline. Layer thickness deltas are
// keyed by layer id so reordering does not shift values around; material n/k
// offsets are keyed by material id. The first thickness move of a session
// pushes one undo checkpoint, so a single Ctrl+Z reverts the whole session.
function useSliderSession(design: SavedDesign, updateDesign: UpdateDesign, checkpoint: () => void) {
    const copyId = useWindowCopy();
    const [session, , patchSession] = useWindowSession(variatorSliderSession, design);
    const written = useRef<Set<string> | null>(null);
    if (!written.current) written.current = new Set<string>();
    useSessionReconcile({ design, session, patchSession, copyId, written: written.current });
    useThicknessSync({ design, updateDesign, session, copyId, written: written.current });

    // Reads the store rather than the rendered session, so two moves between
    // renders both land and only the first puts the undo step down.
    const move = useCallback(<K extends 'dThkFront' | 'dThkBack' | 'dN' | 'dK' | 'dSubMm'>(key: K, update: (value: SliderSession[K]) => SliderSession[K]) => {
        const current = variatorSliderSession.read(design, copyId);
        const next: Partial<SliderSession> = { [key]: update(current[key]) };
        if (THICKNESS_KEYS.includes(key) && !current.checkpointed) {
            try { checkpoint(); } catch (_) {}
            next.checkpointed = true;
        }
        patchSession(next);
    }, [design, copyId, checkpoint, patchSession]);

    const byId = (key: 'dThkFront' | 'dThkBack' | 'dN' | 'dK', id: string, val: number) => move(key, (map: Record<string, number>) => ({ ...map, [id]: val }));

    // Zeros every slider. The thickness write then restores the baseline on
    // this and every other open window.
    const revert = useCallback(() => {
        patchSession({ ...THICKNESSES_AT_ZERO, dN: {}, dK: {} });
    }, [patchSession]);

    return {
        ...session,
        setLayerFront: (lid: string, val: number) => byId('dThkFront', lid, val),
        setLayerBack: (lid: string, val: number) => byId('dThkBack', lid, val),
        setSub: (val: number) => move('dSubMm', () => val),
        setMatDN: (id: string, val: number) => byId('dN', id, val),
        setMatDK: (id: string, val: number) => byId('dK', id, val),
        revert,
    };
}

// The Variator preview spectrum (perturbed + baseline arms), from the backend, recomputed
// whenever the design, view params, eval mode, baseline, or n/k offsets change. A slider move
// starts the next one before the last has answered, so the last answer stays drawn until it does.
function useSpectrumCompute({ design, params, evalMode, dN, dK, baseline }: { design: SavedDesign; params: Params; evalMode: string; dN: Record<string, number>; dK: Record<string, number>; baseline: Baseline | null }) {
    const request = useMemo(
        () => variatorRequest({ design, params, evalMode, dN, dK, baseline }),
        [design, params, evalMode, dN, dK, baseline],
    );
    const evaluation = useAnalysisEvaluation(true, 'opticalSpectra', request);
    const answered = useRef<ReturnType<typeof variatorSpectrum> | null>(null);
    if (evaluation.data) answered.current = variatorSpectrum(evaluation.data as Parameters<typeof variatorSpectrum>[0]);
    return { data: answered.current, error: evaluation.error };
}
export function useVariator() {
    const { design, updateDesign, checkpoint, evalMode } = useDesign();

    // View params
    const [view, setViewField] = useWindowSession(variatorViewSession, design);
    const { params, showBaseline, showTargets } = view;
    const setParams      = (value: SetStateAction<Params>) => setViewField('params', value);
    const setShowBaseline = (value: SetStateAction<boolean>) => setViewField('showBaseline', value);
    const setShowTargets  = (value: SetStateAction<boolean>) => setViewField('showTargets', value);

    const slider = useSliderSession(design, updateDesign, checkpoint);
    const uniqueMats = useMemo(() => collectUniqueMaterials(design), [design]);
    const spectrum = useSpectrumCompute({
        design, params, evalMode, dN: slider.dN, dK: slider.dK, baseline: slider.baseline,
    });

    const { baseFrontById, baseBackById, baseSubMm } = buildBaseMaps(slider.baseline, design);
    const anyVaried = computeAnyVaried(slider.dThkFront, slider.dThkBack, slider.dSubMm, slider.dN, slider.dK);

    return {
        design, evalMode, params, setParams,
        showBaseline, setShowBaseline, showTargets, setShowTargets,
        data: spectrum.data, error: spectrum.error, anyVaried, uniqueMats,
        baseFrontById, baseBackById, baseSubMm,
        dThkFront: slider.dThkFront, dThkBack: slider.dThkBack, dSubMm: slider.dSubMm,
        dN: slider.dN, dK: slider.dK,
        setLayerFront: slider.setLayerFront, setLayerBack: slider.setLayerBack, setSub: slider.setSub,
        setMatDN: slider.setMatDN, setMatDK: slider.setMatDK, revert: slider.revert,
    };
}
