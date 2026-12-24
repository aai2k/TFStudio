/**
 * The frame of a dialog a window opens over itself: a title bar with a close
 * button, the body, and a bar of buttons along the foot.
 *
 * It does not close on a press beside it. A dialog holds values typed in by
 * hand, and a stray click should not throw them away; the close button and the
 * dialog's own Cancel are the ways out.
 *
 * Two of these can be open at once, such as the curve editor over the dialog
 * that opened it. They share one layer, so the one drawn later is on top.
 */

import { tablerIcon } from '../../../ui/tablerIcons.js';
import { ActionButton } from './controls.ts';

import type * as ReactTypes from 'react';
declare const React: typeof ReactTypes;
type Colors = ReactTypes.ComponentProps<typeof ActionButton>['c'] & { panel: string };
const { createElement: h } = React;

const FONT = 'system-ui, -apple-system, sans-serif';

function backdropStyle(): ReactTypes.CSSProperties {
    return {
        position: 'fixed', inset: 0, zIndex: 1200, display: 'flex',
        alignItems: 'center', justifyContent: 'center', padding: 18,
        background: 'rgba(0,0,0,0.6)',
    };
}

function panelStyle(c: Colors, width: ReactTypes.CSSProperties['width'], height: ReactTypes.CSSProperties['height']): ReactTypes.CSSProperties {
    return {
        width, height, display: 'flex', flexDirection: 'column',
        borderRadius: 8, border: `1px solid ${c.border}`, background: c.panel, color: c.text,
        boxShadow: '0 12px 42px rgba(0,0,0,.38)', overflow: 'hidden',
        fontFamily: FONT, fontSize: 12,
    };
}

function barStyle(c: Colors, edge: 'borderTop' | 'borderBottom'): ReactTypes.CSSProperties {
    return {
        display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px',
        [edge]: `1px solid ${c.border}`, flexShrink: 0,
    };
}

/**
 *   title       the dialog's title, also its accessible name
 *   onClose     the close button in the title bar; a dialog with a Cancel
 *               passes the same handler
 *   closeTitle  the close button's tooltip
 *   width, height  CSS sizes of the panel; height may be left to the content
 *   footer      what the foot bar holds, laid out from the right
 */
type DialogProps = {
    c: Colors; title: string; onClose: () => void; closeTitle?: string;
    width?: ReactTypes.CSSProperties['width']; height?: ReactTypes.CSSProperties['height'];
    footer?: ReactTypes.ReactNode; children?: ReactTypes.ReactNode;
    onKeyDown?: ReactTypes.KeyboardEventHandler<HTMLDivElement>;
    headerDetail?: ReactTypes.ReactNode; headerActions?: ReactTypes.ReactNode;
    layout?: 'tool' | 'wizard';
};

export function DialogFrame({ c, title, onClose, closeTitle, width, height, footer, children, onKeyDown,
    headerDetail, headerActions, layout }: DialogProps) {
    if (layout) return toolFrame({ c, title, onClose, closeTitle, width, height, footer, children, onKeyDown,
        headerDetail, headerActions, quietTitle: layout === 'wizard' });
    return h('div', {
        role: 'dialog', 'aria-modal': true, 'aria-label': title, onKeyDown, style: backdropStyle(),
    }, h('div', { style: panelStyle(c, width, height) },
        h('div', { style: barStyle(c, 'borderBottom') },
            h('h2', { style: { margin: 0, fontSize: 15, flex: 1, minWidth: 0 } }, title),
            h(ActionButton, { c, title: closeTitle, onClick: onClose }, tablerIcon('x', 16)),
        ),
        children,
        footer && h('div', { style: { ...barStyle(c, 'borderTop'), justifyContent: 'flex-end' } }, footer),
    ));
}

type ToolFrame = Omit<DialogProps, 'layout'> & { quietTitle: boolean };

// Standalone tools and guided wizards share the full-size modal treatment.
function toolFrame({ c, title, onClose, closeTitle, width, height, footer, children, onKeyDown,
    headerDetail, headerActions, quietTitle }: ToolFrame) {
    const appearance: ReactTypes.CSSProperties = {
        ...panelStyle(c, width, height), padding: 20, maxWidth: '96vw', maxHeight: '94vh',
        boxShadow: '0 10px 40px rgba(0,0,0,0.4)',
    };
    return h('div', { role: 'dialog', 'aria-label': title, 'aria-modal': true, onKeyDown,
        style: { ...backdropStyle(), background: 'rgba(0,0,0,0.7)', padding: 0, zIndex: 1000 } },
        h('section', { style: appearance },
            h('header', { style: { ...barStyle(c, 'borderBottom'), padding: '0 0 12px', marginBottom: 12 } },
                quietTitle
                    ? h('span', { style: { color: c.textDim, fontSize: 13 } }, title, headerDetail)
                    : h('h2', { style: { margin: 0, fontSize: 16, fontWeight: 700 } }, title),
                !quietTitle && headerDetail,
                h('span', { style: { flex: 1 } }),
                headerActions,
                h('button', { type: 'button', title: closeTitle, onClick: onClose,
                    style: { background: 'transparent', color: c.textDim, border: 'none', padding: '0 6px',
                        display: 'flex', alignItems: 'center', cursor: 'pointer' } }, tablerIcon('x', 16))),
            children,
            footer && h('footer', { style: { ...barStyle(c, 'borderTop'), marginTop: 12, padding: '12px 0 0',
                justifyContent: 'space-between', flexWrap: 'wrap' } }, footer)));
}
