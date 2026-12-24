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

// WebKit can start a selection when a drag crosses into a result or editor.
// Check the original element even when selectstart targets the editor.
function guardDragSelection(doc: Document, signal: AbortSignal) {
    let origin: Element | null = null;
    const capture = { capture: true, signal };
    const clear = () => { origin = null; };
    doc.addEventListener('pointerdown', event => { origin = event.target as Element; }, capture);
    doc.addEventListener('pointerup', clear, capture);
    doc.addEventListener('pointercancel', clear, capture);
    doc.defaultView?.addEventListener('blur', clear, { signal });
    doc.addEventListener('selectstart', event => {
        if (origin?.nodeType !== Node.ELEMENT_NODE) return;
        const style = doc.defaultView?.getComputedStyle(origin);
        if (style?.userSelect === 'none' || style?.getPropertyValue('-webkit-user-select') === 'none') {
            event.preventDefault();
        }
    }, { signal });
}

export function useNativeContextMenu(doc: Document | undefined) {
    useEffect(() => {
        if (!doc?.defaultView) return;
        const controller = new doc.defaultView.AbortController();
        const { signal } = controller;
        guardDragSelection(doc, signal);
        doc.addEventListener('contextmenu', onContextMenu, { signal });
        doc.addEventListener('keydown', onKeyDown, { signal });
        return () => controller.abort();
    }, [doc]);
}
