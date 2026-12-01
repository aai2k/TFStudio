import { createWindowSession } from '../../windowSession.js';
import type { CodevStack } from '../../../../utils/io/codevCoatingFile.js';
import type { buildCodevSeq } from '../../../../utils/io/codevCoating/serialize.js';
import type { PreviewInputs } from '../chrome/coatingExportPreview.js';

type Session = {
    tab: string; stack: CodevStack | null; fileName: string; filePath: string; side: string;
    title: string; saveName: string; refNm: number; anglesDeg: number[]; preview: string;
    previewInputs: PreviewInputs | null; exportWarnings: ReturnType<typeof buildCodevSeq>['warnings']; panelWidth: number | null;
};
type Design = { id?: string | number | null; name?: string; referenceWavelength?: number } | null | undefined;

// The CODE V file read on the Import tab belongs to the file rather than to any
// design, so it stays loaded across design switches. The export settings that
// are named after the design or taken from it (title, SAV name, REF) are
// reseeded when another design is selected, and a preview built from the
// previous design is dropped. `panelWidth` is the Import tab's panel width once
// the divider has been dragged.
export const codevCoatingsSession = createWindowSession<Session, Design>({
    tab: 'import',
    stack: null,
    fileName: '',
    filePath: '',
    side: 'front',
    title: '',
    saveName: '',
    refNm: 550,
    anglesDeg: [0],
    preview: '',
    previewInputs: null,
    exportWarnings: [],
    panelWidth: null,
}, {
    onDesignChange: (design) => ({
        title: design?.name || '',
        saveName: design?.name || '',
        refNm: design?.referenceWavelength || 550,
        preview: '',
        previewInputs: null,
        exportWarnings: [],
    }),
});
