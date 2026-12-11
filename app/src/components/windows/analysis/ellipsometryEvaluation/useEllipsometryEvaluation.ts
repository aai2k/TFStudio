import { ellipsometrySession } from './sessionState.js';
import { offeredSides } from '../availableSide.js';
import { useWindowSession } from '../../windowSession.js';
import { environmentViewKey, useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { rangeMaterials } from '../../../../utils/materials/materialRange.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import type { EllipsometryView } from '../../../../backend/types/EllipsometryView.js';
import type { Design } from './model.js';
import type { SetStateAction } from 'react';

declare const React: typeof import('react');
type Sweep = { x: EllipsometryView['x']; psi: EllipsometryView['psiDeg']; delta: EllipsometryView['deltaDeg'] };
type Views = ReturnType<typeof useEnvironmentChoice>['views'];
type SweepOptions = { mode: string; side: string; lambdaStart: number; lambdaEnd: number; lambdaStep: number;
    thetaDeg: number; lambdaNm: number; angleStart: number; angleEnd: number; angleStep: number; deltaConvention: string };

const { useMemo } = React;

// The sweep in each environment shown, `{ env, data }` with `env` its
// `{ number, label }`, each from the design that environment computes, by the
// backend. Sampling edits keep the previous sweep on the same axis.
function useSweeps(views: Views, options: SweepOptions, every: boolean) {
    const viewKey = environmentViewKey(every, views);
    const payload = useMemo(
        () => ({ designs: views.map(view => view.design), options, viewKey }),
        [views, options, viewKey]);
    const result = useAnalysisEvaluation<Sweep[], typeof payload>(true, 'ellipsometrySweeps', payload);
    const previous = result.payload;
    const compatible = previous?.viewKey === viewKey && previous.options.mode === options.mode
        && previous.options.side === options.side && previous.options.deltaConvention === options.deltaConvention;
    const data = compatible && result.data?.length === views.length ? result.data : null;
    const sweeps = useMemo(() => (data
        ? views.map((view, k) => ({ env: { number: view.number, label: view.label }, data: data[k]! }))
        : null), [views, data]);
    return { sweeps, current: previous === payload, busy: !compatible || result.busy, error: result.error };
}

export function useEllipsometryEvaluation(design: NonNullable<Design>) {
    const [session, setField] = useWindowSession(ellipsometrySession, design);
    const {
        mode, side, lambdaStart, lambdaEnd, lambdaStep, thetaDeg,
        lambdaNm, angleStart, angleEnd, angleStep, deltaConvention, showPsi, showDelta, showTable,
    } = session;
    // The environments the Environment droplist names; environment 1's design
    // is the design itself.
    const environment = useEnvironmentChoice(design, { overlay: true });
    const { views, every } = environment;

    const options = useMemo(() => ({
        mode, side, lambdaStart, lambdaEnd, lambdaStep, thetaDeg,
        lambdaNm, angleStart, angleEnd, angleStep, deltaConvention,
    }), [mode, side, lambdaStart, lambdaEnd, lambdaStep, thetaDeg,
        lambdaNm, angleStart, angleEnd, angleStep, deltaConvention]);
    const { sweeps, current, busy, error } = useSweeps(views, options, every);
    // The materials the range notice reads: those of the side computed, in
    // every environment shown.
    const materials = useMemo(() => views.flatMap(view => rangeMaterials(view.design, side)), [views, side]);

    return {
        environment, materials, current, busy, error,
        mode, setMode: (value: string) => setField('mode', value),
        side, setSide: (value: string) => setField('side', value), sideOffered: offeredSides(design),
        lambdaStart, setLambdaStart: (value: number | null) => setField('lambdaStart', value as number),
        lambdaEnd, setLambdaEnd: (value: number | null) => setField('lambdaEnd', value as number),
        lambdaStep, setLambdaStep: (value: number | null) => setField('lambdaStep', value as number),
        thetaDeg, setThetaDeg: (value: number | null) => setField('thetaDeg', value as number),
        lambdaNm, setLambdaNm: (value: number | null) => setField('lambdaNm', value as number),
        angleStart, setAngleStart: (value: number | null) => setField('angleStart', value as number),
        angleEnd, setAngleEnd: (value: number | null) => setField('angleEnd', value as number),
        angleStep, setAngleStep: (value: number | null) => setField('angleStep', value as number),
        deltaConvention, setDeltaConvention: (value: string) => setField('deltaConvention', value),
        showPsi, setShowPsi: (value: SetStateAction<boolean>) => setField('showPsi', value),
        showDelta, setShowDelta: (value: SetStateAction<boolean>) => setField('showDelta', value),
        showTable, setShowTable: (value: SetStateAction<boolean>) => setField('showTable', value),
        // The first environment's sweep, and under All every environment's.
        data: sweeps ? sweeps[0]!.data : null,
        sets: every ? sweeps : null,
    };
}
