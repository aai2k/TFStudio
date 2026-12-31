/**
 * The Script Console's editor: CodeMirror 6, with the script's language
 * highlighted, suggestions, call help, search (Ctrl+F) and the line a
 * run's error names marked. It takes the app's colours, light or dark, and
 * says its own words (the search panel's) in the app's language.
 *
 * Ctrl+Enter runs the script and the app's own chords stay in the editor,
 * which the box around it sees to (ScriptConsoleLayout.js editorKeyDown): a
 * key CodeMirror handles still reaches the box, since no binding here stops
 * it.
 */

import { Compartment, EditorState, Prec, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, drawSelection, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyField, historyKeymap, indentWithTab, redo } from '@codemirror/commands';
import { bracketMatching, indentOnInput, indentUnit } from '@codemirror/language';
import { searchKeymap } from '@codemirror/search';
import { autocompletion } from '@codemirror/autocomplete';
import { scriptMode } from './scriptCompletion.js';
import { DEFAULT_FONT_SIZE, useEditorZoom } from './editorZoom.js';
import { editorTheme } from './editorTheme.js';
import type { Palette } from '../../../../constants/colorPalettes.js';

import type { Text } from '@codemirror/state';
import type { DecorationSet, Rect } from '@codemirror/view';
import type { ScriptLanguage } from '../../../../backend/scriptConsole.js';

declare const React: typeof import('react');
type Words = { label: string; placeholder: string; phrases: Record<string, string> };
type EditorProps = { text: string; language: ScriptLanguage; c: Palette; words: Words; errorLine: number; readOnly?: boolean; onChange: (text: string) => void };
type CodeEditorProps = EditorProps & {
    documentRevision: number; editorFocus: number; onKeyDown: React.KeyboardEventHandler<HTMLDivElement>;
    captureRef?: React.MutableRefObject<(() => unknown) | null>; restore?: unknown;
};

const { createElement: h, useEffect, useRef } = React;

const draftFields = { history: historyField };

const MODES = {
    javascript: scriptMode('javascript'),
    python: scriptMode('python'),
};

// The parts of the editor that change while it is open.
const mode = new Compartment();
const look = new Compartment();
const words = new Compartment();
const access = new Compartment();
const permissions = (readOnly = false) => [
    EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly),
    EditorView.contentAttributes.of(readOnly ? { 'aria-readonly': 'true', tabindex: '0' } : {}),
];

// Ctrl+Enter runs the script, which the box around the editor does, so the
// editor's own Ctrl+Enter, a new line below the cursor, is taken first and
// does nothing. Ctrl+Shift+Z redoes, as it does in the app and in a text box,
// where CodeMirror redoes with it on macOS and Linux alone.
const appKeys = Prec.highest(keymap.of([
    { key: 'Mod-Enter', run: () => true },
    { key: 'Mod-Shift-z', run: redo, preventDefault: true },
]));

const setErrorLine = StateEffect.define<number>();
const ERROR_LINE = Decoration.line({ class: 'cm-errorLine' });

// Line `line` of `doc` marked, or nothing for 0 or a line it does not have.
const errorMarks = (doc: Text, line: number) => (line > 0 && line <= doc.lines
    ? Decoration.set([ERROR_LINE.range(doc.line(line).from)])
    : Decoration.none);

// The line a run's error names, marked until the console takes the mark away.
const errorLineField = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(marks, tr) {
        const set = tr.effects.find(effect => effect.is(setErrorLine));
        return set ? errorMarks(tr.state.doc, set.value) : marks.map(tr.changes);
    },
    provide: field => EditorView.decorations.from(field),
});

/** The effect that marks line `line` as the one an error names, 0 for none. */
export const markErrorLine = (line: number) => setErrorLine.of(line);

/** The line of `state` marked as the one an error names, or 0 for none. */
export function markedErrorLine(state: EditorState) {
    const marks = state.field(errorLineField);
    return marks.size ? state.doc.lineAt(marks.iter().from).number : 0;
}

// What the editor says: `label` its accessible name, `placeholder` what an
// empty editor shows, `phrases` the search panel's words.
const wordsOf = ({ label, placeholder: empty, phrases }: Words) => [
    EditorState.phrases.of(phrases),
    placeholder(empty),
    EditorView.contentAttributes.of({ 'aria-label': label }),
];

// In a narrow window CodeMirror normally anchors the description to the
// selected row. Anchor it to the outer edge of the entire menu instead.
export function completionPlacement(list: Rect, info: Rect, space: Rect, scaleY: number) {
    const width = info.right - info.left;
    const above = list.top - space.top;
    const below = space.bottom - list.bottom;
    const right = space.right - list.right >= width;
    if (right || list.left - space.left >= width) {
        const align = below >= above ? 'top:0' : 'top:auto;bottom:0';
        const height = (list.bottom - list.top + Math.max(above, below)) / scaleY;
        return { style: (right ? 'left' : 'right') + ':100%;' + align + ';max-height:' + height + 'px' };
    }
    const edge = below >= above ? 'top:100%' : 'top:auto;bottom:100%';
    return { style: 'left:0;' + edge + ';max-width:100%;max-height:' + Math.max(above, below) / scaleY + 'px' };
}

