import { afterEach, expect, it, vi } from 'vitest';
import { getCatalog, getCatalogs } from './catalogManager.js';
import { loadCatalogsFromDisk } from './catalogStartup.js';

const opalTime = 1_687_515_334_421.281;
const agf = 'NM N-BK7 2 517642.251 1.5168 64.17 0 1\nCD 1.03961212 .00600069867 .231792344 .0200179144 1.01046945 103.560653\n';
const glassFile = (fileName: string) => ({ fileName, size: agf.length, text: agf, mtimeMs: opalTime });
const glass = { id: 'N-BK7', name: 'User glass', nd: 1.77777, comment: 'measured locally' };
const lab = { id: 'lab', uid: 'original-stamp', source: 'agf', name: 'Lab', materials: { 'N-BK7': glass } };

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

it('preserves glass edits for an unchanged AGF and refreshes a changed source', async () => {
    const source = { sourceFile: 'Lab.agf', sourceMtime: opalTime, sourceSize: agf.length };
    const input = { ...lab, ...source };
    const scanAgfDir = vi.fn().mockResolvedValue({ success: true, files: [glassFile('Lab.agf')] });
    const loadCatalogs = vi.fn().mockResolvedValue({ success: true, catalogs: { lab: input }, agfNames: ['lab'] });
    let finishSave!: (answer: { success: boolean }) => void;
    const saveCatalog = vi.fn((_catalog: unknown, _mtime: unknown, _mode: string) =>
        new Promise<{ success: boolean }>(resolve => { finishSave = resolve; }));
    vi.stubGlobal('electronAPI', {
        loadCatalogs, scanAgfDir, saveCatalog,
    });
    await loadCatalogsFromDisk();
    expect(getCatalog('lab')?.materials['N-BK7']?.nd).toBe(1.77777);
    expect(saveCatalog).not.toHaveBeenCalled();
    scanAgfDir.mockResolvedValue({ success: true, files: [{ ...glassFile('Lab.agf'), mtimeMs: opalTime + 1 }] });
    const refresh = loadCatalogsFromDisk();
    await vi.waitFor(() => expect(saveCatalog).toHaveBeenCalledOnce());
    expect(loadCatalogs).toHaveBeenCalledTimes(2);
    finishSave({ success: true });
    await refresh;
    expect(getCatalog('lab')?.materials['N-BK7']?.nd).toBe(1.5168);
    expect(saveCatalog).toHaveBeenCalledOnce();
    expect(saveCatalog.mock.calls[0]![2]).toBe('refresh');
    expect(loadCatalogs).toHaveBeenCalledTimes(3);
});

it('records older AGF source metadata separately and avoids occupied filenames', async () => {
    const saveCatalog = vi.fn().mockResolvedValue({ success: true });
    const recordAgfSource = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('electronAPI', {
        loadCatalogs: async () => ({ success: true, catalogs: { lab }, agfNames: ['lab', 'occupied'] }),
        scanAgfDir: async () => ({ success: true, files: [glassFile('Lab.agf'), glassFile('Occupied.agf')] }),
        saveCatalog, recordAgfSource,
    });
    await loadCatalogsFromDisk();
    expect(recordAgfSource).toHaveBeenCalledWith('lab', 'original-stamp', {
        sourceFile: 'Lab.agf', sourceMtime: opalTime, sourceSize: agf.length,
    });
    const added = getCatalogs().find(cat => cat.sourceFile === 'Occupied.agf');
    expect(added?.id).toMatch(/^occupied_[0-9a-f]{8}$/);
    expect(saveCatalog.mock.calls.map(([cat]) => cat.id)).toEqual([added?.id]);
    expect(saveCatalog.mock.calls[0]![2]).toBe('scan');
});

it('retries only failed legacy catalog writes and preserves a conflicting disk catalog', async () => {
    const old = (id: string, name = id) => ({ id, name, source: 'user', materials: {} });
    const first = old('first'), second = old('second'), third = old('third');
    const conflict = old('conflict', 'kept in old localStorage');
    const disk: Record<string, ReturnType<typeof old>> = { conflict: old('conflict', 'kept on disk') };
    localStorage.setItem('tf_catalogs', JSON.stringify({ first, second, third, conflict }));
    let busy = true;
    const saveCatalog = vi.fn(async (cat: ReturnType<typeof old>, _mtime: unknown, mode: string) => {
        expect(mode).toBe('create');
        if (busy && cat.id === 'second') return { success: false };
        if (busy && cat.id === 'third') throw new Error('folder temporarily offline');
        disk[cat.id] = structuredClone(cat);
        return { success: true };
    });
    vi.stubGlobal('electronAPI', {
        loadCatalogs: async () => ({ success: true, catalogs: structuredClone(disk) }), saveCatalog,
    });
    await loadCatalogsFromDisk();
    expect(JSON.parse(localStorage.getItem('tf_catalogs')!)).toEqual({ second, third, conflict });
    busy = false;
    await loadCatalogsFromDisk();
    expect(JSON.parse(localStorage.getItem('tf_catalogs')!)).toEqual({ conflict });
    expect(disk.conflict!.name).toBe('kept on disk');
    expect(saveCatalog.mock.calls.map(([cat]) => cat.id)).toEqual(['first', 'second', 'third', 'second', 'third']);
    delete disk.conflict;
    await loadCatalogsFromDisk();
    expect(localStorage.getItem('tf_catalogs')).toBeNull();
    expect(disk.conflict!.name).toBe('kept in old localStorage');
});

it('preserves a legacy catalog edited while its disk write was pending', async () => {
    const old = { id: 'lab', source: 'user', name: 'First value', materials: {} };
    localStorage.setItem('tf_catalogs', JSON.stringify({ lab: old }));
    const edited = JSON.stringify({ lab: { ...old, name: 'Edited from another window' } }, null, 2);
    vi.stubGlobal('electronAPI', {
        loadCatalogs: async () => ({ success: true, catalogs: {} }),
        saveCatalog: async () => { localStorage.setItem('tf_catalogs', edited); return { success: true }; },
    });
    await loadCatalogsFromDisk();
    expect(localStorage.getItem('tf_catalogs')).toBe(edited);
});
