import { afterEach, expect, it, vi } from 'vitest';
import { electronApi } from '../../backend/electronApi.js';
import en from '../../constants/locales/en.js';
import { initCatalogs } from '../materials/catalogManager.js';
import { resolveDesignMaterial } from '../materials/designMaterials.js';
import { entryDesign, makeCoatingEntry } from './entryModel.js';
import { packCoating } from './share.js';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

afterEach(() => {
    vi.unstubAllGlobals();
    invoke.mockReset();
    initCatalogs({});
});

it('packs a legacy coating attachment with the recipe and current material definition', async () => {
    const materialId = 'user_lab:Film';
    const film = (n: number) => ({ id: 'Film', name: 'Film', formulaNum: -1, tabData: [[400, n, 0], [800, n, 0]] });
    const entry = makeCoatingEntry({
        name: 'Lab AR', substrate: 'BK7', band: [450, 700],
        layers: [{ material: materialId, thickness: 87.5 }, { material: 'MgF2', thickness: 95 }],
        materials: { [materialId]: film(2.0) },
    });
    initCatalogs({ user_lab: { id: 'user_lab', name: 'Lab', source: 'user', materials: { Film: film(2.3) } } });
    vi.stubGlobal('electronAPI', electronApi);
    invoke.mockResolvedValue({ success: true, filePath: 'lab-ar.tfsc.json' });

    const title = en.coatingLibrary.share.pack;
    expect(await packCoating(entry, title)).toEqual({ success: true, filePath: 'lab-ar.tfsc.json' });
    expect(invoke).toHaveBeenCalledExactlyOnceWith('host_coating_pack', {
        text: expect.any(String), suggestedName: 'lab-ar.tfsc.json', title,
    });
    const attachment = JSON.parse(invoke.mock.calls[0]![1].text);
    expect(attachment.layers).toEqual(entry.layers);
    expect(attachment.materials[materialId].tabData).toEqual(film(2.3).tabData);

    initCatalogs({});
    const imported = makeCoatingEntry(attachment);
    expect(imported.layers).toEqual(entry.layers);
    expect(imported.bands).toEqual(entry.bands);
    const recipientDesign = entryDesign(imported);
    expect(recipientDesign.frontLayers).toMatchObject([{ thickness: 95 }, { thickness: 87.5 }]);
    const resolved = resolveDesignMaterial(recipientDesign, materialId);
    expect(resolved.status).toBe('embedded');
    expect(resolved.material.getNK(550)).toEqual([2.3, 0]);
});

it('keeps cancellation and native write errors distinguishable', async () => {
    const entry = makeCoatingEntry({ name: 'Lab AR' });
    const title = en.coatingLibrary.share.pack;
    vi.stubGlobal('electronAPI', electronApi);
    invoke.mockResolvedValueOnce({ success: false, canceled: true }).mockRejectedValueOnce('Write failed');
    expect(await packCoating(entry, title)).toEqual({ success: false, canceled: true });
    expect(await packCoating(entry, title)).toEqual({ success: false, error: 'Write failed' });
});
