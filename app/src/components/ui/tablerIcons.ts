/**
 * Outline icons from Tabler Icons 3.48.0 (https://tabler.io/icons), drawn as
 * inline SVG in the colour of the text around them. Only the icons the app
 * uses are copied here, under their Tabler names.
 *
 * MIT License
 *
 * Copyright (c) 2020-2026 Paweł Kuna
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

declare const React: typeof import('react');
const { createElement: h } = React;

// The path data of each icon, on Tabler's 24 by 24 grid.
const PATHS = {
    'pencil': [
        'M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4',
        'M13.5 6.5l4 4',
    ],
    'copy': [
        'M7 9.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667l0 -8.666',
        'M4.012 16.737a2.005 2.005 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1',
    ],
    'copy-plus': [
        'M7 9.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667l0 -8.666',
        'M4.012 16.737a2 2 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1',
        'M11 14h6',
        'M14 11v6',
    ],
    'clipboard': [
        'M9 5h-2a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-12a2 2 0 0 0 -2 -2h-2',
        'M9 5a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2',
    ],
    'row-insert-top': [
        'M4 18v-4a1 1 0 0 1 1 -1h14a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-14a1 1 0 0 1 -1 -1',
        'M12 9v-4',
        'M10 7l4 0',
    ],
    'row-insert-bottom': [
        'M20 6v4a1 1 0 0 1 -1 1h-14a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1h14a1 1 0 0 1 1 1',
        'M12 15l0 4',
        'M14 17l-4 0',
    ],
    'folder-open': [
        'M5 19l2.757 -7.351a1 1 0 0 1 .936 -.649h12.307a1 1 0 0 1 .986 1.164l-.996 5.211a2 2 0 0 1 -1.964 1.625h-14.026a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2h4l3 3h7a2 2 0 0 1 2 2v2',
    ],
    'folder-symlink': [
        'M3 21v-4a3 3 0 0 1 3 -3h5',
        'M8 17l3 -3l-3 -3',
        'M3 11v-5a2 2 0 0 1 2 -2h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-8',
    ],
    'external-link': [
        'M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6',
        'M11 13l9 -9',
        'M15 4h5v5',
    ],
    'trash': [
        'M4 7l16 0',
        'M10 11l0 6',
        'M14 11l0 6',
        'M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12',
        'M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3',
    ],
    'folder-plus': [
        'M12 19h-7a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2h4l3 3h7a2 2 0 0 1 2 2v3.5',
        'M16 19h6',
        'M19 16v6',
    ],
    'folder-down': [
        'M12 19h-7a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2h4l3 3h7a2 2 0 0 1 2 2v3.5',
        'M19 16v6',
        'M22 19l-3 3l-3 -3',
    ],
    'file-plus': [
        'M14 3v4a1 1 0 0 0 1 1h4',
        'M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2',
        'M12 11l0 6',
        'M9 14l6 0',
    ],
    'database': [
        'M4 6a8 3 0 1 0 16 0a8 3 0 1 0 -16 0',
        'M4 6v6a8 3 0 0 0 16 0v-6',
        'M4 12v6a8 3 0 0 0 16 0v-6',
    ],
    'file-import': [
        'M14 3v4a1 1 0 0 0 1 1h4',
        'M5 13v-8a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2h-5.5m-9.5 -2h7m-3 -3l3 3l-3 3',
    ],
    'plus': [
        'M12 5l0 14',
        'M5 12l14 0',
    ],
    'x': [
        'M18 6l-12 12',
        'M6 6l12 12',
    ],
    'refresh': [
        'M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4',
        'M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4',
    ],
    'arrow-up': [
        'M12 5l0 14', 'M18 11l-6 -6', 'M6 11l6 -6',
    ],
    'arrow-down': [
        'M12 5l0 14', 'M18 13l-6 6', 'M6 13l6 6',
    ],
    'arrow-bar-to-down': [
        'M4 20l16 0', 'M12 14l0 -10', 'M12 14l4 -4', 'M12 14l-4 -4',
    ],
    'chevron-left': [
        'M15 6l-6 6l6 6',
    ],
    'chevron-right': [
        'M9 6l6 6l-6 6',
    ],
    'player-play': [
        'M7 4v16l13 -8l-13 -8',
    ],
    'player-stop': [
        'M5 7a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2l0 -10',
    ],
};

/** The icon called `name`, `size` px square, or null for a name not copied here. */
export function tablerIcon(name: string, size = 16) {
    const paths = (PATHS as Record<string, string[]>)[name];
    if (!paths) return null;
    return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24',
        fill: 'none', stroke: 'currentColor', strokeWidth: 2,
        strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: 'false',
        style: { display: 'block', flexShrink: 0 },
    }, paths.map(d => h('path', { key: d, d })));
}
