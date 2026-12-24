/**
 * Spreadsheet keys. Moving the selection is the shared grid's
 * (ui/grid/gridKeys.js); the rest is a spreadsheet's:
 *
 *   Enter, F2         type into the focused cell; a typed character does too
 *   Delete            editor's delete action (Ctrl+Delete removes rows)
 *   Backspace         empty the selected cells
 *   Insert            insert rows above the selection
 *   Ctrl+C, X, V      copy, cut, paste
 *   Ctrl+Z, Ctrl+Y    undo, redo (Ctrl+Shift+Z redoes too)
 *   F3, Ctrl+F3       undo, redo, as they do in the rest of the app
 *   Ctrl+A            select every cell
 *
 * Chords are read by the character the layout gives, so they work on a
 * Cyrillic keyboard and with Caps Lock on (utils/misc/keyChords.ts).
 */
import { ctrlChordChar } from '../../../utils/misc/keyChords.ts';
import { appShortcutFor } from '../../../utils/misc/appShortcuts.js';
import {
    beginEdit, collapseRange, isPrintableEditKey, isTextControl, moveHorizontal, moveTab, moveVertical,
} from './gridKeys.js';
import { navigationTarget } from './gridModel.js';
import type { useGridSelection } from './useGridSelection.js';
import type { KeyChordEvent } from '../../../utils/misc/keyChords.ts';
type Event = KeyChordEvent & Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target' | 'preventDefault'>;
type ActionName = 'deleteSelection' | 'deleteRows' | 'clear' | 'insertRows' | 'copy' | 'cut' | 'paste' | 'undo' | 'redo' | 'selectAll';
type GridContext = Parameters<typeof moveVertical>[0];
type Context = Omit<GridContext, 'event' | 'rowIdx' | 'colKey' | 'stepTarget' | 'startEdit'> & {
    firstColumn: string; editCell: unknown; focusCell: { rowIdx: number; colKey: string } | null;
    stepFrom: (rowIdx: number, colKey: string, direction: string) => ReturnType<GridContext['stepTarget']>;
    startEdit: (rowIdx: number, colKey: string, value: string | null) => void;
    actions: Partial<Record<ActionName, () => void>>;
};
type KeyContext = Context & GridContext & { event: Event };

// A button can keep focus after opening a tool or exporting data. Undo
// still belongs to this editor. Fields and the grid handle their keys first.
export function spreadsheetHistory(actions: { undo: () => void; redo: () => void }) {
    return (event: Event & { defaultPrevented: boolean }) => {
        if (event.defaultPrevented) return;
        const action = appShortcutFor(event);
        if (action !== 'undo' && action !== 'redo') return;
        event.preventDefault();
        actions[action]();
    };
}

export function editorCombo(event: Event) {
    const chord = ctrlChordChar(event);
    if (chord) return `${event.shiftKey ? 'Ctrl+Shift+' : 'Ctrl+'}${chord}`;
    if (event.key === 'F2') return 'Enter';
    if (event.key === 'F3' && (event.ctrlKey || event.metaKey)) return 'Ctrl+F3';
    return event.key;
}

const run = (name: ActionName) => (ctx: KeyContext) => {
    const action = ctx.actions[name];
    if (!action) return; // A native clipboard event can handle copy, cut or paste.
    ctx.event.preventDefault();
    action();
};

const EDITOR_KEYS: Record<string, (ctx: KeyContext) => void> = {
    ArrowDown: ctx => moveVertical(ctx, 1),
    ArrowUp: ctx => moveVertical(ctx, -1),
    ArrowRight: ctx => moveHorizontal(ctx, 'right'),
    ArrowLeft: ctx => moveHorizontal(ctx, 'left'),
    Tab: moveTab,
    Enter: beginEdit,
    Escape: collapseRange,
    Delete: ctx => run(ctx.actions.deleteSelection && !ctx.event.ctrlKey && !ctx.event.metaKey
        ? 'deleteSelection' : 'deleteRows')(ctx),
    Backspace: run('clear'),
    Insert: run('insertRows'),
    'Ctrl+c': run('copy'),
    'Ctrl+x': run('cut'),
    'Ctrl+v': run('paste'),
    'Ctrl+z': run('undo'),
    'Ctrl+y': run('redo'),
    'Ctrl+Shift+z': run('redo'),
    F3: run('undo'),
    'Ctrl+F3': run('redo'),
    'Ctrl+a': run('selectAll'),
};

/**
 * A key pressed on the table. `ctx` carries the focused cell, the table's row
 * count and column keys, the selection's handlers and the editor's actions.
 * With no cell focused the keys act from the first cell. Keys typed into a
 * cell's editor or another field belong to it, and so do keys on a button in
 * the heading: Enter on + Column adds a column rather than opening a cell.
 */
function editorKeyDown(ctx: Context, event: Event) {
    if (ctx.editCell || isTextControl(event.target) || (event.target as Element | null)?.tagName === 'BUTTON') return;
    const rowIdx = ctx.focusCell?.rowIdx ?? 0;
    const colKey = ctx.focusCell?.colKey ?? ctx.firstColumn;
    const keyCtx: KeyContext = { ...ctx, event, rowIdx, colKey, stepTarget: direction => ctx.stepFrom(rowIdx, colKey, direction) };
    const action = EDITOR_KEYS[editorCombo(event)];
    if (action) action(keyCtx);
    else if (isPrintableEditKey(event) && ctx.rowCount > 0) {
        event.preventDefault();
        ctx.startEdit(rowIdx, colKey, event.key);
    }
}

type Selection = ReturnType<typeof useGridSelection>;
type Actions = Context['actions'] & Pick<Context, 'startEdit' | 'navigate'>;

export function spreadsheetKeys(sel: Selection, columns: string[], rowCount: number, editCell: unknown, actions: Actions) {
    return (event: Event) => editorKeyDown({
        editCell, focusCell: sel.focusCell, rowCount, range: sel.range, firstColumn: columns[0]!,
        stepFrom: (rowIdx, colKey, direction) =>
            navigationTarget({ rowCount, columnsOf: () => columns }, rowIdx, colKey, direction) as ReturnType<Context['stepFrom']>,
        extendTo: sel.extendTo, focusAt: sel.focusAt, collapseRange: sel.collapseRange,
        navigate: actions.navigate, startEdit: actions.startEdit, actions,
    }, event);
}

export function spreadsheetNavigation(sel: Selection, columns: string[], rowCount: number, append: () => void) {
    const first = columns[0]!, last = columns[columns.length - 1]!;
    function selectRows(from: number, to: number) {
        sel.selectRange({ rowIdx: from, colKey: first }, { rowIdx: to, colKey: last });
    }
    function navigate(row: number, col: string, direction: string) {
        const target = navigationTarget({ rowCount, columnsOf: () => columns }, row, col, direction);
        if (target?.focus) sel.focusAt(target.rowIdx, target.colKey!);
        else if (target) sel.place(target.rowIdx, target.colKey!);
        else if (direction === 'down' && row === rowCount - 1) {
            append();
            sel.place(rowCount, col);
        }
        sel.tableRef.current?.focus();
    }
    return {
        navigate,
        selectAll: () => selectRows(rowCount - 1, 0),
        selectColumn: (colKey: string) => sel.selectRange({ rowIdx: rowCount - 1, colKey }, { rowIdx: 0, colKey }),
        selectRow: (row: number, shift: boolean) => selectRows(shift && sel.anchorCell ? sel.anchorCell.rowIdx : row, row),
    };
}
