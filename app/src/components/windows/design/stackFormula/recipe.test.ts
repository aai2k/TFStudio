import { describe, expect, it } from 'vitest';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { applyFormula, compileFormula, newFormulaDesign, seedFormula } from './recipe.js';
import type { FormulaRecipe } from './recipe.js';

describe('applying a stack formula', () => {
    const initial = { ...makeDefaultDesign('Before'), frontLayers: [{ id: 'held-front', material: 'builtin:MgF2', thickness: 85 }],
        backLayers: [{ id: 'held-back', material: 'builtin:SiO2', thickness: 120 }], surfaceMode: 'both_independent' };
    const draft = { ...seedFormula(makeDefaultDesign()), text: '(H L)^2 H', refLambda: 620 };
    const compiled = compileFormula(draft, initial, true);
    const recipe: FormulaRecipe = { ...draft, layers: compiled.layers!, side: 'both' };

    it('compiles symbols and adds layers on the outer side of each coating', () => {
        expect(recipe.layers).toHaveLength(5);
        const patch = applyFormula(initial, recipe, false);
        expect(patch.frontLayers?.at(-1)?.id).toBe('held-front');
        expect(patch.backLayers?.[0]?.id).toBe('held-back');
        expect(patch.backLayers?.slice(1).map(l => l.material)).toEqual(patch.frontLayers?.slice(0, -1).map(l => l.material).reverse());
        expect(patch.referenceWavelength).toBeUndefined();
    });

    it('replaces both stacks with unique IDs and keeps the substrate thickness', () => {
        const design = { ...initial, substrate: { material: 'builtin:BK7', thickness: 4 } };
        const patch = applyFormula(design, recipe, true);
        expect(patch.referenceWavelength).toBe(620);
        expect(patch.substrate?.thickness).toBe(4);
        expect(new Set([...patch.frontLayers!, ...patch.backLayers!].map(l => l.id)).size).toBe(10);
    });

    it('creates a back-only design without changing the active one', () => {
        const created = newFormulaDesign('After', { ...recipe, side: 'back' }, undefined);
        expect(created.surfaceMode).toBe('back_only');
        expect(created.frontLayers).toEqual([]);
        expect(created.backLayers).toHaveLength(5);
        expect(initial.backLayers).toEqual([{ id: 'held-back', material: 'builtin:SiO2', thickness: 120 }]);
    });
});
