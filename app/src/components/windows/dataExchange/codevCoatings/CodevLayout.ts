import { AnalysisWindow, ControlRow } from '../../analysis/chrome/layout.js';
import { ReportAndNotices } from '../chrome/actionStatus.js';
import { TabBtn } from '../chrome/panel.js';
import { SaveCoatingDialog } from '../../design/coatingLibrary/SaveCoatingDialog.js';
import { ExportTab } from './ExportTab.js';
import { ImportTab } from './ImportTab.js';
import { warningText } from './messages.js';
import type * as ReactTypes from 'react';
import type { CodevStack } from '../../../../utils/io/codevCoatingFile.js';
import type { buildCodevSeq } from '../../../../utils/io/codevCoating/serialize.js';
declare const React: typeof ReactTypes;

type Notices = { z: Parameters<typeof warningText>[0]; tab: string; stack: CodevStack | null; exportWarnings: ReturnType<typeof buildCodevSeq>['warnings'] };
type Props = ReactTypes.ComponentProps<typeof ExportTab> & ReactTypes.ComponentProps<typeof ImportTab> & Notices & {
    c: ReactTypes.ComponentProps<typeof ExportTab>['c'] & ReactTypes.ComponentProps<typeof ReportAndNotices>['c'] & ReactTypes.ComponentProps<typeof SaveCoatingDialog>['c'];
    status: ReactTypes.ComponentProps<typeof ReportAndNotices>['status']; setTab: (tab: string) => void;
    library: ReactTypes.ComponentProps<typeof SaveCoatingDialog>['coating']; closeLibrary: () => void; onLibrarySaved: (name: string) => void;
};

const { createElement: h } = React;

const TABS = [['import', 'tabImport'], ['export', 'tabExport']] as const;

/**
 * The window's notices: on the Import tab what the reader noted about the file
 * shown there, on the Export tab what the writer noted about the preview.
 */
export function tabNotices({ z, tab, stack, exportWarnings }: Notices) {
    const warnings = (tab === 'export' ? exportWarnings : stack?.warnings) || [];
    return warnings.map(warning => ({ label: warningText(z, warning), tone: 'warning' as const }));
}

// The tabs, then what the last action did and the notices.
function Controls(props: Props) {
    const { c, t, z, tab, setTab, status } = props;
    return h(ControlRow, { c },
        TABS.map(([id, label]) => h(TabBtn, { key: id, active: tab === id, onClick: () => setTab(id), c }, z[label])),
        h(ReportAndNotices, { c, t, status, notices: tabNotices(props) }),
    );
}

export function CodevLayout(props: Props) {
    const { c, t, tab, library, closeLibrary, onLibrarySaved } = props;
    return h(AnalysisWindow, { c },
        h(Controls, props),
        tab === 'export' ? h(ExportTab, props) : h(ImportTab, props),
        library && h(SaveCoatingDialog, { coating: library, c, t, onClose: closeLibrary, onSaved: onLibrarySaved }),
    );
}
