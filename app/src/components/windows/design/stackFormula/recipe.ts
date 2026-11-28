import { makeDefaultDesign, newLayerId } from '../../../../utils/io/newDesign.js';
import type { SavedDesign, SavedLayer } from '../../../../utils/io/newDesign.js';
import { mirrorLayers } from '../../../../utils/physics/optimizer/layerOps.js';
import {
    autoSymbolMap, buildStackFromFormula, DEFAULT_SYMBOL_MAP, formulaOf, stackFormulaResolvers,
} from '../../../../utils/synthesis/stackFormula.js';

export type FormulaSide = 'front' | 'back' | 'both';
export type SymbolRow = { sym: string; material: string; fixed?: boolean };
export type FormulaSeed = {
    text: string;
    refLambda: number;
    rows: SymbolRow[];
    incident: string;
    substrate: string;
    exit: string;
};
export type FormulaRecipe = Omit<FormulaSeed, 'rows'> & { side: FormulaSide; layers: SavedLayer[] };

export function seedFormula(design: SavedDesign): FormulaSeed {
    const resolvers = stackFormulaResolvers(design);
    const refLambda = design.referenceWavelength || 550;
    const layers = design.frontLayers.map(layer => ({ ...layer, material: layer.material ?? '', thickness: layer.thickness ?? 0 }));
    const { symbolMap, ranked, id2sym } = autoSymbolMap(layers, refLambda, resolvers);
    let text = '(H L)^4 H';
    if (layers.length) {
        try { text = formulaOf({ layers, refLambda, symbolMap, resolvers, startFromSubstrate: true }); }
        catch { text = ''; }
    }
    return {
        text,
        refLambda,
        rows: layers.length
            ? ranked.map(material => ({ sym: id2sym[material]!, material }))
            : Object.entries(DEFAULT_SYMBOL_MAP).map(([sym, material]) => ({ sym, material, fixed: true })),
        incident: design.incidentMedium || 'builtin:Air',
        substrate: design.substrate?.material || 'builtin:BK7',
        exit: design.exitMedium || 'builtin:Air',
    };
}

export function formulaSymbols(rows: SymbolRow[]) {
    return Object.fromEntries(rows.filter(row => row.sym && row.material).map(row => [row.sym, row.material]));
}

export function compileFormula(seed: FormulaSeed, design: SavedDesign, substrateFirst: boolean) {
    const result = buildStackFromFormula({ text: seed.text, refLambda: seed.refLambda,
        symbolMap: formulaSymbols(seed.rows), startFromSubstrate: substrateFirst, resolvers: stackFormulaResolvers(design) });
    const layers = result.layers?.map(layer => ({ ...layer, material: layer.material! }));
    return { ...result, layers };
}

function applyLayers(design: SavedDesign, recipe: FormulaRecipe, replace: boolean) {
    if (design.surfaceMode === 'symmetric') {
        const frontLayers = replace ? recipe.layers : [...recipe.layers, ...design.frontLayers];
        return { frontLayers, backLayers: mirrorLayers(frontLayers) };
    }
    const patch: Partial<SavedDesign> = {};
    if (recipe.side !== 'back') patch.frontLayers = replace ? recipe.layers : [...recipe.layers, ...design.frontLayers];
    if (recipe.side !== 'front') {
        const back = mirrorLayers(recipe.layers);
        patch.backLayers = replace ? back : [...design.backLayers, ...back];
    }
    const hasFront = (patch.frontLayers || design.frontLayers).length > 0;
    const hasBack = (patch.backLayers || design.backLayers).length > 0;
    const mode = design.surfaceMode || 'front_only';
    if (mode === 'front_only' && hasBack) patch.surfaceMode = hasFront ? 'both_independent' : 'back_only';
    if (mode === 'back_only' && hasFront) patch.surfaceMode = hasBack ? 'both_independent' : 'front_only';
    return patch;
}

export function applyFormula(design: SavedDesign, recipe: FormulaRecipe, replace: boolean): Partial<SavedDesign> {
    const fresh = { ...recipe, layers: recipe.layers.map(layer => ({ ...layer, id: newLayerId() })) };
    const patch = applyLayers(design, fresh, replace);
    if (!replace) return patch;
    return {
        ...patch,
        referenceWavelength: recipe.refLambda,
        substrate: { thickness: 1, ...design.substrate, material: recipe.substrate },
        ...(recipe.side !== 'back' ? { incidentMedium: recipe.incident } : {}),
        ...(recipe.side !== 'front' ? { exitMedium: recipe.exit } : {}),
        stackFormula: recipe.text,
    };
}

export function newFormulaDesign(name: string, recipe: FormulaRecipe, materials: SavedDesign['materials']): SavedDesign {
    const base = makeDefaultDesign(name);
    return { ...base, exitMedium: recipe.exit, incidentMedium: recipe.incident, materials,
        ...applyFormula(base, recipe, true),
        notes: `Generated from stack formula (${recipe.side}):\n${recipe.text}\nλ₀ = ${recipe.refLambda} nm` };
}
