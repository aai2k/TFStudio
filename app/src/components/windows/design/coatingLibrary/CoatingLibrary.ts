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
import { ActionButton, ChoiceGroup, FieldLabel, SelectField, SolidButton, WashButton, rowButtonStyle, valueOptions } from '../../analysis/chrome/controls.js';
import { ControlRow, ModeRow } from '../../analysis/chrome/layout.js';
import { EntryList } from './EntryList.js';
import { EntryDetail } from './EntryDetail.js';
import { SaveCoatingDialog } from './SaveCoatingDialog.js';
import { ShareDialog } from './ShareDialog.js';
import { useCoatingLibrary } from './useCoatingLibrary.js';
import { Chip, FONT, TAG_GROUP_COLORS, inputStyle } from './ui.js';

const { createElement: h, useState } = React;

const toolbarInputStyle = (c: Palette): CSSProperties => ({
    ...inputStyle(c), background: c.field, height: 24, padding: '0 5px',
});

function SourceBar({ session, setField, saveOff, onSave, onShare, c, ts }: Common & { saveOff: string | null; onSave: () => void; onShare: () => void }) {
    return h(ControlRow, { c },
        h(ChoiceGroup, {
            c, ariaLabel: ts.sourceHeading, activeId: session.source,
            onSelect: value => { setField('source', value as 'builtin' | 'user'); setField('selectedId', null); },
            items: [{ id: 'builtin', label: ts.sourceBuiltin }, { id: 'user', label: ts.sourceUser }],
        }),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginLeft: 'auto', maxWidth: '100%' } },
            h(ActionButton, { c, label: ts.saveCurrent, onClick: onSave, disabled: !!saveOff, title: saveOff || ts.saveCurrentTip }),
            h(ActionButton, { c, label: ts.share.button, onClick: onShare, title: ts.share.buttonTip })));
}

function FilterField({ label, c, children }: { label: string; c: Palette; children?: ReactNode }) {
    return h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
        h(FieldLabel, { c }, label), children);
}

function FilterBar({ session, setField, shown, total, substrates, c, ts }: Common & { shown: number; total: number; substrates: string[] }) {
    const typeOptions = [{ id: '', label: ts.allTypes }, ...valueOptions(COATING_TYPES, type => (ts.types as Record<string, string>)[type])];
    const substrateOptions = [{ id: '', label: ts.anySubstrate }, ...valueOptions(substrates, materialLabel)];
    const fieldStyle = toolbarInputStyle(c);
    return h(ModeRow, { c },
        h('input', {
            type: 'search', value: session.query, placeholder: ts.searchPlaceholder,
            'aria-label': ts.searchPlaceholder, title: ts.searchPlaceholder,
            onChange: (event: ChangeEvent<HTMLInputElement>) => setField('query', event.target.value),
            style: { ...fieldStyle, width: 220, maxWidth: '100%' },
        }),
        h(FilterField, { c, label: ts.saveDialog.type },
            h(SelectField, { c, value: session.type, onChange: value => setField('type', value), options: typeOptions, width: 152 })),
        h(FilterField, { c, label: ts.substrate },
            h(SelectField, { c, value: session.substrate, onChange: value => setField('substrate', value), options: substrateOptions, width: 130 })),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, maxWidth: '100%' } },
            h(FilterField, { c, label: ts.lambdaLabel },
                h('input', {
                    value: session.lambda, title: ts.lambdaTip, inputMode: 'decimal',
                    onChange: (event: ChangeEvent<HTMLInputElement>) => setField('lambda', event.target.value),
                    style: { ...fieldStyle, width: 64, textAlign: 'right' },
                })),
            h(FilterField, { c, label: ts.maxLayersLabel },
                h('input', {
                    value: session.maxLayers, inputMode: 'numeric',
                    onChange: (event: ChangeEvent<HTMLInputElement>) => setField('maxLayers', event.target.value),
                    style: { ...fieldStyle, width: 50, textAlign: 'right' },
                }))),
        h('div', { style: { marginLeft: 'auto' } }, h(FieldLabel, { c }, ts.count(shown, total))));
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
                type: 'button',
                onClick: () => setField('tagsOpen', !open), 'aria-expanded': open,
                style: rowButtonStyle(c, { active: open }),
            }, `${open ? '▾' : '▸'} ${open ? ts.hideTags : ts.showTags}`),
            chosen.map(tag => tagChip(tag, countOf(tag), true, toggleTag, c)),
            chosen.length > 0 && h(ActionButton, { c, label: ts.clearTags, onClick: () => setField('tags', []) })),
        open && h('div', { style: { padding: '0 10px 6px', maxHeight: 160, overflow: 'auto' } },
            groups.map(({ group, items }) => h('div', {
                key: group, style: { display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', padding: '2px 0' },
            },
                h('span', { style: { fontSize: 11, color: (TAG_GROUP_COLORS as Record<string, string>)[group], minWidth: 110 } }, (ts.tagGroups as Record<string, string>)[group]),
                items.map(({ tag, count }) => tagChip(tag, count, false, toggleTag, c))))));
}

