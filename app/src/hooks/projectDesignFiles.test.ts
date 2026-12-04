import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '../constants/locales/en.js';
import { makeDefaultDesign, type SavedDesign } from '../utils/io/newDesign.js';
import { useDesignStore } from './useDesignStore.js';
import { useProjectTree } from './useProjectTree.js';

type SaveResult = { success: boolean; error?: string; mtime?: number };
type Save = (folderId: string, design: SavedDesign, expectedMtime?: number) => Promise<SaveResult>;
type OpenFile = (path: string) => Promise<void>;
type Dialog = Parameters<Parameters<typeof useProjectTree>[0]['setInputDialog']>[0];

const layer = { id: 'source-layer', material: 'builtin:SiO2', thickness: 100 };
const mirror = {
    ...makeDefaultDesign('Mirror', 'mirror'),
    frontLayers: [layer],
};
const row = { id: mirror.id, name: mirror.name, mtime: 1000, design: mirror };
const locations = { mirror: 'Coatings/Mirror.tfs' };
const externalPath = '/shared/Mirror.tfs';

function pendingSave() {
    let resolve!: (result: SaveResult) => void;
    const promise = new Promise<SaveResult>(complete => { resolve = complete; });
    return { promise, resolve };
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
});

async function loadProject() {
    const disk = {
        loadFolders: vi.fn(async () => ({
            success: true, unreadable: 0, folders: [{ id: 'Coatings', name: 'Coatings', items: [row] }],
        })),
        saveDesign: vi.fn<Save>().mockResolvedValue({ success: true, mtime: 2000 }),
        importTfs: vi.fn(),
        openTfsPath: vi.fn(),
        onOpenFile: vi.fn((_open: OpenFile) => () => {}),
    };
    const notify = vi.fn();
    const openTool = vi.fn();
    const setInputDialog = vi.fn<(dialog: Dialog) => void>();
    vi.stubGlobal('electronAPI', disk);

    const { result } = renderHook(() => {
        const store = useDesignStore();
        const project = useProjectTree({
            store, openTool, onRestoreLayout: () => {}, setInputDialog, setMessageNotification: notify, t: en,
        });
        return { store, project };
    });
    await waitFor(() => expect(result.current.project.folders[0]?.items).toHaveLength(1));
    return { result, disk, notify, openTool, setInputDialog };
}

describe('saving a project design', () => {
    it('serializes saves of the same design and uses the time left by the first write', async () => {
        const { result, disk, setInputDialog } = await loadProject();
        const pending = pendingSave();
        disk.saveDesign.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ success: true, mtime: 3000 });
        const workingCopy = result.current.store.designs.mirror;

        await act(async () => {
            const first = result.current.project.saveDesignToDisk('mirror');
            const second = result.current.project.saveDesignToDisk('mirror');
            expect(disk.saveDesign).toHaveBeenCalledTimes(1);
            pending.resolve({ success: true, mtime: 2000 });
            expect(await Promise.all([first, second])).toEqual([true, true]);
        });

        expect(disk.saveDesign.mock.calls.map(([, , mtime]) => mtime)).toEqual([1000, 2000]);
        expect(result.current.project.folders[0]?.items[0]?.mtime).toBe(3000);
        expect(result.current.store.designs.mirror).toBe(workingCopy);
        expect(setInputDialog).not.toHaveBeenCalled();
    });

    it('keeps edits made during a save dirty until their own write succeeds', async () => {
        const { result, disk } = await loadProject();
        const pending = pendingSave();
        disk.saveDesign.mockReturnValueOnce(pending.promise);
        const firstEdit = { ...mirror, notes: 'First edit' };
        const secondEdit = { ...mirror, notes: 'Second edit' };

        await act(async () => {
            result.current.store.handleDesignChange('mirror', firstEdit);
            const save = result.current.project.saveDesignToDisk('mirror');
            result.current.store.handleDesignChange('mirror', secondEdit);
            pending.resolve({ success: true, mtime: 2000 });
            expect(await save).toBe(true);
        });

        expect(result.current.store.diskDesignsRef.current.mirror?.notes).toBe('First edit');
        expect(result.current.store.designs.mirror?.notes).toBe('Second edit');
        expect(result.current.store.dirtyDesigns.mirror).toBe(true);
        await act(async () => { await result.current.project.saveDesignToDisk('mirror'); });
        expect(disk.saveDesign).toHaveBeenLastCalledWith('Coatings', expect.objectContaining({ notes: 'Second edit' }), 2000);
        expect(result.current.store.dirtyDesigns.mirror).toBeFalsy();
    });

    it('keeps the working copy dirty after cancelling an overwrite', async () => {
        const { result, disk, notify, setInputDialog } = await loadProject();
        disk.saveDesign.mockResolvedValueOnce({ success: false, error: 'changed-on-disk', mtime: 1500 });
        await act(async () => {
            result.current.store.handleDesignChange('mirror', { ...mirror, notes: 'Unsaved edit' });
            expect(await result.current.project.saveDesignToDisk('mirror')).toBe(false);
        });
        const prompt = setInputDialog.mock.lastCall?.[0];
        expect(prompt).toMatchObject({ confirm: true, confirmLabel: en.dialogs.changedOnDisk.overwrite });
        prompt?.onCancel();

        expect(setInputDialog).toHaveBeenLastCalledWith(null);
        expect(disk.saveDesign).toHaveBeenCalledTimes(1);
        expect(result.current.store.designs.mirror?.notes).toBe('Unsaved edit');
        expect(result.current.store.dirtyDesigns.mirror).toBe(true);
        expect(result.current.project.folders[0]?.items[0]?.mtime).toBe(1000);
        expect(notify).not.toHaveBeenCalled();
    });

    it('uses the overwrite time for the next checked save', async () => {
        const { result, disk, setInputDialog } = await loadProject();
        disk.saveDesign.mockResolvedValueOnce({ success: false, error: 'changed-on-disk' })
            .mockResolvedValueOnce({ success: true, mtime: 3000 });
        await act(async () => { await result.current.project.saveDesignToDisk('mirror'); });
        await act(async () => { setInputDialog.mock.lastCall?.[0]?.onConfirm(''); });
        await act(async () => { await result.current.project.saveDesignToDisk('mirror'); });
        expect(disk.saveDesign.mock.calls.map(([, , mtime]) => mtime)).toEqual([1000, undefined, 3000]);
    });

    it('keeps the previous file time when a write fails and lets the queued save retry', async () => {
        const { result, disk, notify } = await loadProject();
        disk.saveDesign.mockRejectedValueOnce(new Error('disk full'));
        await act(async () => {
            const first = result.current.project.saveDesignToDisk('mirror');
            const retry = result.current.project.saveDesignToDisk('mirror');
            expect(await Promise.all([first, retry])).toEqual([false, true]);
        });
        expect(disk.saveDesign.mock.calls.map(([, , mtime]) => mtime)).toEqual([1000, 1000]);
        expect(result.current.project.folders[0]?.items[0]?.mtime).toBe(2000);
        expect(notify).toHaveBeenCalledExactlyOnceWith({ type: 'error', message: en.dialogs.saveAs.saveFailed });
    });
});

