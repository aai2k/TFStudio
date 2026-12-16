/**
 * Material Editor — state and action wiring.
 *
 * Owns all editor state (catalogs, filters, the current edit draft, pending
 * import/copy modals) and the read-only preview chart. The substantive catalog
 * and material CRUD logic lives in materialEditorActions.js /
 * materialEditorMaterialActions.js as plain functions; this hook just holds
 * state and forwards calls to them through a shared `ctx` bundle.
 */

import { createUserCatalog, getCatalog, getCatalogs, getMaterialById, searchMaterials } from '../../../../utils/materials/catalogManager.js';
import {
    DESIGN_CATALOG_ID, buildDesignCatalog, searchDesignCatalog,
    designSelectionTarget,
} from '../../../../utils/materials/designCatalog.js';
import { resolveDesignMaterial } from '../../../../utils/materials/designMaterials.js';
import { useCatalogRevision } from '../../../../utils/materials/useCatalogRevision.js';
import { catalogLabel } from '../../../materials/catalogLabel.js';
import { useDesign } from '../../../../state/DesignContext.js';
import {
    importAgfCatalog, importMaterialFiles, commitFileImport,
    removeCatalogWithConfirm, createCatalogWithPrompt, renameCatalogWithPrompt,
    duplicateCatalogWithPrompt,
} from './materialEditorActions.js';
import {
    newMaterial, startBlankMaterial, selectMaterial, saveMaterial, deleteMaterialWithConfirm, confirmLeavingDraft, draftSaveId,
    copyUserMaterialDraft, copyToCatalog, openCopyPicker as openCopyPickerAction,
} from './materialEditorMaterialActions.js';
import { sampleReadOnlyChart } from './materialEditorReadOnly.js';
import { observeResize } from '../../../ui/observeResize.js';
import { resizeChart } from '../../../ui/plotSurface.js';
import { clearMaterialChart } from './materialChart.js';
import { parseNumberStrict } from '../../../../utils/misc/numberParsing.js';
import { extensionSource } from '../../../../utils/materials/materialExtrapolation.js';
import { draftFingerprint, draftToMaterial, validateDraft } from './materialDraft.js';
import { materialEditorSession } from './sessionState.js';
import { evalParamsSession } from '../../../../state/evalParamsSession.js';
import { useWatchedSession, useWindowSession } from '../../windowSession.js';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import type en from '../../../../constants/locales/en.js';
import type { Catalog, CatalogMaterial } from '../../../../utils/materials/catalogManager/state.js';
import type { MaterialDraft } from './materialDraft.js';
import type { EditorColors } from './materialEditorUI.js';
import type { MaterialImportDialog } from './materialImportDialog.js';
import type { RIIBrowser } from './RIIBrowser.js';
declare const React: typeof import('react');
type Props = { c: EditorColors & { hover: string } & React.ComponentProps<typeof RIIBrowser>['c']; t: typeof en; setInputDialog?: Parameters<typeof importAgfCatalog>[0]['setInputDialog'] };
type ImportState = React.ComponentProps<typeof MaterialImportDialog>['fileImport'];
type Material = Parameters<typeof selectMaterial>[2];
type ActionContext = Parameters<typeof importAgfCatalog>[0] & Parameters<typeof newMaterial>[0];

const { useState, useEffect, useRef, useCallback, useMemo } = React;

// Shared guard for the two file-based importers: only one import runs at a
// time, and `importing` always clears even if the importer throws.
async function runImportGuarded(fn: (ctx: ActionContext) => Promise<void>, ctx: ActionContext, importing: boolean, setImporting: (value: boolean) => void) {
    if (importing) return;
    setImporting(true);
    try { await fn(ctx); } finally { setImporting(false); }
}

// The name of the catalog a compound material id points into.
function catalogNameOf(id: string) {
    const cut = id.indexOf(':');
    if (cut <= 0) return id;
    const catalog = getCatalog(id.slice(0, cut));
    return catalog ? catalogLabel(catalog) : id.slice(0, cut);
}

