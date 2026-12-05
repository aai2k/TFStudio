import { layerRangeText, parseLayerRange, editSelectedThicknesses, type SelectionEdit } from './layerRange.js';
import { SelectField } from '../../analysis/chrome/controls.js';
import { parseNumberStrict } from '../../../../utils/misc/numberParsing.js';
import { DialogFrame, FormRow, NumberInput, Footer, MeritDelta, useMeritPreview, type DialogProps } from './LayerToolDialogs.js';
declare const React: typeof import('react');
const { createElement: h, useMemo, useState } = React;
type Design = DialogProps['design'];

export function SelectionDialog({ design, side, ids, rows, c, t, hold, onApply, onClose }: DialogProps & { ids: ReadonlySet<string>; rows: NonNullable<Design['frontLayers']> }) {
    const words = t.designEditor.layerTools;
    const [mode, setMode] = useState<SelectionEdit>('multiply');
    const [raw, setRaw] = useState('1');
    const [range, setRange] = useState(() => layerRangeText(rows, ids) || (rows.length === 1 ? '1' : '1-' + rows.length));
    const selected = useMemo(() => parseLayerRange(range, rows), [range, rows]);
    const preview = useMemo(() => selected && editSelectedThicknesses(design, side, selected, mode, parseNumberStrict(raw)),
        [design, side, selected, mode, raw]);
    const merit = useMeritPreview(design, preview ?? design, hold);
    const count = rows.filter(layer => selected?.has(layer.id) && !layer.locked).length;
    const outOfBounds = mode === 'offset' && rows.some(layer => selected?.has(layer.id) && !layer.locked
        && layer.thickness + parseNumberStrict(raw) < 0);
    const first = rows.find(layer => selected?.has(layer.id) && !layer.locked);
    const changed = preview?.[side === 'back' ? 'backLayers' : 'frontLayers']?.find(layer => layer.id === first?.id);
    return h(DialogFrame, { title: t.designEditor.tools.selectionEdit.replace(/…$/, ''), c, onClose },
        h(FormRow, { label: t.statusMonitors.layerRange, c }, h('input', {
            value: range, placeholder: '2-6, 9', onChange: e => setRange(e.target.value),
            'aria-invalid': !selected, style: { background: c.field, color: c.text, border: `1px solid ${selected ? c.border : c.error}`,
                padding: '4px 6px', borderRadius: 3, width: 126 },
        }), selected
            ? h('span', { style: { color: c.textDim, whiteSpace: 'nowrap' } }, words.selectedUnlocked(count, selected.size))
            : h('span', { style: { color: c.error } }, words.rangeHint(rows.length))),
        h(FormRow, { label: words.method, c }, h(SelectField, {
            c, value: mode, options: (['multiply', 'offset', 'set', 'round'] as const).map(id => ({ id, label: words.selectionModes[id] })),
            onChange: next => { setMode(next as SelectionEdit); setRaw(next === 'multiply' ? '1' : ''); },
        }),
            h(NumberInput, { value: raw, onChange: setRaw, min: mode === 'offset' ? undefined : 0, step: mode === 'multiply' ? 0.01 : 0.1, c }),
            mode !== 'multiply' && t.units.nm),
        changed && first && h('p', { style: { margin: '6px 0', color: c.textDim } },
            '#' + (rows.indexOf(first) + 1) + '   ' + first.thickness + ' → ' + Number(changed.thickness.toPrecision(8)) + ' ' + t.units.nm),
        outOfBounds && h('p', { role: 'alert', style: { color: c.error } }, words.negativeThickness),
        h(MeritDelta, { merit, c, strings: words, computingLabel: t.analysisEvaluation.computing, tip: t.meritFunctionEditor.provisionalTip }),
        h(Footer, { c, strings: words, onClose, disabled: !preview, onApply: () => { if (preview) onApply(preview); } }),
    );
}