describe('opening a design file', () => {
    it('selects the existing project row from Open without writing another file', async () => {
        const { result, disk } = await loadProject();
        disk.importTfs.mockResolvedValue({ success: true, folderId: 'Coatings', design: mirror });
        await act(() => result.current.project.openDesignFromFile());
        expect(disk.importTfs).toHaveBeenCalledExactlyOnceWith(locations);
        expect(result.current.store.activeDesignId).toBe('mirror');
        expect(result.current.project.folders[0]?.items).toHaveLength(1);
        expect(disk.saveDesign).not.toHaveBeenCalled();
    });

    it('opens a copy already on disk under its own row and file time', async () => {
        const { result, disk } = await loadProject();
        const copy = { ...mirror, id: 'copy', name: 'Mirror copy' };
        disk.openTfsPath.mockResolvedValue({ success: true, folderId: 'Coatings', design: copy, mtime: 1500 });
        const path = '/Projects/Coatings/Mirror copy.tfs';
        const open = disk.onOpenFile.mock.lastCall![0];
        await act(() => open(path));
        expect(disk.openTfsPath).toHaveBeenCalledExactlyOnceWith(path, locations);
        expect(result.current.project.selectedItem).toMatchObject({ id: 'copy', mtime: 1500 });
        expect(disk.saveDesign).not.toHaveBeenCalled();
    });

    it('imports an outside file with fresh IDs and reopens its saved copy', async () => {
        const { result, disk, openTool } = await loadProject();
        disk.importTfs.mockResolvedValue({ success: true, design: mirror, filePath: externalPath });
        await act(() => result.current.project.openDesignFromFile());
        const [folder, copy] = disk.saveDesign.mock.lastCall!;
        expect(folder).toBe('Coatings');
        expect(copy.name).toBe('Mirror (2)');
        expect(copy.id).not.toBe(mirror.id);
        expect(copy.frontLayers).toEqual([{ ...layer, id: expect.any(String) }]);
        expect(copy.frontLayers?.[0]?.id).not.toBe(layer.id);
        expect(openTool).toHaveBeenCalledExactlyOnceWith('design-editor');

        await act(() => result.current.project.openDesignFromFile());
        expect(disk.saveDesign).toHaveBeenCalledTimes(1);
        expect(result.current.store.activeDesignId).toBe(copy.id);
        expect(result.current.project.folders[0]?.items).toHaveLength(2);
    });

    it('does not remember an external import that failed to write', async () => {
        const { result, disk, openTool } = await loadProject();
        disk.importTfs.mockResolvedValue({ success: true, design: mirror, filePath: externalPath });
        disk.saveDesign.mockResolvedValueOnce({ success: false, error: 'disk full' });

        await act(() => result.current.project.openDesignFromFile());
        expect(result.current.project.folders[0]?.items).toHaveLength(1);
        expect(openTool).not.toHaveBeenCalled();
        await act(() => result.current.project.openDesignFromFile());
        expect(result.current.project.folders[0]?.items).toHaveLength(2);
        expect(disk.saveDesign).toHaveBeenCalledTimes(2);
    });

    it('leaves the project alone when the native picker is cancelled', async () => {
        const { result, disk, notify } = await loadProject();
        disk.importTfs.mockResolvedValue({ success: false, canceled: true });
        await act(() => result.current.project.openDesignFromFile());
        expect(result.current.project.folders[0]?.items).toHaveLength(1);
        expect(notify).not.toHaveBeenCalled();
        expect(disk.saveDesign).not.toHaveBeenCalled();
    });
});
