import { expect, it } from 'vitest';
import { designMaterialLookup } from '../../../../utils/materials/designMaterials.js';
import { duplicateLayerAt, pasteLayersAtDisplayIndex, removeLayers } from './layerActions.js';
import { parseLayers, serializeLayers, writeLayerClipboard } from './layerClipboard.js';
import { expandHerpinLayer, herpinCollapsePreview } from './layerTools.js';

function collapsedStack() {
    const design = {
        surfaceMode: 'front', referenceWavelength: 550,
        frontLayers: [
            { id: 'low-a', material: 'MgF2', thickness: 15 },
            { id: 'high', material: 'Al2O3', thickness: 20 },
            { id: 'low-b', material: 'MgF2', thickness: 15 },
        ],
    };
    return herpinCollapsePreview(design, 'front', ['low-a', 'high', 'low-b'], 550).design;
}

it('keeps the equivalent index and the recipe across designs', () => {
    const source = collapsedStack();
    const clipboard = serializeLayers(writeLayerClipboard(source.frontLayers, source.materials));
    const target = { surfaceMode: 'front', frontLayers: [] };
    const patch = {};
    const [pastedId] = pasteLayersAtDisplayIndex(target, next => Object.assign(patch, next), 'front', 0, parseLayers(clipboard), false);
    const pasted = { ...target, ...patch } as typeof source;
    const equivalent = pasted.frontLayers![0]!;
    expect(designMaterialLookup(pasted)(equivalent.material).getNK(550)[0])
        .toBeCloseTo(source.frontLayers![0]!.herpin!.equivalentIndex, 12);
    const expanded = expandHerpinLayer(pasted, 'front', pastedId!);
    expect(expanded.frontLayers?.map(({ material, thickness }) => [material, thickness]))
        .toEqual([['MgF2', 15], ['Al2O3', 20], ['MgF2', 15]]);
});

it('expands duplicate equivalent layers into independently editable rows', () => {
    const source = collapsedStack();
    const patch = {};
    const duplicate = duplicateLayerAt({ frontLayers: source.frontLayers }, next => Object.assign(patch, next), 'front', 0);
    const first = expandHerpinLayer({ ...source, ...patch }, 'front', source.frontLayers![0]!.id);
    const both = expandHerpinLayer(first, 'front', duplicate!);
    const ids = both.frontLayers!.map(layer => layer.id);
    expect(new Set(ids).size).toBe(6);
    removeLayers({ frontLayers: both.frontLayers }, next => expect(next.frontLayers).toHaveLength(5), 'front', [ids[0]!]);
});

it('reads the original three-column layer format', () => {
    expect(parseLayers('TFStudio Layers v1\nMaterial\tThickness (nm)\tLocked\nSiO2\t97\t1'))
        .toEqual([{ material: 'SiO2', thickness: 97, locked: true }]);
});

it('preserves copied trial offsets and remaps their conflicting frozen base material', () => {
    const film = 'user_lab:Film';
    const shifted = 'private:offset-1';
    const materials = {
        [film]: { id: 'Film', formulaNum: 102, coefficients: [1.71], frozen: true },
        [shifted]: { id: shifted, shiftOf: film, dn: 0.012, dk: 0.004, trialOffset: true },
    };
    const layers = [{ material: shifted, thickness: 100 }];
    const copied = parseLayers(serializeLayers(writeLayerClipboard(layers, materials)));
    const target = { surfaceMode: 'front', frontLayers: [], materials: {
        [film]: { id: 'Film', formulaNum: 102, coefficients: [2.4] },
    } };
    const patch = {};
    pasteLayersAtDisplayIndex(target, next => Object.assign(patch, next), 'front', 0, copied, false);
    const pasted = { ...target, ...patch } as {
        frontLayers: { material: string }[]; materials: Record<string, { shiftOf?: string; frozen?: boolean }>;
    };
    const pastedId = pasted.frontLayers[0]!.material;
    const shiftedBase = pasted.materials[pastedId]!.shiftOf!;
    expect(shiftedBase).not.toBe(film);
    expect(pasted.materials[shiftedBase]!.frozen).toBe(true);
    expect(designMaterialLookup(pasted)(pastedId).getNK(550)).toEqual([1.71 + 0.012, 0.004]);
    expect(designMaterialLookup(pasted)(film).getNK(550)).toEqual([2.4, 0]);
});

it('keeps an equivalent material used by an offset after its original group is expanded', () => {
    const source = collapsedStack();
    const group = source.frontLayers![0]!;
    const shifted = 'private:offset-1';
    const design = {
        ...source,
        frontLayers: [group, { id: 'offset', thickness: 20, material: shifted }],
        materials: { ...source.materials, [shifted]: {
            id: shifted, shiftOf: group.material, dn: 0.02, dk: 0, trialOffset: true,
        } },
    };
    const expanded = { ...design, ...expandHerpinLayer(design, 'front', group.id) };
    expect(designMaterialLookup(expanded)(shifted).getNK(550)[0])
        .toBeCloseTo(group.herpin!.equivalentIndex + 0.02, 12);
});
