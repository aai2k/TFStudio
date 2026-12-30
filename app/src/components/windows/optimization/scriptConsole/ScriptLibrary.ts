import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { IconBtn } from '../../../ui/ExplorerRow.js';
import { ChoiceGroup } from '../../analysis/chrome/controls.js';
import { builtins, type BuiltinScript } from './builtins.js';
import { ScriptFileIcon } from './ScriptFileIcon.js';
import { MyScripts } from './MyScripts.js';
import { LANGUAGES } from './scriptLanguage.js';
import type { ScriptSession } from './sessionState.js';
import type { ScriptApi } from './useScriptRun.js';
import type { ScriptFiles } from './useScriptFiles.js';
import type { ScriptListing } from './useScriptListing.js';
import type { ScriptLanguage } from '../../../../backend/scriptConsole.js';
import './scriptLibrary.css';

declare const React: typeof import('react');
const { createElement: h, useEffect, useLayoutEffect, useState } = React;
type Props = {
    listing: ScriptListing;
    c: Palette; t: typeof en; api?: ScriptApi; files: ScriptFiles; session: ScriptSession; disabled: boolean;
    onTab: (tab: ScriptSession['libraryTab']) => void;
};

function Examples({ c, t, session, files, disabled, language, query }: Props & {
    language: ScriptLanguage; query: string;
}) {
    const { library: words, languages } = t.scriptConsole;
    const [expanded, setExpanded] = useState(language === 'python');
    const active = session.origin !== 'file' && session.origin !== 'mine' && language === session.language;
    useEffect(() => { if (active) setExpanded(true); }, [active, session.origin]);
    const open = expanded || !!query;
    const rows: React.ReactNode[] = [];
    let group: BuiltinScript['group'] | undefined;
    for (const example of builtins) {
        const { id } = example;
        const label = words.examples[id];
        const selected = id === session.origin && language === session.language;
        if (query && ![label, id, words.groups[example.group], example[language]]
            .some(text => text.toLowerCase().includes(query))) continue;
        if (group !== example.group) {
            group = example.group;
            rows.push(h('h3', { key: group }, words.groups[group]));
        }
        rows.push(h('button', {
            key: id, className: 'script-library-item', type: 'button', title: label, 'aria-pressed': selected, disabled,
            onClick: () => { files.selectExample(example, language); files.focusEditor(); },
        }, h(ScriptFileIcon, { language, light: c.light }), h('span', null, label)));
    }
    if (!rows.length) return null;
    return h('section', { 'aria-label': languages[language] },
        h('button', {
            type: 'button', className: 'script-library-language', 'aria-expanded': open, disabled: !!query,
            onClick: () => setExpanded(!expanded),
        }, tablerIcon('chevron-right', 13), languages[language]),
        open && rows,
    );
}

function LibraryList(props: Props & { query: string }) {
    const { session, t, api } = props;
    const words = t.scriptConsole.library;
    if (session.libraryTab === 'mine') {
        return api?.listScripts ? h(MyScripts, props) : h('p', null, words.desktopOnly);
    }
    return h(React.Fragment, null,
        LANGUAGES.map(language => h(Examples, { key: language, ...props, language })),
        h('p', { className: 'script-library-no-match' }, words.noMatch),
    );
}

export function ScriptLibrary(props: Props) {
    const { c, api, session, t, files, onTab } = props;
    const words = t.scriptConsole.library;
    const [search, setSearch] = useState('');
    const query = search.trim().toLowerCase();
    useLayoutEffect(() => { if (files.naming) setSearch(''); }, [files.naming]);
    return h('aside', { className: 'script-library', 'aria-label': words.title },
        h('div', { className: 'script-library-filters' },
            h(ChoiceGroup, {
                c, ariaLabel: words.title, activeId: session.libraryTab, onSelect: id => onTab(id === 'mine' ? 'mine' : 'builtin'),
                items: [{ id: 'builtin', label: words.builtin }, { id: 'mine', label: words.mine }],
            }),
            h('div', { className: 'script-library-tools' },
                h('input', {
                    type: 'search', 'aria-label': words.search, placeholder: words.search, value: search,
                    onChange: event => setSearch(event.currentTarget.value),
                    onKeyDown: event => { if (event.key === 'Escape') setSearch(''); },
                }),
                api?.listScripts && h(IconBtn, {
                    c, title: words.newTitle, onClick: files.newScript, disabled: props.disabled,
                }, tablerIcon('file-plus', 16)),
                api?.listScripts && session.libraryTab === 'mine' && h(IconBtn, {
                    c, title: words.refresh, onClick: files.refresh, disabled: files.busy,
                }, tablerIcon('refresh', 16)),
            ),
        ),
        h('div', { className: 'script-library-list' }, h(LibraryList, { ...props, query })),
    );
}
