import { provisionalMerit } from '../../../../../utils/physics/meritDisplay.js';
import { useIntegralPresets } from '../../../../../utils/physics/integralValues.js';
import { ContextMenu } from '../../../../ui/ContextMenu.js';
import { tablerIcon } from '../../../../ui/tablerIcons.js';
import { TblBtn } from './CellControls.js';
import { renderOperandRow } from './OperandRows.js';
import { observeResize } from '../../../../ui/observeResize.js';
import { rowWindow, scrollToRow } from './rowWindow.js';
import { useTableContextMenu } from './useTableContextMenu.js';
import { useMFTableSelection } from './useTableSelection.js';
import { rowsOfSelection } from './selectionModel.js';
import { deleteSelectedRows } from './tableKeyboard.js';
import {
    colLabel, columnPercent, dynamicHeaderLabels, tableColumns, tableWidth,
} from './operandViewModel.js';
import { shownContributions, shownValues } from './tableEnvironments.js';
import type { CSSProperties, ReactNode, RefObject, UIEvent } from 'react';
import type en from '../../../../../constants/locales/en.js';
import type { TableEnvironments } from './tableEnvironments.js';
import type { Palette } from '../../../../../constants/colorPalettes.js';
declare const React: typeof import('react');
type SelectionProps = Parameters<typeof useMFTableSelection>[0];
type Selection = ReturnType<typeof useMFTableSelection>;
type Operand = SelectionProps['operands'][number];
type Colors = Palette;
type Words = typeof en;
type Notice = { label: string; detail?: string };
type Groups = Parameters<typeof shownValues>[1];
type Props = Omit<SelectionProps, 'operands' | 'onAdd' | 'integralPresets'> & { operands: (Parameters<typeof renderOperandRow>[1] & { weight?: number })[]; onAdd: (items: Parameters<SelectionProps['onAdd']>[0] | null, index: number) => void;
    computed: unknown[]; evaluationErrors?: unknown[]; bandLevels?: unknown[]; provisional?: Parameters<typeof provisionalMerit>[1];
    environments?: TableEnvironments | null; environmentValues?: Groups; noOperandsMsg?: string; notices?: Notice[];
    onClear?: () => void; onMoveUp: () => void; onMoveDown: () => void; showToolbar?: boolean; toolbarStart?: ReactNode; c: Colors; t: Words };
type RowTable = Parameters<typeof deleteSelectedRows>[0];
type Toolbar = Pick<Selection, 'selIds' | 'setSelIds' | 'focusCell' | 'range' | 'extraCells' | 'clearCells' | 'focusAfterRemoval'>
    & Pick<Props, 'operands' | 'onAdd' | 'onDelete' | 'onClear' | 'onMoveUp' | 'onMoveDown' | 'c' | 't' | 'toolbarStart'> & { primarySel: string | null | undefined };
type HeaderColumn = ReturnType<typeof tableColumns>[number];
type HeaderLabels = ReturnType<typeof dynamicHeaderLabels>;
type RowContext = Parameters<typeof renderOperandRow>[0];

const { createElement: h, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } = React;

function pickHeaderOp(operands: Operand[], focusCell: Selection['focusCell'], primarySelection: string | null | undefined) {
    if (focusCell && operands[focusCell.rowIdx]) return operands[focusCell.rowIdx];
    if (primarySelection) {
        const selected = operands.find(op => op.id === primarySelection);
        if (selected) return selected;
    }
    return operands[0] || null;
}

function computeInsertIndex(operands: Operand[], selectedIds: Set<string>, focusCell: Selection['focusCell']) {
    let maxIndex = -1;
    operands.forEach((op, index) => {
        if (selectedIds.has(op.id) && index > maxIndex) maxIndex = index;
    });
    if (maxIndex < 0 && focusCell) maxIndex = focusCell.rowIdx;
    return maxIndex < 0 ? operands.length : maxIndex + 1;
}

// A stretch of table standing in for the rows above or below the window. The
// height goes on the row: a cell with nothing in it would collapse.
function spacerRow(key: string, height: number, span: number) {
    return h('tr', { key, style: { height } },
        h('td', { colSpan: span, style: { padding: 0, border: 'none' } }));
}

/**
 * The scroller's position and visible height, which together decide the rows to
 * build. The height is read before paint so the first frame already fills the
 * pane, and again whenever the pane changes size; the identity check keeps a
 * horizontal divider drag, which changes the width and not the height, from
 * re-rendering the table at all.
 */
