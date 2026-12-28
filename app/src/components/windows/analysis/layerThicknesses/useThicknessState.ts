import { buildMatColorMap, computeThicknessRows } from './thicknessModel.ts';
import { offeredSides, resolveAvailableSide } from '../availableSide.js';
import { useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { useVisibleMemo } from '../useVisibleRequest.js';
import { thicknessSession } from './sessionState.ts';
import { useWindowSession } from '../../windowSession.ts';
import type { Design } from './thicknessModel.ts';
import type * as ReactTypes from 'react';
declare const React: typeof ReactTypes;

const { useEffect, useMemo } = React;

export function useThicknessState(design: Design) {
    const [session, setField] = useWindowSession(thicknessSession, design);
    const { lambda, units, side, showTable } = session;
    const setSide = (value: string) => setField('side', value);

    const hasFront = (design?.frontLayers?.length ?? 0) > 0;
    const hasBack = (design?.backLayers?.length ?? 0) > 0;
    const availableSide = resolveAvailableSide(side, hasFront, hasBack);

    // Follows edits to the design, not just a change of design: emptying a side
    // while it is showing has to move the view to one that still has layers.
    useEffect(() => {
        if (availableSide !== side) setSide(availableSide);
    }, [availableSide, side]);

    // The environment the layers are listed in, Current or one the droplist
    // names: each layer as that environment deposits it. Every environment has
    // the layer list's layers, so the sides offered are the design's.
    const environment = useEnvironmentChoice(design as NonNullable<Design>);
    const shown = environment.views[0]!.design;
    const calculated = useVisibleMemo(
        () => computeThicknessRows(shown, side, lambda),
        [shown, side, lambda],
    );
    const rows = calculated ?? [];
    const matColorMap = useMemo(
        () => (rows.length ? buildMatColorMap(shown, rows) : {}),
        [shown, rows],
    );

    return {
        lambda, units, side, showTable, rows, matColorMap, sideOffered: offeredSides(design),
        environment, shownDesign: shown, deferred: calculated === null,
        setLambda: (value: number) => setField('lambda', value),
        setUnits: (value: string) => setField('units', value),
        setShowTable: (value: ReactTypes.SetStateAction<boolean>) => setField('showTable', value),
        setSide,
    };
}
