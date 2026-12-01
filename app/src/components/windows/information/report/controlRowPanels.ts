/**
 * The controls on the Report window's control row: template, designs, the
 * document fields and the branding profile. Each panel opens over the page.
 */

import { FieldLabel, SelectField, CheckField } from '../../analysis/chrome/controls.js';
import { PopoverButton, SettingsMenu, SettingRow, SettingDivider } from '../../analysis/chrome/popover.js';
import { TextField, ColorField, PanelButton } from './controls.js';
import { templateOptions, isSavedTemplate } from './templates.js';
import { updateBranding, saveBranding } from './branding.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type Words = typeof en.report.window;
type Design = { id: string; name?: string };
type Folder = { id: string; name?: string; items?: { id: string }[] };
type Branding = { company: string; line2: string; accent: string; footer: string; designer: string; logoDataUrl: string | null };
type Host = Window & { electronAPI?: { loadReportLogo?: () => Promise<{ success?: boolean; dataUrl?: string; error?: string }> } };
const { createElement: h, useState } = React;

const hint = (c: Palette, text: string) => h('div', { style: { fontSize: 10, color: c.textDim, lineHeight: 1.5, marginTop: 6 } }, text);

export function TemplateControl({ c, W, templateId, savedTemplates, onApply, onSave, onDelete }: { c: Palette; W: Words; templateId: string; savedTemplates: string[]; onApply: (id: string) => void; onSave: (name: string) => void; onDelete: (name: string) => void }) {
    const [name, setName] = useState('');
    const options = templateOptions(W, savedTemplates);
    const value = options.some(o => o.id === templateId) ? templateId : options[0]!.id;
    return [
        h(FieldLabel, { key: 'label', c }, W.template),
        h(SelectField, { key: 'select', c, value, options, width: 150, onChange: onApply }),
        h(PopoverButton, { key: 'save', c, label: W.saveTemplate, width: 260 },
            h(SettingRow, { c, label: W.templateName },
                h(TextField, { c, value: name, width: 140, onChange: setName }),
                h(PanelButton, { c, label: W.save, disabled: !name.trim(), onClick: () => { onSave(name.trim()); setName(''); } })),
            savedTemplates.length > 0 && h(SettingDivider, { c }),
            savedTemplates.map(saved => h('div', {
                key: saved, style: { display: 'flex', alignItems: 'center', gap: 8, minHeight: 26 },
            },
                h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, saved),
                h(PanelButton, { c, label: W.deleteTemplate, tone: c.error, onClick: () => onDelete(saved) }))),
            isSavedTemplate(templateId) ? null : hint(c, W.builtinTemplates),
        ),
    ];
}

// The open designs under the project folders they sit in, as the explorer
// shows them. A design in no folder lands in a trailing group.
export function groupDesignsByFolder(designs: Design[], folders: Folder[] | null | undefined, otherName: string) {
    const byId = new Map(designs.map(d => [d.id, d]));
    const placed = new Set<string>();
    const groups: { name: string; designs: Design[] }[] = [];
    for (const folder of folders || []) {
        const inFolder = (folder.items || []).map(item => byId.get(item.id)).filter((design): design is Design => Boolean(design));
        inFolder.forEach(d => placed.add(d.id));
        if (inFolder.length) groups.push({ name: folder.name || folder.id, designs: inFolder });
    }
    const rest = designs.filter(d => !placed.has(d.id));
    if (rest.length) groups.push({ name: groups.length ? otherName : '', designs: rest });
    return groups;
}

// Past this many designs the picker gets a search field.
const FILTER_ABOVE = 8;

function groupTitle(c: Palette, name: string) {
    return h('div', {
        style: {
            fontSize: 10, fontWeight: 700, color: c.textDim, textTransform: 'uppercase',
            letterSpacing: '0.06em', padding: '6px 0 2px', userSelect: 'none',
        },
    }, name);
}