function useScrollViewport(scrollRef: RefObject<HTMLDivElement | null>) {
    const [viewport, setViewport] = useState({ top: 0, height: 0 });
    const read = useCallback((element: HTMLDivElement | null) => {
        if (!element) return;
        setViewport(current =>
            current.top === element.scrollTop && current.height === element.clientHeight
                ? current
                : { top: element.scrollTop, height: element.clientHeight });
    }, []);
    useLayoutEffect(() => {
        const element = scrollRef.current;
        if (!element) return undefined;
        read(element);
        const observer = observeResize(element, () => read(element));
        return () => observer?.disconnect();
    }, [read, scrollRef]);
    return [viewport, useCallback((event: UIEvent<HTMLDivElement>) => read(event.currentTarget), [read])] as const;
}

// The λ Start, λ End and flag headers change with the selected row's operand
// type, so they carry a title and clip: a label wider than its column would
// otherwise overflow into the next one. Over a search step the title spells out
// the levels, and over a colour row's ILL-OBS it names the illuminant and the
// observer. On a design with environments the value column names the
// environment it reads. Widths come from the colgroup, not from here.
const DYNAMIC_HEADERS = new Set(['lambdaStart', 'lambdaEnd', 'flag']);
function headerText(col: HeaderColumn, dynamicLabels: HeaderLabels, te: Words['meritFunctionEditor'], environments: TableEnvironments | null) {
    if (col.key === 'current' && environments) {
        const { number, name } = environments.current;
        return { label: te.currentIn(number), title: te.currentInTip(number, name) };
    }
    const label = DYNAMIC_HEADERS.has(col.key) ? dynamicLabels[col.key as keyof HeaderLabels] : colLabel(col, te.cols);
    const spelled = ({ flag: [te.cols.step, te.stepFlagTip], lambdaEnd: [te.cols.illObs, te.illObsTip] } as Record<string, string[] | undefined>)[col.key];
    return { label, title: spelled && label === spelled[0] ? spelled[1] : label };
}
function headerCell(col: HeaderColumn, dynamicLabels: HeaderLabels, style: CSSProperties, te: Words['meritFunctionEditor'], environments: TableEnvironments | null) {
    const { label, title } = headerText(col, dynamicLabels, te, environments);
    return h('th', {
        key: col.key, title,
        style: { ...style, overflow: 'hidden', textOverflow: 'ellipsis' },
    }, label);
}

/**
 * The rows to build: the window over the operands, with a run of empty space
 * standing in for what is above and below it.
 */
function tableBody(rowContext: RowContext, view: ReturnType<typeof rowWindow>, noOperandsMsg: string | undefined, span: number) {
    const { operands, c } = rowContext;
    if (operands.length === 0) {
        return h('tr', null, h('td', {
            colSpan: span,
            style: { padding: 16, textAlign: 'center', color: c.textDim, fontSize: 12 },
        }, noOperandsMsg || 'No operands.'));
    }
    return [
        view.padTop > 0 ? spacerRow('pad-top', view.padTop, span) : null,
        ...operands.slice(view.from, view.to + 1).map((op, offset) =>
            renderOperandRow(rowContext, op, view.from + offset)),
        view.padBottom > 0 ? spacerRow('pad-bottom', view.padBottom, span) : null,
    ];
}

// A toolbar button face: an icon, then its text. Block-level flex, so the
// button lays it out without a line box and keeps the height of a text button.
function iconLabel(icon: string, text: string) {
    return h('span', { style: { display: 'flex', alignItems: 'center', gap: 4 } }, tablerIcon(icon, 12), text);
}

export function tableToolbar(options: Toolbar) {
    const {
        operands, selIds, setSelIds, focusCell, range, extraCells, clearCells, focusAfterRemoval,
        primarySel, toolbarStart, onAdd, onDelete, onClear, onMoveUp, onMoveDown, c, t,
    } = options;
    const te = t?.meritFunctionEditor || {};
    const rowTable: Omit<RowTable, 'environments'> = {
        operands, selectedIds: selIds, focusCell, range, extraCells, onDelete, setSelIds, clearCells, focusAfterRemoval,
    };
    const deletable = rowsOfSelection(operands, rowTable);
    return h('div', {
        style: {
            display: 'flex', alignItems: 'center', gap: 4, padding: '4px 6px',
            borderTop: `1px solid ${c.border}`, background: c.panel, flexShrink: 0,
        },
    },
        toolbarStart,
        toolbarStart && h('span', { style: { width: 1, height: 16, background: c.border, margin: '0 4px' } }),
        h(TblBtn, {
            label: iconLabel('plus', te.addOperand || 'Add'),
            onClick: () => onAdd(null, computeInsertIndex(operands, selIds, focusCell)),
            c,
        }),
        h(TblBtn, {
            label: iconLabel('trash', te.deleteOperand || 'Delete'), onClick: () => (deleteSelectedRows as (table: Omit<RowTable, 'environments'>) => boolean)(rowTable),
            disabled: deletable.length === 0, c,
        }),
        h(TblBtn, { label: tablerIcon('arrow-up', 14), onClick: onMoveUp, disabled: !primarySel, c }),
        h(TblBtn, { label: tablerIcon('arrow-down', 14), onClick: onMoveDown, disabled: !primarySel, c }),
        onClear && h(TblBtn, {
            label: te.clearTable || 'Clear',
            onClick: () => onClear(), disabled: operands.length === 0, c,
            title: te.clearTableTip || 'Remove all operands from the table',
        }),
        selIds.size > 1 && h('span', {
            style: { fontSize: 10, color: c.textDim, marginLeft: 4 },
        }, te.selectedRows?.(selIds.size)),
    );
}

