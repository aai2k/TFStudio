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
import { defaultKeymap, history, historyKeymap, indentWithTab, redo } from '@codemirror/commands';
import { HighlightStyle, bracketMatching, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { searchKeymap } from '@codemirror/search';
import { autocompletion } from '@codemirror/autocomplete';
import { scriptMode } from './scriptCompletion.js';
import { tags } from '@lezer/highlight';

import type { Text } from '@codemirror/state';
import type { DecorationSet, Rect } from '@codemirror/view';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { ScriptLanguage } from '../../../../backend/scriptConsole.js';

declare const React: typeof import('react');
type Words = { label: string; placeholder: string; phrases: Record<string, string> };
type EditorProps = { text: string; language: ScriptLanguage; c: Palette; words: Words; errorLine: number; onChange: (text: string) => void };

const { createElement: h, useEffect, useRef } = React;

const TEXT_FONT = 'ui-monospace, Consolas, monospace';

const MODES = {
    javascript: scriptMode('javascript'),
    python: scriptMode('python'),
};

// The parts of the editor that change while it is open.
const mode = new Compartment();
const look = new Compartment();
const words = new Compartment();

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

/**
 * The editor's colours, all the app's own: its background and text, the
 * accent for keywords, the success colour for strings, the warning colour
 * for numbers and constants, the dimmed text for comments. `c` is the app's
 * palette; a colour with an alpha added is a wash of it.
 */
export function editorTheme(c: Palette) {
    const wash = (color: string, alpha: string) => `${color}${alpha}`;
    return {
        '&': { height: '100%', width: '100%', backgroundColor: c.bg, color: c.text, fontSize: '12px' },
        '&.cm-focused': { outline: 'none' },
        '.cm-scroller': { fontFamily: TEXT_FONT, lineHeight: '1.45' },
        '.cm-content': { caretColor: c.text, padding: '8px 0' },
        '.cm-line': { padding: '0 8px' },
        '.cm-cursor, .cm-dropCursor': { borderLeftColor: c.text },
        '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { backgroundColor: c.selected },
        '.cm-gutters': { backgroundColor: c.bg, color: c.textDim, border: 'none', borderRight: `1px solid ${c.border}` },
        '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: 'transparent', outline: `1px solid ${c.borderStrong}` },
        '.cm-nonmatchingBracket, &.cm-focused .cm-nonmatchingBracket': { backgroundColor: 'transparent', color: c.error },
        '.cm-placeholder': { color: c.textDim },
        '.cm-tooltip': {
            background: c.panel, color: c.text, border: '1px solid ' + c.borderStrong,
            borderRadius: '4px', fontSize: '12px', boxShadow: '0 3px 12px #0002',
        },
        '.cm-tooltip.cm-tooltip-autocomplete > ul': {
            fontFamily: TEXT_FONT, maxWidth: 'min(54ch, 90vw)', minWidth: 'min(250px, 90vw)',
        },
        '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '2px 6px', overflow: 'hidden', textOverflow: 'ellipsis' },
        '.cm-tooltip-autocomplete > ul > li[aria-selected]': { background: c.selected, color: c.text },
        '.cm-completionDetail': { color: c.textDim, fontStyle: 'normal' },
        '.cm-completionMatchedText, .cm-script-signature b': { color: c.accent },
        '.cm-script-signature, .cm-completionInfo': {
            padding: '6px 9px', maxWidth: 'min(62ch, 85vw)', whiteSpace: 'pre-wrap',
            lineHeight: '1.45', overflowWrap: 'anywhere',
        },
        '.cm-script-signature strong': { fontFamily: TEXT_FONT },
        '.cm-script-signature div': { marginTop: '3px' },
        '.cm-tooltip-autocomplete > .cm-completionInfo': { overflowY: 'auto', top: '100%' },
        '&:not(.cm-focused) .cm-script-signature': { display: 'none' },
        '.cm-errorLine': { backgroundColor: wash(c.error, c.light ? '20' : '30') },
        '.cm-searchMatch': { backgroundColor: wash(c.warning, '40') },
        '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: wash(c.warning, '80') },
        '.cm-panels': { backgroundColor: c.panel, color: c.text },
        '.cm-panels.cm-panels-top': { borderBottom: `1px solid ${c.border}` },
        '.cm-panels.cm-panels-bottom': { borderTop: `1px solid ${c.border}` },
        '.cm-panel label': { fontSize: '11px', color: c.textDim },
        '.cm-textfield, .cm-button': {
            backgroundColor: c.field, backgroundImage: 'none', color: c.text,
            border: `1px solid ${c.border}`, borderRadius: '3px', fontSize: '11px',
        },
    };
}

/** How the script's text is coloured, as editorTheme says. */
export function highlightRules(c: Palette) {
    return [
        { tag: tags.keyword, color: c.accent },
        { tag: [tags.string, tags.regexp], color: c.success },
        { tag: [tags.number, tags.bool, tags.null, tags.atom], color: c.warning },
        { tag: tags.comment, color: c.textDim, fontStyle: 'italic' },
        { tag: tags.invalid, color: c.error },
    ];
}

const lookOf = (c: Palette) => [
    EditorView.theme(editorTheme(c), { dark: !c.light }),
    syntaxHighlighting(HighlightStyle.define(highlightRules(c))),
];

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
export function editorState({ text, language, c, words: said, errorLine, onChange }: EditorProps) {
    return EditorState.create({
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
            look.of(lookOf(c)),
            words.of(wordsOf(said)),
            errorLineField.init(state => errorMarks(state.doc, errorLine)),
            EditorView.updateListener.of((update) => {
                if (update.docChanged) onChange(update.state.doc.toString());
            }),
        ],
    });
}

/**
 * The editor, in a box that fills its place. `text` is the script, set from
 * outside the editor when it differs from what the editor holds, as Open or
 * the last script coming back sets it, which starts the editor afresh with
 * its own undo history. `errorLine` is the line to mark, 0 for none.
 * `onKeyDown` is the box's, which sees every key pressed in the editor.
 */
export function CodeEditor({ c, text, language, errorLine, words: said, onChange, onKeyDown }: EditorProps & { onKeyDown: React.KeyboardEventHandler<HTMLDivElement> }) {
    const host = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView | null>(null);
    const latest = useRef({ c, text, language, words: said, errorLine, onChange });
    latest.current = { c, text, language, words: said, errorLine, onChange };
    const fresh = () => editorState({ ...latest.current, onChange: typed => latest.current.onChange(typed) });
    const change = (effects: StateEffect<unknown> | StateEffect<unknown>[]) => { view.current?.dispatch({ effects }); };

    useEffect(() => {
        const editor = new EditorView({ parent: host.current!, state: fresh() });
        view.current = editor;
        return () => {
            editor.destroy();
            view.current = null;
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        const editor = view.current;
        if (editor && editor.state.doc.toString() !== text) editor.setState(fresh());
    }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => change(mode.reconfigure(MODES[language])), [language]);
    useEffect(() => change(look.reconfigure(lookOf(c))), [c]);
    useEffect(() => change(words.reconfigure(wordsOf(said))), [said]);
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