// Redraw the read-only chart when the selection changes. No-op while a user
// material is being edited (UserMaterialForm owns its own preview chart).
function updateReadOnlySampledTable({ editDraft, chartRef, selectedMat, c, me, setSampledTable }: { editDraft: MaterialDraft | null; chartRef: RefObject<HTMLDivElement | null>; selectedMat: Parameters<typeof sampleReadOnlyChart>[1] | null; c: Props['c']; me: typeof en.materialEditor; setSampledTable: Dispatch<SetStateAction<number[][]>> }) {
    if (editDraft) return;
    if (!chartRef.current || !selectedMat?.getNK) { setSampledTable([]); return; }
    setSampledTable(sampleReadOnlyChart(chartRef.current, selectedMat, c, me));
}

// A partial edit must not disappear or turn into zero in the generated copy.
function completeOpticalData(draft: MaterialDraft) {
    const number = (s: string) => Number.isFinite(parseNumberStrict(s));
    const optional = (s: string) => !s.trim() || number(s);
    const validRow = (r: { lam: string; k: string }) => parseNumberStrict(r.lam) > 0 && optional(r.k);
    if (draft.type === 'tabular') return draft.rows.every(r => validRow(r) && number(r.n));
    return draft.coeffs.every(optional) && draft.kRows.every(validRow);
}

function useExtrapolation(ctx: ActionContext, selected: CatalogMaterial | null | undefined, dirty: boolean, setQuery: (s: string) => void) {
    const [extension, setExtension] = useState<CatalogMaterial | null>(null);
    const { editDraft, catalogs, me, notify } = ctx;
    const readOnlySource = selected ? extensionSource(selected) : null;
    function open() {
        if (!editDraft) return setExtension(readOnlySource);
        const err = validateDraft({ ...editDraft, id: draftSaveId(editDraft) }, catalogs, me);
        if (err) return notify('error', err);
        if (!completeOpticalData(editDraft)) return notify('error', me.extrapolate.invalidSource);
        const saved = !dirty && getCatalog(editDraft.catalogId)?.materials[editDraft.id];
        setExtension(extensionSource(saved || draftToMaterial(editDraft)));
    }
    function saveExtension(record: CatalogMaterial, target: string, newName: string) {
        const catalogId = target || createUserCatalog(newName).id;
        if (copyToCatalog(record as Material, catalogId, ctx, dirty)) {
            if (!dirty) setQuery('');
            setExtension(null);
        }
    }
    return { extension, setExtension, saveExtension, openExtension: readOnlySource || editDraft ? open : undefined };
}

