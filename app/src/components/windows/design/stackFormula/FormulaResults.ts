import type { CSSProperties } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { designMaterialLookup, designMaterialShortName } from '../../../../utils/materials/designMaterials.js';
import { qwThickness } from '../../../../utils/synthesis/seedGenerator/thickness.js';
import { FormulaPreview } from './FormulaPreview.js';
import type { FormulaRecipe } from './recipe.js';

declare const React: typeof import('react');
const { createElement: h } = React;

export function FormulaResults({ c, t, source, recipe }: { c: Palette; t: typeof en; source: SavedDesign; recipe: FormulaRecipe | null }) {
    const z = t.stackFormula;
    const layers = recipe?.layers ?? [];
    const total = layers.reduce((sum, layer) => sum + (layer.thickness ?? 0), 0);
    return h('div', { style: { flex: '1 1 360px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 } },
        recipe && h('div', { style: { color: c.textDim, fontSize: 11 } }, z.layersCount(layers.length), '　', z.totalThickness(total.toFixed(1))),
        h(FormulaTable, { c, t, source, recipe }),
        recipe && h(FormulaPreview, { source, recipe, c, height: 196, noPreview: z.noPreview, label: t.spectralAxis.lambdaShort }));
}

function FormulaTable({ c, t, source, recipe }: { c: Palette; t: typeof en; source: SavedDesign; recipe: FormulaRecipe | null }) {
    const z = t.stackFormula;
    const resolve = designMaterialLookup(source);
    const textStyle: CSSProperties = { padding: '2px 8px' };
    const dataStyle: CSSProperties = { ...textStyle, textAlign: 'right' };
    return h('div', { style: { maxHeight: 150, overflowY: 'auto', border: `1px solid ${c.border}`, borderRadius: 4 } },
        h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 11.5 } },
            h('thead', { style: { position: 'sticky', top: 0, background: c.hover } },
                h('tr', null, ['#', z.colMaterial, 'QWOT', z.colThickness].map((label, i) => h('th', {
                    key: label, style: { padding: '4px 8px', textAlign: i >= 2 ? 'right' : 'left', fontWeight: 600 },
                }, label)))),
            h('tbody', { className: 'tf-copyable' }, recipe ? recipe.layers.map((layer, i) => {
                const thickness = layer.thickness ?? 0;
                const index = resolve(layer.material).getNK?.(recipe.refLambda)?.[0] ?? 0;
                return h('tr', { key: layer.id },
                    h('td', { style: { ...textStyle, color: c.textDim } }, recipe.layers.length - i),
                    h('td', { style: textStyle }, designMaterialShortName(source, layer.material)),
                    h('td', { style: { ...dataStyle, color: c.textDim } },
                        index > 0 ? (thickness / qwThickness(index, recipe.refLambda, 1)).toFixed(3) : '–'),
                    h('td', { style: dataStyle }, thickness.toFixed(2)));
            }) : h('tr', null, h('td', { colSpan: 4, style: { padding: 10, color: c.textDim, textAlign: 'center' } }, z.invalidFormula)))));
}
