import { designMaterialLookup } from '../../../../utils/materials/designMaterials.js';
import type { SavedDesign, SavedLayer } from '../../../../utils/io/newDesign.js';
import { autoSymbolMap, stackFormulaResolvers } from '../../../../utils/synthesis/stackFormula.js';
import type { EdgeOptions, EdgeReport } from './useEdgeSearch.js';
import { compileFormula } from '../stackFormula/recipe.js';
import type { FormulaSeed, FormulaSide } from '../stackFormula/recipe.js';

const SETTINGS = 'tfstudio_edgeFilter_inputs';
type Remembered = Pick<EdgeOptions, 'pass' | 'angle' | 'periods' | 'lower' | 'upper' | 'step'> & { matA: string; matB: string };

export function edgeOptions(design: SavedDesign): EdgeOptions {
    const edge = design.referenceWavelength || 550;
    const layers = design.frontLayers.map(layer => ({ ...layer, material: layer.material ?? '', thickness: layer.thickness ?? 0 }));
    const { ranked } = autoSymbolMap(layers, edge, stackFormulaResolvers(design));
    const [a, b] = ranked.length >= 2 ? [ranked.at(-1)!, ranked[0]!] : ['builtin:SiO2', 'builtin:TiO2'];
    return { edge, pass: 'short', angle: 0, periods: 10, lower: 0.1, upper: 1, step: 0.05,
        incident: design.incidentMedium || 'builtin:Air', a, b, ...remembered(design) };
}

function remembered(design: SavedDesign): Partial<EdgeOptions> {
    let saved: Partial<Remembered>;
    try { saved = JSON.parse(localStorage.getItem(SETTINGS) || 'null') || {}; }
    catch { return {}; }
    const result: Partial<EdgeOptions> = {};
    if (saved.pass === 'short' || saved.pass === 'long') result.pass = saved.pass;
    for (const key of ['angle', 'periods', 'lower', 'upper', 'step'] as const) {
        if (Number.isFinite(saved[key])) result[key] = saved[key];
    }
    try {
        const pair = [saved.matA, saved.matB];
        if (pair[0] === pair[1]) return result;
        const resolve = designMaterialLookup(design);
        if (pair.every((id): id is string => Boolean(id && resolve(id)))) [result.a, result.b] = pair;
    } catch { /* Keep the design's pair when a saved catalog is absent. */ }
    return result;
}

export function edgeFormula(report: EdgeReport | null, row: number, options: EdgeOptions, substrate: string): FormulaSeed | null {
    if (!report) return null;
    const solution = report.solutions[row];
    if (!solution) return null;
    const aHigh = report.indices.a > report.indices.b;
    const aSymbol = aHigh ? 'H' : 'L';
    const bSymbol = aHigh ? 'L' : 'H';
    const [outer, inner] = solution.outer === 'A' ? [aSymbol, bSymbol] : [bSymbol, aSymbol];
    const coef = (d: number, symbol: string) => `${Number(d.toFixed(6))}${symbol}`;
    const outside = coef(solution.a, outer);
    const inside = coef(solution.b, inner);
    const center = solution.c === null ? [] : [coef(solution.c, outer), inside];
    const period = [outside, inside, ...center, outside].join(' ');
    return {
        text: options.periods > 1 ? `(${period})^${options.periods}` : period,
        refLambda: options.edge, incident: options.incident, substrate, exit: options.incident,
        rows: [
            { sym: aSymbol, material: options.a, fixed: true },
            { sym: bSymbol, material: options.b, fixed: true },
        ],
    };
}

export function storeEdgeOptions({ pass, angle, periods, lower, upper, step, a: matA, b: matB }: EdgeOptions) {
    try { localStorage.setItem(SETTINGS, JSON.stringify({ pass, angle, periods, lower, upper, step, matA, matB })); }
    catch { /* A session can still search with storage disabled. */ }
}

export function compileEdgeRecipe(seed: FormulaSeed | null, design: SavedDesign, side: FormulaSide) {
    if (!seed) return null;
    const { layers } = compileFormula(seed, design, true);
    return layers ? { ...seed, side, layers: mergePeriodLayers(layers) } : null;
}

function mergePeriodLayers(layers: SavedLayer[]): SavedLayer[] {
    const merged: SavedLayer[] = [];
    for (const layer of layers) {
        const last = merged.at(-1);
        if (last && last.material === layer.material) {
            last.thickness = (last.thickness ?? 0) + (layer.thickness ?? 0);
        } else {
            merged.push({ ...layer });
        }
    }
    return merged;
}
