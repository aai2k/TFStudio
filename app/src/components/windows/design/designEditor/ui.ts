import { MaterialPicker } from '../../../ui/MaterialPicker.js';
import { rowButtonStyle } from '../../analysis/chrome/controls.js';
import type * as ReactTypes from 'react';
declare const React: typeof ReactTypes;
type Palette = Parameters<typeof rowButtonStyle>[0] & { hover: string; panel: string };
type Button = { onClick: (event: ReactTypes.MouseEvent<HTMLButtonElement>) => void; title?: string; disabled?: boolean; children?: ReactTypes.ReactNode; c: Palette; style?: ReactTypes.CSSProperties; tour?: string };
type Picker = ReactTypes.ComponentProps<typeof MaterialPicker>;

const { createElement: h, useState } = React;

// ── Small UI helpers ──────────────────────────────────────────────────────────

// `tour`, when given, is the button's `data-tour` anchor for tutorial steps.
export function Btn({ onClick, title, disabled, children, c, style = {}, tour }: Button) {
    const [hov, setHov] = useState(false);
    return h('button', {
        onClick, title, disabled, 'data-tour': tour,
        onMouseEnter: () => setHov(true),
        onMouseLeave: () => setHov(false),
        style: {
            ...rowButtonStyle(c, { disabled }),
            justifyContent: 'center', flexShrink: 0,
            backgroundColor: hov && !disabled ? c.hover : 'transparent',
            ...style
        }
    }, children);
}

export function IconBtn({ onClick, title, disabled, children, c }: Button) {
    const [hov, setHov] = useState(false);
    return h('button', {
        onClick, title, disabled,
        onMouseEnter: () => setHov(true),
        onMouseLeave: () => setHov(false),
        style: {
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            width: 24, height: 24, border: 'none', borderRadius: 3, padding: 0,
            backgroundColor: hov && !disabled ? c.hover : 'transparent',
            color: disabled ? c.textDim : c.text, cursor: disabled ? 'default' : 'pointer',
            fontSize: 14, outline: 'none', opacity: disabled ? 0.4 : 1, flexShrink: 0
        }
    }, children);
}

export function Label({ text, c, width }: { text: ReactTypes.ReactNode; c: Palette; width?: ReactTypes.CSSProperties['width'] }) {
    return h('div', {
        style: { fontSize: 11, color: c.textDim, whiteSpace: 'nowrap', width: width || 'auto', flexShrink: 0 }
    }, text);
}

export function Sep({ c }: { c: Palette }) {
    return h('div', { style: { height: 1, background: c.border, margin: '6px 0' } });
}

// ── Medium selector row ───────────────────────────────────────────────────────

export function MediaRow({ label, materialId, onChange, c, t }: { label: string; materialId: Picker['value']; onChange: Picker['onChange']; c: Palette & Picker['c']; t: Picker['t'] }) {
    return h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '3px 0' } },
        h(Label, { text: label, c, width: 110 }),
        h(MaterialPicker, { value: materialId, onChange, c, t })
    );
}

// Compact medium picker: small label stacked above a compact MaterialPicker, so
// the three media (incident / substrate / exit) fit on ONE 3-column row instead
// of three stacked rows. Used in the (collapsible) Design-Editor settings.
// `tag`, when given, follows the label: the environment the field belongs to.
export function MediaCol({ label, tag, materialId, onChange, c, t }: { label: string; tag?: ReactTypes.ReactNode; materialId: Picker['value']; onChange: Picker['onChange']; c: Palette & Picker['c']; t: Picker['t'] }) {
    const name = h('div', {
        title: label,
        style: { fontSize: 10, color: c.textDim, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
    }, label);
    return h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 } },
        tag ? h('div', { style: { display: 'flex', alignItems: 'center', minWidth: 0 } }, name, tag) : name,
        h('div', { style: { minWidth: 0 } },
            h(MaterialPicker, { value: materialId, onChange, c, t, compact: true })
        )
    );
}
