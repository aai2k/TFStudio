import type { CSSProperties, ChangeEvent, ReactNode } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Library = ReturnType<typeof useCoatingLibrary>;
type Common = { c: Palette; ts: typeof en.coatingLibrary; session: Library['session']; setField: Library['setField'] };

/**
 * Coating Library: coatings as reusable objects, separate from designs.
 *
 * Two shelves. Built-in holds the starting designs shipped with TFStudio
 * (src/utils/coatingLibrary/builtin/). My coatings holds what the user saved
 * from a design, as .tfsc files in the Coatings folder. Either kind can be put
 * onto the front or the back of the active design.
 */
import {
    COATING_TAGS, COATING_TAG_GROUPS, COATING_TYPES, tagGroupOf,
} from '../../../../utils/coatingLibrary/entryModel.js';
import { materialLabel } from '../../../../utils/materials/catalogManager.js';
import { FieldLabel } from '../../analysis/chrome/controls.js';
import { EntryList } from './EntryList.js';
import { EntryDetail } from './EntryDetail.js';
import { SaveCoatingDialog } from './SaveCoatingDialog.js';
import { ShareDialog } from './ShareDialog.js';
import { useCoatingLibrary } from './useCoatingLibrary.js';
import { Chip, FONT, Segmented, TAG_GROUP_COLORS, buttonStyle, inputStyle } from './ui.js';

const { createElement: h, useState } = React;

const barStyle = (c: Palette, edge: 'borderTop' | 'borderBottom'): CSSProperties => ({
    display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flexShrink: 0,
    padding: '6px 10px', background: c.panel, [edge]: `1px solid ${c.border}`,
});

function FilterField({ label, c, children }: { label: string; c: Palette; children?: ReactNode }) {
    return h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
        h(FieldLabel, { c }, label), children);
}

// `saveOff` is why saving the current coating is off, or null while it is on.
function FilterBar({ session, setField, entries, visible, substrates, saveOff, onSave, onShare, c, ts }: Common & { entries: Library['entries']; visible: Library['visible']; substrates: string[]; saveOff: string | null; onSave: () => void; onShare: () => void }) {
    const label = (text: ReactNode) => h('span', { style: { fontSize: 11, color: c.textDim } }, text);
    return h('div', { style: barStyle(c, 'borderBottom') },
        h(Segmented, {
            value: session.source, c,
            onChange: value => { setField('source', value as 'builtin' | 'user'); setField('selectedId', null); },
            options: [['builtin', ts.sourceBuiltin], ['user', ts.sourceUser]],
        }),
        h('input', {
            value: session.query, placeholder: ts.searchPlaceholder,
            onChange: (event: ChangeEvent<HTMLInputElement>) => setField('query', event.target.value),
            style: inputStyle(c, 190),
        }),
        h('select', {
            value: session.type, onChange: (event: ChangeEvent<HTMLSelectElement>) => setField('type', event.target.value), style: inputStyle(c, 150),
        },
            h('option', { value: '' }, ts.allTypes),
            COATING_TYPES.map(type => h('option', { key: type, value: type }, (ts.types as Record<string, string>)[type]))),
        h('select', {
            value: session.substrate, onChange: (event: ChangeEvent<HTMLSelectElement>) => setField('substrate', event.target.value),
            style: inputStyle(c, 130),
        },
            h('option', { value: '' }, ts.anySubstrate),
            substrates.map(id => h('option', { key: id, value: id }, materialLabel(id)))),
        h(FilterField, { c, label: ts.lambdaLabel },
            h('input', {
                value: session.lambda, title: ts.lambdaTip, inputMode: 'decimal',
                onChange: (event: ChangeEvent<HTMLInputElement>) => setField('lambda', event.target.value), style: inputStyle(c, 64),
            })),
        h(FilterField, { c, label: ts.maxLayersLabel },
            h('input', {
                value: session.maxLayers, inputMode: 'numeric',
                onChange: (event: ChangeEvent<HTMLInputElement>) => setField('maxLayers', event.target.value), style: inputStyle(c, 50),
            })),
        label(ts.count(visible.length, entries.length)),
        h('span', { style: { flex: 1 } }),
        h('button', {
            onClick: onSave, disabled: !!saveOff, title: saveOff || ts.saveCurrentTip,
            style: buttonStyle(c, { disabled: !!saveOff }),
        }, ts.saveCurrent),
        h('button', { onClick: onShare, title: ts.share.buttonTip, style: buttonStyle(c) }, ts.share.button));
}

function tagChip(tag: string, count: number | null, active: boolean, toggleTag: (tag: string) => void, c: Palette) {
    const color = (TAG_GROUP_COLORS as Record<string, string>)[tagGroupOf(tag) || ''] || TAG_GROUP_COLORS.context;
    return h(Chip, {
        key: tag, label: count == null ? tag : `${tag} ${count}`, color, active, c,
        title: COATING_TAGS[tag] || tag, onClick: () => toggleTag(tag),
    });
}

