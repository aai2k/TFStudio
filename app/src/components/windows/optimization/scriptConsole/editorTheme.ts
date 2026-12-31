import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { contrastRatio, mix, type Palette } from '../../../../constants/colorPalettes.js';

const TEXT_FONT = 'ui-monospace, Consolas, monospace';

// CodeMirror keeps mounted styles for the life of the document. Reuse the
// extensions across script switches, including when a console is reopened.
const palettes = new WeakMap<Palette, Extension>();
const sizes = new Map<number, Extension>();

export function editorTheme(c: Palette, fontSize: number): Extension {
    let palette = palettes.get(c);
    if (!palette) {
        palette = [
            EditorView.theme(themeStyles(c), { dark: !c.light }),
            syntaxHighlighting(HighlightStyle.define(highlightRules(c))),
        ];
        palettes.set(c, palette);
    }

    // Changing the size theme tells CodeMirror to remeasure lines and gutters.
    let size = sizes.get(fontSize);
    if (!size) {
        size = EditorView.theme({ '&': { fontSize: fontSize + 'px' } });
        sizes.set(fontSize, size);
    }
    return [palette, size];
}

function themeStyles(c: Palette) {
    const wash = (color: string, alpha: string) => `${color}${alpha}`;
    return {
        '&': { height: '100%', width: '100%', backgroundColor: c.bg, color: c.text },
        '&.cm-focused': { outline: 'none' },
        '.cm-scroller': { fontFamily: TEXT_FONT, lineHeight: '1.45' },
        '.cm-content': { caretColor: c.text, padding: '8px 0', userSelect: 'text', WebkitUserSelect: 'text' },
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

// Status colours designed for buttons can be too faint for small code.
// Keep the theme's hue and move only as far as the editor background needs.
function codeColor(color: string, c: Palette) {
    const target = c.light ? '#000000' : '#ffffff';
    for (let step = 0; step < 20; step++) {
        const candidate = mix(color, target, step / 20);
        if (contrastRatio(candidate, c.bg) >= 4.5) return candidate;
    }
    return target;
}

export function highlightRules(c: Palette) {
    // Ayu Dark and High Contrast use the same yellow for accent and warning.
    const numberColor = c.warning === c.accent ? c.info : c.warning;
    return [
        { tag: [tags.keyword, tags.special(tags.brace)], color: codeColor(c.accent, c) },
        { tag: [tags.string, tags.regexp], color: codeColor(c.success, c) },
        { tag: [tags.number, tags.bool, tags.null, tags.atom, tags.special(tags.modifier)], color: codeColor(numberColor, c) },
        { tag: tags.comment, color: codeColor(c.textDim, c), fontStyle: 'italic' },
        { tag: tags.invalid, color: codeColor(c.error, c) },
    ];
}
