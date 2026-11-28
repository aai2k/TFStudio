import {
    ActionButton, CheckField, ChoiceGroup, FieldLabel, NumInput, RangeField,
} from '../../analysis/chrome/controls.js';
import { X_UNITS, X_UNIT_KEYS } from '../../../../utils/io/spectrumTable.js';
import { InlineRow, PanelSection } from '../chrome/panel.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { useSpectrumExchange } from './useSpectrumExchange.js';
import type { ChangeEvent } from 'react';
import type { makeMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
declare const React: typeof import('react');
type Controller = ReturnType<typeof useSpectrumExchange>;
type Props = { controller: Controller; c: Palette; sx: (typeof en)['spectrumExchange']; units: (typeof en)['units'] };

const { createElement: h } = React;

function ExportOptions({ controller, c, sx }: Omit<Props, 'units'>) {
    const { expSource, setExpSource, expFormat, setExpFormat } = controller;
    return h(PanelSection, { c, title: sx.exportWhat },
        h(ChoiceGroup, {
            c, activeId: expSource, onSelect: setExpSource,
            items: [
                { id: 'design', label: sx.sourceDesign },
                { id: 'measured', label: sx.sourceMeasured },
            ],
        }),
        h(InlineRow, { c, label: sx.formatLabel },
            h(ChoiceGroup, {
                c, activeId: expFormat, onSelect: setExpFormat,
                items: [{ id: 'csv', label: 'CSV' }, { id: 'jcamp', label: 'JCAMP-DX' }],
            }),
        ),
    );
}

function DesignExportPanel({ controller, c, sx, units }: Props) {
    const {
        dStart, setDStart, dEnd, setDEnd, dStep, setDStep, dAoi, setDAoi,
        dQ, setDQ, dSP, setDSP, onExportDesign, evalMode, missingMaterialIds,
    } = controller;
    if (missingMaterialIds.length > 0) {
        return h(PanelSection, { c, title: sx.sourceDesign },
            h('div', { role: 'alert', style: { color: c.error, fontSize: 11.5, lineHeight: 1.5 } },
                sx.designExportBlocked(missingMaterialIds.join(', '))),
        );
    }
    const textStyle = {
        width: 130, height: 24, boxSizing: 'border-box', background: c.field,
        color: c.text, border: `1px solid ${c.border}`, borderRadius: 3,
        fontSize: 11, padding: '0 5px', outline: 'none',
    };
    return h(PanelSection, { c, title: sx.sourceDesign },
        h('div', { style: { fontSize: 11, color: c.textDim, lineHeight: 1.45 } }, sx.exportDesignDesc),
        h(InlineRow, { c, label: sx.rangeLabel },
            h(RangeField, {
                c, unit: units.nm,
                from: { value: dStart, onChange: setDStart as (value: number | null) => void, positive: true, step: 10 },
                to: { value: dEnd, onChange: setDEnd as (value: number | null) => void, positive: true, step: 10 },
            }),
            h(FieldLabel, { c }, sx.stepLabel),
            h(NumInput, { value: dStep, onChange: setDStep as (value: number | null) => void, positive: true, step: 0.5, c, width: 56 }),
        ),
        h(InlineRow, { c, label: sx.aoiLabel },
            h('input', { value: dAoi, onChange: (event: ChangeEvent<HTMLInputElement>) => setDAoi(event.target.value), style: textStyle }),
        ),
        h(InlineRow, { c, label: sx.quantitiesLabel },
            ...(['T', 'R', 'A'] as const).map(quantity => h(CheckField, {
                key: quantity, c, label: quantity, checked: dQ[quantity],
                onChange: event => setDQ(previous => ({ ...previous, [quantity]: event.target.checked })),
            })),
            h(CheckField, {
                c, label: sx.includeSP, checked: dSP,
                onChange: event => setDSP(event.target.checked),
            }),
        ),
        h(InlineRow, { c },
            h(ActionButton, { c, label: sx.exportDesign, onClick: onExportDesign }),
            h('span', { style: { fontSize: 10.5, color: c.textDim } }, sx.exportDesignHint(evalMode)),
        ),
    );
}

function MeasuredExportPanel({ controller, c, sx, units }: Props) {
    const {
        setExportCurveSelected, selectAllExportCurves,
        expXUnit, setExpXUnit, expYScale, setExpYScale, onExport,
    } = controller;
    const curves = controller.curves as ReturnType<typeof makeMeasuredCurve>[];
    const selectedExportCurves = controller.selectedExportCurves as ReturnType<typeof makeMeasuredCurve>[];
    return h(PanelSection, { c, title: sx.sourceMeasured },
        h('div', { style: { fontSize: 11, color: c.textDim, lineHeight: 1.45 } }, sx.exportMeasuredDesc),
        !curves.length
            ? h('span', { style: { fontSize: 11.5, color: c.textDim, fontStyle: 'italic' } }, sx.noOverlays)
            : h(React.Fragment, null,
                h(InlineRow, { c },
                    h(ActionButton, { c, label: sx.selectAll, onClick: () => selectAllExportCurves(true) }),
                    h(ActionButton, { c, label: sx.selectNone, onClick: () => selectAllExportCurves(false) }),
                    h('span', { style: { color: c.textDim, fontSize: 10.5 } },
                        sx.selectedCount(selectedExportCurves.length, curves.length)),
                ),
                h('div', {
                    style: {
                        display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                        gap: 5, maxHeight: 230, overflowY: 'auto', padding: 6,
                        border: `1px solid ${c.border}`, borderRadius: 5, background: c.bg,
                    },
                }, curves.map(curve => h('div', {
                    key: curve.id, style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 },
                },
                    h(CheckField, {
                        c, label: '', checked: selectedExportCurves.some(item => item.id === curve.id),
                        onChange: event => setExportCurveSelected(curve.id, event.target.checked),
                    }),
                    h('span', { style: { width: 9, height: 9, borderRadius: '50%', background: curve.color, flexShrink: 0 } }),
                    h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11.5 } }, curve.name),
                    h('span', { style: { marginLeft: 'auto', color: c.textDim, fontSize: 10 } }, curve.quantity),
                ))),
                h(InlineRow, { c, label: sx.exportUnitLabel },
                    h(ChoiceGroup, {
                        c, activeId: expXUnit, onSelect: setExpXUnit,
                        items: [X_UNITS.NM, X_UNITS.UM, X_UNITS.CM1].map(id => ({ id, label: units[X_UNIT_KEYS[id]] })),
                    }),
                ),
                h(InlineRow, { c, label: sx.exportScaleLabel },
                    h(ChoiceGroup, {
                        c, activeId: expYScale, onSelect: setExpYScale,
                        items: [{ id: 'percent', label: sx.percent }, { id: 'fraction', label: sx.fraction }],
                    }),
                ),
                h(InlineRow, { c },
                    h(ActionButton, {
                        c, label: sx.exportMeasured, onClick: onExport,
                        disabled: selectedExportCurves.length === 0,
                    }),
                ),
            ),
    );
}

export function ExportTab({ controller, c, sx, t }: Omit<Props, 'units'> & { t: typeof en }) {
    return h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto' } },
        h(ExportOptions, { controller, c, sx }),
        controller.expSource === 'design'
            ? h(DesignExportPanel, { controller, c, sx, units: t.units })
            : h(MeasuredExportPanel, { controller, c, sx, units: t.units }),
    );
}