function ApplyBar({ session, setField, selected, hasActiveDesign, onApply, onDelete, message, c, ts }: Common & { selected: Library['selected']; hasActiveDesign: boolean; onApply: () => void; onDelete: () => void; message: string }) {
    const disabled = !selected;
    return h(ControlRow, { c, footer: true },
        h('div', { style: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 } },
            h(FieldLabel, { c }, ts.applyHeading),
            h(ChoiceGroup, {
                c, ariaLabel: ts.applyHeading, activeId: session.applySide,
                onSelect: value => setField('applySide', value as 'front' | 'back'),
                items: [{ id: 'front', label: ts.sideFront, disabled }, { id: 'back', label: ts.sideBack, disabled }],
            })),
        h(SelectField, {
            c, value: session.applyMode, disabled, width: 170,
            onChange: value => setField('applyMode', value as 'replace' | 'append'),
            options: [{ id: 'replace', label: ts.modeReplace }, { id: 'append', label: ts.modeAppend }],
        }),
        h(SolidButton, {
            c, color: c.accent, label: ts.apply, onClick: onApply, disabled: disabled || !hasActiveDesign,
            title: hasActiveDesign ? undefined : ts.applyNoDesign,
        }),
        session.source === 'user' && h(WashButton, { c, color: c.error, label: ts.delete, onClick: onDelete, disabled }),
        message && h('span', {
            role: 'status', style: { fontSize: 11, color: c.textDim, fontStyle: 'italic', marginLeft: 'auto', overflowWrap: 'anywhere' },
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
            display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0,
            background: c.bg, color: c.text, fontFamily: FONT, overflow: 'hidden',
        },
    },
        h(SourceBar, {
            session, setField,
            saveOff: hasActiveDesign === false ? t.windowChrome.noDesign : null,
            onSave: () => setSaving(true), onShare: () => setSharing(true), c, ts,
        }),
        h(FilterBar, { session, setField, shown: visible.length, total: entries.length, substrates, c, ts }),
        h(TagBar, { session, setField, tags, toggleTag, c, ts }),
        h('div', {
            style: {
                display: 'grid', gridTemplateColumns: 'clamp(220px, 50%, 300px) minmax(0, 1fr)',
                gridTemplateRows: 'minmax(0, 1fr)', flex: 1, minHeight: 0,
            },
        },
            h(EntryList, {
                entries: visible, selectedId: session.selectedId,
                onSelect: id => { setField('selectedId', id); setMessage(''); },
                openTypes: session.openTypes, onToggleType: toggleType,
                emptyText, c, ts, units: t.units,
            }),
            h('div', { style: { flex: 1, minWidth: 0, overflow: 'auto' } },
                selected
                    ? h(EntryDetail, { entry: selected, c, ts, summaries: t.specification.summaries, lambdaAxis: t.spectralAxis.lambdaShort,
                        noCoverage: t.coatingChooser.noCoverage, units: t.units })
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
