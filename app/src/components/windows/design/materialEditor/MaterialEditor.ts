/**
 * Material Editor — browse, import, and create optical material catalogs.
 *
 * Layout:
 *   Left panel:   catalog filter + search + material list
 *   Right panel:  read-only details for builtin/AGF materials;
 *                 editable form (UserMaterialForm) for user-catalog materials
 *
 * This module hosts only the top-level component and its final layout.
 * State and actions live in useMaterialEditor.js; supporting pieces live in
 * sibling modules: the draft model and converters (materialDraft.js), the
 * read-only material view (materialEditorReadOnly.js), the left panel
 * (materialEditorLeftPanel.js) and its ⋯ and Add menus (actionMenu.js), the
 * destination-catalog pickers (materialEditorModals.js), the material file
 * import dialog (materialImportDialog.js), the editable form
 * (userMaterialForm.js), the n/k grid (nkDataGrid.js), and shared
 * presentational atoms (materialEditorUI.js).
 */

import { ExtrapolationDialog } from './ExtrapolationDialog.js';
import { RIIBrowser } from './RIIBrowser.js';
import { useMaterialEditor } from './useMaterialEditor.js';
import { renderReadOnlyMaterial } from './materialEditorReadOnly.js';
import { renderLeftPanel } from './materialEditorLeftPanel.js';
import { renderCopyPickerModal, renderNewMaterialPickerModal } from './materialEditorModals.js';
import { MaterialImportDialog } from './materialImportDialog.js';
import { UserMaterialForm } from './userMaterialForm.js';
declare const React: typeof import('react');

const { createElement: h } = React;

export function MaterialEditor({ c, t, setInputDialog }: Parameters<typeof useMaterialEditor>[0]) {
    const s = useMaterialEditor({ c, t, setInputDialog });
    const {
        me, editDraft, selectedMat, sampledTable, chartRef, openCopyPicker, catalogs,
        handleSaveMaterial, handleDeleteMaterial, handleCopyUserMaterial,
        showRii, setShowRii, handleRiiAdded,
        copyPickerFor, setCopyPickerFor, doCopyToCatalog,
        newMaterialPicker, setNewMaterialPicker, handleNewMaterialIn,
        fileImport, doImportFiles, setFileImport,
    } = s;

    const rightPanel = h('div', {
        style: { flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column', backgroundColor: c.bg }
    },
        editDraft
            ? h(UserMaterialForm, {
                draft: editDraft,
                onExtrapolate: s.openExtension,
                key: JSON.stringify([editDraft.catalogId, editDraft.originalId]),
                onChange: s.updateDraft,
                onSave: handleSaveMaterial,
                onRevert: s.handleRevertMaterial,
                onDelete: handleDeleteMaterial,
                onCopy: handleCopyUserMaterial,
                dirty: s.isDirty,
                catalogs,
                workingNm: s.workingNm,
                detailTab: s.detailTab,
                setDetailTab: s.setDetailTab,
                tableHeight: s.tableHeight,
                setTableHeight: s.setTableHeight,
                c,
                t
            })
            : !selectedMat
                ? h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: c.textDim, fontSize: 13, fontStyle: 'italic' } }, me.selectMaterial)
                : renderReadOnlyMaterial({
                    selectedMat: selectedMat as unknown as Parameters<typeof renderReadOnlyMaterial>[0]['selectedMat'], sampledTable, chartRef,
                    openCopyPicker: openCopyPicker as unknown as Parameters<typeof renderReadOnlyMaterial>[0]['openCopyPicker'],
                    designOnly: s.designOnly, onExtrapolate: s.openExtension,
                    detailTab: s.detailTab, setDetailTab: s.setDetailTab, me, t, c,
                })
    );

    return h('div', {
        style: { display: 'flex', height: '100%', overflow: 'hidden', fontFamily: 'system-ui, -apple-system, sans-serif', fontSize: 13, color: c.text }
    },
        renderLeftPanel(s as unknown as Parameters<typeof renderLeftPanel>[0]),
        rightPanel,
        s.extension && h(ExtrapolationDialog, {
            source: s.extension, catalogs, catalogId: editDraft?.catalogId ?? s.catFilter, dirty: s.isDirty,
            onClose: () => s.setExtension(null), onSave: s.saveExtension, c, t,
        }),
        showRii && h(RIIBrowser, { c, t, onClose: () => setShowRii(false), onAdded: handleRiiAdded }),
        // Destination-catalog picker (shown when there are ≥2 user catalogs).
        copyPickerFor && renderCopyPickerModal({ copyPickerFor, catalogs, doCopyToCatalog, setCopyPickerFor, me, c }),
        // Which of the user's catalogs a blank material goes into, when none of
        // them is selected and there are several.
        newMaterialPicker && renderNewMaterialPickerModal({ catalogs, handleNewMaterialIn, setNewMaterialPicker, me, c }),
        // Material file import: review the parsed batch, then pick the destination catalog.
        fileImport && h(MaterialImportDialog, { fileImport, setFileImport, catalogs, onCommit: doImportFiles, me, unitSymbols: t.units, c })
    );
}
