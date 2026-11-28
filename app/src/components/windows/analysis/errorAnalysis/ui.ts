import { yieldBand } from '../../../../utils/physics/errorAnalysis/mcResult.js';

declare const React: typeof import('react');
type Colors = { success: string; warning: string; error: string; textDim: string; panel: string; border: string };

const { createElement: h } = React;

/** Theme colour for a specification yield, by the band it falls in. */
export function yieldColor(c: Colors, value: number | null | undefined) {
    const band = yieldBand(value);
    if (band === 'pass') return c.success;
    if (band === 'warn') return c.warning;
    return band === 'fail' ? c.error : c.textDim;
}

/** A yield interval [low, high] (fractions) as a percent range. */
export function formatYieldInterval(interval: [number, number], digits: number) {
    const [low, high] = interval;
    return `${(low * 100).toFixed(digits)}–${(high * 100).toFixed(digits)}%`;
}

export function chip(txt: import('react').ReactNode, color: string, tip: string | null, key: string | number) {
    return h('span', {
        key, title: tip as string | undefined,
        style: {
            fontSize: 10, fontWeight: 600, color,
            padding: '1px 6px', borderRadius: 9,
            background: `${color}1a`, border: `1px solid ${color}55`,
            whiteSpace: 'nowrap',
        }
    }, txt);
}

export function tableStyles(c: Colors): { th: import('react').CSSProperties; td: import('react').CSSProperties } {
    return {
        th: {
            padding: '3px 8px', fontWeight: 600, fontSize: 11, color: c.textDim,
            textAlign: 'right', position: 'sticky', top: 0, background: c.panel,
            borderBottom: `1px solid ${c.border}`, whiteSpace: 'nowrap',
        },
        td: {
            padding: '2px 8px', fontSize: 11, textAlign: 'right',
            fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
        },
    };
}
