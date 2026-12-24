import { Spreadsheet } from '../../../ui/grid/Spreadsheet.js';
import { X_KEY, cellText, columnIndex, gridFor } from './curveTable.js';
import { TableHead, columnLayout } from './TableHead.js';
import { valueProblem, xProblem } from './units.js';
import type { ComponentProps } from 'react';
import type { Table } from './curveTable.js';
import type { useCurveEditor } from './useCurveEditor.js';
import type { editorLabels } from './editorLabels.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type Editor = ReturnType<typeof useCurveEditor>;
type Colors = ComponentProps<typeof TableHead>['c'] & { bg: string; error?: string };
type Props = { editor: Editor; labels: ReturnType<typeof editorLabels>; c: Colors; ce: typeof en.curveEditor };

const { createElement: h } = React;

function cellProblem(table: Table, colKey: string, value: number) {
    if (colKey === X_KEY) return xProblem(value);
    const column = table.columns[columnIndex(colKey) - 1];
    return valueProblem(column!.quantity, column!.unit, value);
}

export function CurveGrid({ editor, labels, c, ce }: Props) {
    const { table } = editor;
    const layout = columnLayout(table, labels, ce);
    return h(Spreadsheet<number[]>, {
        editor, c, rows: table.rows, grid: gridFor(table), layout, fillTip: ce.fillHandleTip, ...editor.clipboard,
        renderHead: headRef => h(TableHead, { editor, labels, c, ce, headRef }),
        cellText: (row, key) => cellText(row[columnIndex(key)]!),
        problem: (row, key) => {
            const issue = cellProblem(table, key, row[columnIndex(key)]!);
            return issue ? ce.cellProblems[issue] : null;
        },
        trailing: layout.adds ? () => null : undefined,
    });
}
