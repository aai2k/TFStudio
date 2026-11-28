import type { PulseAnalysisResult } from '../../../../backend/types/PulseAnalysisResult.js';
import type { electronApi } from '../../../../backend/electronApi.js';
import type { Table } from '../../dataExchange/curveEditor/curveTable.js';
declare const React: typeof import('react');
type Design = ReturnType<typeof useDesign>['design'];
type Session = ReturnType<typeof pulseSession.read>;
type Patch = (value: Partial<Session>) => void;
type Operand = { enabled?: boolean; type?: string; target?: unknown };
type Payload = { design: object; request: object } | null;
type Host = Window & { electronAPI?: Pick<typeof electronApi, 'spectrumPickFile'> };
type PickResult = Awaited<ReturnType<typeof electronApi.spectrumPickFile>> & { canceled?: boolean; error?: string; text?: string; fileName?: string };

import { pulseProblem } from '../../../../utils/physics/pulsePropagation.js';
import { useDesign } from '../../../../state/DesignContext.js';
import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { useWindowSession } from '../../windowSession.js';
import { rowsShown, useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import { meritTargetSide } from '../gdGddEvaluation/gdTargets.js';
import { emptyTable, tableFromPulseSpectrum } from '../../dataExchange/curveEditor/curveTable.js';
import { pulseSpectrumFromTable } from '../../dataExchange/curveEditor/curveApply.js';
import { tableFromText } from '../../dataExchange/curveEditor/tableText.js';
import { pulseFromSettings, spectrumCentreField } from './pulseModel.js';
import { pulseSession } from './sessionState.js';

const { useCallback, useEffect, useMemo, useState } = React;

const GDD_TARGET_TYPES = { R: new Set(['GDD', 'GDDFLAT']), T: new Set(['GDDT', 'GDDTFLAT']) };

function hasLayers(design: Design, side: string) {
    if (side === 'whole') return true;
    const layers = side === 'back' ? design?.backLayers : design?.frontLayers;
    return (layers || []).some(layer => layer.material && (layer.thickness as number) > 0);
}

/**
 * The mean GDD the merit function asks of this response, fs² per bounce, or
 * null when it asks for none. Every enabled GDD target for R, or for T, counts,
 * whatever polarization and angle it is scored at: the value is what the
 * coating was designed to give. The targets belong to the one side the merit
 * function scores, so another side, or the whole part, has none.
 */
export function designGddTarget(operands: Operand[] | null | undefined, { target, side, surfaceMode }: { target: string; side: string; surfaceMode?: string }) {
    if (side !== meritTargetSide(surfaceMode)) return null;
    const values = (operands || [])
        .filter(operand => operand?.enabled && (GDD_TARGET_TYPES as Record<string, Set<string>>)[target]?.has(operand.type!))
        .map(operand => Number(operand.target))
        .filter(Number.isFinite);
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

/** The input GDD that "From target" sets: the design's GDD per bounce, times the bounces, sign reversed. */
export function gddFromTarget(gddTarget: number, passes: number) {
    return -gddTarget * Math.max(1, Math.round(passes));
}

/**
 * The design's pulse spectrum in the curve editor. Load file… reads a file
 * into the editor, where its columns, units and rows are checked before
 * Apply; Edit… opens what the design holds, or an empty table to type or paste
 * into. Apply keeps the spectrum on the design, so it is saved with the
 * project and undone as any other edit, and moves the centre wavelength to the
 * spectrum's centroid in frequency, where a typed TOD adds the least GDD.
 */
function useSpectrumEditor(patch: Patch) {
    const { design, updateDesign, checkpoint } = useDesign();
    const [editorTable, setEditorTable] = useState<Table | null>(null);
    const [fileError, setFileError] = useState<{ parse: true } | { parse?: false; reason: string } | null>(null);
    const canPick = typeof window !== 'undefined' && !!(window as Host).electronAPI?.spectrumPickFile;
    const loadSpectrum = useCallback(async () => {
        setFileError(null);
        const result = await (window as Host).electronAPI!.spectrumPickFile() as PickResult;
        if (!result?.success) {
            if (!result?.canceled) setFileError({ reason: result?.error || '' });
            return;
        }
        const read = tableFromText(result.text || '', emptyTable('pulse'), result.fileName || '');
        if (read.error) {
            setFileError({ parse: true });
            return;
        }
        setEditorTable(read.table as unknown as Table);
    }, []);
    const editSpectrum = useCallback(() => {
        setFileError(null);
        setEditorTable(tableFromPulseSpectrum(design?.pulseSpectrum as Parameters<typeof tableFromPulseSpectrum>[0]));
    }, [design]);
    const applySpectrum = useCallback((table: Table) => {
        const spectrum = pulseSpectrumFromTable(table);
        checkpoint();
        updateDesign({ pulseSpectrum: spectrum });
        const centre = spectrumCentreField(spectrum as Parameters<typeof spectrumCentreField>[0]);
        patch({ source: 'file', ...(centre > 0 ? { centerWavelength: centre } : {}) });
        setEditorTable(null);
    }, [checkpoint, updateDesign, patch]);
    return {
        canPick, loadSpectrum, editSpectrum, applySpectrum, fileError, editorTable,
        closeEditor: () => setEditorTable(null),
    };
}

/**
 * The pulse evaluated in the worker, kept in the window's session with the
 * design, the environment and the request it answers. A tab switch, a dock or
 * a redock mounts the window afresh; a result kept for the same design,
 * environment and request is shown again rather than computed again, and a
 * run stopped for them stays stopped. A new request runs even after Stop.
 * `design` is the design the window shows and `env` the id of the
 * environment computed; the payload holds the design that environment sees.
 */
function useKeptEvaluation(payload: Payload, session: Session, patch: Patch, { design, env }: { design: Design; env: string | null }) {
    const requestKey = useMemo(() => (payload ? JSON.stringify(payload.request) : null), [payload]);
    const answers = (entry: Session['result'] | Session['stoppedFor']) => Boolean(payload) && entry?.design === design && entry.env === env && entry.requestKey === requestKey;
    const kept = answers(session.result) ? session.result : null;
    const stopped = answers(session.stoppedFor);
    const evaluation = useAnalysisEvaluation<PulseAnalysisResult, Payload>(Boolean(payload) && !stopped && !kept, 'pulseAnalysis', payload);
    const finished = evaluation.payload === payload ? evaluation.data : null;
    useEffect(() => {
        if (finished) patch({ result: { design, env, requestKey, data: finished } });
    }, [finished, design, env, requestKey, patch]);
    const stoppedElsewhere = Boolean(session.stoppedFor) && !stopped;
    useEffect(() => {
        if (stoppedElsewhere) patch({ stoppedFor: null });
    }, [stoppedElsewhere, patch]);
    return {
        evaluation: kept ? { data: kept.data, error: null, busy: false } : evaluation,
        stopped,
        stop: () => patch({ stoppedFor: { design, env, requestKey } }),
    };
}

export function usePulseAnalysis(design: Design) {
    // Following the sampled design keeps an optimizer run from starting one
    // evaluation per progress message.
    const { design: liveDesign } = useLiveDesign();
    const [session, setField, patch] = useWindowSession(pulseSession, design);
    const {
        source, shape, centerWavelength, duration, bandwidth, order, gdd, tod,
        side, target, pol, theta, passes,
    } = session;
    const spectrum = liveDesign?.pulseSpectrum ?? null;

    const pulse = useMemo(() => pulseFromSettings({
        source, shape, centerWavelength, duration, bandwidth, order, gdd, tod, spectrum,
    }), [source, shape, centerWavelength, duration, bandwidth, order, gdd, tod, spectrum]);
    const spectrumCentre = useMemo(() => spectrumCentreField(spectrum), [spectrum]);
    const problem = pulseProblem(pulse);
    // The environment the pulse meets, Current or one the droplist names: the
    // coating as that environment deposits it, between its media, on the side
    // the window chooses. The worker gets the design that environment sees.
    const environment = useEnvironmentChoice(liveDesign);
    const { id: env, design: shown } = environment.views[0]!;
    const hasStack = hasLayers(shown, side);
    const payload = useMemo(() => (hasStack && !problem ? {
        design: shown,
        request: { pulse, side, target, polarization: pol, thetaDeg: theta, passes: Math.max(1, Math.round(passes)) },
    } : null), [hasStack, problem, shown, pulse, side, target, pol, theta, passes]);

    const run = useKeptEvaluation(payload, session, patch, { design: liveDesign, env });
    // From target reads the GDD rows scored in the environment shown.
    const gddTarget = designGddTarget(rowsShown(liveDesign, false, environment.views), {
        target, side, surfaceMode: liveDesign?.surfaceMode,
    });
    const file = useSpectrumEditor(patch);

    return {
        session, setField, patch, pulse, problem, hasStack, payload, environment, shownDesign: shown,
        ...run,
        gddTarget,
        fillGddFromTarget: () => {
            if (gddTarget !== null) setField('gdd', gddFromTarget(gddTarget, passes));
        },
        spectrum, spectrumCentre,
        ...file,
    };
}
