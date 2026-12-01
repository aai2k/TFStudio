import { createWindowSession } from '../../windowSession.js';
import type { parseZemaxCoating } from '../../../../utils/io/zemaxCoatingFile.js';
import type { PreviewInputs } from '../chrome/coatingExportPreview.js';

type Session = {
    doc: ReturnType<typeof parseZemaxCoating> | null; fileName: string; filePath: string; tab: string;
    selCoating: number; selRows: Set<number>; thMode: string; scope: string; coatName: string;
    preview: string; previewInputs: PreviewInputs | null; panelWidth: number | null;
};

// The loaded COATING.DAT document and the browsing selections belong to the file
// rather than to any design, so one slot serves every design and the document
// stays loaded until another file replaces it. `selRows` holds positions in
// `doc.materials` rather than names, since a file can define one name twice.
// `panelWidth` is the import tabs' panel width once the divider has been dragged.
export const zemaxCoatingsSession = createWindowSession<Session>({
    doc: null,
    fileName: '',
    filePath: '',
    tab: 'coatings',
    selCoating: -1,
    selRows: new Set(),
    thMode: 'absolute',
    scope: 'used',
    coatName: 'TFSTUDIO_DESIGN',
    preview: '',
    previewInputs: null,
    panelWidth: null,
});
