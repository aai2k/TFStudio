type TextClipboard = Pick<Clipboard, 'readText' | 'writeText'>;

// Detached tools share the main renderer. Its browser clipboard requires focus
// and can prompt for paste permission, so only the web demo uses it.
export function textClipboard(): TextClipboard | undefined {
    const host = window as Window & { electronAPI?: { clipboard?: TextClipboard } };
    return host.electronAPI?.clipboard ?? navigator.clipboard;
}
