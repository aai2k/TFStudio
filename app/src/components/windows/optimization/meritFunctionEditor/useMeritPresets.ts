import type { Dispatch, SetStateAction } from 'react';
import type { SavedDesign, SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Dialog = { confirm?: boolean; title: string; message?: string; defaultValue?: string; confirmLabel?: string; onConfirm: (name: string) => void; onCancel: () => void };
type Preset = { name: string; description?: string; operands: SavedMeritOperand[] };
type Options = { operands: SavedMeritOperand[]; design: SavedDesign; setOperands: (value: SetStateAction<SavedMeritOperand[]>) => void; setSelectedId: (value: string | number | null) => void; checkpoint?: () => void; setInputDialog?: (value: Dialog | null) => void; t: typeof en; te: typeof en['meritFunctionEditor'] };
type Context = Options & { setDiskBusy: (value: boolean) => void; setDiskMsg: (value: string | null) => void; refreshDiskPresets: () => void };
type DiskPreset = { name: string; description?: string };
import { reIdOperands } from './presetOperands.js';

const { useState, useEffect, useCallback } = React;

async function refreshPresets(setDiskPresets: Dispatch<SetStateAction<DiskPreset[]>>) {
    if (!(window as Window & { electronAPI?: typeof import('../../../../backend/electronApi.js').electronApi }).electronAPI?.listMFPresets) return;
    try {
        const result = await (window as Window & { electronAPI?: typeof import('../../../../backend/electronApi.js').electronApi }).electronAPI!.listMFPresets();
        if (result?.success) setDiskPresets((result.presets || []) as DiskPreset[]);
    } catch (_) { /* no-op */ }
}

// Ask in the app's confirm dialog where the window has one, else the browser's.
function confirmThen(ctx: Context, { title, message = '', confirmLabel }: { title: string; message?: string; confirmLabel?: string }, action: () => void) {
    if (ctx.setInputDialog) {
        ctx.setInputDialog({
            confirm: true, title, message,
            confirmLabel: confirmLabel || ctx.t.dialogs?.input?.ok || 'OK',
            onConfirm: () => { ctx.setInputDialog!(null); action(); },
            onCancel: () => ctx.setInputDialog!(null),
        });
    } else if (window.confirm(`${title} ${message}`.trim())) {
        action();
    }
}

// A preset already saved under the file the name leads to is replaced only
// once the user says so, asked as a delete is.
async function savePreset(ctx: Context, name: string, overwrite = false) {
    const trimmed = (name || '').trim();
    if (!(window as Window & { electronAPI?: typeof import('../../../../backend/electronApi.js').electronApi }).electronAPI?.saveMFPreset || !trimmed) return;
    ctx.setDiskBusy(true);
    try {
        const result = await (window as Window & { electronAPI?: typeof import('../../../../backend/electronApi.js').electronApi }).electronAPI!.saveMFPreset(
            { name: trimmed, description: '', operands: ctx.operands }, { overwrite });
        if (result?.error === 'exists') {
            confirmThen(ctx, { title: ctx.te.confirmReplace((result.name as string) || trimmed) },
                () => savePreset(ctx, trimmed, true));
        } else if (result?.success) {
            ctx.setDiskMsg((ctx.te.savedAs || 'Saved as') + ' ' + trimmed + '.tfsm');
            ctx.refreshDiskPresets();
        } else {
            ctx.setDiskMsg((ctx.te.saveError || 'Save failed') + ': ' + (result?.error || 'unknown'));
        }
    } catch (error) {
        ctx.setDiskMsg((ctx.te.saveError || 'Save failed') + ': ' + (error as { message: string }).message);
    } finally {
        ctx.setDiskBusy(false);
    }
}

function requestSavePreset(ctx: Context & { doSavePreset: (name: string) => void }) {
    if (!(window as Window & { electronAPI?: typeof import('../../../../backend/electronApi.js').electronApi }).electronAPI?.saveMFPreset) return;
    if (ctx.operands.length === 0) {
        ctx.setDiskMsg(ctx.te.noOpsToSave || 'Add at least one operand first.');
        return;
    }
    const defaultName = ctx.design?.name ? ctx.design.name + ' MF' : 'New MF';
    const prompt = ctx.te.savePresetPrompt || 'Save merit function as:';
    if (ctx.setInputDialog) {
        ctx.setInputDialog({
            title: prompt, defaultValue: defaultName,
            onConfirm: (name: string) => { ctx.setInputDialog!(null); ctx.doSavePreset(name); },
            onCancel: () => ctx.setInputDialog!(null),
        });
    } else {
        ctx.doSavePreset(defaultName);
    }
}

async function loadPreset(ctx: Context, name: string, mode: string) {
    if (!(window as Window & { electronAPI?: typeof import('../../../../backend/electronApi.js').electronApi }).electronAPI?.loadMFPreset || !name) return;
    ctx.setDiskBusy(true);
    try {
        const result = await (window as Window & { electronAPI?: typeof import('../../../../backend/electronApi.js').electronApi }).electronAPI!.loadMFPreset(name);
        if (result?.success && Array.isArray((result.preset as Preset | undefined)?.operands)) {
            const fresh = reIdOperands((result.preset as Preset).operands);
            if (typeof ctx.checkpoint === 'function') ctx.checkpoint();
            ctx.setOperands(prev => mode === 'append' ? [...prev, ...fresh] : fresh);
            ctx.setSelectedId(null);
            ctx.setDiskMsg((ctx.te.loaded || 'Loaded') + ' ' + name);
        } else {
            ctx.setDiskMsg((ctx.te.loadError || 'Load failed') + ': ' + (result?.error || 'unknown'));
        }
    } catch (error) {
        ctx.setDiskMsg((ctx.te.loadError || 'Load failed') + ': ' + (error as { message: string }).message);
    } finally {
        ctx.setDiskBusy(false);
    }
}

// A preset the Recycle Bin refused is still there; it is deleted for good only
// once the user says so.
async function deletePreset(ctx: Context, name: string, options?: { permanent: boolean }) {
    if (!(window as Window & { electronAPI?: typeof import('../../../../backend/electronApi.js').electronApi }).electronAPI?.deleteMFPreset || !name) return;
    ctx.setDiskBusy(true);
    try {
        const result = await (window as Window & { electronAPI?: typeof import('../../../../backend/electronApi.js').electronApi }).electronAPI!.deleteMFPreset(name, options);
        if (result?.error === 'no-bin') {
            confirmThen(ctx, { title: ctx.t.dialogs.noBin.one(name), confirmLabel: ctx.t.explorer.delete },
                () => deletePreset(ctx, name, { permanent: true }));
        } else if (result?.success) {
            ctx.setDiskMsg((ctx.te.deleted || 'Deleted') + ' ' + name);
            ctx.refreshDiskPresets();
        }
    } catch (_) { /* no-op */ }
    finally { ctx.setDiskBusy(false); }
}

function requestDeletePreset(ctx: Context & { doDeletePreset: (name: string) => void }, name: string) {
    if (!name) return;
    const title = ctx.te.confirmDelete || 'Delete preset';
    confirmThen(ctx, { title, message: '"' + name + '"?' }, () => ctx.doDeletePreset(name));
}

export function useMeritPresets(options: Options) {
    const [diskPresets, setDiskPresets] = useState<DiskPreset[]>([]);
    const [diskBusy, setDiskBusy] = useState(false);
    const [diskMsg, setDiskMsg] = useState<string | null>(null);

    const refreshDiskPresets = useCallback(() => refreshPresets(setDiskPresets), []);
    useEffect(() => { refreshDiskPresets(); }, [refreshDiskPresets]);

    const baseContext = {
        ...options, setDiskPresets, setDiskBusy, setDiskMsg, refreshDiskPresets,
    };
    const doSavePreset = useCallback((name: string) => savePreset(baseContext, name), [options.operands, refreshDiskPresets, options.te]);
    const onSavePreset = useCallback(() => requestSavePreset({ ...baseContext, doSavePreset }),
        [options.operands.length, options.design, options.setInputDialog, doSavePreset, options.te]);
    const onLoadDiskPreset = useCallback((name: string, mode: string) => loadPreset(baseContext, name, mode),
        [options.setOperands, options.checkpoint, options.te]);
    const doDeletePreset = useCallback((name: string) => deletePreset(baseContext, name), [refreshDiskPresets, options.te]);
    const onDeleteDiskPreset = useCallback((name: string) => requestDeletePreset({ ...baseContext, doDeletePreset }, name),
        [options.setInputDialog, doDeletePreset, options.te, options.t]);

    return {
        diskPresets, diskBusy, diskMsg,
        onSavePreset, onLoadDiskPreset, onDeleteDiskPreset,
    };
}
