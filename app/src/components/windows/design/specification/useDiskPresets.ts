import { makeQualifier } from '../../../../utils/synthesis/qualifiers.js';
import { rowInEnvironment } from '../../../../utils/environments/environments.js';
import type { Dispatch, SetStateAction } from 'react';
import type en from '../../../../constants/locales/en.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
declare const React: typeof import('react');
type Qualifier = { id: string; [key: string]: unknown };
type Preset = { file: string; name: string; count: number };
type Answer = { success?: boolean; error?: string; name?: string; presets?: Preset[]; preset?: { qualifiers?: Qualifier[] } };
type Bridge = { listQualifierPresets?: () => Promise<Answer>; saveQualifierPreset?: (preset: object, options?: object) => Promise<Answer>; loadQualifierPreset?: (name: string) => Promise<Answer>; deleteQualifierPreset?: (name: string, options?: object) => Promise<Answer> };
const host = () => window as Window & { electronAPI?: Bridge };
type Words = typeof en.specification;
type Translation = typeof en;
type InputDialog = { title: string; defaultValue: string; onConfirm: (name: string) => void; onCancel: () => void };
type Common = { ts: Words; setDiskMsg: Dispatch<SetStateAction<string | null>>; setDiskBusy: Dispatch<SetStateAction<boolean>> };
type Refresh = { refreshDiskPresets: () => void };
type Checks = { qualifiers: Qualifier[] };

const { useCallback, useEffect, useState } = React;

// A preset belongs to no design, and an environment id names an environment
// of one design only, so a preset's checks are written and read without
// `env`: each is judged in every environment of the design it is loaded into.
const withoutEnvironment = (checks: Qualifier[]) => checks.map(q => rowInEnvironment(q));

async function refreshPresetsList(setDiskPresets: Dispatch<SetStateAction<Preset[]>>) {
    const bridge = host().electronAPI;
    if (!bridge?.listQualifierPresets) return;
    try {
        const res = await bridge.listQualifierPresets();
        if (res?.success) setDiskPresets(res.presets || []);
    } catch (_) { /* no-op */ }
}

// A preset already saved under the file the name leads to is replaced only
// once the user says so, asked as a delete is.
async function writePreset(name: string, qualifiers: Qualifier[], ts: Words) {
    const preset = { name, description: '', qualifiers: withoutEnvironment(qualifiers) };
    const res = await host().electronAPI!.saveQualifierPreset!(preset);
    if (res?.error !== 'exists') return res;
    if (!window.confirm(ts.confirmReplace(res.name || name))) return null;
    return host().electronAPI!.saveQualifierPreset!(preset, { overwrite: true });
}

async function savePresetToDisk(name: string, { qualifiers, ts, setDiskMsg, setDiskBusy, refreshDiskPresets }: Checks & Common & Refresh) {
    if (!name) return;
    setDiskBusy(true);
    try {
        const res = await writePreset(name, qualifiers, ts);
        if (res === null) return;
        if (res?.success) {
            setDiskMsg((ts.savedAs || 'Saved as') + ' ' + name + '.tfsq');
            refreshDiskPresets();
        } else {
            setDiskMsg((ts.saveError || 'Save failed') + ': ' + (res?.error || 'unknown'));
        }
    } catch (e) {
        setDiskMsg((ts.saveError || 'Save failed') + ': ' + (e as Error).message);
    } finally { setDiskBusy(false); }
}

// Use the app's InputDialog — window.prompt() is not supported in the
// Electron renderer (it throws "prompt() is not supported").
function promptSavePreset({ qualifiers, design, ts, setInputDialog, setDiskMsg, doSavePreset }: Checks & Pick<Common, 'ts' | 'setDiskMsg'> & { design: SavedDesign; setInputDialog?: (dialog: InputDialog | null) => void; doSavePreset: (name: string) => void }) {
    if (!host().electronAPI?.saveQualifierPreset) return;
    if (qualifiers.length === 0) {
        setDiskMsg(ts.noQualifiersToSave || 'Add at least one qualifier first.');
        return;
    }
    if (!setInputDialog) return;
    const defaultName = (design?.name ? design.name + ' spec' : 'New spec');
    setInputDialog({
        title: ts.savePresetPrompt || 'Save spec preset as:',
        defaultValue: defaultName,
        onConfirm: (name: string) => { setInputDialog(null); doSavePreset(name); },
        onCancel:  () => setInputDialog(null),
    });
}