// Tags: one row holding the toggle and the chosen tags, so the active filter
// is always in view; the whole vocabulary of the entries the other filters
// leave unfolds below it, one line per kind of tag, each chip with how many
// entries choosing it would keep.
function TagBar({ session, setField, tags, toggleTag, c, ts }: Common & { tags: Library['tags']; toggleTag: Library['toggleTag'] }) {
    const chosen = session.tags;
    if (tags.length === 0 && chosen.length === 0) return null;
    const open = session.tagsOpen;
    const countOf = (tag: string) => tags.find(item => item.tag === tag)?.count || 0;
    const groups = Object.keys(COATING_TAG_GROUPS)
        .map(group => ({ group, items: tags.filter(item => !chosen.includes(item.tag) && tagGroupOf(item.tag) === group) }))
        .filter(({ items }) => items.length > 0);
    return h('div', { style: { flexShrink: 0, borderBottom: `1px solid ${c.border}`, background: c.bg } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', padding: '4px 10px' } },
            h('button', {
                onClick: () => setField('tagsOpen', !open), 'aria-expanded': open,
                style: { ...buttonStyle(c), padding: '1px 8px' },
            }, `${open ? '▾' : '▸'} ${open ? ts.hideTags : ts.showTags}`),
            chosen.map(tag => tagChip(tag, countOf(tag), true, toggleTag, c)),
            chosen.length > 0 && h('button', {
                onClick: () => setField('tags', []), style: { ...buttonStyle(c), padding: '1px 8px' },
            }, ts.clearTags)),
        open && h('div', { style: { padding: '0 10px 6px', maxHeight: 160, overflow: 'auto' } },
            groups.map(({ group, items }) => h('div', {
                key: group, style: { display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', padding: '2px 0' },
            },
                h('span', { style: { fontSize: 11, color: (TAG_GROUP_COLORS as Record<string, string>)[group], minWidth: 110 } }, (ts.tagGroups as Record<string, string>)[group]),
                items.map(({ tag, count }) => tagChip(tag, count, false, toggleTag, c))))));
}

function ApplyBar({ session, setField, selected, hasActiveDesign, onApply, onDelete, message, c, ts }: Common & { selected: Library['selected']; hasActiveDesign: boolean; onApply: () => void; onDelete: () => void; message: string }) {
    const canApply = !!selected;
    // With no design selected there is nothing to apply the coating to.
    const noDesign = hasActiveDesign === false;
    return h('div', { style: barStyle(c, 'borderTop') },
        h('span', { style: { fontSize: 11, color: c.textDim } }, ts.applyHeading),
        h(Segmented, {
            value: session.applySide, c, disabled: !canApply,
            onChange: value => setField('applySide', value as 'front' | 'back'),
            options: [['front', ts.sideFront], ['back', ts.sideBack]],
        }),
        h('select', {
            value: session.applyMode, disabled: !canApply,
            onChange: (event: ChangeEvent<HTMLSelectElement>) => setField('applyMode', event.target.value as 'replace' | 'append'), style: inputStyle(c, 170),
        },
            h('option', { value: 'replace' }, ts.modeReplace),
            h('option', { value: 'append' }, ts.modeAppend)),
        h('button', {
            onClick: onApply, disabled: !canApply || noDesign, title: noDesign ? ts.applyNoDesign : undefined,
            style: buttonStyle(c, { primary: true, disabled: !canApply || noDesign }),
        }, ts.apply),
        session.source === 'user' && h('button', {
            onClick: onDelete, disabled: !canApply,
            style: buttonStyle(c, { danger: true, disabled: !canApply }),
        }, ts.delete),
        message && h('span', {
            role: 'status', style: { fontSize: 11, color: c.textDim, fontStyle: 'italic', marginLeft: 'auto' },
        }, message));
}

export function CoatingLibrary({ c, t }: { c: Palette; t: typeof en }) {
    const ts = t.coatingLibrary;
    const {
        design, hasActiveDesign, session, setField, entries, visible, tags, substrates, toggleTag, toggleType,
        selected, message, setMessage, apply, remove,
    } = useCoatingLibrary(ts, t);
    const [saving, setSaving] = useState(false);
    const [sharing, setSharing] = useState(false);

    const emptyText = entries.length === 0
        ? (session.source === 'user' ? ts.emptyUser : ts.emptyBuiltin)
        : ts.emptyFiltered;

    return h('div', {
        style: {
            display: 'flex', flexDirection: 'column', height: '100%', minWidth: 520,
            background: c.bg, color: c.text, fontFamily: FONT, overflow: 'hidden',
        },
    },
        h(FilterBar, {
            session, setField, entries, visible, substrates,
            // The current coating is a side of the open design; with none open
            // there is only the placeholder, which nobody opened.
            saveOff: hasActiveDesign === false ? t.windowChrome.noDesign : null,
            onSave: () => setSaving(true), onShare: () => setSharing(true), c, ts,
        }),
        h(TagBar, { session, setField, tags, toggleTag, c, ts }),
        h('div', { style: { display: 'flex', flex: 1, minHeight: 0 } },
            h(EntryList, {
                entries: visible, selectedId: session.selectedId,
                onSelect: id => { setField('selectedId', id); setMessage(''); },
                openTypes: session.openTypes, onToggleType: toggleType,
                emptyText, c, ts, units: t.units,
            }),
            h('div', { style: { flex: 1, minWidth: 0, overflow: 'auto' } },
                selected
                    ? h(EntryDetail, { entry: selected, c, ts, summaries: t.specification.summaries, lambdaAxis: t.spectralAxis.lambdaShort, units: t.units })
                    : h('div', { style: { padding: 24, fontSize: 12, color: c.textDim, fontStyle: 'italic' } }, ts.selectHint))),
        h(ApplyBar, { session, setField, selected, hasActiveDesign, onApply: apply, onDelete: remove, message, c, ts }),
        saving && h(SaveCoatingDialog, {
            design, c, t,
            onClose: () => setSaving(false),
            onSaved: name => { setField('source', 'user'); setMessage(ts.saveDialog.saved(name)); },
        }),
        sharing && h(ShareDialog, {
            entry: session.source === 'user' ? selected : null, c, t, onClose: () => setSharing(false),
        }));
}
