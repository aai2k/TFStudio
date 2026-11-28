import { SplitPane } from '../../../docking/SplitPane.js';
import { ActionButton, ChoiceGroup, SolidButton } from '../../analysis/chrome/controls.js';
import { AnalysisWindow, ControlRow, PlotArea } from '../../analysis/chrome/layout.js';
import { ReportAndNotices } from '../../dataExchange/chrome/actionStatus.js';
import { appShortcutFor } from '../../../../utils/misc/appShortcuts.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { CodeEditor } from './codeEditor.js';
import { LANGUAGES } from './scriptLanguage.js';

import { outputText } from './output.js';
import type { OutputLine, ScriptLanguage } from '../../../../backend/scriptConsole.js';
import type { ScriptSession } from './sessionState.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { DockSplit } from '../../../docking/treeUtils.js';

declare const React: typeof import('react');
type Words = typeof en.scriptConsole;
type LayoutProps = {
    c: Palette; t: typeof en; z: Words; session: ScriptSession;
    status: React.ComponentProps<typeof ReportAndNotices>['status'];
    running: boolean; runStatus: string; fileBusy: boolean;
    onRun: () => void; onStop: () => void; onOpen: () => void; onSave: () => void;
    onLanguage: (language: ScriptLanguage) => void; onTextChange: (text: string) => void;
    onSizesChange: (sizes: number[]) => void;
};

const { createElement: h, useEffect, useMemo, useRef } = React;

const SPLIT_CHILDREN: DockSplit['children'] = [
    { type: 'tabs', id: 'script-editor', tabs: [], activeTab: 0 },
    { type: 'tabs', id: 'script-output', tabs: [], activeTab: 0 },
];
const TEXT_FONT = 'ui-monospace, Consolas, monospace';
// How near the end of the output counts as at the end, in px: a wheel step
// seldom lands on the last pixel.
const AT_END_SLACK_PX = 4;

// The app's chords the editor keeps for itself while it has focus: Ctrl+Z and
// Ctrl+Y undo and redo the typing rather than the design, Ctrl+S, Ctrl+O and
// Ctrl+N do not save, open or add a design behind the window, and Ctrl+G finds
// the next match of a search rather than opening the games. The app's
// listener is on the document, which an event stopped here never reaches.
const EDITOR_KEEPS = new Set(['undo', 'redo', 'save', 'open', 'new', 'games']);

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

function Controls({ c, t, z, session, running, runStatus, onRun, onStop, onLanguage, onOpen, onSave, status, fileBusy }: LayoutProps) {
    const empty = !session.text.trim();
    return h(ControlRow, { c },
        h(RunButton, { c, z, running, empty, onRun, onStop }),
        h(ChoiceGroup, {
            c, ariaLabel: z.languageLabel, activeId: session.language, onSelect: id => onLanguage(id === 'python' ? 'python' : 'javascript'),
            items: LANGUAGES.map(id => ({ id, label: z.languages[id] })),
        }),
        h(ActionButton, { c, label: z.openBtn, title: z.openTip, onClick: onOpen, disabled: fileBusy }),
        h(ActionButton, { c, label: z.saveBtn, title: z.saveTip, onClick: onSave, disabled: fileBusy || !session.text }),
        session.fileName && h('span', { title: session.filePath || session.fileName, style: sideTextStyle(c) }, session.fileName),
        runStatus && h('span', { role: 'status', style: sideTextStyle(c) }, runStatus),
        h(ReportAndNotices, { c, t, status, notices: [] }),
    );
}

// The editor, in the script's language and the app's words.
function EditorBox({ c, z, session, onChange, onRun }: Pick<LayoutProps, 'c' | 'z' | 'session' | 'onRun'> & { onChange: LayoutProps['onTextChange'] }) {
    return h(CodeEditor, {
        c, text: session.text, language: session.language, errorLine: session.errorLine,
        words: useMemo(() => ({ label: z.editorLabel, placeholder: z.editorPlaceholder[session.language], phrases: z.editorPhrases }), [z, session.language]), onChange,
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

/**
 * The control row over the editor and the output, which share the window
 * across a divider. `onTextChange(text)` takes each edit made in the editor.
 */
export function ScriptConsoleLayout(props: LayoutProps) {
    const { c, z, session, onSizesChange, onTextChange, onRun } = props;
    return h(AnalysisWindow, { c },
        h(Controls, props),
        h(PlotArea, null,
            h(SplitPane, {
                c,
                node: { type: 'split', id: 'script-console-split', direction: 'v', sizes: session.splitSizes, children: SPLIT_CHILDREN },
                onSizesChange,
                children: [
                    h(EditorBox, { key: 'editor', c, z, session, onChange: onTextChange, onRun }),
                    h(OutputBox, { key: 'output', c, z, lines: session.output, hidden: session.outputHidden }),
                ],
            }),
        ),
    );
}
