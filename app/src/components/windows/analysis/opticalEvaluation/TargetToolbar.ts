import { Checkbox } from '../../../ui/Checkbox.js';
import { curveColorFor, formatTheta } from './model.js';
import { FieldLabel, NumInput } from '../chrome/controls.js';
import { SegmentedButton } from './controls.js';
import { ModeRow } from '../chrome/layout.js';
import { yScaleOf, yScaleReadsQuantity } from './yScale.js';
import type { ChangeEvent, ReactNode } from 'react';
import type { Colors } from './SetupPanel.js';

declare const React: typeof import('react');
type Words = { unitTransmittanceOnly: string; editAsTooltip: string; snapPctUnit: string; snapTip: string; snap: string; snapNmUnit: string; editToolDraw: string; editToolDrawTip: string; editToolDelete: string; editToolDeleteTip: string; editKindAvg: string; editKindCont: string; editAs: string; editKindTooltip: string; editPolTooltip: string; polAvg: string; editTargetAoiTooltip: string; editHintDelete: string; editHintDraw: string };
type Setter = (value: number | null) => void;
type Props = { c: Colors; oe: Words; editMode: boolean; editTool: string; setEditTool: (value: string) => void; editKind: string; setEditKind: (value: string) => void; editCurve: string; setEditCurve: (value: string) => void; editPol: string; setEditPol: (value: string) => void; editAoi: number; setEditAoi: (value: number) => void; params: { thetas: number[] }; yScale: string; snapOn: boolean; setSnapOn: (value: boolean) => void; snapNm: number; setSnapNm: Setter; snapPct: number; setSnapPct: Setter; snapDecades: number; setSnapDecades: Setter };

const { createElement: h } = React;

function FamilyButton({ family, editCurve, setEditCurve, c, oe, disabled }: Pick<Props, 'editCurve' | 'setEditCurve' | 'c' | 'oe'> & { family: string; disabled: boolean }) {
    const active = editCurve === family && !disabled;
    const activeFill = curveColorFor(family) + (c.light ? '20' : '38');
    return h('button', {
        onClick: () => setEditCurve(family),
        disabled,
        title: disabled ? oe.unitTransmittanceOnly : oe.editAsTooltip,
        'aria-pressed': active,
        style: {
            height: 24, padding: '0 8px', cursor: disabled ? 'default' : 'pointer',
            outline: 'none', border: 'none', borderRadius: 4,
            backgroundColor: active ? activeFill : 'transparent',
            color: active ? c.text : c.textDim,
            opacity: disabled ? 0.45 : 1,
            fontSize: 11, fontFamily: 'system-ui, -apple-system, sans-serif',
            fontWeight: 500,
        }
    }, family);
}

function ToolbarSelect({ c, value, onChange, title, options }: { c: Colors; value: string | number; onChange: (value: string) => void; title: string; options: { value: string | number; label: string }[] }) {
    return h('select', {
        value, onChange: (event: ChangeEvent<HTMLSelectElement>) => onChange(event.currentTarget.value), title,
        style: {
            height: 30, backgroundColor: c.panel, color: c.text,
            border: `1px solid ${c.border}`, borderRadius: 7,
            fontSize: 11, padding: '0 8px', outline: 'none'
        }
    }, options.map(option => h('option', { key: option.value, value: option.value }, option.label)));
}

function ControlGroup({ c, children }: { c: Colors; children?: ReactNode }) {
    return h('div', {
        style: {
            height: 30, display: 'inline-flex', alignItems: 'center', gap: 2,
            padding: '0 3px', border: `1px solid ${c.border}`,
            borderRadius: 7, backgroundColor: c.panel, flexShrink: 0
        }
    }, children);
}

// Rounding clears the dust a unit conversion leaves in the field.
const clean = (value: number) => Number(value.toPrecision(12));

/**
 * The level grid is entered in the unit the axis is ruled in: percentage points
 * on a linear axis, decibels or density on a logarithmic one. The logarithmic
 * step is stored in decades, so 5 dB and OD 0.5 are the same setting.
 */
