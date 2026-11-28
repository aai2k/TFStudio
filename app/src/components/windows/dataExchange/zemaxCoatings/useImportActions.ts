import { parseZemaxCoating } from '../../../../utils/io/zemaxCoatingFile.js';
import { applyImportedLayers } from './model.js';
import { buildMaterialRegistration, registerMaterials } from './catalogImport.js';
import { convertSelectedCoating, libraryCoating } from './coatingLayers.js';
import type * as ReactTypes from 'react';
import type en from '../../../../constants/locales/en.js';
import type { electronApi } from '../../../../backend/electronApi.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
declare const React: typeof ReactTypes;

type Locale = typeof en.zemaxCoatings;
type Flash = (tone: 'success' | 'error', message: string) => void;
type Document = ReturnType<typeof parseZemaxCoating>;
type Load = { z: Locale; flash: Flash; clear: () => void; setLoading: (value: boolean) => void;
    setFile: (value: { doc: Document; fileName: string; filePath: string; selCoating: number; selRows: Set<number> }) => void };
type Shared = Parameters<typeof convertSelectedCoating>[0] & { flash: Flash };
type Import = Shared & { checkpoint: () => void; updateDesign: (patch: Partial<SavedDesign>) => void; hasActiveDesign: boolean };
type Library = Shared & { design: SavedDesign; setLibraryCoating: (value: Exclude<ReturnType<typeof libraryCoating>, { error: string }>) => void };
type Dialog = { confirm: boolean; danger: boolean; title: string; message: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void };
type MaterialImport = Shared & { selRows: Set<number>; setInputDialog: (value: Dialog | null) => void };
const bridge = () => (window as unknown as { electronAPI: typeof electronApi }).electronAPI;
function failed<T extends { error: string } | object>(result: T): result is Extract<T, { error: string }> {
    return 'error' in result && Boolean(result.error);
}

const { useCallback } = React;

// A new file replaces the old one, with its first layer stack selected on the
// Coatings tab and no row checked on the Materials tab.
async function loadCoatingFile({ z, flash, clear, setLoading, setFile }: Load) {
    setLoading(true);
    clear();
    try {
        const result = await bridge().zemaxPickCoatingFile();
        if (!result?.success) {
            if (!result?.canceled) flash('error', z.errLoad(result?.error || ''));
            setLoading(false);
            return;
        }
        const parsed = parseZemaxCoating(result.text as string);
        if (!parsed.materials.length && !parsed.coatings.length) {
            flash('error', z.errParse);
            setLoading(false);
            return;
        }
        setFile({
            doc: parsed,
            fileName: (result.fileName as string) || 'COATING.DAT',
            filePath: (result.filePath as string) || '',
            selCoating: parsed.coatings.findIndex((coating) => coating.type === 'layers'),
            selRows: new Set(),
        });
        flash('success', z.loadedFile(result.fileName || ''));
    } catch (error) {
        flash('error', z.errLoad((error as { message: string }).message));
    }
    setLoading(false);
}

/** What the conversion noted, as a count to put after a report. */
export const warningsSuffix = (z: Locale, warnings: string[]) => (warnings.length ? ` (${z.warningsN(warnings.length)})` : '');

// With no design selected the window has a placeholder that nothing keeps, so
// nothing is registered or written.
function importSelectedCoating(args: Import) {
    const { z, flash, checkpoint, updateDesign, hasActiveDesign } = args;
    if (hasActiveDesign === false) {
        flash('error', z.importNoDesign);
        return;
    }
    const converted = convertSelectedCoating(args, { write: true });
    if (failed(converted)) {
        flash('error', converted.error);
        return;
    }
    const { coating, layers, warnings, registration } = converted;
    applyImportedLayers(layers, checkpoint, updateDesign);
    flash('success', z.importedCoating(coating.name, layers.length, registration.catName) + warningsSuffix(z, warnings));
}

// The dialog opens on the coating; what the conversion noted is reported once
// the coating is saved.
function openLibraryDialog(args: Library) {
    const built = libraryCoating(args);
    if (failed(built)) {
        args.flash('error', built.error);
        return;
    }
    args.setLibraryCoating(built);
}

// A material the catalog holds in a form that differs from the file's, most
// often after an edit in the Material Editor, is replaced only when the user
// says so; Cancel imports nothing. The selection is a set of rows of the
// Materials tab, so each record of a repeated name is imported on its own.
function importSelectedMaterials({ z, flash, doc, selRows, fileName, filePath, setInputDialog }: MaterialImport, all: boolean) {
    if (!doc?.materials?.length) return;
    const rows = all ? null : selRows;
    if (!all && (!rows || rows.size === 0)) {
        flash('error', z.noSelection);
        return;
    }
    const commit = () => {
        const { catName, count } = registerMaterials(doc.materials, fileName, rows, filePath, { replaceChanged: true });
        flash('success', z.importedMaterials(count, catName));
    };
    const { changed, catName } = buildMaterialRegistration(doc.materials, fileName, rows, filePath);
    if (changed.length === 0) { commit(); return; }
    setInputDialog({
        confirm: true, danger: true,
        title: z.replaceTitle,
        message: z.replaceChanged(catName, changed.join(', ')),
        confirmLabel: z.replaceButton,
        onConfirm: () => { setInputDialog(null); commit(); },
        onCancel: () => setInputDialog(null),
    });
}

export function useLoadAction(args: Load) {
    return useCallback(() => loadCoatingFile(args), [args.z]);
}

export function useCoatingImportAction(args: Import) {
    const { doc, selCoating, fileName, filePath, refNm, checkpoint, updateDesign, hasActiveDesign, z } = args;
    return useCallback(() => importSelectedCoating(args),
        [doc, selCoating, fileName, filePath, refNm, checkpoint, updateDesign, hasActiveDesign, z]);
}

/** Open the Save Coating dialog on the selected COAT, or report why it cannot be saved. */
export function useLibraryAction(args: Library) {
    const { doc, selCoating, fileName, filePath, refNm, design, z } = args;
    return useCallback(() => openLibraryDialog(args), [doc, selCoating, fileName, filePath, refNm, design, z]);
}

export function useMaterialImportAction(args: MaterialImport) {
    const { doc, selRows, fileName, filePath, setInputDialog, z } = args;
    return useCallback((all: boolean) => importSelectedMaterials(args, all), [doc, selRows, fileName, filePath, setInputDialog, z]);
}
