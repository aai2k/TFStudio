import { createElement as h, useId, type CSSProperties, type ReactElement } from 'react';

// Separate inks for light and dark surfaces. The SVG carries its palette into
// detached tool windows, whose document does not inherit the main window's CSS.
const lightInks = {
    '--icon-ink': '#404b58', '--icon-blue': '#185bc9', '--icon-red': '#d32138', '--icon-teal': '#007b75',
    '--icon-violet': '#7833b3', '--icon-coral': '#be3c27', '--icon-amber': '#b66600',
    '--icon-green': '#087b48', '--icon-knockout': '#ffffff',
};
const darkInks: typeof lightInks = {
    '--icon-ink': '#d5dce3', '--icon-blue': '#438aff', '--icon-red': '#ff4858', '--icon-teal': '#2dceb2',
    '--icon-violet': '#bc80fa', '--icon-coral': '#ff785f', '--icon-amber': '#ffb42c',
    '--icon-green': '#40d18b', '--icon-knockout': '#30353a',
};
const adaptiveInks = Object.fromEntries(Object.entries(lightInks).map(([key, light]) =>
    [key, `light-dark(${light}, ${darkInks[key as keyof typeof darkInks]})`]));
// In the one-ink styles the parent supplies the foreground, including the
// family tint in Colorful. Tonal steps keep adjoining fills distinguishable.
const paper = 'var(--tf-panel, Canvas)';
const midtone = `color-mix(in srgb, currentColor 67%, ${paper})`;
const monoInks = {
    '--icon-ink': 'currentColor', '--icon-blue': 'currentColor', '--icon-red': midtone,
    '--icon-teal': 'currentColor', '--icon-violet': 'currentColor', '--icon-coral': midtone,
    '--icon-amber': 'currentColor', '--icon-green': midtone, '--icon-knockout': paper,
    '--mono-paper': paper, '--mono-middle': midtone, '--mono-solid': 'currentColor',
};
const ink = 'var(--icon-ink)', blue = 'var(--icon-blue)', teal = 'var(--icon-teal)';
const violet = 'var(--icon-violet)', coral = 'var(--icon-coral)', amber = 'var(--icon-amber)', green = 'var(--icon-green)';
const knockout = 'var(--icon-knockout)';

const line = (d: string, stroke: string, strokeWidth = 1.65) => h('path', { d, stroke, strokeWidth });
const fill = (d: string, color: string, opacity = 1) => h('path', { d, fill: color, opacity });
const dot = (cx: number, cy: number, r: number, color: string) => h('circle', { cx, cy, r, fill: color });
const ring = (cx: number, cy: number, r: number, stroke: string, strokeWidth = 1.5) =>
    h('circle', { cx, cy, r, stroke, strokeWidth });

const axes = line('M2.5 2.5v15h15', ink, 1.2);
const folderBack = fill('M2 5a1.5 1.5 0 0 1 1.5-1.5h4L10 6h6v5H2z', amber);
const folderFront = fill('M2 8h16l-2 8H4a1.1 1.1 0 0 1-1.1-.9z', 'var(--mono-middle, #e7a641)');
const folderEdge = line('M2 8h16l-2 8H4a1.1 1.1 0 0 1-1.1-.9z', amber, 1.15);
const disk = [
    fill('M3 2.5h11.3L17.5 6v10.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1Z', blue),
    fill('M5 2.5h7v4.7H5z', 'var(--mono-paper, #d2ecff)'), fill('M9.8 2.5h1.6v3.4H9.8z', 'var(--mono-solid, #41607c)'),
    fill('M5 10h9.5v7.5H5z', 'var(--mono-paper, #f0f3f6)'),
];
const sheet = [
    fill('M4 2h7.7L16 6.4V18H4z', ink, .08),
    line('M4 2h7.7L16 6.4V18H4z', ink, 1.4),
    line('M11.5 2.2v4.4h4.2', ink, 1.35),
];
const monitor = [
    fill('M2 3h16v12H2z', blue, .12), line('M3.3 3h13.4Q18 3 18 4.3v9.4q0 1.3-1.3 1.3H3.3Q2 15 2 13.7V4.3Q2 3 3.3 3z', ink, 1.4),
    line('M10 15.5v2m-3 0h6', ink, 1.4),
];
const target = [ring(14, 13, 3.2, coral), dot(14, 13, 1, amber)];
const needle = (x: number) => [
    ring(x, 3.7, 1.55, amber, 1.8),
    fill(`M${x - 1.55} 5h3.1L${x} 16z`, ink),
];
const sample = (x: number, y: number) => dot(x, y, 1.55, coral);
const locus = 'M6.5 16.3C4.8 14.2 3.5 10.1 3.8 7.1 4.1 4 5.4 1.9 7 1.9 9 1.9 9.5 5.8 12.6 8.6c1.8 1.7 3.8 2.9 5.9 4z';

