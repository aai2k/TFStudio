import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { designMaterialName, designMaterialShortName } from '../../../../utils/materials/designMaterials.js';
import { SplitPane } from '../../../docking/SplitPane.js';
import type { DockGroup } from '../../../docking/treeUtils.js';
import { RESULT_ROW_HEIGHT } from '../../../ui/ResultsSection.js';
import { useVirtualRows, virtualBody } from '../../../ui/virtualRows.js';
import { DialogButton, dialogField } from '../../analysis/chrome/dialogControls.js';
import { FormulaPreview } from '../stackFormula/FormulaPreview.js';
import type { FormulaRecipe } from '../stackFormula/recipe.js';
import type { EdgeOptions, EdgeSolution, useEdgeSearch } from './useEdgeSearch.js';

declare const React: typeof import('react');
const { createElement: h, useState } = React;
type Search = ReturnType<typeof useEdgeSearch>;
type Words = typeof en.edgeFilter;
type Props = { c: Palette; t: typeof en; search: Search; design: SavedDesign; options: EdgeOptions; selected: number;
    onSelect: (index: number) => void; recipe: FormulaRecipe | null; openFormula?: () => void };
const PANES: DockGroup[] = ['edge-solutions', 'edge-spectrum'].map(id => ({ type: 'tabs', id, activeTab: 0, tabs: [] }));
const CELL = { padding: '2px 8px', whiteSpace: 'nowrap', textAlign: 'right' } as const;

function message(search: Search, words: Words) {
    if (search.error) return search.error;
    if (search.busy) {
        const progress = search.progress;
        return progress?.total ? words.searching(progress.done, progress.total) : words.searchStarted;
    }
    return search.report ? words.none : words.pressSearch;
}

const width = (value: number | null) => value == null ? '∞' : value.toFixed(1);
const OUTER_CELL = { ...CELL, textAlign: 'left' } as const;

function solutionRow({ c, design, options, selected, onSelect }: Props, solution: EdgeSolution, index: number) {
    const outer = designMaterialShortName(design, solution.outer === 'A' ? options.a : options.b);
    const select = () => onSelect(index);
    const active = selected === index;
    const values = [solution.a.toFixed(4), solution.b.toFixed(4), solution.c?.toFixed(4) ?? '–',
        width(solution.zoneS), width(solution.zoneP), width(solution.passWidth)];
    return h('tr', { key: index, onClick: select,
        style: { height: RESULT_ROW_HEIGHT, cursor: 'pointer', background: active ? c.selected : 'transparent' } },
        h('td', { style: CELL }, index + 1),
        h('td', { style: OUTER_CELL }, h('button', { type: 'button', 'aria-pressed': active,
            onClick: e => { e.stopPropagation(); select(); },
            style: { color: 'inherit', font: 'inherit', background: 'transparent', border: 'none', cursor: 'pointer' } }, outer)),
        values.map((value, column) => h('td', { key: column, style: CELL }, value)));
}

function SolutionsTable(props: Props) {
    const { c, t, search } = props;
    const z = t.edgeFilter;
    const rows = search.report?.solutions ?? [];
    const view = useVirtualRows(rows.length, RESULT_ROW_HEIGHT);
    const headerStyle = { ...CELL, padding: '4px 8px', borderBottom: `1px solid ${c.border}`, fontWeight: 600 };
    const headings = ['#', z.colOuter, 'a', 'b', 'c'];
    const body = rows.length ? virtualBody(rows, view, RESULT_ROW_HEIGHT, 8, (solution, index) => solutionRow(props, solution, index))
        : h('tr', null, h('td', { colSpan: 8, role: search.error ? 'alert' : 'status',
        style: { padding: 10, textAlign: 'center', fontStyle: 'italic', color: c.textDim } }, message(search, z)));
    return h('div', { ref: view.paneRef, onScroll: view.onScroll, style: { height: '100%', overflow: 'auto',
        border: `1px solid ${c.border}`, borderRadius: 4 } },
        h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 11.5 } },
            h('thead', { style: { position: 'sticky', top: 0, background: c.hover } },
                h('tr', null, headings.map((label, i) =>
                    h('th', { key: label, rowSpan: 2, style: i === 1 ? { ...headerStyle, textAlign: 'left' } : headerStyle }, label)),
                h('th', { colSpan: 3, style: { ...headerStyle, textAlign: 'center' } }, z.colWidths)),
                h('tr', null, [z.colZoneS, z.colZoneP, z.colPass].map(label => h('th', { key: label, style: headerStyle }, label)))),
            h('tbody', null, body)));
}

export function EdgeResults(props: Props) {
    const { c, t, search, design, recipe, options, openFormula } = props;
    const [sizes, setSizes] = useState([45, 55]);
    const z = t.edgeFilter;
    const report = search.report;
    return h('div', { style: { flex: '1 1 420px', minWidth: 320, height: 470, display: 'flex', flexDirection: 'column', gap: 8 } },
        h('div', { style: { color: c.textDim, fontSize: 11, display: 'flex', flexWrap: 'wrap', gap: 12 } },
            report?.solutions.length ? h('span', null, z.found(report.solutions.length)) : null, z.rule),
        report?.absorbing.length ? h('small', { style: { color: c.textDim } },
            z.absorbs(report.absorbing.map(id => designMaterialName(design, id)).join(', '), options.edge)) : null,
        h('div', { style: { flex: 1, minHeight: 0 } },
            h(SplitPane, { c, node: { id: 'edge-results', type: 'split', direction: 'v', sizes, children: PANES }, onSizesChange: setSizes,
                children: [h(SolutionsTable, { key: 'solutions', ...props }), recipe
                    ? h(FormulaPreview, { key: 'spectrum', source: design, recipe, c, edge: true,
                        angle: options.angle, height: '100%', label: t.spectralAxis.lambdaShort, noPreview: z.noPreview })
                    : h('div', { key: 'empty' })] })),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, color: c.textDim } },
            h('label', { style: { display: 'flex', alignItems: 'center', flex: 1, minWidth: 0, gap: 8, fontSize: 11 } },
                z.formula, h('input', { readOnly: true, value: recipe?.text ?? '', style: { ...dialogField(c, '100%', 12), minWidth: 0 },
                    onFocus: e => e.currentTarget.select() })),
            h(DialogButton, { c, label: z.openInStackFormula, title: z.openInStackFormulaTip, disabled: !recipe,
                onClick: openFormula })));
}