export function useMaterialEditor({ c, t, setInputDialog }: Props) {
    const [catalogs,         setCatalogs]        = useState<Catalog[]>([]);
    const [session, setField] = useWindowSession(materialEditorSession, null);
    const { catFilter, query, selectedId, editDraft, pristineDraft, detailTab, tableHeight } = session;
    const setCatFilter     = (value: string) => setField('catFilter', value);
    const setQuery         = (value: string) => setField('query', value);
    const setSelectedId    = (value: string | null) => setField('selectedId', value);
    const updateDraft      = (value: MaterialDraft | null) => setField('editDraft', value);
    const setPristineDraft = (value: MaterialDraft | null) => setField('pristineDraft', value);
    const setDetailTab     = (value: string) => setField('detailTab', value);
    const setTableHeight   = (value: number | null) => setField('tableHeight', value);
    const [importing,       setImporting]        = useState(false);
    const [showRii,          setShowRii]          = useState(false);
    const [notification,     setNotification]     = useState<{ type: string; msg: string } | null>(null);
    const [menuOpen,         setMenuOpen]         = useState(false);
    const menuTriggerRef = useRef<HTMLButtonElement>(null);
    const [addMenuOpen,      setAddMenuOpen]      = useState(false);
    const addMenuTriggerRef = useRef<HTMLButtonElement>(null);
    const [copyPickerFor,    setCopyPickerFor]    = useState<Material | null>(null);
    const [newMaterialPicker, setNewMaterialPicker] = useState(false);
    const [fileImport,       setFileImport]       = useState<ImportState | null>(null);

    const me = t.materialEditor;
    const { design, designs, hasActiveDesign } = useDesign();
    // The wavelengths the design is evaluated over, from whichever copy of
    // Optical Evaluation was changed last. A fit has to be right where the
    // coating is used, so this is the band the fit panel offers, and it follows
    // that window while this one is open.
    const evalParams = useWatchedSession(evalParamsSession, null);

    const workingNm = [evalParams.lambdaStart, evalParams.lambdaEnd];

    // The list follows every catalog change, the ones other windows make
    // included (Zemax Coatings, n,k Characterization): a catalog missing from it
    // would open its materials read-only.
    const catalogRevision = useCatalogRevision();
    const loadCatalogs = useCallback(() => { setCatalogs(getCatalogs()); }, []);
    useEffect(() => { loadCatalogs(); }, [loadCatalogs, catalogRevision]);

    // Installing a draft (select / new / copy / post-save refresh) also records
    // it as the revert baseline. Edits from the form go through `updateDraft`,
    // which leaves the baseline alone — the difference between the two is what
    // "unsaved changes" means.
    const setEditDraft = useCallback((draft: MaterialDraft | null) => {
        updateDraft(draft);
        setPristineDraft(draft);
    }, []);

    const isDirty = draftFingerprint(editDraft) !== draftFingerprint(pristineDraft);
    const handleRevertMaterial = () => updateDraft(pristineDraft);

    const leavingDraft = (action: () => void) => confirmLeavingDraft({ isDirty, editDraft, setInputDialog: setInputDialog as Parameters<typeof confirmLeavingDraft>[0]['setInputDialog'], me }, action);

    // The materials the design uses, browsable but not part of the registry.
    // `catalogs` stays the registry list every catalog action works against;
    // `browseCatalogs` is the merged list used only where materials are listed.
    // Rebuilt on a catalog change too: an entry a catalog holds is that
    // catalog's material, which a save here replaces. With no design open there
    // is none: the placeholder shown then is nobody's design.
    const designCatalog = useMemo(
        () => (hasActiveDesign === false ? null : buildDesignCatalog(design, me.designCatalog)),
        [design, hasActiveDesign, me.designCatalog, catalogRevision]);
    // Listed first: what the open design is made of is the most likely reason to
    // be in this window.
    const browseCatalogs = designCatalog ? [designCatalog, ...catalogs] : catalogs;

    // Switching to a design with no embedded materials retires the catalog; a
    // filter still pointing at it would leave the selector showing nothing.
    useEffect(() => {
        if (catFilter === DESIGN_CATALOG_ID && !designCatalog) setCatFilter('all');
    }, [catFilter, designCatalog]);

    const designResults = (catFilter === 'all' || catFilter === DESIGN_CATALOG_ID)
        ? searchDesignCatalog(designCatalog, query) : [];
    const results = [
        ...designResults,
        ...searchMaterials(query, catFilter === 'all' ? null : catFilter),
    ];

    const designTarget = designSelectionTarget(designCatalog, selectedId);
    const selectedMat = (editDraft || !selectedId) ? null
        : designTarget ? designCatalog!.materials[designTarget]
        : getMaterialById(selectedId);
    // Carried by the design and computed from its own copy, which can be copied
    // out but not edited: held by no catalog here, or by a catalog, named in
    // `conflict`, with another material under the same id.
    const designResolution = designTarget != null ? resolveDesignMaterial(design, designTarget) : null;
    const designOnly = designResolution?.status === 'embedded'
        ? { conflict: designResolution.conflict ? catalogNameOf(designTarget!) : null }
        : null;

    const currentCatalog = catFilter !== 'all' ? browseCatalogs.find(cat => cat.id === catFilter) : null;
    const isUserCatalog = currentCatalog?.source === 'user';

    function notify(type: string, msg: string) {
        setNotification({ type, msg });
    }

    // Auto-clear notification
    useEffect(() => {
        if (!notification) return;
        const tid = setTimeout(() => setNotification(null), 3000);
        return () => clearTimeout(tid);
    }, [notification]);

    // Context bundle passed to the plain action functions — every setter/value
    // an action might need, in one place, so handlers below stay one-liners.
    const ctx = {
        c, t, me, notify, loadCatalogs, setInputDialog, designs,
        catalogs, catFilter, setCatFilter,
        selectedId, setSelectedId, editDraft, setEditDraft,
        copyPickerFor, setCopyPickerFor, setFileImport, setNewMaterialPicker,
    } as unknown as ActionContext;

    const handleImport = () => runImportGuarded(importAgfCatalog, ctx, importing, setImporting);
    const handleImportFiles = () => runImportGuarded(importMaterialFiles, ctx, importing, setImporting);
    const doImportFiles = (targetCatId: string, entries: Parameters<typeof commitFileImport>[1], newCatalogName: string) => commitFileImport(targetCatId, entries, ctx, newCatalogName);
    const handleRemoveCatalog = (catId: string) => removeCatalogWithConfirm(catId, ctx);
    const handleCreateCatalog = () => leavingDraft(() => createCatalogWithPrompt(ctx));
    const handleRenameCatalog = (catId: string) => renameCatalogWithPrompt(catId, ctx);
    const handleDuplicateCatalog = (srcId: string) => leavingDraft(() => duplicateCatalogWithPrompt(srcId, ctx));

    const handleNewMaterial = () => leavingDraft(() => newMaterial(ctx));
    const handleNewMaterialIn = (catalogId: string) => leavingDraft(() => startBlankMaterial(catalogId, ctx));
    const handleSelectMaterial = (compId: string, catalogId: string, mat: Material) => leavingDraft(() => selectMaterial(compId, catalogId, mat, ctx));
    const handleCatalogChange = (catalogId: string) => leavingDraft(() => { setCatFilter(catalogId); setEditDraft(null); });
    const extrapolation = useExtrapolation(ctx, selectedMat, isDirty, setQuery);
    const handleSaveMaterial = () => saveMaterial(ctx);
    const handleDeleteMaterial = () => deleteMaterialWithConfirm(ctx);
    const handleCopyUserMaterial = () => copyUserMaterialDraft(ctx);
    const openCopyPicker = (srcMat: Material) => openCopyPickerAction(srcMat, ctx);
    const doCopyToCatalog = (srcMat: Material, targetCatId: string) => copyToCatalog(srcMat, targetCatId, ctx);

    // ── Read-only n/k chart (for builtin/AGF materials) ───────────────────────
    const chartRef = useRef<HTMLDivElement>(null);
    // Sampled n,k table built from getNK over the plotted range — shown for materials
    // that carry no stored tabData (built-in functions, AGF/OptiLayer formulas) so the
    // user always gets numbers next to the curve, not just a picture.
    const [sampledTable, setSampledTable] = useState<number[][]>([]);
    // The chart is on one page of the detail pane, so leaving that page takes
    // its node away: the renderer is disposed with it and drawn again on the
    // way back, which is also why the open page is a dependency here.
    useEffect(() => {
        updateReadOnlySampledTable({ editDraft, chartRef, selectedMat: selectedMat as Parameters<typeof sampleReadOnlyChart>[1] | null, c, me, setSampledTable });
        const element = chartRef.current;
        if (!element) return;
        const observer = observeResize(element, () => resizeChart(element));
        return () => { observer?.disconnect(); clearMaterialChart(element); };
    }, [selectedMat, c, editDraft, detailTab]);

    const handleRiiAdded = useCallback((catId: string) => {
        loadCatalogs();
        setCatFilter(catId);
    }, [loadCatalogs]);

    return {
        c, me, units: t.units, catalogs, catFilter, setCatFilter, handleCatalogChange, query, setQuery,
        selectedId, importing, showRii, setShowRii, notification,
        menuOpen, setMenuOpen, menuTriggerRef, addMenuOpen, setAddMenuOpen, addMenuTriggerRef,
        editDraft, setEditDraft, updateDraft, isDirty, handleRevertMaterial,
        ...extrapolation,
        detailTab, setDetailTab, tableHeight, setTableHeight,
        results, selectedMat, currentCatalog, isUserCatalog,
        browseCatalogs, designOnly, workingNm,
        handleImport, handleImportFiles, doImportFiles,
        handleRemoveCatalog, handleCreateCatalog, handleRenameCatalog, handleDuplicateCatalog,
        handleNewMaterial, handleNewMaterialIn, handleSelectMaterial, handleSaveMaterial, handleDeleteMaterial,
        handleCopyUserMaterial, openCopyPicker, doCopyToCatalog,
        copyPickerFor, setCopyPickerFor, newMaterialPicker, setNewMaterialPicker, fileImport, setFileImport,
        chartRef, sampledTable, handleRiiAdded,
    };
}
