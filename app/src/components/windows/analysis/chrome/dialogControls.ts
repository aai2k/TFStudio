import type { CSSProperties, ReactNode } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';

declare const React: typeof import('react');
const { createElement: h } = React;

export function dialogField(c: Palette, width: CSSProperties['width'] = '100%', size = 13): CSSProperties {
    return { width, padding: '5px 7px', fontSize: size, background: c.bg, color: c.text,
        border: `1px solid ${c.border}`, borderRadius: 4 };
}

export function dialogLabel(c: Palette): CSSProperties {
    return { display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, color: c.textDim };
}

export function DialogButton({ c, label, onClick, primary = false, disabled, title, compact }: {
    c: Palette; label: ReactNode; onClick?: () => void; primary?: boolean; disabled?: boolean;
    title?: string; compact?: boolean;
}) {
    return h('button', { type: 'button', onClick, disabled, title,
        style: { padding: compact ? '4px 9px' : '8px 18px', fontSize: compact ? 12 : 13,
            fontWeight: primary ? 600 : 400, background: disabled ? c.border : (primary ? c.accent : c.bg),
            color: primary ? '#fff' : c.text, border: `1px solid ${primary ? 'transparent' : c.border}`,
            borderRadius: 4, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1 } }, label);
}

export function DialogSegment<T extends string>({ c, label, value, items, onChange }: {
    c: Palette; label: string; value: T; items: readonly (readonly [T, string])[]; onChange: (value: T) => void;
}) {
    return h('div', { role: 'group', 'aria-label': label, style: { display: 'inline-flex',
        border: `1px solid ${c.border}`, borderRadius: 4, overflow: 'hidden', flexShrink: 0 } },
        items.map(([id, text], index) => h('button', { type: 'button', key: id, 'aria-pressed': id === value,
            onClick: () => onChange(id), style: { padding: '5px 11px', fontSize: 12, border: 'none',
                borderLeft: index ? `1px solid ${c.border}` : 'none', cursor: 'pointer',
                background: id === value ? c.accent : c.bg, color: id === value ? '#fff' : c.text } }, text)));
}