function levelField(scale: ReturnType<typeof yScaleOf>, oe: Words, snapPct: number, setSnapPct: Setter, snapDecades: number, setSnapDecades: Setter) {
    if (!scale.log) return { value: snapPct, max: 50, step: 1, unit: oe.snapPctUnit, onChange: setSnapPct };
    const perDecade = 1 / scale.decadesPerUnit!;
    return {
        value: clean(snapDecades * perDecade), max: 5 * perDecade, step: clean(0.1 * perDecade),
        unit: scale.short,
        onChange: (value: number | null) => setSnapDecades(clean(value! / perDecade)),
    };
}

function SnapControls(props: Props) {
    const {
        c, oe, snapOn, setSnapOn, snapNm, setSnapNm, snapPct, setSnapPct,
        snapDecades, setSnapDecades, yScale,
    } = props;
    const level = levelField(yScaleOf(yScale), oe, snapPct, setSnapPct, snapDecades, setSnapDecades);
    return h(ControlGroup, { c },
        h('label', {
            style: { display: 'flex', alignItems: 'center', gap: 4, padding: '0 5px', fontSize: 11, cursor: 'pointer', color: c.text, whiteSpace: 'nowrap' },
            title: oe.snapTip
        },
            h(Checkbox, { c, checked: snapOn, onChange: event => setSnapOn(event.target.checked) }),
            oe.snap
        ),
        snapOn && h(NumInput, { value: snapNm, min: 0, max: 100, step: 1, c, width: 40, onChange: setSnapNm }),
        snapOn && h('span', { style: { fontSize: 10, color: c.textDim } }, oe.snapNmUnit),
        snapOn && h(NumInput, {
            value: level.value, min: 0, max: level.max, step: level.step, c, width: 36, onChange: level.onChange,
        }),
        snapOn && h('span', { style: { fontSize: 10, color: c.textDim } }, level.unit)
    );
}

export function TargetToolbar(props: Props) {
    const {
        c, oe, editMode, editTool, setEditTool, editKind, setEditKind,
        editCurve, setEditCurve, editPol, setEditPol, editAoi, setEditAoi,
        params, yScale,
    } = props;
    if (!editMode) return null;
    const tools = [
        { id: 'draw', label: oe.editToolDraw, tip: oe.editToolDrawTip },
        { id: 'delete', label: oe.editToolDelete, tip: oe.editToolDeleteTip },
    ];
    const kinds = [
        { id: 'average', label: oe.editKindAvg },
        { id: 'continuous', label: oe.editKindCont },
    ];
    const drawing = editTool === 'draw';
    return h(ModeRow, { c },
        h(ControlGroup, { c }, tools.map(item => h(SegmentedButton, {
            key: item.id, item, activeId: editTool, onSelect: setEditTool, c
        }))),
        drawing && h(FieldLabel, { c }, oe.editAs),
        drawing && h(ControlGroup, { c }, kinds.map(item => h(SegmentedButton, {
            key: item.id, item, activeId: editKind, onSelect: setEditKind, c,
            title: oe.editKindTooltip
        }))),
        // The same families the plot can draw in the chosen unit: optical
        // density parks R and A here as it does on the curve switches.
        drawing && h(ControlGroup, { c }, ['R', 'T', 'A'].map(family => h(FamilyButton, {
            key: family, family, editCurve, setEditCurve, c, oe,
            disabled: !yScaleReadsQuantity(yScale, family),
        }))),
        drawing && h(ToolbarSelect, {
            c, value: editPol, onChange: setEditPol, title: oe.editPolTooltip,
            options: [
                { value: 'avg', label: oe.polAvg },
                { value: 's', label: 's' },
                { value: 'p', label: 'p' },
            ],
        }),
        // The angles the window plots. A target belongs to one of them, so
        // drawing at another angle means putting that angle on the plot first.
        drawing && h(ToolbarSelect, {
            c, value: editAoi, onChange: value => setEditAoi(Number(value)),
            title: oe.editTargetAoiTooltip,
            options: params.thetas.map(theta => ({
                value: theta, label: `${formatTheta(theta)}°`,
            })),
        }),
        drawing && h(SnapControls, props),
        h('span', {
            style: {
                flexBasis: '100%', padding: '5px 8px', borderRadius: 5,
                backgroundColor: c.panel, fontSize: 10, lineHeight: 1.4, color: c.textDim
            }
        }, editTool === 'delete' ? oe.editHintDelete : oe.editHintDraw)
    );
}
