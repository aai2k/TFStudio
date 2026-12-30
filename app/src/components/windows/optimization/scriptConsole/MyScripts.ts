import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { ContextMenu } from '../../../ui/ContextMenu.js';
import { FileRow, revealMenuItem, UnsavedDot } from '../../../ui/ExplorerRow.js';
import { duplicateName, scriptName } from './libraryFiles.js';
import { ScriptFileIcon } from './ScriptFileIcon.js';
import { languageOfFile, withExtension } from './scriptLanguage.js';
import { libraryDraft } from './scriptDrafts.js';
import type { ScriptSession } from './sessionState.js';
import type { ScriptFiles } from './useScriptFiles.js';
import type { ScriptListing } from './useScriptListing.js';

declare const React: typeof import('react');
const { createElement: h, useState } = React;
type Props = {
    c: Palette; t: typeof en; listing: ScriptListing; files: ScriptFiles; session: ScriptSession;
    query: string; disabled: boolean;
};
type Menu = { name: string; x: number; y: number };

function fileMenu(t: typeof en, actions: ReturnType<typeof rowActions>) {
    const labels = t.explorer;
    return [
        { label: labels.open, icon: 'folder-open', onClick: actions.onClick },
        { label: labels.duplicate, icon: 'copy-plus', onClick: actions.onDuplicate },
        { label: labels.renameF2, icon: 'pencil', onClick: actions.onStartRename },
        { separator: true },
        revealMenuItem(t, actions.reveal),
        { separator: true },
        { label: labels.delete, icon: 'trash', danger: true, onClick: actions.onDelete },
    ];
}

function suggestedName(session: ScriptSession, fresh: boolean, names: string[], label: typeof en.explorer.duplicateName) {
    const name = fresh ? withExtension('', 'python') : withExtension(session.fileName, session.language);
    const taken = names.includes(name) || (session.origin === 'mine' && name === session.fileName);
    return taken ? duplicateName(name, names, label) : name;
}

function nameKeyDown(event: React.KeyboardEvent<HTMLInputElement>, files: ScriptFiles, submit: (input: HTMLInputElement) => void) {
    event.stopPropagation();
    if (files.busy || event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') { event.preventDefault(); submit(event.currentTarget); }
    if (event.key === 'Escape') { event.preventDefault(); files.cancelName(); files.focusEditor(); }
}

function ScriptNameInput({ c, files, t, session, names }: Props & { names: string[] }) {
    const words = t.scriptConsole.library;
    const fresh = files.naming === 'new';
    const language = fresh ? 'python' : session.language;
    const [value, setValue] = useState(() => suggestedName(session, fresh, names, t.explorer.duplicateName));
    const [error, setError] = useState('');
    const submit = (input: HTMLInputElement) => {
        const name = scriptName(value, language, fresh);
        if (!name) return setError(words.invalidName);
        if (names.includes(name)) return setError(words.exists);
        files.submitName(name, () => {
            if (input.ownerDocument.activeElement === input) files.focusEditor();
        });
    };
    return h(React.Fragment, null,
        h('div', { className: 'script-name-row' }, h(ScriptFileIcon, { language: languageOfFile(value, language), light: c.light }),
            h('input', {
                value, autoFocus: true, spellCheck: false, readOnly: files.busy,
                'aria-label': fresh ? words.newTitle : words.saveAs, 'aria-invalid': !!error,
                onFocus: event => event.currentTarget.select(),
                onChange: event => { setValue(event.currentTarget.value); setError(''); },
                onBlur: files.busy ? undefined : files.cancelName,
                onKeyDown: event => nameKeyDown(event, files, submit),
            })),
        error && h('p', { role: 'alert', style: { color: c.error } }, error),
    );
}

function rowActions({ files, t }: Props, name: string, names: string[], rename: (name: string) => void) {
    const finishRename = () => { rename(''); files.focusEditor(); };
    return {
        onClick: () => { files.selectFile(name); files.focusEditor(); },
        onDuplicate: () => files.duplicate(name, duplicateName(name, names, t.explorer.duplicateName)),
        onStartRename: () => { files.cancelSelection(); rename(name); },
        onCommitRename: (next: string) => { finishRename(); void files.rename(name, next); },
        onCancelRename: finishRename,
        onDelete: () => files.remove(name),
        reveal: () => files.revealFile(name),
    };
}

// Edited files outside the Scripts folder (including untitled scripts) and
// files removed on disk must remain reachable until the user saves them.
function draftRows({ session, listing, c, t, files, disabled, query }: Props) {
    return [session, ...session.drafts].flatMap(draft => {
        if (draft.text === draft.fileText) return [];
        if (draft.origin === 'mine' && listing.names.includes(draft.fileName)) return [];
        const name = draft.fileName || withExtension(t.scriptConsole.untitled, draft.language);
        if (!name.toLowerCase().includes(query)) return [];
        return [h('button', {
            key: draft.filePath || name, type: 'button', className: 'script-library-item', disabled,
            title: draft.filePath || name, 'aria-label': name, 'aria-pressed': draft === session,
            onClick: () => { files.selectDraft(draft); files.focusEditor(); },
        }, h(ScriptFileIcon, { language: draft.language, light: c.light }), h('span', { className: 'script-draft-name' }, name),
        h(UnsavedDot, { c, title: t.explorer.unsavedChanges }))];
    });
}

export function MyScripts(props: Props) {
    const { c, t, listing, files, session, query, disabled } = props;
    const words = t.scriptConsole.library;
    const [renaming, rename] = useState('');
    const [menu, setMenu] = useState<Menu | null>(null);
    const names = [session, ...session.drafts].reduce((taken, draft) =>
        draft.origin === 'mine' && !taken.includes(draft.fileName) ? [...taken, draft.fileName] : taken, listing.names);
    const matches = listing.names.filter(name => name.toLowerCase().includes(query));
    const drafts = draftRows(props);
    const empty = !drafts.length && !matches.length && !files.naming;
    return h(React.Fragment, null,
        files.naming && h(ScriptNameInput, { key: files.naming, ...props, names }),
        listing.error && h('p', { role: 'alert' }, listing.error),
        empty && !listing.error && h('p', null, query ? words.noMatch : words.empty),
        drafts,
        matches.map(name => {
            const draft = libraryDraft(session, name);
            const selected = session.origin === 'mine' && name === session.fileName;
            return h(FileRow, {
                key: name, c, t, name, disabled, isSelected: selected, isDirty: !!draft && draft.text !== draft.fileText,
                icon: h(ScriptFileIcon, { language: languageOfFile(name, 'python'), light: c.light }),
                isRenaming: renaming === name, isContextTarget: menu?.name === name,
                ...rowActions(props, name, names, rename),
                onContextMenu: event => {
                    event.preventDefault();
                    event.stopPropagation();
                    setMenu({ name, x: event.clientX, y: event.clientY });
                },
            });
        }),
        menu && matches.includes(menu.name) && h(ContextMenu, {
            c, x: menu.x, y: menu.y, ariaLabel: menu.name, onClose: () => setMenu(null),
            items: fileMenu(t, rowActions(props, menu.name, names, rename)),
        }),
    );
}
