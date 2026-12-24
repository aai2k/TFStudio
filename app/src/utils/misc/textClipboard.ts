type TextClipboard = Pick<Clipboard, 'readText' | 'writeText'>;
type Host = Window & { electronAPI?: { nativeWindows?: boolean; clipboard?: TextClipboard } };

// Detached tools share the main renderer. Its browser clipboard requires focus
// and can prompt for paste permission, so only the web demo uses it.
export function desktopClipboard(): TextClipboard | undefined {
    return (window as Host).electronAPI?.clipboard;
}

export function textClipboard(view: Window = window): TextClipboard | undefined {
    const host = (window as Host).electronAPI;
    if (host?.nativeWindows || host?.clipboard) return host.clipboard;
    return view.navigator.clipboard;
}
