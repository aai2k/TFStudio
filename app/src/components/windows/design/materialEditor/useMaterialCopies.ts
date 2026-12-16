import { useState } from 'react';
import { createUserCatalog, getCatalog } from '../../../../utils/materials/catalogManager.js';
import type { CatalogMaterial } from '../../../../utils/materials/catalogManager/state.js';
import { parseNumberStrict } from '../../../../utils/misc/numberParsing.js';
import { extensionSource } from '../../../../utils/materials/materialExtrapolation.js';
import { draftToMaterial, validateDraft, type MaterialDraft } from './materialDraft.js';
import { copyToCatalog, deleteMaterialWithConfirm, draftSaveId, openCopyPicker } from './materialEditorMaterialActions.js';

type ActionContext = Parameters<typeof copyToCatalog>[2];
type Material = Parameters<typeof copyToCatalog>[0];

// A partial edit must not disappear or turn into zero in the generated copy.
function completeOpticalData(draft: MaterialDraft) {
    const number = (s: string) => Number.isFinite(parseNumberStrict(s));
    const optional = (s: string) => !s.trim() || number(s);
    const validRow = (r: { lam: string; k: string }) => parseNumberStrict(r.lam) > 0 && optional(r.k);
    if (draft.type === 'tabular') return draft.rows.every(r => validRow(r) && number(r.n));
    return draft.coeffs.every(optional) && draft.kRows.every(validRow);
}

function checkedDraft(ctx: ActionContext) {
    const { editDraft, catalogs, me, notify } = ctx;
    if (!editDraft) return null;
    const err = validateDraft({ ...editDraft, id: draftSaveId(editDraft) }, catalogs, me);
    if (err || !completeOpticalData(editDraft)) {
        notify('error', err || me.extrapolate.invalidSource);
        return null;
    }
    return draftToMaterial(editDraft);
}

function draftSource(ctx: ActionContext) {
    const { editDraft, isDirty } = ctx;
    if (!editDraft) return null;
    const saved = !isDirty && getCatalog(editDraft.catalogId)?.materials[editDraft.id];
    const record = saved || checkedDraft(ctx);
    return record ? extensionSource(record) : null;
}

type Extension = { source: CatalogMaterial; catalogId: string; dirty: boolean };
function useExtrapolation(ctx: ActionContext, selected: CatalogMaterial | null | undefined, setQuery: (s: string) => void) {
    const [extension, setExtension] = useState<Extension | null>(null);
    const { editDraft, isDirty } = ctx;
    const readOnlySource = selected ? extensionSource(selected) : null;
    function open() {
        if (!editDraft) {
            if (readOnlySource) setExtension({ source: readOnlySource, catalogId: ctx.catFilter, dirty: false });
            return;
        }
        const source = draftSource(ctx);
        if (source) setExtension({ source, catalogId: editDraft.catalogId, dirty: isDirty });
    }
    function saveExtension(record: CatalogMaterial, target: string, newName: string) {
        const catalogId = target || createUserCatalog(newName).id;
        if (copyToCatalog(record as Material, catalogId, ctx)) {
            if (!isDirty) setQuery('');
            setExtension(null);
        }
    }
    return { extension, setExtension, saveExtension, openExtension: readOnlySource || editDraft ? open : undefined };
}

// The menu belongs to its row even if a different material has unsaved edits.
function rowActions(ctx: ActionContext, dialog: ReturnType<typeof useExtrapolation>, catalogId: string, material: CatalogMaterial) {
    const { me, editDraft } = ctx;
    const writable = getCatalog(catalogId)?.source === 'user';
    const current = editDraft?.catalogId === catalogId && editDraft.id === material.id;
    function withSource(action: (record: Material) => void) {
        const source = current && ctx.isDirty ? checkedDraft(ctx) : material;
        if (source) action(source as Material);
    }
    const source = extensionSource(material);
    const items = [];
    if (writable) items.push({ icon: 'copy-plus', label: me.duplicateMaterial,
        onClick: () => withSource(record => copyToCatalog(record, catalogId, ctx)) });
    items.push({ icon: 'folder-symlink', label: me.copyMaterialTo, onClick: () => withSource(ctx.setCopyPickerFor) });
    if (source) items.push({ label: me.extrapolate.action, onClick: () => current
        ? dialog.openExtension?.() : dialog.setExtension({ source, catalogId, dirty: false }) });
    if (writable) items.push({ separator: true }, { icon: 'trash', label: me.deleteMaterial, danger: true,
        onClick: () => deleteMaterialWithConfirm(ctx, { catalogId, id: material.id!, name: material.name }) });
    return items;
}

export function useMaterialCopies(ctx: ActionContext, selected: CatalogMaterial | null | undefined, setQuery: (s: string) => void) {
    const dialog = useExtrapolation(ctx, selected, setQuery);
    function handleCopyUserMaterial() {
        const record = checkedDraft(ctx);
        if (record) openCopyPicker(record, ctx);
    }
    return {
        ...dialog, handleCopyUserMaterial,
        materialMenuItems: (catalogId: string, material: CatalogMaterial) => rowActions(ctx, dialog, catalogId, material),
    };
}
