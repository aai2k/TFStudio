/**
 * T, R or A over wavelength and angle of incidence at once.
 *
 * Angle behaviour is the question a coating gets asked after its normal-
 * incidence spectrum, and reading it one angle at a time hides where a passband
 * edge actually walks off. The map answers it in one picture, and it recomputes
 * as the design changes rather than waiting to be run.
 */

import { useMaterialRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { RetainedView } from '../../../ui/RetainedView.js';
import { MapResults } from '../plotEngine/MapResults.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { AnalysisWindow, PlotArea } from '../chrome/layout.js';
import { SurfaceChart } from '../plotEngine/charts.js';
import { MapControls } from './MapControls.js';
import { useWavelengthAngleMap } from './useWavelengthAngleMap.js';
import type { ComponentProps } from 'react';
import type en from '../../../../constants/locales/en.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
declare const React: typeof import('react');
type Translation = typeof en;
type Colors = ComponentProps<typeof MapControls>['c'] & Palette;
const { createElement: h, useCallback } = React;

export function WavelengthAngleMap({ c, t }: { c: Colors; t: Translation }) {
    const state = useWavelengthAngleMap();
    const { design } = state;
    const wam = t.wavelengthAngleMap;
    // Outside a material's measured range the index is extrapolated or held
    // flat, and a map covers a whole band at once, so the warning carries the
    // range that clears it.
    const setRange = state.patch;
    const fixRange = useCallback(
        ([from, to]: [number, number]) => setRange({ lambdaStart: from, lambdaEnd: to }),
        [setRange]);
    const rangeNotice = useMaterialRangeNotice(
        state.shownDesign, state.lambdaStart, state.lambdaEnd, t, fixRange);

    return h(AnalysisWindow, { c },
        h(MapControls, { c, t, wam, state, notices: [rangeNotice].filter(Boolean) }),
        h(PlotArea, null,
            // Start the waiting message's delay after the sweep's debounce.
            h(RetainedView, { pending: state.pending && !state.result }, (state.computing || state.result) && h(SurfaceChart, {
                key: state.render,
                result: state.result, spec: state.spec, design: state.plotDesign, c, t,
                prompt: wam.computingFirst,
            })),
        ),
        h(BadgeRow, { c, t, design, environment: state.environment, cone: true }),
        h(MapResults, {
            c, t, design, result: state.result, pending: state.pending, fileSuffix: 'angle_map',
            titles: { x: wam.colLambda, y: wam.colAngle },
            open: state.showTable, setOpen: value => state.set('showTable', value),
        }),
    );
}
