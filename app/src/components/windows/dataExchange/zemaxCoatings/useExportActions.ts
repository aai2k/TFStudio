import { UnresolvedDesignMaterialError } from '../../../../utils/materials/designMaterials.js';
import { buildCoatingText } from './model.js';
import { useAfterRefreshAll } from '../../../../state/refreshAll.js';
import { matchesPreview, type PreviewInputs } from '../chrome/coatingExportPreview.js';
import type en from '../../../../constants/locales/en.js';
import type { electronApi } from '../../../../backend/electronApi.js';
type Args = Parameters<typeof buildCoatingText>[0] & { z: typeof en.zemaxCoatings; preview: string;
    previewInputs: PreviewInputs | null; catalogRevision: number;
    flash: (tone: 'success' | 'error', message: string) => void;
    setPreview: (value: string, inputs: PreviewInputs | null) => void };
const bridge = () => (window as unknown as { electronAPI: typeof electronApi }).electronAPI;

// The window writes the front coating.
function generatePreview(args: Args, inputs: PreviewInputs) {
    const { z, flash, design, setPreview } = args;
    if (!(design.frontLayers || []).length) {
        flash('error', z.nothingToExport);
        setPreview('', null);
        return;
    }
    let built;
    try {
        built = buildCoatingText({ ...args, side: 'front' });
    } catch (err) {
        if (!(err instanceof UnresolvedDesignMaterialError)) throw err;
        flash('error', z.exportUnresolved(err.materialId));
        setPreview('', null);
        return;
    }
    setPreview(built.text, inputs);
    flash('success', z.generated(built.materials.length, built.coating.layers.length));
}

async function savePreview({ z, flash, preview }: Args) {
    if (!preview) return;
    try {
        const result = await bridge().zemaxSaveCoatingFile(preview, 'COATING.DAT');
        if (result?.success) flash('success', z.savedFile(result.filePath));
        else if (!result?.canceled) flash('error', z.errSave(result?.error || ''));
    } catch (error) {
        flash('error', z.errSave((error as { message: string }).message));
    }
}

export function useExportActions(args: Args) {
    const { design, catalogRevision, gStart, gEnd, gStep, scope, coatName, thMode, refNm } = args;
    const inputs = [design, catalogRevision, gStart, gEnd, gStep, scope, coatName, thMode, refNm];
    const current = matchesPreview(args.previewInputs, inputs);
    const onGenerate = () => generatePreview(args, inputs);
    // A generated text on screen is generated again after Refresh all, from
    // the files just read.
    useAfterRefreshAll(() => {
        if (args.preview) onGenerate();
    });
    return {
        preview: current ? args.preview : '',
        onGenerate,
        onSave: () => { if (current) void savePreview(args); },
    };
}
