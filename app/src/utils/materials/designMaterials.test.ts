import { afterEach, expect, it } from 'vitest';
import { fieldEdit, fieldValue, layerMaterials } from '../../components/windows/design/environments/environmentFields.js';
import { catalogRows } from '../../components/ui/MaterialPicker.js';
import { environmentDeposit, environmentDesign, environmentLayerFactors } from '../environments/environments.js';
import { makeDefaultDesign } from '../io/newDesign.js';
import { initCatalogs } from './catalogManager.js';
import { buildDesignCatalog } from './designCatalog.js';
import { embedDesignMaterials, resolveDesignMaterial } from './designMaterials.js';
import { designRangeCoverage } from './materialRange.js';

afterEach(() => initCatalogs());

const source = 'user_lab:Film';
const offset = 'trial:offset-1';

it('offers built-in and user-defined substrates in the material picker', () => {
    const sample = { id: 'Measured', name: 'Measured substrate', formulaNum: -1, tabData: [[420, 2, 0.3], [690, 3, 0.7]] };
    initCatalogs({
        user_lab: { id: 'user_lab', name: 'Lab', source: 'user', materials: { Measured: sample } },
    });
    const design = makeDefaultDesign('Coating');
    for (const [query, id] of [
        ['Al', 'builtin:Al'], ['aluminum', 'builtin:Al'], ['aluminium', 'builtin:Al'],
        ['Germanium', 'builtin:Ge'], ['Acrylic', 'builtin:PMMA'], ['Measured substrate', 'user_lab:Measured'],
    ] as const) {
        expect(catalogRows(design, query, null).map(row => row.id)).toContain(id);
    }
    expect(resolveDesignMaterial(design, 'builtin:Al').material.getNK(550)[1]).toBeGreaterThan(6);
    expect(resolveDesignMaterial(design, 'builtin:Ge').material.getNK(550)[1]).toBeGreaterThan(2);
    expect(resolveDesignMaterial(design, 'builtin:PMMA').material.getNK(587.562)[0]).toBeCloseTo(1.4918, 4);
    expect(resolveDesignMaterial(design, 'user_lab:Measured').material.getNK(420)).toEqual([2, 0.3]);
});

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
    const film = projected.frontLayers[0]!;
    expect(film.thickness).toBe(100.2 * 0.84);
    expect(environmentLayerFactors(design, 'swap', design.frontLayers)).toEqual([0.84]);
    expect(resolveDesignMaterial(projected, film.material).material.getNK(590)).toEqual([n + 0.0123456789, k + 0.004]);
    expect(design.materials[offset].shiftOf).toBe(source);
    expect(layerMaterials(design)).toEqual([source]);
    const factor = { key: 'factor', material: source };
    expect(fieldValue(design, 'swap', factor).value).toBe(0.84);
    const edited = { ...design, ...fieldEdit(design, 'swap', factor, 0.9) };
    expect(environmentLayerFactors(edited, 'swap', edited.frontLayers)).toEqual([0.9]);
});

it.each([offset, 'lab:coating'])('uses the saved definition of %s as the replacement before applying the layer draw', (replacement) => {
    const nominal = 'builtin:SiO2';
    const other = 'trial:offset-2';
    const materials = {
        [offset]: { id: offset, shiftOf: nominal, dn: 0.02, dk: 0.001, trialOffset: true },
        [other]: { id: other, shiftOf: nominal, dn: -0.01, dk: 0.002, trialOffset: true },
        'lab:coating': { id: 'lab:coating', shiftOf: offset, dn: 0.03, dk: 0.0005 },
    };
    const design = {
        ...makeDefaultDesign('Saved trial'),
        materials,
        frontLayers: [{ material: offset, thickness: 120 }, { material: nominal, thickness: 80 }],
        backLayers: [{ material: other, thickness: 100 }],
        environments: [{ id: 'base' }, {
            id: 'coater', incidentMedium: offset, materialSwaps: { SiO2: replacement }, thicknessFactors: { SiO2: 0.8 },
        }],
    };
    const first = environmentDesign(design, 'coater');
    const occupied = first.frontLayers[0]!.material;
    expect(occupied).not.toBe(offset);
    const saved = { ...design, materials: { ...materials, [occupied]: { id: occupied, shiftOf: 'TiO2', dn: 0.1 } } };
    const projected = environmentDesign(saved, 'coater');
    const deposit = environmentDeposit(saved, 'coater');
    const front = projected.frontLayers[0]!;
    const back = projected.backLayers[0]!;
    expect(projected.materials).toMatchObject(saved.materials);
    expect(front.material).not.toBe(occupied);
    expect(deposit(offset)).toEqual({ material: front.material, factor: 0.8 });
    expect(deposit(other)).toEqual({ material: back.material, factor: 0.8 });
    expect([front.thickness, back.thickness]).toEqual([96, 80]);
    expect(projected.frontLayers[1]!.material).toBe(replacement);
    for (const wavelength of [430, 550, 690]) {
        const [n] = resolveDesignMaterial(saved, nominal).material.getNK(wavelength);
        const [rn, rk] = resolveDesignMaterial(saved, replacement).material.getNK(wavelength);
        expect(resolveDesignMaterial(projected, projected.incidentMedium).material.getNK(wavelength)).toEqual([n + 0.02, 0.001]);
        for (const [layer, dn, dk] of [[front, 0.02, 0.001], [back, -0.01, 0.002]] as const) {
            const result = resolveDesignMaterial(projected, layer.material);
            expect(result.status).toBe('embedded');
            const [filmN, filmK] = result.material.getNK(wavelength);
            expect(filmN).toBeCloseTo(rn + dn, 14);
            expect(filmK).toBeCloseTo(rk + dk, 14);
        }
    }
    expect(saved.frontLayers[0]!.material).toBe(offset);
    expect(saved.materials[offset]).toEqual(materials[offset]);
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
