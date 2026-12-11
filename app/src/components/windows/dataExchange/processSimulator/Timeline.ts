/** Transport and scrub bar under the plot. */

import { ActionButton, ChoiceGroup, FieldLabel } from '../../analysis/chrome/controls.js';
import { ControlRow } from '../../analysis/chrome/layout.js';
import { TimelineScrubber } from '../../../ui/TimelineScrubber.js';
import type * as ReactTypes from 'react';
import type en from '../../../../constants/locales/en.js';
import type { useSetupState } from './useSetupState.js';
declare const React: typeof ReactTypes;
type Colors = ReactTypes.ComponentProps<typeof ControlRow>['c'] & ReactTypes.ComponentProps<typeof ActionButton>['c'];
type Deposition = { N: number; cumTimes: number[]; totalTime: number; progress: number; playing: boolean; layerIdx: number;
    handlePlayPause: () => void; handleReset: () => void; onTimelineChange: (value: number) => void };
type Props = { c: Colors; sp: typeof en.processSim; setup: ReturnType<typeof useSetupState>; deposition: Deposition };

const { createElement: h } = React;
const NumericChoiceGroup = ChoiceGroup as unknown as ReactTypes.ComponentType<{
    label: string; ariaLabel: string; c: Colors; activeId: number;
    onSelect: (id: number) => void; items: Array<{ id: number; label: string }>;
}>;

const SPEEDS = [0.5, 1, 2, 5, 10];

function Readout({ c, dim, children }: { c: Colors; dim?: boolean; children?: ReactTypes.ReactNode }) {
    return h('div', {
        style: {
            fontSize: 11, color: dim ? c.textDim : c.text,
            fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
        },
    }, children);
}

export function Timeline({ c, sp, setup, deposition }: Props) {
    const hasActive = deposition.N > 0;
    return h(ControlRow, { c, footer: true },
        h(ActionButton, {
            c, label: deposition.playing ? sp.pause : sp.play,
            disabled: !hasActive, onClick: deposition.handlePlayPause, tour: 'play',
        }),
        h(ActionButton, {
            c, label: sp.reset, disabled: !hasActive, onClick: deposition.handleReset,
        }),
        h(NumericChoiceGroup, {
            label: sp.speed, ariaLabel: sp.speed, c,
            activeId: setup.playSpeed, onSelect: setup.setPlaySpeed,
            items: SPEEDS.map(speed => ({ id: speed, label: sp.speedX(speed) })),
        }),
        h(TimelineScrubber, { c, times: deposition.cumTimes, value: deposition.progress,
            step: Math.max(deposition.totalTime / 1000, 0.001), disabled: !hasActive, onChange: deposition.onTimelineChange }),
        h(Readout, { c }, sp.currentStep(deposition.layerIdx, deposition.N || 0)),
        h(FieldLabel, { c }, '·'),
        h(Readout, { c, dim: true }, sp.currentTime(deposition.progress, deposition.totalTime)),
    );
}
