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
