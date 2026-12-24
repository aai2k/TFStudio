import { useLayoutEffect, useRef, type ClipboardEvent } from 'react';
import { desktopClipboard } from '../../../utils/misc/textClipboard.js';
import type { useGridSelection } from './useGridSelection.js';

type Options = {
    snapshot: object;
    sel: ReturnType<typeof useGridSelection>;
    text: () => string;
    clear: () => void;
    paste: (text: string) => void;
};

// A detached window cannot reliably read the opener's browser clipboard.
// The desktop handles shortcuts through the host. The web demo receives the
// text with the user's clipboard event, without requesting read permission.
export function useSpreadsheetClipboard({ snapshot, sel, text, clear, paste }: Options) {
    const host = desktopClipboard();
    const request = useRef(0);
    // A reply belongs to the draft and selection that requested it. Discard
    // it after a change, another clipboard command, or closing the editor.
    useLayoutEffect(() => () => { request.current++; },
        [snapshot, sel.focusCell, sel.anchorCell, sel.extraCells]);

    async function run<T>(operation: () => Promise<T>, apply?: (value: T) => void) {
        const id = ++request.current;
        let value: T;
        try { value = await operation(); }
        catch { return; }
        if (id === request.current) apply?.(value);
    }

    function onClipboard(event: ClipboardEvent) {
        if (event.target !== event.currentTarget || !event.clipboardData) return;
        event.preventDefault();
        request.current++;
        if (event.type === 'paste') return paste(event.clipboardData.getData('text/plain'));
        event.clipboardData.setData('text/plain', text());
        if (event.type === 'cut') clear();
    }

    return {
        shortcuts: host ? {
            copy: () => run(() => host.writeText(text())),
            cut: () => run(() => host.writeText(text()), clear),
            paste: () => run(() => host.readText(), paste),
        } : {},
        clipboard: { onCopy: onClipboard, onCut: onClipboard, onPaste: onClipboard },
    };
}