function Chromaticity() {
    const id = useId();
    return h('g', null,
        h('defs', null,
            h('linearGradient', { id: id + 'xy' },
                h('stop', { stopColor: 'var(--mono-solid, #5952dc)' }), h('stop', { offset: '.3', stopColor: 'var(--mono-middle, #3885d4)' }),
                h('stop', { offset: '.6', stopColor: 'var(--mono-middle, #f3bd55)' }), h('stop', { offset: '1', stopColor: 'var(--mono-solid, #ef5943)' })),
            h('linearGradient', { id: id + 'green', x1: '0%', y1: '25%', x2: '0%', y2: '90%' },
                h('stop', { stopColor: 'var(--mono-middle, #4cc583)' }), h('stop', { offset: '1', stopColor: 'var(--mono-middle, #4cc583)', stopOpacity: 0 }))),
        line('M1.5 2.2v16.3h17', ink, 1.15), fill(locus, `url(#${id}xy)`), fill(locus, `url(#${id}green)`), line(locus, ink, .9),
        dot(9.8, 10.9, 1.65, 'var(--mono-paper, #fff)'), dot(9.8, 10.9, .92, 'var(--mono-solid, #24394f)'));
}

function CoatedLens() {
    const id = useId();
    return h('g', null,
        h('defs', null,
            h('radialGradient', { id, cx: '29%', cy: '22%', r: '84%' },
                h('stop', { stopColor: 'var(--mono-paper, #e8ffff)' }), h('stop', { offset: '.27', stopColor: 'var(--mono-middle, #82ded5)' }),
                h('stop', { offset: '.58', stopColor: 'var(--mono-middle, #318aaf)' }), h('stop', { offset: '.83', stopColor: 'var(--mono-solid, #4f52a5)' }),
                h('stop', { offset: '1', stopColor: 'var(--mono-middle, #9e77c0)' }))),
        dot(10, 10, 8, `url(#${id})`), ring(10, 10, 8, ink, 1.2),
        line('M5.1 8.2a5.7 5.7 0 0 1 4-4.1', 'var(--mono-paper, #fff)', 1.55),
        line('M10.8 15.8a6.6 6.6 0 0 0 4.6-3.1', 'var(--mono-middle, #b6b9f4)', 1.05));
}

