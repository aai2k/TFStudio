/**
 * The Report window's actions, grouped by what they touch: the block list,
 * the templates, and the export of the finished document.
 */

import { textClipboard } from '../../../../utils/misc/textClipboard.js';
import { newBlock, withDefaults, blocksFromTemplate } from '../../../../utils/report/blocks.js';
import { pdfHeaderTemplate, pdfFooterTemplate, reportFileBase } from '../../../../utils/report/template.js';
import { settingsFromWindow } from './blockSources.js';
import { listSavedTemplates, loadTemplate, saveTemplate, deleteTemplate } from './templates.js';
import { tablesAsText } from './exportTables.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type Block = { id: string; type: string; on: boolean; settings: Record<string, unknown> };
type Words = typeof en.report.window;
type Status = { kind: 'ok' | 'err' | 'busy'; msg: string } | null;
type State = { paper: string; lang: string; doc: Record<string, unknown> };
type Template = { paper?: string; lang?: string | null; doc?: Record<string, unknown> };
type ExportResult = { success?: boolean; canceled?: boolean; path?: string; error?: string } | null | undefined;
type Host = Window & { electronAPI?: { exportReportPdf?: (html: string, name: string, options: object) => Promise<ExportResult>; saveReportHtml?: (html: string, name: string) => Promise<ExportResult> } };
const { useCallback, useEffect, useState } = React;

function moveItem<T>(list: T[], from: number, to: number) {
    const inside = (i: number) => i >= 0 && i < list.length;
    if (from === to || !inside(from) || !inside(to)) return list;
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    return next;
}

export function useBlockActions({ blocks, setBlocks, design }: { blocks: Block[]; setBlocks: (blocks: Block[]) => void; design: SavedDesign | null | undefined }) {
    const toggleBlock = useCallback((id: string) =>
        setBlocks(blocks.map(b => (b.id === id ? { ...b, on: !b.on } : b))), [blocks, setBlocks]);
    const moveBlock = useCallback((id: string, dir: number) => {
        const i = blocks.findIndex(b => b.id === id);
        setBlocks(moveItem(blocks, i, i + dir));
    }, [blocks, setBlocks]);
    const reorderBlock = useCallback((from: number, to: number) => setBlocks(moveItem(blocks, from, to)), [blocks, setBlocks]);
    const removeBlock = useCallback((id: string) => setBlocks(blocks.filter(b => b.id !== id)), [blocks, setBlocks]);
    // A new block starts from the settings its window shows now.
    const addBlock = useCallback((type: string) =>
        setBlocks([...blocks, newBlock(type, settingsFromWindow(type, design))]), [blocks, design, setBlocks]);
    const setBlockSettings = useCallback((id: string, changes: Record<string, unknown>) => setBlocks(blocks.map(b =>
        (b.id === id ? { ...b, settings: { ...withDefaults(b.type, b.settings), ...changes } } : b))), [blocks, setBlocks]);
    return { toggleBlock, moveBlock, reorderBlock, removeBlock, addBlock, setBlockSettings };
}

export function useTemplateActions({ W, blocks, state, patch, setStatus }: { W: Words; blocks: Block[]; state: State; patch: (changes: object) => void; setStatus: (status: Status) => void }) {
    const [savedTemplates, setSavedTemplates] = useState<string[]>([]);
    useEffect(() => { listSavedTemplates().then(setSavedTemplates); }, []);

    const applyTemplate = useCallback(async (id: string) => {
        const template = await loadTemplate(id) as Template | null;
        if (!template) return;
        patch({
            templateId: id, blocks: blocksFromTemplate(template),
            paper: template.paper || state.paper, lang: template.lang ?? state.lang,
            // A preset converted from the earlier wizard brings its cover fields.
            ...(template.doc ? { doc: { ...state.doc, ...template.doc } } : {}),
        });
    }, [patch, state.paper, state.lang, state.doc]);

    const saveAsTemplate = useCallback(async (name: string) => {
        if (!String(name || '').trim()) { setStatus({ kind: 'err', msg: W.templateNameRequired }); return; }
        try {
            const id = await saveTemplate(name, blocks, { paper: state.paper, lang: state.lang });
            setSavedTemplates(await listSavedTemplates());
            patch({ templateId: id });
            setStatus({ kind: 'ok', msg: W.templateSaved });
        } catch (e) { setStatus({ kind: 'err', msg: (e as Error).message }); }
    }, [W, blocks, patch, setStatus, state.paper, state.lang]);

    const removeTemplate = useCallback(async (name: string) => {
        try { await deleteTemplate(name); setSavedTemplates(await listSavedTemplates()); }
        catch (e) { setStatus({ kind: 'err', msg: (e as Error).message }); }
    }, [setStatus]);

    return { savedTemplates, applyTemplate, saveAsTemplate, removeTemplate };
}

function useCopyTables(W: Words, html: string, setStatus: (status: Status) => void) {
    const clipboard = textClipboard();
    const copy = useCallback(async () => {
        if (!html || !clipboard) return;
        try {
            await clipboard.writeText(tablesAsText(html));
            setStatus({ kind: 'ok', msg: W.copied });
        } catch (error) {
            setStatus({ kind: 'err', msg: W.exportFailed(error instanceof Error ? error.message : String(error)) });
        }
    }, [W, html, clipboard, setStatus]);
    return typeof clipboard?.writeText === 'function' ? copy : undefined;
}

export function useExportActions({ W, html, doc, items, paper, tr, branding, meta, setStatus }: { W: Words; html: string; doc: object; items: object[]; paper: string; tr: object; branding: object; meta: object; setStatus: (status: Status) => void }) {
    const finish = useCallback((r: ExportResult) => {
        if (r?.success) setStatus({ kind: 'ok', msg: `${W.saved}: ${r.path}` });
        else if (r?.canceled) setStatus(null);
        else setStatus({ kind: 'err', msg: W.exportFailed(r?.error || 'unavailable') });
    }, [W, setStatus]);

    // One wrapper for both file exports: the busy notice, the call, the outcome.
    const run = useCallback(async (call: () => Promise<ExportResult> | undefined) => {
        if (!html) return;
        setStatus({ kind: 'busy', msg: W.exporting });
        try { finish(await call()); }
        catch (e) { setStatus({ kind: 'err', msg: W.exportFailed((e as Error).message) }); }
    }, [W, html, finish, setStatus]);

    const exportPdf = useCallback(() => run(() => (window as Host).electronAPI?.exportReportPdf?.(html, reportFileBase(doc, items) + '.pdf', {
        pageSize: paper,
        headerTemplate: pdfHeaderTemplate({ tr: tr as Parameters<typeof pdfHeaderTemplate>[0]['tr'], doc, designs: items as never[] }),
        footerTemplate: pdfFooterTemplate({ tr: tr as Parameters<typeof pdfFooterTemplate>[0]['tr'], brand: branding, meta, designs: items as never[] }),
    })), [run, html, doc, items, paper, tr, branding, meta]);

    const exportHtml = useCallback(() => run(() =>
        (window as Host).electronAPI?.saveReportHtml?.(html, reportFileBase(doc, items) + '.html')), [run, html, doc, items]);

    const copyTables = useCopyTables(W, html, setStatus);
    return {
        exportPdf: (window as Host).electronAPI?.exportReportPdf ? exportPdf : undefined,
        exportHtml,
        copyTables,
    };
}
