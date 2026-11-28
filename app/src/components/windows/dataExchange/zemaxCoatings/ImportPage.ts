import { ImportPage as FileImportPage } from '../chrome/panel.js';
import type { ComponentProps, ReactNode } from 'react';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Props = { c: ComponentProps<typeof FileImportPage>['c']; z: typeof en.zemaxCoatings; loading: boolean; onLoad: () => void; fileName: string; panelWidth: number | null; setPanelWidth: (width: number) => void; section?: ReactNode; children?: ReactNode };

const { createElement: h } = React;

/**
 * A Zemax import tab. Both import tabs read the one loaded file, so each
 * carries the button that opens it.
 *
 *   section   the tab's panel section, under the file panel
 *   children  the right-hand side
 */
export function ImportPage({ c, z, loading, onLoad, fileName, panelWidth, setPanelWidth, section, children }: Props) {
    return h(FileImportPage, {
        c, section, panelWidth, onPanelWidthChange: setPanelWidth,
        file: {
            title: z.fileTitle, label: loading ? z.loading : z.loadBtn,
            onImport: onLoad, loading, fileName, hint: z.fileHint,
        },
    }, children);
}
