import { SplitPane } from '../../../docking/SplitPane.js';
import { ActionButton, SolidButton, ToggleButton } from '../../analysis/chrome/controls.js';
import { AnalysisWindow, ControlRow, PlotArea } from '../../analysis/chrome/layout.js';
import { appShortcutFor } from '../../../../utils/misc/appShortcuts.js';
import { UnsavedDot } from '../../../ui/ExplorerRow.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { observeResize } from '../../../ui/observeResize.js';
import { CodeEditor } from './codeEditor.js';
import { ScriptFileIcon } from './ScriptFileIcon.js';
import { ScriptLibrary } from './ScriptLibrary.js';
import { useScriptListing } from './useScriptListing.js';
import { withExtension } from './scriptLanguage.js';
import { outputText } from './output.js';
import type { useActionStatus } from '../../dataExchange/chrome/actionStatus.js';
import type { ScriptFiles } from './useScriptFiles.js';
import type { ScriptApi } from './useScriptRun.js';
import type { BuiltinScript } from './builtins.js';
import type { OutputLine } from '../../../../backend/scriptConsole.js';
import type { ScriptSession } from './sessionState.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { DockSplit } from '../../../docking/treeUtils.js';

declare const React: typeof import('react');
type Words = typeof en.scriptConsole;
type LayoutProps = {
    c: Palette; t: typeof en; z: Words; session: ScriptSession;
    status: ReturnType<typeof useActionStatus>['status'];
    running: boolean; runStatus: string; files: ScriptFiles; api?: ScriptApi; example?: BuiltinScript;
    onRun: () => void; onStop: () => void;
    onLibraryOpen: (open: boolean) => void; onLibraryTab: (tab: ScriptSession['libraryTab']) => void;
    onTextChange: (text: string) => void;
    onSizesChange: (sizes: number[]) => void;
};

const { createElement: h, useEffect, useLayoutEffect, useMemo, useRef, useState } = React;

const SPLIT_CHILDREN: DockSplit['children'] = [
    { type: 'tabs', id: 'script-editor', tabs: [], activeTab: 0 },
    { type: 'tabs', id: 'script-output', tabs: [], activeTab: 0 },
];
const TEXT_FONT = 'ui-monospace, Consolas, monospace';
const LIBRARY_MIN_WIDTH = 600;
// How near the end of the output counts as at the end, in px: a wheel step
// seldom lands on the last pixel.
const AT_END_SLACK_PX = 4;

// Handle file shortcuts across the console before they reach the document's
// design shortcuts. CodeMirror owns undo, redo and Find Next (Ctrl+G).
const EDITOR_KEEPS = new Set(['undo', 'redo', 'games']);

function fileKeyDown(event: React.KeyboardEvent, { api, files, running }: LayoutProps) {
    const action = appShortcutFor(event);
    if (action !== 'new' && action !== 'open' && action !== 'save') return;
    event.preventDefault();
    event.stopPropagation();
    if (!api?.listScripts || running || files.busy || event.repeat) return;
    if (action === 'new') files.newScript();
    else if (action === 'open') files.open();
    else if (event.shiftKey) files.saveAs();
    else void files.save();
}

/** The editor's keys: Ctrl+Enter runs the script; the app's chords above stay in the editor. */
export function editorKeyDown(event: React.KeyboardEvent, onRun: () => void) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        onRun();
        return;
    }
    if (EDITOR_KEEPS.has(appShortcutFor(event) ?? '')) event.stopPropagation();
}

const textBoxStyle = (c: Palette, whiteSpace: React.CSSProperties['whiteSpace']): React.CSSProperties => ({
    flex: 1, width: '100%', minHeight: 0, resize: 'none', boxSizing: 'border-box',
    background: c.bg, color: c.text, border: 'none', outline: 'none', padding: 8,
    fontFamily: TEXT_FONT, fontSize: 12, lineHeight: 1.45, whiteSpace, tabSize: 4,
});

