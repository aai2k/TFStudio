/**
 * Table cells and the text field style shared by the file import dialogs
 * (material files in the Material Editor, design files from the Project
 * group). Both dialogs list what was read on the left and preview one item
 * on the right in the same compact table layout.
 */

import type { CSSProperties, ReactNode } from 'react';
import type { Palette } from '../../constants/colorPalettes.js';
import { ActionButton, SolidButton } from '../windows/analysis/chrome/controls.js';
import { DialogFrame } from '../windows/analysis/chrome/dialog.js';
import './importDialog.css';
declare const React: typeof import('react');
type Colors = { bg: string; text: string; textDim: string; border: string; panel: string };
const { createElement: h } = React;

type ImportFrameProps = {
    c: Palette; title: string; summary: string; error: string | null;
    actions: ReactNode; selection: ReactNode; units: ReactNode; destination: ReactNode; children?: ReactNode;
    cancelLabel: string; onCancel: () => void; importLabel: string; onImport: () => void; disabled: boolean;
};

export function ImportFrame(props: ImportFrameProps) {
    const { c, title, summary, actions, selection, units, destination, children } = props;
    const footer = h(React.Fragment, null,
        h('div', { className: 'tf-import-group' }, destination),
        h('div', { className: 'tf-import-group tf-import-end' },
            h(ActionButton, { c, label: props.cancelLabel, onClick: props.onCancel }),
            h(SolidButton, { c, color: c.accent, label: props.importLabel, onClick: props.onImport, disabled: props.disabled })));
    return h(DialogFrame, { c, title, layout: 'tool', width: 'min(1120px, 96vw)', height: 'min(720px, 94vh)',
        headerDetail: h('span', { style: { color: c.textDim } }, summary),
        closeTitle: props.cancelLabel, onClose: props.onCancel, footer },
        h('div', { className: 'tf-import-toolbar' }, actions, h('div', { className: 'tf-import-group tf-import-end' }, selection)),
        props.error && h('div', { role: 'alert', style: { color: c.error, marginBottom: 8 } }, props.error),
        h('div', { className: 'tf-import-panes', style: { borderColor: c.border } }, children),
        h('div', { className: 'tf-import-units' }, units));
}

export const fieldStyle = (c: Palette): CSSProperties => ({
    height: 24, boxSizing: 'border-box', backgroundColor: c.field, color: c.text,
    border: `1px solid ${c.border}`, borderRadius: 3, fontSize: 12, padding: '0 6px',
    outline: 'none', fontFamily: 'inherit', maxWidth: 220,
});

// A body cell: single line, clipped with an ellipsis unless `extra` says otherwise.
export function cell(content: ReactNode, extra?: CSSProperties, title?: string) {
    return h('td', { title, style: { padding: '3px 8px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', ...extra } }, content);
}

// A header cell that stays put while the table scrolls.
export function headCell(label: ReactNode, c: Colors, extra?: CSSProperties) {
    return h('th', {
        style: { textAlign: 'left', padding: '4px 8px', color: c.textDim, fontWeight: 600, fontSize: 11,
                 borderBottom: `1px solid ${c.border}`, position: 'sticky', top: 0, backgroundColor: c.panel, ...extra }
    }, label);
}
