import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { initCatalogs } from '../../../../utils/materials/catalogManager.js';
import { useExportActions as useCodevExport } from '../codevCoatings/useExportActions.js';
import { useExportActions as useZemaxExport } from '../zemaxCoatings/useExportActions.js';
import type { PreviewInputs } from './coatingExportPreview.js';

const design: SavedDesign = {
    id: 'preview', name: 'Preview',
    incidentMedium: 'Air', exitMedium: 'Air', substrate: { material: 'BK7', thickness: 1 },
    frontLayers: [{ id: 'front', material: 'MgF2', thickness: 90 }],
    backLayers: [{ id: 'back', material: 'SiO2', thickness: 120 }],
};
const defaults = { design, gStart: 450, gEnd: 650, gStep: 100, refNm: 550, catalogRevision: 0, flash: vi.fn() };
type CodevArgs = Parameters<typeof useCodevExport>[0];
type ZemaxArgs = Parameters<typeof useZemaxExport>[0];

function useCodev(inputs: Partial<CodevArgs>) {
    const [saved, setSaved] = useState<{ preview: string; previewInputs: PreviewInputs | null; exportWarnings: CodevArgs['exportWarnings'] }>({
        preview: '', previewInputs: null, exportWarnings: [],
    });
    return useCodevExport({
        ...defaults, z: en.codevCoatings, side: 'front', title: 'Preview', saveName: 'preview', anglesDeg: [0],
        ...inputs, ...saved,
        setExport: (preview, exportWarnings, previewInputs) => setSaved({ preview, exportWarnings, previewInputs }),
    });
}

function useZemax(inputs: Partial<ZemaxArgs>) {
    const [saved, setSaved] = useState<{ preview: string; previewInputs: PreviewInputs | null }>({ preview: '', previewInputs: null });
    return useZemaxExport({
        ...defaults, z: en.zemaxCoatings, scope: 'used', coatName: 'First', thMode: 'absolute',
        ...inputs, ...saved, setPreview: (preview, previewInputs) => setSaved({ preview, previewInputs }),
    });
}

afterEach(() => {
    vi.unstubAllGlobals();
    initCatalogs({});
});

it.each([
    ['side', { side: 'back' }],
    ['design', { design: { ...design, frontLayers: [{ ...design.frontLayers![0], thickness: 110 }] } }],
    ['title', { title: 'Another design' }],
    ['save name', { saveName: 'another' }],
    ['reference wavelength', { refNm: 600 }],
    ['wavelength grid', { gStep: 50 }],
    ['angles', { anglesDeg: [0, 30] }],
] satisfies [string, Partial<CodevArgs>][])('clears CODE V Save after changing the %s', (_field, changed) => {
    const save = vi.fn(async (_text: string, _name: string) => ({ success: true, filePath: 'preview.seq' }));
    vi.stubGlobal('electronAPI', { codevSaveCoatingFile: save });
    const anglesDeg = [0];
    const { result, rerender } = renderHook(useCodev, { initialProps: { anglesDeg } as Partial<CodevArgs> });

    act(() => result.current.onGenerate());
    const original = result.current.preview;
    expect(original).toMatch(/^SAV /m);
    act(() => result.current.onSave());
    expect(save).toHaveBeenCalledExactlyOnceWith(original, expect.stringMatching(/\.seq$/));

    rerender({ anglesDeg, ...changed });
    expect(result.current.preview).toBe('');
    act(() => result.current.onSave());
    expect(save).toHaveBeenCalledTimes(1);

    act(() => result.current.onGenerate());
    expect(result.current.preview).not.toBe(original);
    act(() => result.current.onSave());
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.lastCall?.[0]).toBe(result.current.preview);
});

it.each([
    ['coating name', { coatName: 'Second' }],
    ['design thickness', { design: { ...design, frontLayers: [{ ...design.frontLayers![0], thickness: 110 }] } }],
    ['thickness mode', { thMode: 'relative' }],
    ['wavelength grid', { gStep: 50 }],
    ['material scope', { scope: 'all' }],
] satisfies [string, Partial<ZemaxArgs>][])('clears Zemax Save after changing the %s', (_field, changed) => {
    const save = vi.fn(async () => ({ success: true, filePath: 'COATING.DAT' }));
    vi.stubGlobal('electronAPI', { zemaxSaveCoatingFile: save });
    const { result, rerender } = renderHook(useZemax, { initialProps: {} as Partial<ZemaxArgs> });

    act(() => result.current.onGenerate());
    const original = result.current.preview;
    expect(original).toContain('COAT FIRST');
    rerender(changed);
    expect(result.current.preview).toBe('');
    act(() => result.current.onSave());
    expect(save).not.toHaveBeenCalled();

    act(() => result.current.onGenerate());
    expect(result.current.preview).not.toBe(original);
    act(() => result.current.onSave());
    expect(save).toHaveBeenCalledExactlyOnceWith(result.current.preview, 'COATING.DAT');
});

function replaceFilmIndex(n: number) {
    initCatalogs({
        user_lab: { id: 'user_lab', name: 'Lab', source: 'user', materials: {
            Film: { id: 'Film', name: 'Film', formulaNum: -1, tabData: [[400, n, 0], [800, n, 0]] },
        } },
    });
}

it('clears both previews when a used catalog material changes', () => {
    const save = vi.fn(async () => ({ success: true, filePath: 'coating' }));
    vi.stubGlobal('electronAPI', { zemaxSaveCoatingFile: save, codevSaveCoatingFile: save });
    replaceFilmIndex(2);
    const coated = { ...design, frontLayers: [{ id: 'film', material: 'user_lab:Film', thickness: 90 }] };
    const anglesDeg = [0];
    const codev = renderHook(useCodev, { initialProps: { design: coated, anglesDeg, catalogRevision: 1 } });
    const zemax = renderHook(useZemax, { initialProps: { design: coated, catalogRevision: 1 } });
    act(() => {
        codev.result.current.onGenerate();
        zemax.result.current.onGenerate();
    });
    const before = [codev.result.current.preview, zemax.result.current.preview];
    expect(before.every(Boolean)).toBe(true);

    replaceFilmIndex(2.3);
    codev.rerender({ design: coated, anglesDeg, catalogRevision: 2 });
    zemax.rerender({ design: coated, catalogRevision: 2 });
    act(() => {
        codev.result.current.onSave();
        zemax.result.current.onSave();
    });
    expect(save).not.toHaveBeenCalled();
    expect(codev.result.current.preview).toBe('');
    expect(zemax.result.current.preview).toBe('');

    act(() => {
        codev.result.current.onGenerate();
        zemax.result.current.onGenerate();
    });
    expect(codev.result.current.preview).not.toBe(before[0]);
    expect(zemax.result.current.preview).not.toBe(before[1]);
});
