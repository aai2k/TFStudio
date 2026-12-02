import { expect, it, vi } from 'vitest';
import { CATALOGS_CHANGED, persistCatalog } from './persistence.js';

it('waits for the desktop catalog write before notifying analyses of an edit', async () => {
    let finishWrite!: (result: { success: boolean }) => void;
    const saveCatalog = vi.fn(() => new Promise<{ success: boolean }>(resolve => { finishWrite = resolve; }));
    vi.stubGlobal('electronAPI', { nativeWindows: true, saveCatalog });
    const onChange = vi.fn();
    window.addEventListener(CATALOGS_CHANGED, onChange);
    try {
        const catalog = { id: 'lab', name: 'Lab', source: 'user', materials: {} };
        const removed = { 'lab:Glass': { id: 'Glass', name: 'Glass', nd: 1.5 } };
        const pending = persistCatalog(catalog, removed);
        expect(saveCatalog).toHaveBeenCalledOnce();
        expect(onChange).not.toHaveBeenCalled();

        finishWrite({ success: true });
        await expect(pending).resolves.toEqual({ success: true });
        expect(onChange).toHaveBeenCalledOnce();
        expect(onChange.mock.calls[0]?.[0].detail).toEqual({ removed });
    } finally {
        window.removeEventListener(CATALOGS_CHANGED, onChange);
        vi.unstubAllGlobals();
    }
});
