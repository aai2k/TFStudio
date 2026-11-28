import { OPTIMIZATION_PREVIEW_MS, useLiveDesign } from '../../../../state/useLiveDesign.js';
import { runSurfaceSweep } from '../plotEngine/surfaceRunner.js';
import { useWindowSession } from '../../windowSession.js';
import { useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { wavelengthAngleMapSession } from './sessionState.js';
import { buildMapSpec } from './mapSpec.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
declare const React: typeof import('react');
type SurfaceSpec = ReturnType<typeof buildMapSpec>;
type SurfaceResult = { ok: boolean; x: number[]; y: number[]; z: number[][]; zKey?: string; nPoints?: number; error?: string; errorKey?: string };

const { useEffect, useMemo, useRef, useState } = React;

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
    const [result, setResult] = useState<SurfaceResult | null>(null);
    const [computing, setComputing] = useState(false);
    const requestRef = useRef(0);

    useEffect(() => {
        const requestId = ++requestRef.current;
        const timer = setTimeout(() => {
            setComputing(true);
            runSurfaceSweep({
                surfaceSpec: spec,
                design,
                setSurfaceResult: setResult,
                setComputing,
                isCurrent: () => requestRef.current === requestId,
            });
        }, SETTLE_MS);
        return () => clearTimeout(timer);
    }, [spec, design]);

    // The window can be docked away mid-sweep: what is still computing is not shown.
    useEffect(() => () => { requestRef.current += 1; }, []);

    return { result, computing, progress: null };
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
