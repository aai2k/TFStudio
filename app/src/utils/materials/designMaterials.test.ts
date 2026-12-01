import { afterEach, expect, it } from 'vitest';
import { fieldEdit, fieldValue, layerMaterials } from '../../components/windows/design/environments/environmentFields.js';
import { environmentDesign, environmentLayerFactors } from '../environments/environments.js';
import { makeDefaultDesign } from '../io/newDesign.js';
import { initCatalogs } from './catalogManager.js';
import { buildDesignCatalog } from './designCatalog.js';
import { embedDesignMaterials, resolveDesignMaterial } from './designMaterials.js';
import { designRangeCoverage } from './materialRange.js';

afterEach(() => initCatalogs());

const source = 'user_lab:Film';
const offset = 'trial:offset-1';

function trialDesign() {
    return {
        ...makeDefaultDesign('Mirror (Trial 7)'),
        frontLayers: [{ id: 'f1', thickness: 100.2, material: offset }],
        materials: {
            [source]: { id: 'Film', name: 'Film', formulaNum: 102, coefficients: [1.71], frozen: true },
            [offset]: { id: offset, name: 'Film (trial offset 1)', shiftOf: source, dn: 0.0123456789, dk: 0.004, trialOffset: true },
        },
    };
}

it('keeps the shifted material and its frozen base when re-saving a trial', () => {
    const saved = JSON.parse(JSON.stringify(embedDesignMaterials(trialDesign()))) as ReturnType<typeof trialDesign>;
    const material = { id: 'Film', name: 'Edited catalog film', formulaNum: 102, coefficients: [2.4] };
    initCatalogs({
        user_lab: { id: 'user_lab', name: 'Lab', source: 'user', materials: { Film: material } },
    });

    expect(resolveDesignMaterial(saved, source).material.getNK(530)).toEqual([1.71, 0]);
    expect(resolveDesignMaterial(saved, offset).material.getNK(530)).toEqual([1.71 + 0.0123456789, 0.004]);
    expect(buildDesignCatalog(saved, 'Design materials')?.materials[offset]?.name).toBe('Film (trial offset 1)');
    expect(embedDesignMaterials(saved).materials).toEqual(saved.materials);
});

it('applies an environment’s factor and material swap before the trial index offsets', () => {
    const design = {
        ...trialDesign(),
        environments: [
            { id: 'base' },
            { id: 'swap', materialSwaps: { [source]: 'BK7' }, thicknessFactors: { [source]: 0.84 } },
        ],
    };
    const projected = environmentDesign(design, 'swap');
    const [n, k] = resolveDesignMaterial(design, 'BK7').material.getNK(590);
    expect(projected.frontLayers[0]).toMatchObject({ material: offset, thickness: 100.2 * 0.84 });
    expect(environmentLayerFactors(design, 'swap', design.frontLayers)).toEqual([0.84]);
    expect(resolveDesignMaterial(projected, offset).material.getNK(590)).toEqual([n + 0.0123456789, k + 0.004]);
    expect(design.materials[offset].shiftOf).toBe(source);
    expect(layerMaterials(design)).toEqual([source]);
    const factor = { key: 'factor', material: source };
    expect(fieldValue(design, 'swap', factor).value).toBe(0.84);
    const edited = { ...design, ...fieldEdit(design, 'swap', factor, 0.9) };
    expect(environmentLayerFactors(edited, 'swap', edited.frontLayers)).toEqual([0.9]);
});

it('preserves a tabulated base’s coverage without presenting its nominal table as shifted data', () => {
    const design = trialDesign();
    const tableBase = {
        ...design,
        materials: { ...design.materials, [source]: {
            id: 'Film', name: 'Film', formulaNum: -1, tabData: [[420, 1.8, 0.01], [610, 1.63, 0]], frozen: true,
        } },
    };
    const material = resolveDesignMaterial(tableBase, offset).material;
    expect(material.tabData).toBeUndefined();
    expect(material.getNK(420)).toEqual([1.8 + 0.0123456789, 0.01 + 0.004]);
    expect(designRangeCoverage(tableBase, [400, 640], 'front').offenders).toContainEqual({
        id: offset, name: 'Film (trial offset 1)', rangeNm: [420, 610], heldFlat: true,
    });
});