const artwork: Record<string, ReactElement[]> = {
    'new-design': [...sheet, line('M6.4 8.8h5.3', ink, 1.3), line('M9.6 10.8v4.7m-2.35-2.35h4.7', teal, 1.75)],
    'open-project': [folderBack, folderFront, folderEdge],
    'import-designs': [folderBack, folderFront, folderEdge, line('M15.3 1.8v6.8m-2.7-2.7 2.7 2.7L18 5.9', teal, 2)],
    'save': [...disk, line('M7 12.6h5.3m-5.3 2.6h3.2', 'var(--mono-solid, #497393)', 1.2)],
    'save-as': [...disk, line('M9.7 11.3v4.9m-2.45-2.45h4.9', 'var(--mono-solid, #087967)', 1.9)],
    'undo': [line('M7.3 4 3.2 8.1l4.1 4.1M3.3 8.1H12a4.5 4.5 0 0 1 0 9H9', 'currentColor', 1.8)],
    'redo': [line('m12.7 4 4.1 4.1-4.1 4.1m4-4.1H8a4.5 4.5 0 0 0 0 9h3', 'currentColor', 1.8)],
    'history': [ring(10, 10, 7.5, 'currentColor', 1.55), line('M10 5.7v4.5l3 2', 'currentColor', 1.8)],
    'preferences': [
        line('M8.2 2h3.6l.45 2.25 1.3.8 2.15-.65 1.8 3.1-1.55 1.55v1.9l1.55 1.55-1.8 3.1-2.15-.65-1.3.8L11.8 18H8.2l-.45-2.25-1.3-.8-2.15.65-1.8-3.1 1.55-1.55v-1.9L2.5 7.5l1.8-3.1 2.15.65 1.3-.8z', 'currentColor', 1.55),
        ring(10, 10, 3.2, 'currentColor', 1.8),
    ],
    'design-editor': [
        line('M2.5 3h15v14h-15z', ink, 1.5), fill('M3 3.2h14v3.6H3z', green),
        line('M7 7.2v9.3', ink, 1.1), line('M9.4 10h5.2', ink, 1.45), line('M9.4 13.7h5.2', ink, 1.45),
    ],
    'material-editor': [
        fill('M3 2.5h10v14H3z', ink, .08), line('M3 2.5h10v6.8M3 2.5v14h5.5', ink, 1.55),
        line('M5.6 6.1H10m-4.4 3H9', ink, 1.2), fill('M10.5 11.5 15 9l4 2.3L14.5 14z', violet, .76),
        fill('M10.5 12.7l3.6 2v3.7l-3.6-1.9z', violet), fill('M15 14.7l4-2.3v3.9l-4 2.2z', ink),
    ],
    'coating-library': [
        line('M3 3.2h14v13.6H3z', ink, 1.45), fill('M11.8 2h3v4.7l-1.5-.9-1.5.9z', ink),
        line('M5.6 7.8h8.8', teal, 1.85), line('M5.6 10.9h8.8', ink, 1.85), line('M5.6 14h8.8', teal, 1.85),
    ],
    'specification': [
        line('M4 3.5h12v14H4z', ink, 1.5), fill('M7 2h6v3.2H7z', ink),
        line('m6.8 9 1.4 1.4 2.7-3', green, 1.7), line('m7.1 13 2.8 2.8m0-2.8-2.8 2.8', coral, 1.55),
        line('M12 9.2h1.6m-1.6 5h1.6', ink, 1.1),
    ],
    'stack-formula': [
        line('M4.6 3.4Q.3 10 4.6 16.6m13-13.2q4.3 6.6 0 13.2', ink, 1.5),
        line('M7 5.5v9M11 5.5v9M7 10h4', blue, 1.8), line('M13.5 5.5v9h2.7', teal, 1.8),
        line('M22 8V3.8m0 .8q3.2-2.3 3.2.9V8', ink, 1.6),
    ],
    'edge-filter': [axes, line('M9.7 3.5v2.2m0 7.4v2', ink, 1.4), line('M4.5 5.2h3.7c2.4 0 2.6 9.2 5 9.2h4', teal, 1.9)],
    'environments': [
        fill('M2.5 3.5h15v4h-15z', ink, .15), line('M2.5 3.5h15v13h-15z', ink, 1.4),
        line('M7.5 4v12.1m5-12.1v12.1', ink, 1.1), fill('M8.4 4.5h3.2v11H8.4z', amber),
    ],
    'environment-previous': [line('m9 4.4-5.6 5.6L9 15.6M3.5 10h13', 'currentColor', 1.8)],
    'environment-next': [line('m11 4.4 5.6 5.6-5.6 5.6m5.5-5.6h-13', 'currentColor', 1.8)],

    'optical-eval': [axes, line('M4.6 4.9c6.1 0 6 9.2 12.8 9.2', 'var(--icon-red)', 2.1), line('M4.6 14.1c6.1 0 6-9.2 12.8-9.2', blue, 2.1)],
    'color-eval': [h(Chromaticity)],
    'coating-appearance': [h(CoatedLens)],
    'wavelength-angle-map': [
        axes, fill('M4.7 3.1h3.6v3.6H4.7zM9.1 7.5h3.6v3.6H9.1zM13.5 11.9h3.6v3.6h-3.6z', blue),
        fill('M9.1 3.1h3.6v3.6H9.1zM13.5 7.5h3.6v3.6h-3.6z', teal),
        fill('M13.5 3.1h3.6v3.6h-3.6z', amber), fill('M4.7 7.5h3.6v3.6H4.7zM9.1 11.9h3.6v3.6H9.1z', violet),
        fill('M4.7 11.9h3.6v3.6H4.7z', violet, .5),
    ],
    'integral-values': [
        fill('M3.4 16.6v-5.1C7.2.6 11.4.4 17.6 11v5.6z', amber, .62), axes,
        line('M3.5 11.5C7.2 1 11.4.4 17.6 11', amber, 1.9),
    ],
    'admittance': [
        line('M2 10h16M10 2v16', ink, 1.1), line('M10 10c.5-2.4 3.7-1.5 3.3.8-.5 3.7-5.5 4.4-7.5 1.5C3.6 9 5.3 5.4 7.5 4.2', violet, 1.75),
        dot(7.5, 4.2, 1.65, violet),
    ],
    'antireflection-limit': [
        axes, line('M4.6 3.2C6 8.6 9.3 10.1 17.4 11.6', amber, 1.7),
        line('M4.6 8C6.4 13.8 10.7 14.6 17.4 14.6', blue, 1.7),
    ],
    'tilted-admittances': [
        axes, line('M4.6 10c4.4 0 7.7-1.6 12.5-6.7', blue, 1.8),
        line('M4.6 10c4.4 0 7.7 1.6 12.5 4.9', teal, 1.8),
    ],
    'efield': [
        fill('M8.2 2.5h4v15h-4z', teal, .22), line('M8.2 2.5v15m4-15v15', teal, 1.1),
        line('M2 11Q3.8.8 5.8 10T9.7 10t4 0q1.8 8 4.3-1', coral, 1.85),
    ],
    'efield-map': [
        fill('M2 13l5-6 10 2 1 4-5 5z', blue, .18),
        line('M6 8Q8-2 10 7t4 0q1-5 3 2', teal, 1.5),
        line('M4 11Q6 1 8 10t4 0q1-5 3 2', amber, 1.5),
        line('M2 14Q4 4 6 13t4 0q1-5 3 2', coral, 1.7),
    ],
    'ri-profiler': [
        fill('M2.2 4h3.6v12H2.2zm7.9 0h3.6v12h-3.6z', violet, .70), fill('M6.2 4h3.6v12H6.2zm7.9 0h3.6v12h-3.6z', green, .48),
        line('M2.3 7h3.8v5h3.9V7h4v5h3.7', ink, 1.5),
    ],
    'layer-thicknesses': [
        fill('M2.4 9h3v7.8h-3z', 'var(--mono-middle, #00a5c8)'),
        fill('M6.4 3.4h3v13.4h-3z', 'var(--mono-solid, #e8a600)'),
        fill('M10.3 12h3v4.8h-3z', 'var(--mono-middle, #2fa84f)'),
        fill('M14.3 6.4h3v10.4h-3z', 'var(--mono-solid, #d6289b)'),
        line('M2 17.2h16', ink, 1.2),
    ],
    'plot-engine': [axes, line('m4.2 13.2 4.2-4.9 3.2 2.3 4.5-6', teal, 1.8), dot(8.4,8.3,1.55,teal), dot(11.6,10.6,1.55,teal), dot(16.1,4.6,1.55,teal)],
    'gd-gdd': [axes, line('M4.2 13.8c3-1 4.6-9.7 8.6-9.7h4.1', violet, 1.8), line('M4.2 13.7c3.4 0 3.7-4.3 6.5-4.3 2.1 0 2.3 4.3 6.5 4.3', teal, 1.6)],
    'pulse-analysis': [
        fill('M2 16c3.8 0 5.2-12.5 8-12.5S14.2 16 18 16z', violet, .14),
        line('M2 16c3.8 0 5.2-12.5 8-12.5S14.2 16 18 16', violet, 1.4),
        line('m4.8 15 2.1-3.4 1.4 3.4 1.7-7.4 1.7 7.4 1.4-3.4 2.1 3.4', teal, 1.5),
    ],
    'material-dispersion': [axes, line('M4.3 4.4c1.5 6.3 4.7 8.3 13 9.3', blue, 1.95)],
    'ellipsometry': [line('M2 10h16m-8-7v14', ink, 1.05), line('M4.1 13c-1.8-3.2 9.7-11 11.8-6s-9.7 11-11.8 6z', violet, 1.8), dot(14.2,6.1,1.4,violet)],
    'error-analysis': [
        fill('M2 7q4-5.5 8-1t8-.6v7.8q-4 5.1-8 .6t-8 1z', blue, .21),
        line('M2 7q4-5.5 8-1t8-.6M2 14.8q4-5.5 8-1t8-.6', blue, 1.05), line('M2 10.9q4-5.5 8-1t8-.6', violet, 1.9),
    ],
    'sensitivity': [line('M2.5 4h9m-9 10.8h9', blue, 2.5), line('M2.5 9.4h9', coral, 3), line('M16.1 4.2v10.6m-2.1-8.5 2.1-2.1 2.1 2.1M14 12.7l2.1 2.1 2.1-2.1', ink, 1.45)],
    'inhomogeneities': [
        fill('M3 3h14v3.4H3z', violet), line('M3.5 8.6h13', violet, 1.5), line('M3.5 11.3h13', blue, 1.4),
        line('M3 14h14v3H3z', teal, 1.5),
    ],
    'systematic-dev': [
        line('M2 16.8h16', ink, 1.05), line('M2.4 8c2.7-4.4 5.2-5.4 8.2-1.5s4.8 3.3 7.1-.5', amber, 1.45),
        line('M2.4 12.6c2.7-4.4 5.2-5.4 8.2-1.5s4.8 3.3 7.1-.5', blue, 1.95),
    ],
    'roughness': [
        fill('M2 9.8l2.1-2.2 2.2 2.5 2.3-2.8 2.4 2.2 2.4-2.8 2.1 2.5 2.5-1.6v8.1H2z', blue, .22),
        line('m2 9.8 2.1-2.2 2.2 2.5 2.3-2.8 2.4 2.2 2.4-2.8 2.1 2.5L18 7.6', teal, 1.8), line('M2 15.8h16', blue, 1.6),
    ],
    'stress': [
        line('M2.3 5.6h5.8L6.2 3.8m1.9 1.8L6.2 7.4M17.7 5.6h-5.8l1.9-1.8m-1.9 1.8 1.9 1.8', coral, 1.45),
        fill('M2 13q8-5 16 0v3.7q-8-5-16 0z', blue, .3), line('M2 13q8-5 16 0', teal, 1.9), line('M2 16.7q8-5 16 0', blue, 1.25),
    ],

    'merit-function': [
        fill('M2.5 3h15v4h-15z', violet), line('M2.5 3h15v14h-15z', ink, 1.4),
        line('M2.7 11.6h14.6m-9.6-4.1v9.2', ink, 1.05), line('M10 9.4h4.8', ink, 1.6), line('M10 14.2h3', ink, 1.6),
    ],
    'refinement': [
        fill('M8.2 2 10.1 8.1 15.8 10.4 10.1 12.6 8.2 18.6 6.2 12.6 .8 10.4 6.2 8.1Z', amber),
        fill('M8.2 5.2 8.2 10.4 3.7 10.4 6.9 9.1Z', 'var(--mono-paper, #ffcc52)'),
        fill('M15.9 1.1 16.9 4.1 19.7 5.1 16.9 6.2 15.9 9.1 14.9 6.2 12.1 5.1 14.9 4.1Z', amber),
    ],
    'variator': [line('M2.6 4.7h14.8M2.6 10h14.8M2.6 15.3h14.8', ink, 1.35), dot(6,4.7,2.1,teal), dot(13,10,2.1,teal), dot(8.7,15.3,2.1,teal)],
    'needle': [...needle(10), line('M3 17.9h14', violet, 1.95)],
    'needle-manual': [...needle(6), ...target, line('M14 8v1.4m0 7.3v1.2m-5.1-5h1.3m7.4 0h1.1', ink, 1.05)],
    'gradual': [
        fill('M2 13h3.1v4.3H2z', amber, .82), fill('M6.3 9.8h3.1v7.5H6.3z', amber),
        fill('M10.6 6.4h3.1v10.9h-3.1z', coral, .85), fill('M14.9 2.8H18v14.5h-3.1z', coral),
    ],
    'structural': [
        line('M2.7 5h7.7m-7.7 9.6h7.7', blue, 2.6), line('M2.7 9.8h7.7', teal, 2.6),
        line('M15.7 8.6V3.5l-2.1 2.1m2.1-2.1 2.1 2.1', green, 1.6),
        line('M15.7 11v5.1l-2.1-2.1m2.1 2.1 2.1-2.1', coral, 1.6),
    ],
    'filter-design': [
        fill('M3.3 14.7h3.2l2.2-10.5h3l2.2 10.5h3.6v2H3.3z', teal, .25), axes,
        line('M4.6 14.5h2.1L9 4.2h2.8L14 14.5h3.3', teal, 1.85),
    ],
    'design-cleaner': [
        line('m12.9 2.2-3 6.7', ink, 2.1), fill('m6.3 7 7.4 3.2-1.8 4-7.4-3.2z', ink),
        fill('m4.5 11 7.4 3.2-.8 4.1-9-3.9z', 'var(--mono-middle, #dfa03d)'), line('m5.8 12.2-1.3 2.9m3.7-1.9-1.3 2.9', amber, 1.05),
        dot(15.7,15.2,1.2,ink), dot(17.6,17.4,.85,ink),
    ],
    'script-console': [
        fill('M2 3h16v14H2z', ink), fill('M2 3h16v3.3H2z', green),
        line('m5.2 8.9 2.8 2.6-2.8 2.6m4.9-.3h4', knockout, 1.55),
    ],
    'interactive': [
        line('m2 18 2.9-2.9m10.2-10.2L18 2', ink, 1.7),
        fill('m5.4 9.7 4.9 4.9-1.4 1.4c-3.2 3.2-8.2-1.3-4.9-4.9z', teal),
        fill('m9.7 5.4 4.9 4.9 1.4-1.4c3.2-3.2-1.3-8.2-4.9-4.9z', coral),
        line('M7.3 10.5 9 8.8m.6 4 1.7-1.7', ink, 1.5),
    ],

    'bbm-simulator': [
        ...monitor, line('M5.2 12V9.2', violet, 1.65), line('M8.3 12V6.2', blue, 1.65),
        line('M11.5 12V8', teal, 1.65), line('M14.7 12V5.8', coral, 1.65),
    ],
    'mono-simulator': [...monitor, line('M3.9 10.5q2.2-6.2 4.5-.9c2.6 5.6 4.1 1.8 5.4-.7.7-1.4 1.5-1.9 2.4-1.9', green, 1.85)],
    'monitor-worksheet': [
        line('M2 3.2h16v13.6H2z', ink, 1.45), fill('M2 3.2h16v3.1H2z', ink, .55), line('M6 6.4v10.2', ink, 1.05),
        line('M7.8 14.4q2-9.5 4-2.8c1.9 6.3 2.7-2 4.6-2.1', teal, 1.4), line('M9.8 8v7.2', coral, 1.25),
    ],
    'turning-point-monitoring-sensitivity': [
        line('M2 16.8h16', ink, 1.3), line('M4 14.8v-3m4 3V7.5m4 7.3V10m4 4.8v-2', teal, 2),
        line('M2.5 9.3Q7 -1 11 5.5t6.5 2', ink, 1.4),
    ],
    'process-sim': [
        line('M3 3h14v14H3z', ink, 1.5), line('M5.6 14.6h8.8', violet, 2.5), line('M5.6 12.1h8.8', teal, 1.8),
        line('M7 6.5v2m3-3.7v4.7m3-3v2', ink, 1.4),
    ],
    'spectrum-exchange': [
        axes, line('M4.3 14.3C7 5.1 9.5 6.6 11.4 10.2c1.9 3.9 4.2-2.1 5.9-5.1', blue, 1.65),
        sample(6.7,8.5), sample(11.4,10.2), sample(16,7.6),
    ],
    'measured-ellipsometry': [
        line('M2.3 10h15.4m-7.7-7v14', ink, 1.05), line('M4.1 13c-1.8-3.2 9.7-11 11.8-6s-9.7 11-11.8 6z', violet, 1.55),
        sample(4.5,13.4), sample(9.4,7.1), sample(15.7,9.6),
    ],
    'batch-measurements': [
        line('M2.4 3.3h15.2v13.4H2.4z', ink, 1.4), fill('M2.5 3.3h15v3.1h-15z', ink),
        dot(6,9.5,1.3,teal), dot(10,9.5,1.3,teal), dot(14,9.5,1.3,teal),
        dot(6,13.4,1.3,teal), dot(10,13.4,1.3,teal), dot(14,13.4,1.3,teal),
    ],
    'nk-characterization': [
        fill('M2.4 11.4h15.2v4.7H2.4z', blue, .33), line('M2.4 16.1h15.2', blue, 1.15), line('M2.6 10.4h14.8', teal, 2.25),
        line('m4.7 3.2 5.3 6.7', blue, 1.65), line('m10.3 9.5 5.1-6.2m-3 .4 3-.4-.1 3', coral, 1.55),
    ],
    'zemax-coatings': [...sheet, line('M6.7 9h6.6v5.8H6.7z', teal, 1.25), line('M6.9 11.9h6.2m-3.4-2.6v5.2', teal, 1.1)],
    'codev-coatings': [...sheet, line('m6.8 9.1 2.7 2.7-2.7 2.7m4.1-.1h2.5', violet, 1.55)],
    'report-gen': [...sheet, line('M6.5 8.6h4.4', ink, 1.3), line('m6.3 14.6 2.6-3 2.1 1.1 2.8-3.1', teal, 1.65)],

    'welcome': [line('M4.8 2.1v15.4', ink, 1.75), fill('M5.8 3.2h11.8l-3.2 3.1 3.2 3.1H5.8z', coral), line('M3.1 17.7h4.2', ink, 1.7)],
    'tutorials': [
        fill('M5.1 9.2v4.5q5.1 4.5 10 0V9.2z', ink), fill('M1.2 7.8 10 3.5l8.8 4.3L10 12z', violet),
        line('m10.1 7.7 7.3 1.5v4.1', amber, 1.35), dot(17.4,14.4,1.2,amber),
    ],
    'help-docs': [
        fill('M2 4.4q4.4-1.3 8 1.2v11q-3.6-2.5-8-1.2z', green), fill('M10 5.6q3.7-2.5 8-1.2v11q-4.4-1.3-8 1.2z', teal),
        line('M4.5 7.7q1.6-.1 3.1.7m-3.1 2.5q1.6-.1 3.1.7', knockout, 1.15),
    ],
    'about': [dot(10,10,8,blue), dot(10,6.1,1.05,knockout), line('M8.9 9.3H10v4.6m-1.5.2h3', knockout, 1.6)],
    'check-updates': [line('M16.8 10.3a7 7 0 1 1-2.2-5.4l1.5 1.3m.1-3.8v3.9h-3.8', blue, 1.7), line('M9.9 6.7v6.2m-2.6-2.6 2.6 2.6 2.6-2.6', green, 1.65)],
};

export function toolIcon(id: string, ribbonStyle = 'minimalist', light: boolean | 'auto' = true, size = 20) {
    const parts = artwork[id];
    if (!parts) return null;
    const width = id === 'stack-formula' ? 28 : 20;
    const multicolor = ribbonStyle === 'multicolor';
    const palette = multicolor ? (light === 'auto' ? adaptiveInks : light ? lightInks : darkInks) : monoInks;
    return h('svg', {
        className: multicolor ? 'tf-multicolor-icon' : undefined,
        'aria-hidden': true, width: width * size / 20, height: size, viewBox: `0 0 ${width} 20`,
        fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round',
        style: { display: 'block', flexShrink: 0, ...palette } as CSSProperties,
    }, ...parts);
}
