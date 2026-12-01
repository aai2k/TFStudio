import { CodevExportError, CODEV_LIMITS } from '../../../../utils/io/codevCoatingFile.js';
import { UnresolvedDesignMaterialError } from '../../../../utils/materials/designMaterials.js';
import { analysisWavelengths, buildDesignSeq, sideStack } from './exportModel.js';
import { exportErrorText } from './messages.js';
import { useAfterRefreshAll } from '../../../../state/refreshAll.js';
import { matchesPreview, type PreviewInputs } from '../chrome/coatingExportPreview.js';
import type { electronApi } from '../../../../backend/electronApi.js';

type Locale = Parameters<typeof exportErrorText>[0];
type Result = ReturnType<typeof buildDesignSeq>;
type Args = Omit<Parameters<typeof buildDesignSeq>[1], 'wavelengthsNm'> & {
    z: Locale; design: Parameters<typeof buildDesignSeq>[0]; gStart: number; gEnd: number; gStep: number;
    preview: string; previewInputs: PreviewInputs | null; catalogRevision: number; exportWarnings: Result['warnings'];
    flash: (tone: 'success' | 'error', message: string) => void;
    setExport: (preview: string, warnings: Result['warnings'], inputs: PreviewInputs | null) => void;
};
const bridge = () => (window as unknown as { electronAPI: typeof electronApi }).electronAPI;

// The text for a build that failed on the design's data, or null for an error
// that is a fault of the program and has to surface as one.
function buildFailure(z: Locale, err: unknown) {
    if (err instanceof UnresolvedDesignMaterialError) return z.exportUnresolved(err.materialId);
    if (err instanceof CodevExportError) return exportErrorText(z, err);
    return null;
}

function tryBuild({ z, design, side, title, saveName, anglesDeg, refNm }: Args, wavelengthsNm: number[], fail: (message: string) => void) {
    try {
        return buildDesignSeq(design, { side, title, saveName, wavelengthsNm, anglesDeg, refNm });
    } catch (err) {
        const message = buildFailure(z, err);
        if (message === null) throw err;
        fail(message);
        return null;
    }
}

function generatePreview(args: Args, inputs: PreviewInputs) {
    const { z, flash, design, side, gStart, gEnd, gStep, setExport } = args;
    const fail = (message: string) => { flash('error', message); setExport('', [], null); };
    const layerCount = sideStack(design, side).layers.length;
    if (!layerCount) { fail(side === 'back' ? z.nothingToExportBack : z.nothingToExportFront); return; }
    const { count, wavelengthsNm } = analysisWavelengths(gStart, gEnd, gStep);
    if (!wavelengthsNm) { fail(z.errTooManyWavelengths(count, CODEV_LIMITS.wavelengths)); return; }
    const built = tryBuild(args, wavelengthsNm, fail);
    if (!built) return;
    setExport(built.text, built.warnings, inputs);
    flash('success', z.generated(layerCount, built.warnings.length));
}

// The name the SAV line gives the .mul, so the .seq is offered under the same one.
const savName = (text: string) => (/^SAV (\S+)/m.exec(text) || [])[1] || 'coating';

async function savePreview({ z, flash, preview }: Args) {
    if (!preview) return;
    try {
        const result = await bridge().codevSaveCoatingFile(preview, `${savName(preview)}.seq`);
        if (result?.success) flash('success', z.savedFile(result.filePath));
        else if (!result?.canceled) flash('error', z.errSave(result?.error || ''));
    } catch (error) {
        flash('error', z.errSave((error as { message: string }).message));
    }
}

export function useExportActions(args: Args) {
    const { design, catalogRevision, side, title, saveName, gStart, gEnd, gStep, anglesDeg, refNm } = args;
    const inputs = [design, catalogRevision, side, title, saveName, gStart, gEnd, gStep, anglesDeg, refNm];
    const current = matchesPreview(args.previewInputs, inputs);
    const onGenerate = () => generatePreview(args, inputs);
    // A generated text on screen is generated again after Refresh all, from
    // the files just read.
    useAfterRefreshAll(() => {
        if (args.preview) onGenerate();
    });
    return {
        preview: current ? args.preview : '',
        exportWarnings: current ? args.exportWarnings : [],
        onGenerate,
        onSave: () => { if (current) void savePreview(args); },
    };
}
