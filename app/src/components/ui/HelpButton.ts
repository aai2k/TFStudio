import type { MouseEvent } from 'react';
declare const React: typeof import('react');
const { createElement: h, useState } = React;

// Opens the manual page for this tool in the default browser.
export function HelpButton({ c, anchor, locale, size, title }: { c: { accent: string; border: string; textDim: string }; anchor?: string; locale?: string; size?: number; title?: string }) {
    const [hov, setHov] = useState(false);
    const d = size || 18;

    const onClick = (e: MouseEvent<HTMLButtonElement>) => {
        e && e.stopPropagation && e.stopPropagation();
        const host = window as Window & { electronAPI?: { openHelp?: (options: { anchor: string; locale: string }) => void } };
        if (host.electronAPI && host.electronAPI.openHelp) {
            host.electronAPI.openHelp({ anchor: anchor || 'index', locale: locale || 'en' });
        }
    };

    return h('button', {
        onClick,
        onMouseEnter: () => setHov(true),
        onMouseLeave: () => setHov(false),
        title: title || 'Help for this feature',
        style: {
            width: d, height: d, padding: 0,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            border: `1px solid ${hov ? c.accent : c.border}`,
            borderRadius: '50%',
            backgroundColor: hov ? c.accent + '22' : 'transparent',
            color: hov ? c.accent : c.textDim,
            fontSize: Math.round(d * 0.62),
            fontFamily: 'system-ui, -apple-system, sans-serif',
            fontWeight: 600,
            lineHeight: 1,
            cursor: 'pointer',
            outline: 'none',
            transition: 'background-color 0.1s, color 0.1s, border-color 0.1s',
            flexShrink: 0,
            userSelect: 'none'
        }
    }, '?');
}