const sideTextStyle = (c: Palette): React.CSSProperties => ({
    minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
    color: c.textDim, fontSize: 11, fontVariantNumeric: 'tabular-nums',
});

// Run while no script runs, Stop while one does. An empty editor has nothing to run.
function RunButton({ c, z, running, empty, onRun, onStop }: Pick<LayoutProps, 'c' | 'z' | 'running' | 'onRun' | 'onStop'> & { empty: boolean }) {
    if (running) return h(SolidButton, { c, color: c.error, label: z.stop, onClick: onStop }, tablerIcon('player-stop', 13));
    return h(SolidButton, { c, color: c.success, label: z.run, title: z.runTip, disabled: empty, onClick: onRun }, tablerIcon('player-play', 13));
}

function FileStatus({ c, status }: Pick<LayoutProps, 'c' | 'status'>) {
    if (!status || status.type === 'error') return null;
    return h('div', {
        role: 'status', title: status.msg, 'aria-label': status.msg,
        className: 'script-file-status', style: { color: c.success },
    }, '✓', h('span', null, status.msg));
}

type ControlProps = LayoutProps & { libraryOpen: boolean; compact: boolean };

function FileControls(props: ControlProps) {
    const { c, z, session, running, runStatus, files, api, status } = props;
    const { library } = z;
    const disabled = files.busy || running;
    return h('div', { className: 'script-file-controls' },
        h(ToggleButton, {
            c, label: library.title, active: props.libraryOpen, onClick: () => props.onLibraryOpen(!props.libraryOpen),
        }, tablerIcon(props.libraryOpen ? 'chevron-left' : 'chevron-right', 13)),
        api?.listScripts && h(ActionButton, {
            c, label: props.compact ? undefined : library.folder, title: library.folder,
            onClick: files.reveal, disabled: files.busy,
        }, tablerIcon('folder-open', 14)),
        h(ActionButton, { c, label: z.openBtn, title: z.openTip, onClick: files.open, disabled }),
        api?.listScripts && !props.example && h(ActionButton, {
            c, label: library.save, title: library.save + ' (Ctrl+S)', onClick: files.save,
            disabled: disabled || session.text === session.fileText,
        }),
        api?.listScripts && h(ActionButton, {
            c, label: library.saveAs, title: library.saveAs + ' (Ctrl+Shift+S)', onClick: files.saveAs, disabled,
        }),
        runStatus && h('span', { role: 'status', style: { ...sideTextStyle(c), flex: 1 } }, runStatus),
        h(FileStatus, { c, status }),
    );
}

function Controls(props: ControlProps) {
    const { c, z, running, session, files, onRun, onStop, status } = props;
    return h(ControlRow, { c },
        h(FileControls, props),
        h('div', { className: 'script-run-control' },
            h(RunButton, { c, z, running, empty: files.busy || !session.text.trim(), onRun, onStop })),
        status?.type === 'error' && h('div', {
            role: 'alert', className: 'script-file-error', style: { color: c.error },
        }, status.msg),
    );
}

function ScriptHeader({ c, t, z, session, example, files, api, running }: LayoutProps) {
    const dirty = session.text !== session.fileText;
    if (!session.fileName && !dirty) return null;
    const words = z.library;
    const title = example ? words.examples[example.id] : session.fileName || withExtension(z.untitled, session.language);
    const disabled = files.busy || running;
    return h('div', { className: 'script-header' },
        h('div', { className: 'script-file-title' },
            h(ScriptFileIcon, { language: session.language, light: c.light }),
            h('strong', { title: session.filePath || session.fileName }, title),
            dirty && h(UnsavedDot, { c, title: t.explorer.unsavedChanges }),
        ),
        example && h('span', { style: sideTextStyle(c) }, session.fileName, ' · ', words.readOnly),
        example && api?.listScripts && h(ActionButton, {
            c, label: words.copy, onClick: files.saveAs, disabled,
        }, tablerIcon('copy', 13)),
    );
}

