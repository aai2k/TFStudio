/**
 * RIIBrowser — left panel: search box, offline status/update bar, and the
 * browse (shelf/book/page tree) or search (flat results) list.
 */

import { riiPageKey } from '../../../../utils/materials/riiDatabase.js';
import { ActionButton } from '../../analysis/chrome/controls.js';
import { shelfRow } from './riiTree.js';
import type { RiiSelection, useRIIBrowser } from './useRIIBrowser.js';
import type { ChangeEvent } from 'react';
declare const React: typeof import('react');
type State = ReturnType<typeof useRIIBrowser>;

const { createElement: h } = React;

export function renderStatusBar(s: State) {
    const { c, rii, dbStatus, updateMsg, updating, handleUpdate } = s;
    return h('div', {
        style: {
            padding: '5px 14px', borderBottom: `1px solid ${c.border}`,
            display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0,
            fontSize: 11, color: c.textDim, backgroundColor: c.panel + '55',
        },
    },
        h('div', { style: { minWidth: 0 } },
            dbStatus?.hasLocal
                ? (dbStatus.lastUpdated
                    ? rii.dbUpdated(dbStatus.lastUpdated, dbStatus.materialCount)
                    : rii.dbOffline)
                : rii.dbOnlineOnly,
            dbStatus?.previousMirror && h('div', {
                className: 'tf-copyable', style: { overflowWrap: 'anywhere', userSelect: 'text' },
            }, rii.previousDatabase(dbStatus.previousMirror))),
        updateMsg && h('span', { style: { color: updating ? c.accent : '#ec7063' } }, updateMsg),
        h('div', { style: { marginLeft: 'auto' } },
            h(ActionButton, {
                c, label: updating ? rii.updating : rii.updateButton,
                onClick: handleUpdate, disabled: updating,
            }))
    );
}

function renderSearchResultRow(r: RiiSelection, s: State) {
    const { c, selected, handleSelectResult } = s;
    const key = riiPageKey(r);
    const active = !!selected && riiPageKey(selected) === key;
    return h('div', {
        key,
        onClick: () => handleSelectResult(r),
        style: {
            padding: '5px 10px', cursor: 'pointer',
            borderBottom: `1px solid ${c.border}44`,
            backgroundColor: active ? c.accent + '22' : 'transparent',
            borderLeft: `2px solid ${active ? c.accent : 'transparent'}`,
        },
    },
        h('div', {
            style: { fontSize: 12, fontWeight: 600,
                     color: active ? c.accent : c.text,
                     overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        }, r.bookName),
        h('div', {
            style: { fontSize: 11, color: c.textDim,
                     overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        }, r.pageName + ' · ' + r.shelfName)
    );
}

function renderListArea(s: State) {
    const { catalogLoading, loadErr, browsing, catalogTree, results, showNoResults, rii, c } = s;
    if (catalogLoading || loadErr) return null;
    return h('div', { style: { flex: 1, overflowY: 'auto' } },
        showNoResults && h('div', { style: { padding: '10px 12px', color: c.textDim, fontSize: 12 } }, rii.noResults),
        // BROWSE MODE — shelf/book/page tree
        browsing && catalogTree && catalogTree.map((shelf: Parameters<typeof shelfRow>[0]) => shelfRow(shelf, s)),
        // SEARCH MODE — flat results
        !browsing && results.map(r => renderSearchResultRow(r, s))
    );
}

export function renderRiiLeftPanel(s: State) {
    const { c, rii, query, setQuery, catalogLoading, loadErr } = s;
    return h('div', {
        style: {
            width: 290, borderRight: `1px solid ${c.border}`,
            display: 'flex', flexDirection: 'column', overflow: 'hidden',
        },
    },
        h('div', { style: { padding: '8px 8px 6px', flexShrink: 0 } },
            h('input', {
                value: query, onChange: (e: ChangeEvent<HTMLInputElement>) => setQuery(e.target.value),
                placeholder: rii.searchPlaceholder,
                autoFocus: true,
                style: {
                    width: '100%', boxSizing: 'border-box', height: 26,
                    backgroundColor: c.panel, color: c.text,
                    border: `1px solid ${c.border}`, borderRadius: 3,
                    fontSize: 12, padding: '0 8px', outline: 'none',
                },
            })
        ),
        catalogLoading && h('div', { style: { padding: '10px 12px', color: c.textDim, fontSize: 12 } }, rii.loading),
        loadErr && h('div', { style: { padding: '10px 12px', color: '#ec7063', fontSize: 12 } }, rii.loadError + ': ' + loadErr),
        renderListArea(s)
    );
}
