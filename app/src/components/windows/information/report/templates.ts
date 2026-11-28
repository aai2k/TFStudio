type Block = { type: string; on: boolean; settings: Record<string, unknown> };
type Template = { name: string; [key: string]: unknown };
type Result = { success?: boolean; error?: string; presets?: { name: string }[]; preset?: unknown };
type Host = Window & { electronAPI?: { listReportPresets?: () => Promise<Result>; loadReportPreset?: (name: string) => Promise<Result>; saveReportPreset?: (payload: Template) => Promise<Result>; deleteReportPreset?: (name: string) => Promise<Result> } };

/**
 * Report templates: the three that ship plus the ones the user saved.
 *
 * Saved templates live in the report presets folder as `.tfsr` files, through
 * the same channels the earlier presets used; a `ver: 1` file converts on load.
 * Template ids are the built-in key, or `saved:<name>` for a saved one.
 */

import { BUILTIN_TEMPLATES, normalizeTemplate, templateFromBlocks } from '../../../../utils/report/blocks.js';

const SAVED = 'saved:';

export function isSavedTemplate(id: unknown): id is string { return typeof id === 'string' && id.startsWith(SAVED); }
export function savedTemplateName(id: unknown) { return isSavedTemplate(id) ? id.slice(SAVED.length) : null; }
export function savedTemplateId(name: string) { return SAVED + name; }

export async function listSavedTemplates() {
    try {
        const r = await (window as Host).electronAPI?.listReportPresets?.();
        return r?.success ? (r.presets || []).map(p => p.name).filter(Boolean) : [];
    } catch (_) { return []; }
}

/** The template for `id`, or null when it is unknown or cannot be read. */
export async function loadTemplate(id: string) {
    if ((BUILTIN_TEMPLATES as Record<string, Template>)[id]) return (BUILTIN_TEMPLATES as Record<string, Template>)[id];
    const name = savedTemplateName(id);
    if (!name) return null;
    try {
        const r = await (window as Host).electronAPI?.loadReportPreset?.(name);
        return r?.success ? normalizeTemplate(r.preset) : null;
    } catch (_) { return null; }
}

export async function saveTemplate(name: string, blocks: Block[], { paper, lang }: { paper?: string; lang?: string }) {
    const options = { paper, lang };
    const payload = templateFromBlocks(name, blocks, options);
    const r = await (window as Host).electronAPI?.saveReportPreset?.(payload);
    if (!r?.success) throw new Error(r?.error || 'save failed');
    return savedTemplateId(payload.name);
}

export async function deleteTemplate(name: string) {
    const r = await (window as Host).electronAPI?.deleteReportPreset?.(name);
    if (!r?.success) throw new Error(r?.error || 'delete failed');
}

/** Options for the template selector: built-ins first, then the saved ones. */
export function templateOptions(W: { templates?: Record<string, string> }, savedNames: string[]) {
    return [
        ...Object.keys(BUILTIN_TEMPLATES).map(id => ({ id, label: W.templates?.[id] || id })),
        ...savedNames.map(name => ({ id: savedTemplateId(name), label: name })),
    ];
}
