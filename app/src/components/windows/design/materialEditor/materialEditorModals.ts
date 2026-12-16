/**
 * Material Editor: the destination-catalog pickers, one for a material being
 * copied and one for a blank material.
 */

import type { ReactNode } from 'react';
import type en from '../../../../constants/locales/en.js';
import type { Catalog } from '../../../../utils/materials/catalogManager/state.js';
import type { EditorColors } from './materialEditorUI.js';
declare const React: typeof import('react');
type Colors = EditorColors & { hover: string };
type Material = { name?: string; id?: string };
type Shared = { catalogs: Catalog[]; me: typeof en.materialEditor; c: Colors };
const { createElement: h } = React;

// A dismissible overlay with a title and a list of clickable catalog rows.
function catalogPickerOverlay({ onDismiss, title, children, c, minWidth = 240, maxWidth = 360 }: { onDismiss: () => void; title: string; children: ReactNode; c: Colors; minWidth?: number; maxWidth?: number }) {
    return h('div', {
        onClick: onDismiss,
        style: { position: 'fixed', inset: 0, zIndex: 300, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center' }
    },
        h('div', {
            onClick: e => e.stopPropagation(),
            style: { background: c.panel, border: `1px solid ${c.border}`, borderRadius: 6, boxShadow: '0 6px 24px rgba(0,0,0,0.4)', minWidth, maxWidth, padding: '10px 0' }
        },
            h('div', { style: { padding: '2px 14px 8px', fontSize: 13, fontWeight: 600, color: c.text } }, title),
            children
        )
    );
}

function catalogPickerRow(cat: Pick<Catalog, 'id' | 'name'> & Partial<Pick<Catalog, 'materials'>>, onClick: () => void, c: Colors) {
    return h('button', {
        type: 'button', key: cat.id,
        onClick,
        style: { border: 0, background: 'transparent', width: '100%', padding: '7px 14px', cursor: 'pointer', fontSize: 12, color: c.text, display: 'flex', justifyContent: 'space-between', gap: 12 },
        onMouseEnter: e => { e.currentTarget.style.backgroundColor = c.hover; },
        onMouseLeave: e => { e.currentTarget.style.backgroundColor = 'transparent'; }
    },
        h('span', null, cat.name),
        cat.materials && h('span', { style: { color: c.textDim } }, `(${Object.keys(cat.materials).length})`)
    );
}

export function renderCopyPickerModal({ copyPickerFor, catalogs, doCopyToCatalog, setCopyPickerFor, me, c }: Shared & { copyPickerFor: Material; doCopyToCatalog: (material: Material, id: string) => void; setCopyPickerFor: (material: Material | null) => void }) {
    return catalogPickerOverlay({
        onDismiss: () => setCopyPickerFor(null),
        title: me.copyToCatalogTitle(copyPickerFor.name || copyPickerFor.id),
        c,
        children: [
            ...catalogs.filter(cat => cat.source === 'user').map(cat =>
                catalogPickerRow(cat, () => doCopyToCatalog(copyPickerFor, cat.id), c)),
            catalogPickerRow({ id: '', name: me.importTargetNew }, () => doCopyToCatalog(copyPickerFor, ''), c),
        ],
    });
}

export function renderNewMaterialPickerModal({ catalogs, handleNewMaterialIn, setNewMaterialPicker, me, c }: Shared & { handleNewMaterialIn: (id: string) => void; setNewMaterialPicker: (open: boolean) => void }) {
    return catalogPickerOverlay({
        onDismiss: () => setNewMaterialPicker(false),
        title: me.newMaterialPickTitle,
        c,
        children: catalogs.filter(cat => cat.source === 'user').map(cat =>
            catalogPickerRow(cat, () => handleNewMaterialIn(cat.id), c)),
    });
}
