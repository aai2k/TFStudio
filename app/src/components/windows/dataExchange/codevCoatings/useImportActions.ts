import { CodevParseError, parseCodevMul, parseCodevSeq } from '../../../../utils/io/codevCoatingFile.js';
import { importedLayers, libraryCoating } from './fileStack.js';
import { parseErrorText, warningText } from './messages.js';
import type * as ReactTypes from 'react';
import type { CodevStack } from '../../../../utils/io/codevCoatingFile.js';
import type { electronApi } from '../../../../backend/electronApi.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
declare const React: typeof ReactTypes;

type Locale = Parameters<typeof parseErrorText>[0];
type Flash = (tone: 'success' | 'warning' | 'error', message: string) => void;
type File = { z: Locale; flash: Flash; stack: CodevStack | null; fileName: string; filePath: string };
type Load = { z: Locale; flash: Flash; clear: () => void; setLoading: (loading: boolean) => void; setFile: (file: { stack: CodevStack; fileName: string; filePath: string }) => void };
type Import = File & { checkpoint: () => void; updateDesign: (patch: Partial<SavedDesign>) => void; hasActiveDesign: boolean };
type Library = File & { setLibrary: (coating: Extract<ReturnType<typeof libraryCoating>, { coating: unknown }>['coating']) => void };
type Picked = { fileName?: string; filePath?: string; text: string };
const bridge = () => (window as unknown as { electronAPI: typeof electronApi }).electronAPI;
function failed<T extends { error: string } | object>(result: T): result is Extract<T, { error: string }> {
    return 'error' in result && Boolean(result.error);
}

const { useCallback } = React;

// A .mul is the file CODE V saves with SAV; anything else is read as commands.
const parserFor = (fileName: string) => (/\.mul$/i.test(fileName || '') ? parseCodevMul : parseCodevSeq);

// The text for a reader error about the file, or null for any other error.
const readFailure = (z: Locale, err: unknown) => (err instanceof CodevParseError ? parseErrorText(z, err) : null);

function readPicked(result: Picked, { z, flash, setFile }: Load) {
    const fileName = result.fileName || '';
    const stack = parserFor(fileName)(result.text);
    setFile({ stack, fileName, filePath: result.filePath || '' });
    flash('success', z.loadedFile(fileName, stack.layers.length));
}

async function loadCodevFile({ z, flash, clear, setLoading, setFile }: Load) {
    setLoading(true);
    clear();
    try {
        const result = await bridge().codevPickCoatingFile();
        if (result?.success) readPicked(result as typeof result & Picked, { z, flash, clear, setLoading, setFile });
        else if (!result?.canceled) flash('error', z.errLoad(result?.error || ''));
    } catch (error) {
        flash('error', readFailure(z, error) || z.errLoad((error as { message: string }).message));
    }
    setLoading(false);
}

// The layers of the stack replace one coating of the active design, as one undo
// step, in the order importedLayers gives for that side; the design keeps its
// incident medium, exit medium and substrate. The materials the layers use are
// registered first, in the catalog named after the file, and Undo leaves them
// there. The report adds what the conversion noted, and is then a warning,
// which stays until the next action rather than clearing itself; what the
// reader noted is in the window's notices already. With no design selected the
// window has a placeholder that nothing keeps, so nothing is registered or
// written.
function importStack(args: Import, side: 'front' | 'back') {
    const { z, flash, stack, checkpoint, updateDesign, hasActiveDesign } = args;
    if (!stack) return;
    if (hasActiveDesign === false) {
        flash('error', z.importNoDesign);
        return;
    }
    const built = importedLayers({ ...args, stack }, side, { write: true });
    if (failed(built)) {
        flash('error', built.error);
        return;
    }
    const { layers, catName, warnings } = built;
    const back = side === 'back';
    checkpoint();
    updateDesign(back ? { backLayers: layers } : { frontLayers: layers });
    const notes = warnings
        .filter(warning => !stack.warnings.includes(warning))
        .map(warning => warningText(z, warning));
    const imported = back ? z.importedBack : z.importedFront;
    flash(notes.length ? 'warning' : 'success', [imported(layers.length, catName), ...notes].join(' '));
}

// The Save Coating dialog opens on the stack, or the report says why it cannot.
function openLibraryDialog({ stack, flash, setLibrary, ...args }: Library) {
    if (!stack) return;
    const built = libraryCoating({ stack, ...args });
    if (failed(built)) {
        flash('error', built.error);
        return;
    }
    setLibrary(built.coating);
}

export function useLoadAction(args: Load) {
    return useCallback(() => loadCodevFile(args), [args.z]);
}

/** The import as a function of the side, 'front' or 'back'. */
export function useImportAction(args: Import) {
    const { stack, fileName, filePath, checkpoint, updateDesign, hasActiveDesign, z } = args;
    return useCallback((side: 'front' | 'back') => importStack(args, side),
        [stack, fileName, filePath, checkpoint, updateDesign, hasActiveDesign, z]);
}

/** Open the Save Coating dialog on the stack read, or report why it cannot be saved. */
export function useLibraryAction(args: Library) {
    const { stack, fileName, filePath, z } = args;
    return useCallback(() => openLibraryDialog(args), [stack, fileName, filePath, z]);
}
