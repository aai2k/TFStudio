// Shared Excel-like row-shortcut hook for any tabular row list
// (Design Editor layer table, Merit Function Editor operand table,
// Specification qualifier table, etc.).
//
// Keys handled (when the host container has DOM focus):
//   Insert        — insert a new row ABOVE the focused row
//   Shift+Insert  — insert a new row BELOW the focused row
//   Delete        : delete the focused row(s); no-op if the focused row is
//                   locked, with optional onBlockedDelete() flash
//   Ctrl+D        — duplicate the focused row(s) BELOW
//   Arrow keys    — optional host-provided row/column navigation
//   Shift+Arrow   — same, extending the selection instead of replacing it
//   Enter / F2    — optional host-provided cell activation
//   0-9 . , -     — the same activation, seeded with the typed character
//   Ctrl+C / V    — optional host-provided copy and paste
//
// The host owns rows + focus + selection state; this hook only routes
// keys to the host-provided callbacks. To enable, attach the returned
// `onKeyDown` to a `tabIndex: 0` element and ensure the focused row
// belongs to that element's keyboard scope (don't bubble Insert/Delete
// out of unrelated focused inputs — the hook auto-ignores events that
// originated inside <input>/<textarea>/<select> or contentEditable).

import { isCtrlChord, isEditingInside } from '../utils/misc/keyChords.ts';

import type { KeyboardEvent } from 'react';
declare const React: typeof import('react');
type Row = { locked?: unknown };
type Options<T extends Row> = {
    focusIdx?: number | null; rows?: T[] | null; isLocked?: (row: T) => boolean;
    onInsertAbove?: (index: number) => void; onInsertBelow?: (index: number) => void;
    onDelete?: (index: number) => void; onDuplicate?: (index: number) => void; onBlockedDelete?: () => void;
    onMoveFocus?: (direction: number, options: { extend: boolean }) => void;
    onMoveColumn?: (direction: number, options: { extend: boolean }) => void;
    onActivate?: (index: number | null | undefined, character?: string) => void;
    onCopy?: () => void; onPaste?: () => void; enabled?: boolean;
};
const { useCallback } = React;

/**
 * Whether `e` is a bare character that should open the focused cell's editor
 * on that character, the way typing into a spreadsheet cell does.
 *
 * Restricted to what a number can start with: digits, a minus sign, and either
 * decimal separator — the numpad decimal key sends a comma under a Russian or
 * German layout, and the cells parse both. A letter is left alone rather than
 * opening an editor that would reject the very character it was opened with.
 * Modifiers are excluded because a chord is a shortcut, not typing.
 */
function isCellEntryChar(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key.length !== 1) return false;
    return (e.key >= '0' && e.key <= '9') || e.key === '.' || e.key === ',' || e.key === '-';
}

function insertRowKey<T extends Row>(e: KeyboardEvent, { focusIdx, rows, onInsertAbove, onInsertBelow }: Options<T>) {
    e.preventDefault();
    const haveFocus = focusIdx != null && focusIdx >= 0;
    const at = haveFocus ? focusIdx : (rows ? rows.length - 1 : -1);
    if (e.shiftKey) {
        onInsertBelow && onInsertBelow(at);
    } else {
        onInsertAbove && onInsertAbove(at);
    }
}

function deleteRowKey<T extends Row>(e: KeyboardEvent, { focusIdx, rows, isLocked, onDelete, onBlockedDelete }: Options<T> & { isLocked: (row: T) => boolean }) {
    const haveFocus = focusIdx != null && focusIdx >= 0;
    if (!haveFocus) return;
    const row = rows ? rows[focusIdx] : null;
    if (row && isLocked(row)) {
        e.preventDefault();
        onBlockedDelete && onBlockedDelete();
        return;
    }
    e.preventDefault();
    onDelete && onDelete(focusIdx);
}

function duplicateRowKey<T extends Row>(e: KeyboardEvent, { focusIdx, onDuplicate }: Options<T>) {
    const haveFocus = focusIdx != null && focusIdx >= 0;
    if (!haveFocus) return;
    e.preventDefault();
    onDuplicate && onDuplicate(focusIdx);
}

// opts:
//   focusIdx        : number | null   (index into rows; -1/null = none)
//   rows            : array           (used only for length / locked check)
//   isLocked(row)   : optional        (default: row.locked === true)
//   onInsertAbove(focusIdx)
//   onInsertBelow(focusIdx)
//   onDelete(focusIdx)                // host decides single vs multi-select
//   onDuplicate(focusIdx)
//   onBlockedDelete()  : optional     // called when the focused row is locked
//   enabled         : optional bool   (default true)
export function useTableShortcuts<T extends Row>(opts?: Options<T> | null) {
    const {
        focusIdx,
        rows,
        isLocked = (r: T) => !!(r && r.locked),
        onInsertAbove,
        onInsertBelow,
        onDelete,
        onDuplicate,
        onBlockedDelete,
        onMoveFocus,
        onMoveColumn,
        onActivate,
        onCopy,
        onPaste,
        enabled = true,
    } = opts || {};

    const onKeyDown = useCallback((e: KeyboardEvent) => {
        if (!enabled || isEditingInside(e)) return;

        if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && onMoveFocus) {
            e.preventDefault();
            // Shift extends from the anchor rather than moving a single
            // selection, matching what Shift-click already does.
            return onMoveFocus(e.key === 'ArrowUp' ? -1 : 1, { extend: e.shiftKey });
        }

        if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && onMoveColumn) {
            e.preventDefault();
            return onMoveColumn(e.key === 'ArrowLeft' ? -1 : 1, { extend: e.shiftKey });
        }

        if ((e.key === 'Enter' || e.key === 'F2') && onActivate) {
            e.preventDefault();
            return onActivate(focusIdx);
        }

        // Typing a digit starts the edit and becomes the cell's new content;
        // Enter and F2 open the editor on the existing value instead, so
        // replacing a number and correcting one digit stay separate gestures.
        if (onActivate && isCellEntryChar(e)) {
            e.preventDefault();
            return onActivate(focusIdx, e.key);
        }

        if (isCtrlChord(e, 'c') && onCopy) {
            e.preventDefault();
            return onCopy();
        }

        if (isCtrlChord(e, 'v') && onPaste) {
            e.preventDefault();
            return onPaste();
        }

        if (e.key === 'Insert') {
            return insertRowKey(e, { focusIdx, rows, onInsertAbove, onInsertBelow });
        }

        if (e.key === 'Delete') {
            return deleteRowKey(e, { focusIdx, rows, isLocked, onDelete, onBlockedDelete });
        }

        // Ctrl+D — duplicate (note: in Chromium this is "Bookmark this page",
        // which is suppressed inside Electron BrowserWindows anyway).
        if (isCtrlChord(e, 'd')) {
            return duplicateRowKey(e, { focusIdx, onDuplicate });
        }
    }, [enabled, focusIdx, rows, isLocked, onInsertAbove, onInsertBelow, onDelete,
        onDuplicate, onBlockedDelete, onMoveFocus, onMoveColumn, onActivate, onCopy, onPaste]);

    return { onKeyDown };
}
