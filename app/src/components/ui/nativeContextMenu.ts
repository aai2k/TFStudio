import { useEffect } from 'react';
import { isCtrlChord } from '../../utils/misc/keyChords.js';

const textFields = [
    'textarea', 'input:not([type])', 'input[type=text]', 'input[type=number]', 'input[type=search]',
    'input[type=password]', 'input[type=email]', 'input[type=tel]', 'input[type=url]',
].join(',');

function isTextField(target: HTMLElement | null) {
    return target?.closest?.(textFields) || target?.isContentEditable;
}

function hasNativeCommands(target: HTMLElement) {
    if (isTextField(target)) return true;
    if (target.closest('button, [role=button]')) return false;
    if (target.matches('canvas, img')) return true;
    const selection = target.ownerDocument.getSelection();
    return selection && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(target);
}

// Listen after the tool's own handlers. Only cancel the browser's default action.
function onContextMenu(event: MouseEvent) {
    const target = event.target as HTMLElement | null;
    if (event.defaultPrevented || !target?.closest || hasNativeCommands(target)) return;
    event.preventDefault();
}

// A spreadsheet can claim Ctrl+A first. Outside a field, WebKit would
// otherwise select the whole document, including text from other panes.
function onKeyDown(event: KeyboardEvent) {
    if (!event.defaultPrevented && isCtrlChord(event, 'a') && !isTextField(event.target as HTMLElement | null)) {
        event.preventDefault();
    }
}

export function useNativeContextMenu(doc: Document | undefined) {
    useEffect(() => {
        if (!doc) return;
        doc.addEventListener('contextmenu', onContextMenu);
        doc.addEventListener('keydown', onKeyDown);
        return () => {
            doc.removeEventListener('contextmenu', onContextMenu);
            doc.removeEventListener('keydown', onKeyDown);
        };
    }, [doc]);
}
