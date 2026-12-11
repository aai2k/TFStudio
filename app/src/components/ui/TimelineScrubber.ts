import type { ChangeEvent, CSSProperties } from 'react';
import type { Palette } from '../../constants/colorPalettes.js';

declare const React: typeof import('react');
const { createElement: h } = React;

const THUMB_SIZE = 12;
const MAX_LABELS = 16;
const LABEL_STRIDES = [1, 2, 5, 10, 20, 50, 100, 200, 500];

type Props = {
    c: Pick<Palette, 'accent' | 'textDim' | 'border'>;
    times: readonly number[];
    value: number;
    step: number | 'any';
    disabled: boolean;
    label?: string;
    onChange: (value: number) => void;
};

function thumbCentre(fraction: number) {
    const offset = (0.5 - fraction) * THUMB_SIZE;
    return `calc(${fraction * 100}% ${offset < 0 ? '-' : '+'} ${Math.abs(offset)}px)`;
}

const TimelineTicks = React.memo(function TimelineTicks({ c, times }: Pick<Props, 'c' | 'times'>) {
    const layerCount = times.length - 1;
    const stride = LABEL_STRIDES.find(interval => layerCount / interval <= MAX_LABELS) ?? 1000;
    const total = times.at(-1) ?? 0;
    return h('div', { className: 'tfs-scrub-ticks', 'aria-hidden': true,
        style: { position: 'relative', height: 14, marginTop: -2, fontSize: 9, color: c.textDim, userSelect: 'none' } },
        times.map((time, index) => {
            const fraction = total > 0 ? time / total : 0;
            const labelled = index > 0 && index % stride === 0;
            return h('div', {
                key: index,
                style: { position: 'absolute', left: thumbCentre(fraction), transform: 'translateX(-50%)',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1 },
            }, h('div', { style: { width: 1, height: 4, background: c.border } }),
            labelled && h('span', null, index));
        }));
});

export function TimelineScrubber({ c, times, value, step, disabled, label, onChange }: Props) {
    const total = times.at(-1) ?? 0;
    return h('div', { style: { flex: 1, minWidth: 200, display: 'flex', flexDirection: 'column', justifyContent: 'center' } },
        h('input', { type: 'range', className: 'tfs-scrub', min: 0, max: total || 0.001, step,
            value: Math.min(value, total), disabled, 'aria-label': label,
            onChange: (event: ChangeEvent<HTMLInputElement>) => onChange(Number(event.target.value)),
            style: { width: '100%', margin: 0, color: c.accent, '--tfs-thumb': `${THUMB_SIZE}px` } as CSSProperties }),
        !disabled && h(TimelineTicks, { c, times }));
}