async function loadPresetFromDisk(name: string, mode: string, { qualifiers, writeQualifiers, checkpoint, ts, setDiskMsg, setDiskBusy }: Checks & Common & { writeQualifiers: (checks: Qualifier[]) => void; checkpoint?: () => void }) {
    const bridge = host().electronAPI;
    if (!bridge?.loadQualifierPreset) return;
    setDiskBusy(true);
    try {
        const res = await bridge.loadQualifierPreset(name);
        if (res?.success && Array.isArray(res.preset?.qualifiers)) {
            // Re-stamp ids so the loaded items don't collide with current ones
            const fresh = withoutEnvironment(res.preset.qualifiers).map(({ id: _omit, ...saved }) => makeQualifier(saved));
            if (typeof checkpoint === 'function') checkpoint();
            if (mode === 'append') writeQualifiers([...qualifiers, ...fresh]);
            else                   writeQualifiers(fresh);
            setDiskMsg((ts.loaded || 'Loaded') + ' ' + name);
        } else {
            setDiskMsg((ts.loadError || 'Load failed') + ': ' + (res?.error || 'unknown'));
        }
    } catch (e) {
        setDiskMsg((ts.loadError || 'Load failed') + ': ' + (e as Error).message);
    } finally { setDiskBusy(false); }
}

// A preset the Recycle Bin refused is still there; it is deleted for good only
// once the user says so, asked as the delete was.
async function removePreset(name: string, t: Translation) {
    const res = await host().electronAPI!.deleteQualifierPreset!(name);
    if (res?.error !== 'no-bin') return res;
    if (!window.confirm(t.dialogs.noBin.one(name))) return null;
    return host().electronAPI!.deleteQualifierPreset!(name, { permanent: true });
}

async function deletePresetFromDisk(name: string, { ts, t, setDiskMsg, setDiskBusy, refreshDiskPresets }: Common & Refresh & { t: Translation }) {
    if (!host().electronAPI?.deleteQualifierPreset) return;
    if (!window.confirm((ts.confirmDelete || 'Delete preset') + ' "' + name + '"?')) return;
    setDiskBusy(true);
    try {
        const res = await removePreset(name, t);
        if (res?.success) {
            setDiskMsg((ts.deleted || 'Deleted') + ' ' + name);
            refreshDiskPresets();
        }
    } catch (_) { /* no-op */ }
    finally { setDiskBusy(false); }
}

// User-saved .tfsq presets (Documents\TFStudio\Qualifiers\).
export function useDiskPresets({ qualifiers, writeQualifiers, checkpoint, design, ts, t, setInputDialog }: Checks & { writeQualifiers: (checks: Qualifier[]) => void; checkpoint?: () => void; design: SavedDesign; ts: Words; t: Translation; setInputDialog?: (dialog: InputDialog | null) => void }) {
    const [diskPresets, setDiskPresets] = useState<Preset[]>([]);
    const [diskBusy, setDiskBusy]       = useState(false);
    const [diskMsg,  setDiskMsg]        = useState<string | null>(null);

    const refreshDiskPresets = useCallback(() => refreshPresetsList(setDiskPresets), []);

    useEffect(() => { refreshDiskPresets(); }, [refreshDiskPresets]);

    const doSavePreset = useCallback((name: string) => savePresetToDisk(name, {
        qualifiers, ts, setDiskMsg, setDiskBusy, refreshDiskPresets,
    }), [qualifiers, refreshDiskPresets, ts]);

    const onSavePreset = useCallback(() => promptSavePreset({
        qualifiers, design, ts, setInputDialog, setDiskMsg, doSavePreset,
    }), [qualifiers, design, ts, setInputDialog, doSavePreset]);

    const onLoadDiskPreset = useCallback((name: string, mode: string) => loadPresetFromDisk(name, mode, {
        qualifiers, writeQualifiers, checkpoint, ts, setDiskMsg, setDiskBusy,
    }), [qualifiers, writeQualifiers, checkpoint, ts]);

    const onDeleteDiskPreset = useCallback((name: string) => deletePresetFromDisk(name, {
        ts, t, setDiskMsg, setDiskBusy, refreshDiskPresets,
    }), [refreshDiskPresets, ts, t]);

    return { diskPresets, diskBusy, diskMsg, onSavePreset, onLoadDiskPreset, onDeleteDiskPreset };
}