// A notice strip is styled like the analysis windows' material-range banner: the
// theme's text colour on a faint tint of its warning colour, which itself goes
// only on the ⚠ and the line under the strip. Words in the warning colour are
// too faint to read on a light theme.
function noticeStrip(notice: Notice, key: number, c: Colors) {
    return h('div', {
        key,
        title: notice.detail || notice.label,
        style: {
            display: 'flex', gap: 6, padding: '4px 8px', flexShrink: 0, fontSize: 10,
            color: c.text, background: c.warning + '14',
            borderBottom: `1px solid ${c.warning}`,
        },
    },
        h('span', { style: { color: c.warning } }, '⚠'),
        h('div', null,
            notice.label,
            notice.detail && h('div', {
                style: { marginTop: 2, opacity: 0.85, whiteSpace: 'pre-line' },
            }, notice.detail)),
    );
}

// The values the rows show and each row's share of MF²; on a design with
// environments, the current environment's values and the shares over every
// environment (tableEnvironments.js). Derived here rather than passed in:
// every caller already hands over the operands and their values, which is all
// a share of the merit needs, and deriving it keeps the column from
// disagreeing with the table.
function useShownValues({ operands, computed, evaluationErrors, bandLevels, environments, environmentValues }: { operands: Operand[]; computed: unknown[]; evaluationErrors: unknown[]; bandLevels: unknown[]; environments: TableEnvironments | null; environmentValues: Groups }) {
    const shown = useMemo(
        () => shownValues(environments, environmentValues, { computed, errors: evaluationErrors, bandLevels }),
        [environments, environmentValues, computed, evaluationErrors, bandLevels],
    );
    const contributions = useMemo(
        () => shownContributions(environments, environmentValues, operands, computed),
        [environments, environmentValues, operands, computed],
    );
    const largestContribution = useMemo(
        () => contributions.reduce<number>((largest, value) => Math.max(largest, value || 0), 0),
        [contributions],
    );
    return { shown, contributions, largestContribution };
}

/**
 * The merit table of the Merit Function Editor and the Refinement window.
 * `environments` (tableEnvironments.js) is given on a design with more than
 * one environment, with `environmentValues`, the environments of the merit
 * values: the table then has an Env column after Type, and its value column
 * reads the current environment.
 */