/**
 * A new editor state holding `text`: the script's `language`, the app's
 * colours `c`, the editor's `words` (wordsOf), `errorLine` the line marked,
 * and `onChange(text)` called with the text after each edit made in the
 * editor. Indentation is four spaces, Python's own, for both languages; Tab
 * indents, and Escape then Tab leaves the editor.
 */
export function editorState({ text, language, c, words: said, errorLine, onChange, readOnly }: EditorProps,
    restore?: unknown, fontSize = DEFAULT_FONT_SIZE) {
    const config = {
        doc: text,
        extensions: [
            lineNumbers(), history(), drawSelection(), indentOnInput(), bracketMatching(),
            EditorState.tabSize.of(4), indentUnit.of('    '),
            appKeys,
            keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
            mode.of(MODES[language]),
            autocompletion({
                positionInfo: (view, list, _option, info, space) => completionPlacement(list, info, space, view.scaleY),
            }),
            look.of(editorTheme(c, fontSize)),
            words.of(wordsOf(said)),
            access.of(permissions(readOnly)),
            errorLineField.init(state => errorMarks(state.doc, errorLine)),
            EditorView.updateListener.of((update) => {
                if (update.docChanged && !update.state.readOnly) onChange(update.state.doc.toString());
            }),
        ],
    };
    if (restore && typeof restore === 'object') {
        try {
            const state = EditorState.fromJSON({ ...restore, doc: text }, config, draftFields);
            const { from, to } = state.selection.main;
            if (Number.isInteger(from) && Number.isInteger(to) && from >= 0) return state;
        } catch { /* The draft text is still usable if its editor data is corrupt. */ }
    }
    return EditorState.create(config);
}

function useEditorFocus(view: React.RefObject<EditorView | null>, request: number, revision: number) {
    useEffect(() => {
        const editor = view.current;
        if (!editor || !request) return;
        // Take shortcuts back from a selected row or removed name field.
        // Leave focus alone if the user moved to another control.
        const doc = editor.dom.ownerDocument;
        const body = editor.dom.closest('.script-console-body');
        const row = body?.querySelector('.script-library-list button[aria-pressed]:focus');
        if (row || doc.activeElement === doc.body || doc.activeElement?.matches(':disabled')) editor.focus();
    }, [view, request, revision]);
}

/**
 * Each document starts with its own history, restored for a parked draft.
 * Saving or renaming the current document keeps its history.
 */
export function CodeEditor({ c, text, language, errorLine, words: said, onChange, onKeyDown, readOnly,
    documentRevision, editorFocus, captureRef, restore }: CodeEditorProps) {
    const host = useRef<HTMLDivElement>(null);
    const fontSize = useEditorZoom(host);
    const view = useRef<EditorView | null>(null);
    const revision = useRef(documentRevision);
    const latest = useRef({ c, text, language, words: said, errorLine, onChange, readOnly });
    latest.current = { c, text, language, words: said, errorLine, onChange, readOnly };
    const fresh = (snapshot?: unknown) => editorState({
        ...latest.current, onChange: typed => latest.current.onChange(typed),
    }, snapshot, fontSize);
    const change = (effects: StateEffect<unknown> | StateEffect<unknown>[]) => { view.current?.dispatch({ effects }); };

    // Serialize only when leaving a dirty draft. The session already holds its text.
    React.useImperativeHandle(captureRef, () => () => {
        if (!view.current) return null;
        const { selection, history } = view.current.state.toJSON(draftFields);
        return { selection, history };
    }, []);

    useEffect(() => {
        const editor = new EditorView({ parent: host.current!, state: fresh(restore) });
        view.current = editor;
        return () => {
            editor.destroy();
            view.current = null;
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        const editor = view.current;
        const switched = revision.current !== documentRevision;
        if (editor && (switched || editor.state.doc.toString() !== text)) {
            revision.current = documentRevision;
            editor.setState(fresh(switched ? restore : undefined));
        }
    }, [text, documentRevision]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => change(mode.reconfigure(MODES[language])), [language]);
    useEffect(() => change(look.reconfigure(editorTheme(c, fontSize))), [c, fontSize]);
    useEffect(() => change(words.reconfigure(wordsOf(said))), [said]);
    useEffect(() => change(access.reconfigure(permissions(readOnly))), [readOnly]);
    useEditorFocus(view, editorFocus, documentRevision);
    useEffect(() => {
        const doc = view.current?.state.doc;
        if (!doc) return;
        const shown = errorLine > 0 && errorLine <= doc.lines ? [EditorView.scrollIntoView(doc.line(errorLine).from, { y: 'center' })] : [];
        change([markErrorLine(errorLine), ...shown]);
    }, [errorLine]);

    return h('div', {
        ref: host, onKeyDown,
        style: { flex: 1, minHeight: 0, width: '100%', display: 'flex', overflow: 'hidden' },
    });
}
