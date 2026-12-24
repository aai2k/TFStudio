/**
 * The curve editor: a curve's points in a table on one side and plotted on
 * the other, split by a divider, over the window that opened it.
 *
 * Measured Spectra and Measured Ellipsometry open it for a new curve or for
 * one on the design, and Integral Values for a source or detector table. It
 * edits points only. A new curve's conditions, its angle, polarization, side
 * and Δ sign, are set on its card after Apply, as an imported curve's are.
 *
 * Props:
 *   title       the dialog's title
 *   table       the table it opens with (curveTable.js): emptyTable(kind) for
 *               a new curve, tableFromCurve(curve, kind) for one on the
 *               design, tableFromWeights(rows) for a weighting
 *   conditions  what the design's own curve is drawn at, the curve's own or
 *               NEW_CURVE_CONDITIONS (designBackdrop.js)
 *   design      the design drawn behind the points; none for a weighting
 *   blockCount  merit blocks built from the curve, which Apply offers to rebuild
 *   onApply(table, { rebuild })  the table, rows by wavelength; curveApply.js
 *               turns it into curves or a weighting
 *   onCancel()
 *
 * It does not close on a click outside it: a table typed by hand is not
 * something to lose to a stray click.
 */
import { SplitPane } from '../../../docking/SplitPane.js';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { spreadsheetHistory } from '../../../ui/grid/spreadsheetKeys.js';
import { useUnresolvedMaterials } from '../../../../utils/materials/useUnresolvedMaterials.js';
import { resolveEvalMode } from '../../../../utils/physics/optimizer.js';
import { ActionButton, CheckField } from '../../analysis/chrome/controls.js';
import { DialogFrame } from '../../analysis/chrome/dialog.js';
import { useAnalysisEvaluation } from '../../analysis/useAnalysisEvaluation.js';
import { CurveChart } from './CurveChart.js';
import { CurveGrid } from './CurveGrid.js';
import { backdropKey, backdropRequests, designBackdrop } from './designBackdrop.js';
import { EditorToolbar } from './EditorToolbar.js';
import { editorLabels } from './editorLabels.js';
import { editorNotices } from './editorNotices.js';
import { tableCsv } from './tableText.js';
import { useCurveEditor } from './useCurveEditor.js';
import type { ComponentProps, ComponentType, ReactNode } from 'react';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type Editor = ReturnType<typeof useCurveEditor>;
type Labels = ReturnType<typeof editorLabels>;
type Colors = ComponentProps<typeof EditorToolbar>['c'] & ComponentProps<typeof DialogFrame>['c'] & ComponentProps<typeof CurveChart>['c'];
type Translation = typeof en;
type Props = { title: string; table: Parameters<typeof useCurveEditor>[0]['initialTable']; conditions?: Parameters<typeof backdropRequests>[2]; design: Parameters<typeof resolveEvalMode>[0]; blockCount?: number; onApply: Parameters<typeof useCurveEditor>[0]['onApply']; onCancel: () => void; c: Colors; t: Translation };
type Notice = { tone: 'error' | 'warning' | 'info'; text: string };
const Split = SplitPane as ComponentType<Omit<ComponentProps<typeof SplitPane>, 'children'> & { children?: ReactNode }>;

const { createElement: h, Fragment, useMemo } = React;

const SPLIT_CHILDREN = [{ id: 'curve-table' }, { id: 'curve-plot' }];

const TONE_COLOR = { error: (c: Colors) => c.error || '#ef5350', warning: (c: Colors) => c.warning || '#d9a441', info: (c: Colors) => c.textDim };

function Notices({ notices, c }: { notices: Notice[]; c: Colors }) {
    return h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 } },
        notices.map((notice, index) => h('div', {
            key: index, role: notice.tone === 'error' ? 'alert' : 'status',
            style: { color: TONE_COLOR[notice.tone](c), fontSize: 11, lineHeight: 1.4 },
        }, notice.text)));
}

function Footer({ editor, props, notices, c, ce, dt }: { editor: Editor; props: Props; notices: Notice[]; c: Colors; ce: Translation['curveEditor']; dt: Translation['dataTable'] }) {
    const csv = useCsvExport(() => tableCsv(editor.table), () => 'curve.csv');
    return h(Fragment, null,
        h(ExportMenu, {
            c, enabled: editor.table.rows.length > 0, ...csv,
            labels: { export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv, copied: dt.csvCopied, saved: dt.csvSaved },
        }),
        h(Notices, { notices, c }),
        props.blockCount! > 0 && h(CheckField, {
            c, label: ce.rebuild(props.blockCount!), title: ce.rebuildTip, checked: editor.rebuild,
            onChange: () => editor.setRebuild(on => !on),
        }),
        h(ActionButton, { c, label: ce.cancel, onClick: props.onCancel }),
        h(ActionButton, { c, label: ce.apply, onClick: editor.apply }),
    );
}

function TablePane({ editor, labels, c, ce }: { editor: Editor; labels: Labels; c: Colors; ce: Translation['curveEditor'] }) {
    return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 } },
        h(CurveGrid, { editor, labels, c, ce }),
        h('div', { style: { padding: '4px 8px', color: c.textDim, fontSize: 10, flexShrink: 0 } }, ce.hint),
    );
}

export function CurveEditor(props: Props) {
    const { title, conditions, design, onApply, onCancel, c, t } = props;
    const ce = t.curveEditor;
    const editor = useCurveEditor({ initialTable: props.table, onApply, ce });
    const { table } = editor;
    const labels = editorLabels(t, table);
    const missing = useUnresolvedMaterials(design);
    const key = backdropKey(table);
    // The design's own curve behind each column, drawn once the backend answers.
    const requests = useMemo(
        () => backdropRequests(design, table, conditions!, missing),
        // The key says what the requests depend on of the table.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [design, key, conditions, missing]);
    const backdropPayload = useMemo(
        () => ({ design, evalMode: resolveEvalMode(design), requests }),
        [design, requests]);
    const { data: curves } = useAnalysisEvaluation<Parameters<typeof designBackdrop>[1]>(requests.some(Boolean), 'designCurves', backdropPayload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const backdrops = useMemo(() => designBackdrop(table, curves), [key, curves]);
    const notices = editorNotices({ editor, conditions, missing, t }) as Notice[];

    return h(DialogFrame, {
        c, title, onClose: onCancel, closeTitle: ce.cancel,
        onKeyDown: spreadsheetHistory(editor.actions),
        width: 'min(1320px, 96vw)', height: 'min(860px, 90vh)',
        footer: h(Footer, { editor, props, notices, c, ce, dt: t.dataTable }),
    },
        h(EditorToolbar, { editor, labels, c, ce }),
        h('div', { style: { flex: 1, minHeight: 0, display: 'flex' } },
            h(Split, {
                c, onSizesChange: editor.setSizes,
                node: { direction: 'h', sizes: editor.sizes, children: SPLIT_CHILDREN } as unknown as ComponentProps<typeof SplitPane>['node'],
            },
                h(TablePane, { editor, labels, c, ce }),
                h(CurveChart, {
                    table, backdrops, labels, dragOn: editor.dragOn,
                    onDragPoint: editor.actions.dragPoint as ComponentProps<typeof CurveChart>['onDragPoint'],
                    yRange: editor.yRange, onAxisEnds: editor.setYEnds, c,
                }),
            ),
        ),
    );
}
