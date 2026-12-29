declare const React: typeof import('react');
const { createElement: h } = React;

export function targetsIcon(color: string) {
    return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true,
        stroke: color, strokeWidth: 1.4 },
        h('circle', { cx: 8, cy: 8, r: 7 }),
        h('circle', { cx: 8, cy: 8, r: 4 }),
        h('circle', { cx: 8, cy: 8, r: 1.5, fill: color, stroke: 'none' }));
}

/** The pencil on the Edit button that puts a plot's targets into editing. */
export function pencilIcon() {
    return h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none' },
        h('path', {
            d: 'M11 2l3 3-8 8H3v-3l8-8z', stroke: 'currentColor',
            strokeWidth: 1.3, strokeLinejoin: 'round',
        }));
}