export function DesignsControl({ c, W, designs, folders, activeDesignId, scope, selectedIds, onUseCurrent, onSelect }: { c: Palette; W: Words; designs: Design[]; folders?: Folder[] | null; activeDesignId?: string | null; scope: string; selectedIds: string[]; onUseCurrent: () => void; onSelect: (id: string, checked: boolean) => void }) {
    const [filter, setFilter] = useState('');
    const count = scope === 'selected' ? selectedIds.filter(id => designs.some(d => d.id === id)).length : 0;
    const label = count > 0 ? W.designCount(count) : W.currentDesign;
    const needle = filter.trim().toLowerCase();
    const groups = groupDesignsByFolder(designs, folders, W.otherDesigns)
        .map(group => ({ ...group, designs: group.designs.filter(d => !needle || (d.name || d.id).toLowerCase().includes(needle)) }))
        .filter(group => group.designs.length);
    return [
        h(FieldLabel, { key: 'label', c }, W.designs),
        h(PopoverButton, { key: 'pick', c, label, width: 300 },
            h(CheckField, { c, label: W.currentDesign, checked: count === 0, onChange: onUseCurrent }),
            designs.length > FILTER_ABOVE && h('div', { style: { padding: '6px 0 2px' } },
                h(TextField, { c, value: filter, width: 270, placeholder: W.findDesign, onChange: setFilter })),
            h(SettingDivider, { c }),
            designs.length === 0 && h('div', { style: { color: c.textDim } }, W.noDesigns),
            groups.map(group => h('div', { key: group.name },
                group.name && groupTitle(c, group.name),
                group.designs.map(d => h('div', { key: d.id, style: { padding: '2px 0' } },
                    h(CheckField, {
                        c, label: d.name || d.id, checked: count > 0 && selectedIds.includes(d.id),
                        onChange: e => onSelect(d.id, e.target.checked),
                        title: d.id === activeDesignId ? W.currentDesign : undefined,
                    }))))),
            hint(c, W.pickDesigns),
        ),
    ];
}

const DOC_FIELDS = ['title', 'customer', 'docNo', 'revision', 'date', 'designer'] as const;

export function DocumentPanel({ c, W, doc, onChange }: { c: Palette; W: Words; doc: Partial<Record<typeof DOC_FIELDS[number], string>>; onChange: (key: string, value: string) => void }) {
    return h(PopoverButton, { c, label: W.document, width: 300 },
        DOC_FIELDS.map(key => h(SettingRow, { key, c, label: W[key] },
            h(TextField, { c, value: doc[key] || '', width: 200, onChange: v => onChange(key, v) }))));
}

export function BrandingPanel({ c, t, W, branding }: { c: Palette; t: typeof en; W: Words; branding: Branding }) {
    const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
    const set = (key: keyof Branding) => (v: string) => updateBranding({ [key]: v });
    const loadLogo = async () => {
        setStatus(null);
        try {
            const r = await (window as Host).electronAPI?.loadReportLogo?.();
            if (r?.success && r.dataUrl) updateBranding({ logoDataUrl: r.dataUrl });
            else if (r?.error) setStatus({ ok: false, msg: r.error });
        } catch (error) {
            setStatus({ ok: false, msg: error instanceof Error ? error.message : String(error) });
        }
    };
    const save = async () => {
        try { await saveBranding(); setStatus({ ok: true, msg: W.brandingSaved }); }
        catch (e) { setStatus({ ok: false, msg: (e as Error).message }); }
    };
    return h(SettingsMenu, { c, t, label: W.branding, width: 320 },
        h(SettingRow, { c, label: W.company }, h(TextField, { c, value: branding.company, width: 210, onChange: set('company') })),
        h(SettingRow, { c, label: W.line2 }, h(TextField, { c, value: branding.line2, width: 210, onChange: set('line2') })),
        h(SettingRow, { c, label: W.accent }, h(ColorField, { c, value: branding.accent, onChange: set('accent') })),
        h(SettingRow, { c, label: W.footer }, h(TextField, { c, value: branding.footer, width: 210, onChange: set('footer') })),
        h(SettingRow, { c, label: W.designer }, h(TextField, { c, value: branding.designer, width: 210, onChange: set('designer') })),
        h(SettingRow, { c, label: W.logo },
            branding.logoDataUrl && h('img', { src: branding.logoDataUrl, alt: '', style: { maxHeight: 24, maxWidth: 80, background: '#fff', borderRadius: 3 } }),
            h(PanelButton, { c, label: W.loadLogo, onClick: loadLogo }),
            branding.logoDataUrl && h(PanelButton, { c, label: W.clearLogo, onClick: () => updateBranding({ logoDataUrl: null }) })),
        h('div', { style: { display: 'flex', gap: 6, marginTop: 8, paddingTop: 8, borderTop: `1px solid ${c.border}`, alignItems: 'center' } },
            h(PanelButton, { c, label: W.saveBranding, onClick: save }),
            status && h('span', { style: { color: status.ok ? c.success : c.error, flex: 1 } }, status.msg)),
        hint(c, W.brandingHint),
    );
}
