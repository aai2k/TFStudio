import { OPTIMIZATION_PREVIEW_MS, useLiveDesign } from '../../../../state/useLiveDesign.js';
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

// A design edit arrives as a stream of writes while a field is typed into or a
// slider dragged. Waiting for the design to settle keeps the sweep off every
// intermediate stack.
//
// Shorter than the interval a run is sampled at, so a run still gets a sweep
// per sampled frame: a wait longer than the sampling period would be reset by
// the next frame before it ever fired, and the map would sit frozen at the
// grid it held when the run started.
const SETTLE_MS = Math.round(OPTIMIZATION_PREVIEW_MS * 0.6);

/**
 * Keep the map in step with the design, without a Compute button.
 *
 * The grid is a wavelength row per angle, each row one batched spectrum in the
 * backend. A new sweep supersedes the one in flight: its answer is dropped.
 */
export function useMapSweep(spec: SurfaceSpec, design: SavedDesign) {
    const [computing, setComputing] = useState(false);
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    useReportWindowProgress(windowProgressOf(computing, progress));
    const requested = useMemo(() => ({ spec, design }), [spec, design]);
    const request = useVisibleRequest(requested);
    const [submitted, submit] = useState<typeof request>(null);
    useDelayedRequest(request === submitted ? null : request, SETTLE_MS, submit);
    const [answer, setAnswer] = useState<{ request: typeof requested; result: SurfaceResult } | null>(null);

    useEffect(() => {
        if (!request || request !== submitted) {
            setComputing(false);
            return;
        }
        const controller = new AbortController();
        setProgress(null);
        setComputing(true);
        void runSurfaceSweep({
            surfaceSpec: request.spec,
            design: request.design,
            setSurfaceResult: result => setAnswer({ request, result }),
            setComputing,
            setProgress,
            signal: controller.signal,
        });
        return () => controller.abort();
    }, [request, submitted]);

    // The old grid stops belonging to the controls before the debounce timer fires.
    const pending = request != null && answer?.request !== request;
    return { result: pending ? null : answer?.result ?? null, pending, computing, progress };
}
export function useWavelengthAngleMap() {
    // The design as the other analysis windows see it: sampled while a run is
    // driving it, and held where it was if the live-update setting is off.
    const { design } = useLiveDesign();
    const [values, setField, patch] = useWindowSession(wavelengthAngleMapSession, design);
    // The environment mapped, Current or one the droplist names: the design it
    // sees, on what it is scored on and under its own cone.
    const environment = useEnvironmentChoice(design);
    const { design: shown, mode: evalMode } = environment.views[0]!;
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
    const sweep = useMapSweep(computeSpec, shown);

    return { design, evalMode, environment, shownDesign: shown, spec, ...values, ...sweep, set: setField, patch };
}