function EditorBox({ c, z, session, onTextChange, onRun, example, files }: LayoutProps) {
    return h(CodeEditor, {
        c, text: session.text, language: session.language, errorLine: session.errorLine,
        documentRevision: files.documentRevision, editorFocus: files.editorFocus,
        captureRef: files.captureRef, restore: session.editorSnapshot,
        readOnly: !!example || files.busy, onChange: onTextChange,
        words: useMemo(() => ({ label: z.editorLabel, placeholder: z.editorPlaceholder[session.language], phrases: z.editorPhrases }), [z, session.language]),
        onKeyDown: event => editorKeyDown(event, onRun),
    });
}

// What the script printed. It follows new output while it is scrolled to the
// end, and stays where it is while the user reads further up.
function OutputBox({ c, z, lines, hidden }: { c: Palette; z: Words; lines: OutputLine[]; hidden: number }) {
    const box = useRef<HTMLTextAreaElement>(null);
    const atEnd = useRef(true);
    const output = useMemo(() => outputText(z, lines, hidden), [z, lines, hidden]);
    useEffect(() => {
        if (box.current && atEnd.current) box.current.scrollTop = box.current.scrollHeight;
    }, [output]);
    return h('textarea', {
        ref: box, value: output, readOnly: true, spellCheck: false,
        placeholder: z.outputPlaceholder, 'aria-label': z.outputLabel,
        onScroll: (event) => {
            const { scrollTop, clientHeight, scrollHeight } = event.currentTarget;
            atEnd.current = scrollTop + clientHeight >= scrollHeight - AT_END_SLACK_PX;
        },
        style: textBoxStyle(c, 'pre-wrap'),
    });
}

function Workspace(props: LayoutProps) {
    const { c, z, session, onSizesChange } = props;
    return h('div', { className: 'script-workspace' },
        h(ScriptHeader, props),
        h(SplitPane, {
            c,
            node: { type: 'split', id: 'script-console-split', direction: 'v', sizes: session.splitSizes, children: SPLIT_CHILDREN },
            onSizesChange,
            children: [
                h(EditorBox, { key: 'editor', ...props }),
                h(OutputBox, { key: 'output', c, z, lines: session.output, hidden: session.outputHidden }),
            ],
        }),
    );
}

export function ScriptConsoleLayout(props: LayoutProps) {
    const { c, api, session, files, running, onLibraryOpen, onLibraryTab } = props;
    const body = useRef<HTMLDivElement>(null);
    const [compact, setCompact] = useState(true);
    useLayoutEffect(() => {
        const element = body.current;
        if (!element) return;
        const measure = (width: number) => {
            if (width > 0) setCompact(width < LIBRARY_MIN_WIDTH);
        };
        // Measure before the first paint. Computed width keeps fractional CSS
        // pixels under zoom, just like ResizeObserver's content rectangle.
        const width = element.ownerDocument.defaultView?.getComputedStyle(element).width;
        measure(width?.endsWith('px') ? parseFloat(width) : element.clientWidth);
        const observer = observeResize(element, ([entry]) => {
            if (entry) measure(entry.contentRect.width);
        });
        return () => observer?.disconnect();
    }, []);
    const open = session.libraryOpen ?? !compact;
    const listing = useScriptListing(api, props.z.library, files, open && session.libraryTab === 'mine');
    // Close the overlay in the same update as the focus request, so the
    // selected row no longer owns keyboard shortcuts when the editor checks.
    const focusEditor = () => {
        if (compact) onLibraryOpen(false);
        files.focusEditor();
    };
    return h(AnalysisWindow, { c, onKeyDown: event => fileKeyDown(event, props) },
        h(Controls, { ...props, libraryOpen: open, compact }),
        h(PlotArea, null, h('div', { ref: body, className: compact ? 'script-console-body compact' : 'script-console-body' },
            open && h(ScriptLibrary, {
                key: session.libraryTab, c, t: props.t, api, files: { ...files, focusEditor }, session, listing,
                disabled: files.busy || running, onTab: onLibraryTab,
            }),
            h(Workspace, props),
        )),
    );
}
