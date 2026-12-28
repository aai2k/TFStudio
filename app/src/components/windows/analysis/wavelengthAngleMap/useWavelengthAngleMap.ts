import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { runSurfaceSweep, type SurfaceResult } from '../plotEngine/surfaceRunner.js';
import { useDelayedRequest, useVisibleRequest } from '../useVisibleRequest.js';
import { useWindowSession } from '../../windowSession.js';
import { useReportWindowProgress, windowProgressOf } from '../../windowProgress.js';
import { useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { wavelengthAngleMapSession } from './sessionState.js';
import { buildMapSpec } from './mapSpec.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
declare const React: typeof import('react');
type SurfaceSpec = ReturnType<typeof buildMapSpec>;

const { useEffect, useMemo, useState } = React;

// Wait out typing and slider drags. Optimizer samples are already rate limited.
const SETTLE_MS = 150;

type MapRequest = { spec: SurfaceSpec; design: SavedDesign; environmentId: string };
type Frame = { input: MapRequest; previewKey?: object };

// A slower map can finish across optimizer samples, but a manual edit,
// another environment or changed axes must supersede it immediately.
function compatible(frame: Frame, next: Frame) {
    if (frame.input === next.input) return true;
    if (!frame.previewKey || frame.previewKey !== next.previewKey) return false;
    return frame.input.spec === next.input.spec && frame.input.environmentId === next.input.environmentId;
}

function useMapSweep(input: MapRequest, previewKey?: object) {
    const [computing, setComputing] = useState(false);
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    useReportWindowProgress(windowProgressOf(computing, progress));
    const request = useVisibleRequest(useMemo(() => ({ input, previewKey }), [input, previewKey]));
    const [submitted, submit] = useState<Frame | null>(null);
    const [answer, setAnswer] = useState<{ frame: Frame; result: SurfaceResult } | null>(null);

    // Keep at most one calculation and one waiting sample. The next request
    // always comes from the latest visible inputs, never a backlog of frames.
    const active = request && submitted && compatible(submitted, request) ? submitted : null;
    const waiting = active && answer?.frame !== active;
    const next = waiting || active?.input === request?.input ? null : request;
    // Only compatible samples can skip the delay. A range spinner can
    // change the grid repeatedly during a run.
    useDelayedRequest(next, active ? 0 : SETTLE_MS, submit);

    useEffect(() => {
        if (!active) {
            setComputing(false);
            return;
        }
        const controller = new AbortController();
        setProgress(null);
        setComputing(true);
        void runSurfaceSweep({
            surfaceSpec: active.input.spec,
            design: active.input.design,
            setSurfaceResult: result => setAnswer({ frame: active, result }),
            setComputing,
            setProgress,
            signal: controller.signal,
        });
        return () => controller.abort();
    }, [active]);

    const pending = answer?.frame.input !== input;
    const shown = request && answer && compatible(answer.frame, request) ? answer : null;
    return {
        result: shown?.result ?? null, plotDesign: shown?.frame.input.design ?? input.design,
        pending, computing, progress,
    };
}
export function useWavelengthAngleMap() {
    // The design as the other analysis windows see it: sampled while a run is
    // driving it, and held where it was if the live-update setting is off.
    const { design, previewKey } = useLiveDesign();
    const [values, setField, patch] = useWindowSession(wavelengthAngleMapSession, design);
    // The environment mapped, Current or one the droplist names: the design it
    // sees, on what it is scored on and under its own cone.
    const environment = useEnvironmentChoice(design);
    const { design: shown, mode: evalMode, id: environmentId } = environment.views[0]!;
    const {
        lambdaStart, lambdaEnd, lambdaStep, angleStart, angleEnd, angleStep,
        channel, pol, render, colorscale,
    } = values;

    // Memoised on the values themselves rather than on the session object, so a
    // remount or a design switch that reads the same settings back does not
    // start the sweep over.
    const computeSpec = useMemo(
        () => buildMapSpec(values, evalMode),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [lambdaStart, lambdaEnd, lambdaStep, angleStart, angleEnd, angleStep,
            channel, pol, evalMode],
    );
    const spec = useMemo(
        () => ({ ...computeSpec, render, colorscale }),
        [computeSpec, render, colorscale],
    );
    const input = useMemo(() => ({ spec: computeSpec, design: shown, environmentId }), [computeSpec, shown, environmentId]);
    const sweep = useMapSweep(input, previewKey);

    return { design, evalMode, environment, shownDesign: shown, spec, ...values, ...sweep, set: setField, patch };
}
