import type { ScriptLanguage } from '../../../../backend/scriptConsole.js';

declare const React: typeof import('react');
const { createElement: h } = React;

// Rotate the same outline half a turn to draw the second Python snake.
const pythonHalf = 'M4.6 4V2.8C4.6 1.4 5.6.7 8 .7s3.4.7 3.4 2.1v2.7c0 1.4-.8 2.1-2.1 2.1H6.7c-1.8 0-2.9 1.1-2.9 2.8v.8h-.7C1.4 11.2.7 10 .7 8s.7-3.2 2.4-3.2H8V4Z';

export function ScriptFileIcon({ language, light }: { language: ScriptLanguage; light: boolean }) {
    const icon = { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': true, style: { flexShrink: 0 } };
    // Keep the yellow edge visible on white and pale selection backgrounds.
    const edge = light ? { stroke: '#936a0b', strokeWidth: 0.65 } : {};
    if (language === 'javascript') {
        return h('svg', icon,
            h('title', null, 'JavaScript'),
            h('rect', { x: 1, y: 1, width: 14, height: 14, rx: 1.5, fill: '#f5d733', ...edge }),
            h('path', {
                fill: 'none', stroke: '#242424', strokeWidth: 1.45,
                d: 'M7 6.7v4.6c0 2.4-2.8 2.5-3.6.7M13 8.3c-.7-1.9-3.7-1.5-3.7.2 0 1.9 3.8 1.2 3.8 3.2 0 1.9-3.1 2.2-4.1.2',
            }),
        );
    }
    return h('svg', icon,
        h('title', null, 'Python'),
        h('path', { d: pythonHalf, fill: light ? '#286caa' : '#4189c4' }),
        h('path', { d: pythonHalf, fill: '#ffcb39', transform: 'rotate(180 8 8)', ...edge }),
        h('circle', { cx: 6.35, cy: 2.45, r: 0.63, fill: 'white' }),
        h('circle', { cx: 9.65, cy: 13.55, r: 0.63, fill: '#493b1c' }),
    );
}
