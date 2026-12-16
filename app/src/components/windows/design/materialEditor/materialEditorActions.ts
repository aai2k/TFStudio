/**
 * Material Editor — catalog-level actions (import, create, duplicate, remove).
 *
 * Each function takes its call-specific argument(s) plus a `ctx` bundle from
 * useMaterialEditor (state values + setters + notify/me). Kept as plain
 * functions rather than component methods so the hook itself stays a thin
 * wiring layer.
 */

import {
    removeCatalog, createUserCatalog, renameUserCatalog, duplicateCatalog,
    importMaterialsIntoCatalog, catalogNameTaken, freeCatalogName,
} from '../../../../utils/materials/catalogManager.js';
import { registerAgfFile } from '../../../../utils/materials/catalogStartup.js';
import { countDesignsUsing } from '../../../../utils/materials/designsUsing.js';
import { DEFAULT_IMPORT_UNITS } from '../../../../utils/materials/materialFileImport.js';
import { catalogLabel } from '../../../materials/catalogLabel.js';
import type en from '../../../../constants/locales/en.js';
import type { Catalog, CatalogMaterial } from '../../../../utils/materials/catalogManager/state.js';
import type { MaterialDraft } from './materialDraft.js';

type Dialog = { title: string; message?: string; confirmLabel?: string; confirm?: boolean; danger?: boolean;
    defaultValue?: string; validate?: (value: string) => string; onConfirm: (value: string) => void; onCancel: () => void };
type Context = { me: typeof en.materialEditor; t: typeof en; catalogs: Catalog[]; catFilter: string;
    selectedId: string | null; editDraft: MaterialDraft | null; designs: Parameters<typeof countDesignsUsing>[0];
    notify: (type: string, message: string) => void; loadCatalogs: () => void; setCatFilter: (id: string) => void;
    setSelectedId: (id: string | null) => void; setEditDraft: (draft: MaterialDraft | null) => void;
    setFileImport: (value: { files: unknown; units: typeof DEFAULT_IMPORT_UNITS } | null) => void;
    setInputDialog?: ((dialog: Dialog | null) => void) | null };
type ImportResult = { canceled?: boolean; success?: boolean; error?: string; sourceFile: string; text: string;
    size?: number; mtimeMs?: number; files: unknown };
type ImportHost = Window & { electronAPI: { importCatalogAgf: () => Promise<ImportResult>; importMaterialFiles: () => Promise<ImportResult> } };

/** The glasses an AGF import left out, as "NAME (formula number)" items. */
export function rejectedGlassList(rejected: { name: string; formula?: number | string }[]) {
    return rejected.map(glass => `${glass.name} (${glass.formula || '?'})`).join(', ');
}

// Import an AGF file picked by the user. A file imported before (or found in
// the agf folder by the startup scan) refreshes its own catalog, keeping the
// materials the file does not define; a new one gets a catalog of its own.
export async function importAgfCatalog(ctx: Context) {
    const { me, notify, loadCatalogs, setCatFilter } = ctx;
    try {
        const result = await (window as unknown as ImportHost).electronAPI.importCatalogAgf();
        if (result.canceled) return;
        if (!result.success) { notify('error', me.importError(result.error || me.unknownError)); return; }
        const { catalog, rejected } = registerAgfFile({
            fileName: result.sourceFile, text: result.text, size: result.size, mtimeMs: result.mtimeMs,
        }, { force: true })!;
        loadCatalogs();
        setCatFilter(catalog.id);
        const imported = me.importSuccess(catalog.name, Object.keys(catalog.materials).length);
        // Glasses whose formula number is not a Zemax formula are left out of
        // the catalog; the message names them with the number the file gives.
        if (rejected.length === 0) notify('ok', imported);
        else notify('error', `${imported}. ${me.agfRejected(rejectedGlassList(rejected))}`);
    } catch (err) {
        notify('error', me.importError((err as Error).message));
    }
}

// Pick material files (TFCalc, Essential Macleod, OptiLayer) and hand them to
// the import dialog. Nothing is parsed or created here: the dialog parses the
// batch under the unit settings the user picks and commits through
// commitFileImport.
export async function importMaterialFiles(ctx: Context) {
    const { me, notify, setFileImport } = ctx;
    try {
        const result = await (window as unknown as ImportHost).electronAPI.importMaterialFiles();
        if (result.canceled) return;
        if (!result.success) { notify('error', me.importError(result.error || me.unknownError)); return; }
        setFileImport({ files: result.files, units: { ...DEFAULT_IMPORT_UNITS } });
    } catch (err) {
        notify('error', me.importError((err as Error).message));
    }
}

// Commit the dialog's ticked entries into the chosen catalog ('__new__' =
// create one under `newCatalogName`).
export function commitFileImport(targetCatId: string, entries: (CatalogMaterial & { id: string })[], ctx: Context, newCatalogName?: string) {
    const { catalogs, loadCatalogs, setCatFilter, setFileImport, notify, me } = ctx;
    try {
        let catId = targetCatId, catName;
        if (catId === '__new__') {
            const cat = createUserCatalog(newCatalogName || me.importedCatalogDefault);
            catId = cat.id; catName = cat.name;
        } else {
            catName = catalogs.find(cat => cat.id === catId)?.name || catId;
        }
        const materials = Object.fromEntries(entries.map(entry => [entry.id, entry]));
        const added = importMaterialsIntoCatalog(catId, materials);
        loadCatalogs();
        setCatFilter(catId);
        setFileImport(null);
        notify('ok', me.importFilesSuccess(added, catName));
    } catch (err) {
        notify('error', me.importError((err as Error).message));
        setFileImport(null);
    }
}

