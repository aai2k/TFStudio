import { ActionButton } from '../../analysis/chrome/controls.js';
import { CenteredMessage, EditorGroupTitle } from '../../analysis/chrome/layout.js';
import { CoatingImportButton } from '../chrome/coatingImportButton.js';
import { ImportPage, PanelSection } from '../chrome/panel.js';
import { LockIcon } from '../../../ui/LockIcon.js';
import { td, th } from '../zemaxCoatings/ui.js';
import { fileNumber } from './fileStack.js';
import type * as ReactTypes from 'react';
import type en from '../../../../constants/locales/en.js';
import type { CodevStack } from '../../../../utils/io/codevCoatingFile.js';
import type { IndexRef } from '../../../../utils/io/codevCoating/mdaCommands.js';
declare const React: typeof ReactTypes;

type Colors = ReactTypes.ComponentProps<typeof ImportPage>['c'] & ReactTypes.ComponentProps<typeof ActionButton>['c'];
type Locale = typeof en.codevCoatings;
type Props = { c: Colors; t: typeof en; z: Locale; stack: CodevStack | null; loading: boolean; onLoad: () => void;
    fileName: string; panelWidth: number | null; setPanelWidth: (width: number) => void;
    design: ReactTypes.ComponentProps<typeof CoatingImportButton>['design']; hasActiveDesign: boolean;
    importCoating: (side: 'front' | 'back') => void; saveToLibrary: () => void };
type StackProps = Omit<Props, 'stack'> & { stack: CodevStack };

const { createElement: h } = React;

// A MIC material by its label, a constant index as CODE V wrote it.
const indexText = (index: IndexRef) => {
    if ('label' in index && index.label != null) return index.label;
    const constant = index as { n: number; k: number };
    return constant.k > 0 ? `n ${constant.n}, k ${constant.k}` : `n ${constant.n}`;
};

const rangeText = (z: Locale, wavelengthsNm: number[]) => {
    if (!wavelengthsNm.length) return '';
    const shown = wavelengthsNm.map(fileNumber);
    return z.wavelengthsValue(shown.length, Math.min(...shown), Math.max(...shown));
};

function SummaryRow({ c, label, value }: { c: Colors; label: string; value: string }) {
    return h('tr', null,
        h('td', { style: { ...td(c), color: c.textDim, whiteSpace: 'nowrap', width: 1 } }, label),
        h('td', { className: 'tf-copyable', style: td(c) }, value),
    );
}

// What the file sets around its layers.
function StackSummary({ c, z, stack, units }: { c: Colors; z: Locale; stack: CodevStack; units: typeof en.units }) {
    const rows: [string, string][] = [
        [z.summaryIncident, indexText(stack.incident)],
        [z.summarySubstrate, indexText(stack.substrate)],
        [z.summaryWavelengths, rangeText(z, stack.wavelengthsNm)],
        [z.summaryAngles, stack.anglesDeg.map(angle => `${angle}°`).join(', ')],
        [z.summaryRef, `${fileNumber(stack.refNm)} ${units.nm}`],
    ];
    return h(PanelSection, { c },
        h('table', { style: { borderCollapse: 'collapse' } },
            h('tbody', null, rows.map(([label, value]) => h(SummaryRow, { key: label, c, label, value })))));
}

function layerRow(layer: CodevStack['layers'][number], index: number, c: Colors) {
    return h('tr', { key: index },
        h('td', { style: { ...td(c), color: c.textDim } }, index + 1),
        h('td', { style: td(c) }, indexText(layer.index)),
        h('td', { style: { ...td(c), textAlign: 'right', fontVariantNumeric: 'tabular-nums' } }, layer.thicknessNm.toFixed(2)),
        h('td', { style: { ...td(c), color: c.textDim } },
            layer.code === 100 ? h(LockIcon, { locked: true, size: 11 }) : null),
    );
}

function LayersTable({ c, z, layers }: { c: Colors; z: Locale; layers: CodevStack['layers'] }) {
    return h('table', { style: { width: '100%', borderCollapse: 'collapse' } },
        h('thead', null, h('tr', null,
            h('th', { style: { ...th(c), width: 30 } }, '#'),
            h('th', { style: th(c) }, z.colMaterial),
            h('th', { style: { ...th(c), textAlign: 'right' } }, z.colThickness),
            h('th', { style: { ...th(c), width: 60 } }, z.colLocked),
        )),
        h('tbody', { className: 'tf-copyable' }, layers.map((layer, index) => layerRow(layer, index, c))),
    );
}

// The stack read, its layers as the file lists them, and what can be done with it.
function StackView({ c, z, stack, fileName, design, hasActiveDesign, importCoating, saveToLibrary }: StackProps) {
    const importProps = { c, z, design, hasActiveDesign };
    return h(React.Fragment, null,
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('div', { style: { fontWeight: 600, fontSize: 12, marginRight: 'auto' } }, stack.title || fileName),
            h(CoatingImportButton, { ...importProps, side: 'front', label: z.importToFront, onClick: () => importCoating('front') }),
            h(CoatingImportButton, { ...importProps, side: 'back', label: z.importToBack, onClick: () => importCoating('back') }),
            h(ActionButton, { c, label: z.saveToLibrary, title: z.saveToLibraryTip, onClick: saveToLibrary }),
        ),
        h(EditorGroupTitle, { c }, z.layersHeader(stack.layers.length)),
        h(LayersTable, { c, z, layers: stack.layers }),
    );
}

/**
 * The panel that opens the file and sums up what it sets, on the left; the
 * layers it holds and their actions, on the right.
 */
export function ImportTab(props: Props) {
    const { c, t, z, stack, loading, onLoad, fileName, panelWidth, setPanelWidth } = props;
    return h(ImportPage, {
        c, panelWidth, onPanelWidthChange: setPanelWidth,
        file: {
            title: z.fileTitle, label: loading ? z.loading : z.openBtn,
            onImport: onLoad, loading, fileName, hint: z.fileHint,
        },
        section: stack && h(StackSummary, { c, z, stack, units: t.units }),
    }, stack ? h(StackView, { ...props, stack }) : h(CenteredMessage, { c, message: z.noFile }));
}
