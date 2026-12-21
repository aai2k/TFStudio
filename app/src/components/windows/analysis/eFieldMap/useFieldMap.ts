import { useEffect, useMemo, useState } from 'react';
import { registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { OPTIMIZATION_PREVIEW_MS, useLiveDesign } from '../../../../state/useLiveDesign.js';
import { rangeMaterials } from '../../../../utils/materials/materialRange.js';
import { createWindowSession, useWindowSession } from '../../windowSession.js';
import { offeredSides, resolveAvailableSide } from '../availableSide.js';
import { useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { incidentAmplitudeVpm, plotValue } from '../eFieldEvaluation/yScale.js';
import type { SurfaceResult } from '../plotEngine/surfaceRunner.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import { useVisibleRequest } from '../useVisibleRequest.js';

type Session = {
    lambdaStart: number; lambdaEnd: number; lambdaStep: number; theta: number;
    pol: string; side: string; component: string; quantity: string;
    render: string; colorscale: string; showTable: boolean;
};

export const fieldMapSession = createWindowSession<Session>({
    ...sessionDefaults('eFieldMap') as Omit<Session, 'side'>, side: 'front',
}, {
    id: 'eFieldMap', savable: registryKeys('eFieldMap') as (keyof Session)[],
});

type FieldGrid = {
    x: number[]; y: number[]; bounds: number[]; indices: number[];
    rows: (number | null)[][];
};
type GridError = { errorKey: string; errorArgs?: unknown[] };

export function fieldSurface(data: FieldGrid | GridError, quantity: string): SurfaceResult {
    if ('errorKey' in data) return { ok: false, x: [], y: [], z: [], ...data };
    const { x, y, bounds, indices, rows } = data;
    const interfaces = new Set(bounds.slice(1, -1));
    return {
        ok: true, x, y,
        interfaces: x.flatMap((depth, i) => interfaces.has(depth) ? [i] : []),
        z: rows.map((row, i) => {
            const convert = plotValue(quantity, incidentAmplitudeVpm(indices[i]));
            return row.map(value => value == null ? NaN : convert(value));
        }),
    };
}

// A layer slider can change the design faster than a large map finishes.
// Keep one job in flight and submit only the latest settled edit after it.
function useFieldGrid<Request extends object>(payload: Request) {
    const latest = useVisibleRequest(payload);
    const [submitted, submit] = useState(latest);
    const answer = useAnalysisEvaluation<FieldGrid | GridError, Request | null>(
        submitted != null, 'fieldMap', submitted);
    const running = submitted != null && answer.payload !== submitted;
    useEffect(() => {
        if (running || !latest || latest === submitted) return;
        const timer = setTimeout(() => submit(latest), OPTIMIZATION_PREVIEW_MS / 2);
        return () => clearTimeout(timer);
    }, [running, latest, submitted]);
    return answer;
}

export function useFieldMap() {
    const { design } = useLiveDesign();
    const [values, set, patch] = useWindowSession(fieldMapSession, design);
    const environment = useEnvironmentChoice(design);
    const shown = environment.views[0]!.design;
    const sideOffered = offeredSides(shown);
    const side = resolveAvailableSide(values.side, sideOffered.front, sideOffered.back);
    const { lambdaStart, lambdaEnd, lambdaStep, theta, pol, component, quantity } = values;
    const materials = useMemo(() => rangeMaterials(shown, side), [shown, side]);
    const payload = useMemo(() => ({
        design: shown, options: { lambdaStart, lambdaEnd, lambdaStep, theta, pol, side, component },
    }), [shown, lambdaStart, lambdaEnd, lambdaStep, theta, pol, side, component]);
    const answer = useFieldGrid(payload);
    // A previous map may belong to another design, face or polarization.
    const pending = answer.payload !== payload;
    const { data, error } = answer;
    const result = useMemo(() => {
        if (pending) return null;
        if (error) return fieldSurface({ errorKey: 'errCannotCompute' }, quantity);
        return data && fieldSurface(data, quantity);
    }, [data, error, pending, quantity]);
    return {
        ...values, design, environment, side, sideOffered, result, materials, pending, set, patch,
        display: { quantity, component },
        setPol: (value: string) => set('pol', value),
        setSide: (value: string) => set('side', value),
        setTheta: (value: number | null) => { if (value != null) set('theta', value); },
        setQuantity: (value: string) => set('quantity', value),
        setComponent: (value: string) => set('component', value),
    };
}
