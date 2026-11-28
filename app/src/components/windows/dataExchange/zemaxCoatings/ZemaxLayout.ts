import { Divider, FieldLabel, NumInput } from '../../analysis/chrome/controls.js';
import { AnalysisWindow, ControlRow } from '../../analysis/chrome/layout.js';
import { ReportAndNotices } from '../chrome/actionStatus.js';
import { TabBtn } from '../chrome/panel.js';
import { SaveCoatingDialog } from '../../design/coatingLibrary/SaveCoatingDialog.js';
import { CoatingsTab } from './CoatingsTab.js';
import { ExportTab } from './ExportTab.js';
import { MaterialsTab } from './MaterialsTab.js';
import type * as ReactTypes from 'react';
import type { libraryCoating } from './coatingLayers.js';
declare const React: typeof ReactTypes;

type Props = ReactTypes.ComponentProps<typeof CoatingsTab> & ReactTypes.ComponentProps<typeof MaterialsTab> & ReactTypes.ComponentProps<typeof ExportTab> & {
    c: ReactTypes.ComponentProps<typeof CoatingsTab>['c'] & ReactTypes.ComponentProps<typeof MaterialsTab>['c'] & ReactTypes.ComponentProps<typeof ExportTab>['c'] & ReactTypes.ComponentProps<typeof ReportAndNotices>['c'] & ReactTypes.ComponentProps<typeof SaveCoatingDialog>['c'];
    tab: string; setTab: (value: string) => void; setRefNm: (value: number | null) => void;
    status: ReactTypes.ComponentProps<typeof ReportAndNotices>['status']; notices: ReactTypes.ComponentProps<typeof ReportAndNotices>['notices'];
    library: Exclude<ReturnType<typeof libraryCoating>, { error: string }> | null;
    closeLibrary: () => void; onLibrarySaved: (name: string) => void;
};

const { createElement: h } = React;

const TABS = [['coatings', 'tabCoatings'], ['materials', 'tabMaterials'], ['export', 'tabExport']] as const;
const TAB_BODY: Record<string, ReactTypes.ComponentType<Props>> = {
    coatings: CoatingsTab, materials: MaterialsTab, export: ExportTab,
};

// The tabs, then λ₀, which converts relative thicknesses both ways and so
// belongs to no one tab, then what the last action did.
function Controls({ c, t, z, tab, setTab, refNm, setRefNm, status, notices }: Props) {
    return h(ControlRow, { c },
        TABS.map(([id, label]) => h(TabBtn, { key: id, active: tab === id, onClick: () => setTab(id), c, tour: `tab-${id}` }, z[label])),
        h(Divider, { c }),
        h(FieldLabel, { c }, z.refWavelength),
        h(NumInput, { value: refNm, onChange: setRefNm, positive: true, step: 10, c, width: 64, title: z.refWaveHint }),
        h(ReportAndNotices, { c, t, status, notices }),
    );
}

export function ZemaxLayout(props: Props) {
    const { c, t, tab, library, closeLibrary, onLibrarySaved } = props;
    return h(AnalysisWindow, { c },
        h(Controls, props),
        h(TAB_BODY[tab] || CoatingsTab, props),
        library && h(SaveCoatingDialog, { coating: library.coating, c, t, onClose: closeLibrary, onSaved: onLibrarySaved }),
    );
}