// Ask in the app's confirm dialog where the window has one, else the browser's.
function confirmThen(setInputDialog: Context['setInputDialog'], { title, message = '', confirmLabel }: { title: string; message?: string; confirmLabel: string }, action: () => void) {
    if (setInputDialog) {
        setInputDialog({
            confirm: true, danger: true, title, message, confirmLabel,
            onConfirm: () => { action(); setInputDialog(null); },
            onCancel:  () => setInputDialog(null),
        });
    } else if (window.confirm(message || title)) {
        action();
    }
}

export function removeCatalogWithConfirm(catId: string, ctx: Context) {
    const { catalogs, setInputDialog, me, t, loadCatalogs, catFilter, setCatFilter,
            selectedId, setSelectedId, editDraft, setEditDraft, designs } = ctx;
    const cat = catalogs.find(cc => cc.id === catId);
    if (!cat) return;
    // The designs that use its materials keep them as their own copies (see
    // keepRemovedMaterials); the confirm says how many.
    const used = countDesignsUsing(designs, Object.keys(cat.materials || {}).map(key => `${catId}:${key}`));
    const message = [me.deleteCatalogConfirm(cat.name), used ? me.usedByDesigns(used) : ''].join(' ').trim();
    // A catalog whose file the Recycle Bin refused is still there, file and
    // all, until the user says to delete it for good.
    const doDelete = async (options?: Parameters<typeof removeCatalog>[1]) => {
        const answer = await removeCatalog(catId, options);
        if (answer?.error === 'no-bin') {
            confirmThen(setInputDialog, { title: t.dialogs.noBin.one(cat.name), confirmLabel: me.deleteMaterial },
                () => doDelete({ permanent: true }));
            return;
        }
        loadCatalogs();
        if (catFilter === catId) setCatFilter('all');
        if (selectedId?.startsWith(catId + ':')) setSelectedId(null);
        if (editDraft?.catalogId === catId) setEditDraft(null);
    };
    confirmThen(setInputDialog, { title: me.removeCatalog, message, confirmLabel: me.deleteMaterial }, () => doDelete());
}

// The name prompts refuse a name another catalog has: the selector lists
// catalogs by name, and two that read the same cannot be told apart there.
const uniqueName = (me: Context['me'], exceptId?: string) => (name: string) => (catalogNameTaken(name, exceptId) ? me.catalogExists : '');

// Create an empty user catalog (prompts for the name) and switch to it.
export function createCatalogWithPrompt(ctx: Context, onCreated?: (id: string) => void) {
    const { setInputDialog, me, loadCatalogs, setCatFilter, setEditDraft } = ctx;
    const doCreate = (name: string) => {
        const cat = createUserCatalog(name);
        loadCatalogs();
        if (onCreated) return onCreated(cat.id);
        setCatFilter(cat.id);
        setEditDraft(null);
    };
    const defName = freeCatalogName(me.newCatalogDefault);
    if (setInputDialog) {
        setInputDialog({
            title: me.newCatalogPrompt,
            defaultValue: defName,
            validate: uniqueName(me),
            confirmLabel: me.newCatalog,
            onConfirm: (val) => { doCreate((val || '').trim() || defName); setInputDialog(null); },
            onCancel: () => setInputDialog(null),
        });
    } else {
        doCreate(defName);
    }
}

// Rename a user catalog (prompts for the new name). Only user catalogs can be
// renamed — built-in and imported catalogs take their name from their source.
export function renameCatalogWithPrompt(catId: string, ctx: Context) {
    const { catalogs, setInputDialog, me, loadCatalogs, notify } = ctx;
    const cat = catalogs.find(cc => cc.id === catId);
    if (!cat || cat.source !== 'user') return;
    const doRename = (name: string) => {
        renameUserCatalog(catId, name);
        loadCatalogs();
        notify('ok', me.renameSuccess(name));
    };
    if (setInputDialog) {
        setInputDialog({
            title: me.renameCatalogPrompt(cat.name),
            defaultValue: cat.name,
            validate: uniqueName(me, catId),
            confirmLabel: me.renameCatalog,
            onConfirm: (val) => {
                const name = (val || '').trim();
                if (name && name !== cat.name) doRename(name);
                setInputDialog(null);
            },
            onCancel: () => setInputDialog(null),
        });
    }
}

// Duplicate a whole catalog into a new user catalog (prompts for the new name).
export function duplicateCatalogWithPrompt(srcId: string, ctx: Context) {
    const { catalogs, setInputDialog, me, loadCatalogs, setCatFilter, setEditDraft, notify } = ctx;
    const src = catalogs.find(cc => cc.id === srcId);
    if (!src) return;
    const doDup = (name: string) => {
        const cat = duplicateCatalog(srcId, name);
        if (!cat) { notify('error', me.duplicateError || 'Duplicate failed'); return; }
        loadCatalogs();
        setCatFilter(cat.id);
        setEditDraft(null);
        notify('ok', me.duplicateSuccess(cat.name, Object.keys(cat.materials).length));
    };
    const defName = freeCatalogName(me.duplicateCatalogName(catalogLabel(src)));
    if (setInputDialog) {
        setInputDialog({
            title: me.duplicateCatalogPrompt(catalogLabel(src)),
            defaultValue: defName,
            validate: uniqueName(me),
            confirmLabel: me.duplicateCatalog,
            onConfirm: (val) => { doDup((val || '').trim() || defName); setInputDialog(null); },
            onCancel: () => setInputDialog(null),
        });
    } else {
        doDup(defName);
    }
}