export function MFTable(props: Props) {
    const {
        operands, computed, evaluationErrors = [], bandLevels = [], provisional = null,
        environments = null, environmentValues = null,
        selectedId, noOperandsMsg, notices = [],
        onSelect, onEdit, onEditMany, onAdd, onInsertAt,
        onDuplicate, onDelete, onClear, onMoveUp, onMoveDown, showToolbar = true, toolbarStart = null, c, t,
    } = props;
    const integralPresets = useIntegralPresets();
    const columns = tableColumns(!!environments);
    const {
        selIds, setSelIds, focusCell, setFocusCell, editCell, setEditCell, tableRef,
        range, extraCells, clearCells, focusAfterRemoval, rowsAreCurrent,
        isMathPct, selectRow: handleSelectRow, focusAt: handleFocusAt,
        pressCell, beginDrag, dragOver,
        startEdit: handleStartEdit, commitEdit: handleCommitEdit,
        navigate: handleNavigate, leaveComment, onEdit: handleEdit, onKeyDown,
    } = useMFTableSelection({
        operands, integralPresets, environments,
        selectedId, onSelect, onEdit, onEditMany, onDelete, onInsertAt, onDuplicate, onAdd,
    });

    const thStyle: CSSProperties = {
        padding: '2px 4px', textAlign: 'left', fontSize: 10,
        color: c.textDim, fontWeight: 600, letterSpacing: '0.03em',
        borderBottom: `1px solid ${c.border}`, userSelect: 'none',
        whiteSpace: 'nowrap', position: 'sticky', top: 0, background: c.panel, zIndex: 1,
    };
    // The row the move buttons act on: the one selected row, or the focused
    // cell's row.
    const primarySel = selIds.size === 1 ? [...selIds][0]
        : selIds.size === 0 && focusCell ? (operands[focusCell.rowIdx]?.id ?? null)
        : null;
    const cols = t.meritFunctionEditor.cols;
    const dynamicLabels = dynamicHeaderLabels(pickHeaderOp(operands, focusCell, primarySel), cols);
    const { shown, contributions, largestContribution } = useShownValues({
        operands, computed, evaluationErrors, bandLevels, environments, environmentValues,
    });
    // Every share moves with the MF, so the shares are marked when it is.
    const shareProvisional = useMemo(() => (provisionalMerit as (rows: { weight?: number }[], marks: boolean[] | null | undefined) => boolean)(operands, provisional), [operands, provisional]);
    const rowContext = {
        computed: shown.computed, evaluationErrors: shown.errors, bandLevels: shown.bandLevels, scoredHere: 'scored' in shown ? shown.scored : undefined,
        provisional, shareProvisional, contributions, largestContribution,
        selIds, focusCell, editCell, range, extraCells,
        operands, integralPresets, environments, isMathPct, c, t,
        onEdit: handleEdit, selectRow: handleSelectRow, focusAt: handleFocusAt,
        pressCell, beginDrag, dragOver, startEdit: handleStartEdit,
        commitEdit: handleCommitEdit, navigate: handleNavigate, leaveComment, setEditCell, setFocusCell,
    };
    const scrollRef = useRef<HTMLDivElement>(null);
    const headRef = useRef<HTMLTableSectionElement>(null);
    const [viewport, onScroll] = useScrollViewport(scrollRef);
    const view = rowWindow(operands.length, viewport.top, viewport.height);

    // Arrow keys move a focused cell that may be outside the window, and a row
    // that is not built cannot be scrolled to by the browser, so the scroller is
    // moved to it. The sticky header covers the top of the scroller and is
    // measured rather than assumed, since its text scales with the theme.
    const focusRow = focusCell?.rowIdx;
    useEffect(() => {
        const element = scrollRef.current;
        if (!element || focusRow == null) return;
        const wanted = scrollToRow(
            focusRow, element.scrollTop, element.clientHeight,
            headRef.current?.offsetHeight || 0);
        if (wanted != null) element.scrollTop = wanted;
    }, [focusRow]);

    const contextMenu = useTableContextMenu({
        operands, integralPresets, environments, rowsAreCurrent,
        selIds, setSelIds, focusCell, range, extraCells, clearCells, focusAfterRemoval,
        focusAt: handleFocusAt, selectRow: handleSelectRow, setFocusCell,
        onAdd, onInsertAt, onDuplicate, onDelete, onEdit: handleEdit, onEditMany,
        commitEdit: handleCommitEdit, isMathPct,
        te: t?.meritFunctionEditor || {},
    });

    return h('div', {
        ref: tableRef,
        tabIndex: 0,
        onKeyDown,
        onContextMenu: contextMenu.onContextMenu,
        style: {
            display: 'flex', flexDirection: 'column', height: '100%',
            overflow: 'hidden', outline: 'none',
        },
    },
        contextMenu.menu && h(ContextMenu, {
            x: contextMenu.menu.x, y: contextMenu.menu.y, items: contextMenu.items, c, dense: true,
            onClose: contextMenu.closeMenu, ariaLabel: t?.meritFunctionEditor?.contextMenu?.title,
        }),
        // Conditions on the table as a whole, one strip each: a phase operand
        // scored on one side of a total-mode design, targets reaching past a
        // material's data. `detail` carries the lines that qualify the label.
        notices.map((notice, index) => noticeStrip(notice, index, c)),
        h('div', { ref: scrollRef, onScroll, style: { flex: 1, overflow: 'auto', minHeight: 0 } },
            // The table spans its container so the rows reach the right edge of
            // the window, and the columns keep their relative widths at any
            // size. Below TABLE_W it stops shrinking and scrolls instead, so a
            // narrow dock cannot squeeze a column down to nothing.
            h('table', {
                style: {
                    borderCollapse: 'collapse', tableLayout: 'fixed',
                    width: '100%', minWidth: tableWidth(columns),
                    fontSize: 11, fontFamily: 'system-ui, -apple-system, sans-serif',
                },
            },
                h('colgroup', null, columns.map(col => h('col', {
                    key: col.key, style: { width: columnPercent(col, columns) },
                }))),
                h('thead', { ref: headRef },
                    h('tr', null, columns.map(col =>
                        headerCell(col, dynamicLabels, thStyle, t.meritFunctionEditor, environments))),
                ),
                h('tbody', null, tableBody(rowContext as RowContext, view, noOperandsMsg, columns.length)),
            ),
        ),
        showToolbar && tableToolbar({
            operands, selIds, setSelIds, focusCell, range, extraCells, clearCells, focusAfterRemoval,
            primarySel, toolbarStart, onAdd, onDelete, onClear, onMoveUp, onMoveDown, c, t,
        }),
    );
}
