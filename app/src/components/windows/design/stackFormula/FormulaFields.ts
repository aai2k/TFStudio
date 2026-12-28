import type { ChangeEvent } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { ActionButton } from '../../analysis/chrome/controls.js';
import { dialogField, dialogLabel } from '../../analysis/chrome/dialogControls.js';
import { Checkbox } from '../../../ui/Checkbox.js';
import { MaterialPicker } from '../../../ui/MaterialPicker.js';
import { NumberField } from '../../../ui/numberField.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import type { FormulaSeed, FormulaSide, SymbolRow } from './recipe.js';

declare const React: typeof import('react');
const { createElement: h } = React;
type Props = { c: Palette; t: typeof en; draft: FormulaSeed; activeSide: FormulaSide; problem: string;
    substrateFirst: boolean; setSubstrateFirst: (first: boolean) => void; patch: (change: Partial<FormulaSeed>) => void };

export function FormulaFields({ c, t, draft, activeSide, problem, substrateFirst, setSubstrateFirst, patch }: Props) {
    const z = t.stackFormula;
    const materialField = (key: 'incident' | 'substrate' | 'exit', label: string) =>
        h('label', { style: { ...dialogLabel(c), width: 190, maxWidth: '48%' } },
            label, h(MaterialPicker, { c, t, value: draft[key], onChange: value => patch({ [key]: value }) }));
    const assign = (i: number, change: Partial<SymbolRow>) =>
        patch({ rows: draft.rows.map((row, index) => index === i ? { ...row, ...change } : row) });
    return h('div', { style: { flex: '1 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 } },
        h('div', { style: { fontSize: 12, color: c.textDim } }, z.intro),
        h('textarea', { value: draft.text, 'aria-label': z.title, 'data-tour': 'stack-formula-input', rows: 3, spellCheck: false,
            style: { ...dialogField(c, '100%', 14), minHeight: 64, padding: '8px 10px',
                fontFamily: 'ui-monospace, Consolas, monospace', resize: 'vertical' },
            onChange: (event: ChangeEvent<HTMLTextAreaElement>) => patch({ text: event.target.value }) }),
        problem && h('span', { role: 'alert', style: { color: c.error } }, problem),
        h('div', { style: { display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' } },
            h('label', { style: dialogLabel(c) }, z.refLambda, h(NumberField, { c, positive: true, spin: true,
                step: 1, value: draft.refLambda, onChange: refLambda => { if (refLambda != null) patch({ refLambda }); },
                style: dialogField(c, 90) })),
            h('label', { title: z.startFromSubstrateTip, style: { display: 'flex', alignItems: 'center', gap: 6,
                color: c.textDim, paddingBottom: 6 } }, h(Checkbox, { c, checked: substrateFirst,
                onChange: event => setSubstrateFirst(event.target.checked) }), z.startFromSubstrate)),
        h('div', { style: { display: 'flex', gap: 12, flexWrap: 'wrap' } },
            activeSide !== 'back' && materialField('incident', z.incidentMedium),
            materialField('substrate', z.substrate),
            activeSide !== 'front' && materialField('exit', z.exitMedium)),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
                h('strong', { style: { fontSize: 11.5 } }, z.symbolsHeader),
                h(ActionButton, { c, label: z.addSymbol, title: z.addSymbolTip,
                    onClick: () => patch({ rows: [...draft.rows, { sym: '', material: '' }] }) }, tablerIcon('plus', 12))),
            ...draft.rows.map((row, i) => h('div', { key: i, style: { display: 'grid', gridTemplateColumns: '54px minmax(0,1fr) auto', gap: 6, alignItems: 'center' } },
                h('input', { value: row.sym, readOnly: row.fixed, 'aria-label': z.symPlaceholder, placeholder: z.symPlaceholder,
                    style: { ...dialogField(c, 54, 12), textAlign: 'center', fontWeight: 600 },
                    onChange: (e: ChangeEvent<HTMLInputElement>) => assign(i, { sym: e.target.value.trim() }) }),
                h(MaterialPicker, { c, t, value: row.material, onChange: material => assign(i, { material }) }),
                h('button', { type: 'button', title: z.removeSymbol, disabled: row.fixed, style: { color: c.textDim,
                    border: 'none', padding: '0 4px', background: 'transparent' },
                    onClick: () => patch({ rows: draft.rows.filter((_, index) => index !== i) }) }, tablerIcon('trash', 13)))),
            h('small', { style: { color: c.textDim, fontSize: 10.5 } }, z.symbolsHint)));
}
