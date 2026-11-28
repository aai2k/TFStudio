import {
    ActionButton, CheckField, ChoiceGroup, NumInput, RangeField, SelectField,
} from '../../analysis/chrome/controls.js';
import { SidePanel } from '../../analysis/chrome/layout.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { measuredCurveData, X_UNITS, X_UNIT_KEYS } from '../../../../utils/io/spectrumTable.js';
import { curveTypedUnit } from '../curveEditor/units.js';
import { unitName } from '../curveEditor/editorLabels.js';
import { SpectrumPreview } from './SpectrumPreview.js';
import { delimiterName } from './model.js';
import { FieldRow, ImportFilePanel, PanelSection, textInputStyle } from '../chrome/panel.js';
import type { ChangeEvent } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { makeMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
import type { useSpectrumExchange } from './useSpectrumExchange.js';
declare const React: typeof import('react');
type Curve = ReturnType<typeof makeMeasuredCurve> & { trimMin?: number | null; trimMax?: number | null };
type Props = { controller: ReturnType<typeof useSpectrumExchange>; c: Palette; sx: (typeof en)['spectrumExchange']; ce: (typeof en)['curveEditor']; units: (typeof en)['units'] };

const { createElement: h, Fragment, useEffect, useState } = React;

const UNIT_IDS = [X_UNITS.NM, X_UNITS.UM, X_UNITS.CM1];

/**
 * What the file leaves unsaid, stored on the curve when it is added and
 * editable on its card afterwards: the angle when the file states none, the
 * polarization when its header states none. Absorptance has no polarization to
 * pick, and a column headed with its polarization, such as Rs, keeps its own.
 *
 * The angle and the polarization cover every column the file leaves without
 * one, not only the one being configured, because "Add all curves" adds those
 * columns too and they would otherwise be stamped with a setting the panel
 * never showed.
 */
function ColumnConditions({ controller, quantity, c, sx }: Omit<Props, 'ce' | 'units'> & { quantity: string }) {
    const { aoi, setAoi, pol, setPol } = controller;
    const parsed = controller.parsed as NonNullable<typeof controller.parsed> & { columns: (NonNullable<typeof controller.parsed>['columns'][number] & { pol?: string | null })[] };
    const anyColumnWithoutAngle = parsed.columns.some(column => !Number.isFinite(column.aoi));
    const anyColumnWithoutPol = parsed.columns.some(column => !column.pol);
    return h(Fragment, null,
        anyColumnWithoutAngle && h(FieldRow, { c, label: sx.measurementAoiLabel },
            h(NumInput, { value: aoi, onChange: setAoi, min: 0, max: 90, step: 0.1, width: 64, c }),
            h('span', { style: { color: c.textDim, fontSize: 11 } }, '°'),
        ),
        !parsed.pol && quantity !== 'A' && anyColumnWithoutPol && h(FieldRow, { c, label: sx.polarizationLabel },
            h(ChoiceGroup, {
                c, activeId: pol, onSelect: setPol,
                items: [{ id: 'avg', label: sx.polAverage }, { id: 's', label: 's' }, { id: 'p', label: 'p' }],
            }),
        ),
    );
}

function ConfigurePanel({ controller, c, sx, units }: Omit<Props, 'ce'>) {
    const {
        parsed, colIdx, setColIdx, name, setName, xUnit, setXUnit,
        quantity, yscale, setColOv, previewCurve, onAdd, onAddSelected,
    } = controller;
    const col = parsed?.columns?.[colIdx] || null;
    if (!parsed || !col) return null;
    return h(PanelSection, { c, title: sx.configure },
        h('div', { style: { color: c.textDim, fontSize: 10.5 } },
            sx.detected(delimiterName(parsed.delimiter, sx), parsed.nRows)),
        h(FieldRow, { c, label: sx.unitLabel },
            h(ChoiceGroup, {
                c, activeId: xUnit, onSelect: setXUnit,
                items: UNIT_IDS.map(id => ({ id, label: units[X_UNIT_KEYS[id]] })),
            }),
        ),
        parsed.columns.length > 1 && h(FieldRow, { c, label: sx.columnLabel },
            h(SelectField, {
                c, value: String(colIdx), onChange: value => setColIdx(+value), width: '100%',
                options: parsed.columns.map((column, index) => ({ id: String(index), label: column.name })),
            }),
        ),
        h(FieldRow, { c, label: sx.quantityLabel },
            h(ChoiceGroup, {
                c, activeId: quantity, onSelect: value => setColOv({ quantity: value }),
                items: ['T', 'R', 'A'].map(id => ({ id, label: id })),
            }),
        ),
        h(FieldRow, { c, label: sx.yscaleLabel },
            h(ChoiceGroup, {
                c, activeId: yscale, onSelect: value => setColOv({ yscale: value }),
                items: [
                    { id: 'percent', label: sx.percent },
                    { id: 'fraction', label: sx.fraction },
                    { id: 'absorbance', label: sx.absorbance },
                ],
            }),
        ),
        h(FieldRow, { c, label: sx.nameLabel },
            h('input', { value: name, onChange: event => setName(event.target.value), style: textInputStyle(c) }),
        ),
        yscale === 'absorbance' && h('div', { style: { color: c.textDim, fontSize: 10.5 } }, sx.absHint),
        h(ColumnConditions, { controller, quantity, c, sx }),
        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
            h(ActionButton, {
                c, label: sx.addOverlay, onClick: onAddSelected, disabled: !previewCurve?.x.length,
            }),
            parsed.columns.length > 1 && h(ActionButton, {
                c, label: sx.addCurves, onClick: onAdd, disabled: !previewCurve?.x.length,
            }),
        ),
    );
}

/**
 * The scale the curve's values came in. Percent or fraction can be corrected
 * here, which rescales the stored values (curveEdits.js). A curve typed in dB
 * or OD in the curve editor was converted from that unit, and either
 * correction would rescale it wrongly, so its card names the unit instead.
 */
function SourceScale({ curve, setCurveScale, c, sx, ce }: Omit<Props, 'controller' | 'units'> & { curve: Curve; setCurveScale: Props['controller']['setCurveScale'] }) {
    const typedUnit = curveTypedUnit(curve);
    if (typedUnit) return h('span', { style: { color: c.textDim, fontSize: 11 } }, sx.typedIn(unitName(ce, typedUnit)));
    return h(ChoiceGroup, {
        c, activeId: curve.yWasPercent ? 'percent' : 'fraction',
        onSelect: value => setCurveScale(curve.id, value),
        items: [{ id: 'percent', label: sx.percent }, { id: 'fraction', label: sx.fraction }],
    });
}

function CurveEditorCard({ curve, selected, onSelect, controller, c, sx, ce, units }: Props & { curve: Curve; selected: boolean; onSelect: () => void }) {
    const [draftName, setDraftName] = useState(curve.name);
    useEffect(() => setDraftName(curve.name), [curve.name]);
    const data = measuredCurveData(curve);
    const fullMin = curve.x[0]!;
    const fullMax = curve.x[curve.x.length - 1]!;
    const trimMin = Number.isFinite(curve.trimMin) ? curve.trimMin : fullMin;
    const trimMax = Number.isFinite(curve.trimMax) ? curve.trimMax : fullMax;
    const {
        updateCurve, setCurveScale, setCurveTrim, toggleCurve, removeCurve, openFitDialog,
    } = controller;
    return h('div', {
        onClick: onSelect,
        style: {
            margin: '0 8px 8px', padding: 8, borderRadius: 6,
            backgroundColor: selected ? c.accent + (c.light ? '0d' : '16') : c.bg,
            display: 'flex', flexDirection: 'column', gap: 6, cursor: 'default',
        },
    },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
            h(CheckField, {
                c, label: '', checked: curve.visible !== false,
                onChange: () => toggleCurve(curve.id), title: sx.visibleLabel,
            }),
            h('input', {
                type: 'color', value: curve.color,
                onChange: (event: ChangeEvent<HTMLInputElement>) => updateCurve(curve.id, { color: event.target.value }),
                title: sx.colorLabel,
                style: { width: 24, height: 20, border: 'none', padding: 0, background: 'transparent' },
            }),
            h('input', {
                value: draftName, onChange: (event: ChangeEvent<HTMLInputElement>) => setDraftName(event.target.value),
                onBlur: () => {
                    const next = draftName.trim();
                    if (next && next !== curve.name) updateCurve(curve.id, { name: next });
                    else setDraftName(curve.name);
                },
                style: textInputStyle(c), title: sx.nameLabel,
            }),
            h(ActionButton, {
                c, label: ce.edit, title: ce.editTip,
                onClick: () => controller.curveEditor.openEdit(curve),
            }),
            h(ActionButton, {
                c, label: sx.fitOpen, title: sx.fitCreateTip,
                onClick: () => openFitDialog(curve.id),
            }),
            h(ActionButton, { c, title: sx.remove, onClick: () => removeCurve(curve.id) }, tablerIcon('trash', 14)),
        ),
        h(FieldRow, { c, label: sx.quantityLabel },
            h(ChoiceGroup, {
                c, activeId: curve.quantity,
                onSelect: value => updateCurve(curve.id, { quantity: value, ...(value === 'A' ? { pol: 'avg' } : {}) }),
                items: ['T', 'R', 'A'].map(id => ({ id, label: id })),
            }),
        ),
        h(FieldRow, { c, label: sx.sourceScaleLabel }, h(SourceScale, { curve, setCurveScale, c, sx, ce })),
        h(FieldRow, { c, label: sx.measurementAoiLabel },
            h(NumInput, {
                c, value: curve.aoi ?? 0, min: 0, max: 90, step: 0.1, width: 60,
                onChange: value => updateCurve(curve.id, { aoi: value as number }),
            }),
            h('span', { style: { color: c.textDim, fontSize: 11 } }, '°'),
        ),
        h(FieldRow, { c, label: sx.polarizationLabel },
            curve.quantity === 'A'
                ? h('span', { style: { color: c.textDim, fontSize: 11 } }, sx.polAverage)
                : h(ChoiceGroup, {
                    c, activeId: curve.pol || 'avg',
                    onSelect: value => updateCurve(curve.id, { pol: value }),
                    items: [{ id: 'avg', label: sx.polAverage }, { id: 's', label: 's' }, { id: 'p', label: 'p' }],
                }),
        ),
        h(FieldRow, { c, label: sx.trimLabel },
            h(RangeField, {
                c, width: 58, unit: units.nm,
                from: { value: trimMin as number, min: fullMin, max: trimMax as number, step: 1, onChange: value => setCurveTrim(curve.id, 'min', value as number) },
                to: { value: trimMax as number, min: trimMin as number, max: fullMax, step: 1, onChange: value => setCurveTrim(curve.id, 'max', value as number) },
            }),
        ),
        h('div', { style: { color: c.textDim, fontSize: 10.5 } },
            data.x.length ? sx.points(data.x.length, Math.round(data.x[0]!), Math.round(data.x[data.x.length - 1]!)) : sx.noPoints),
    );
}

function ImportedCurves({ controller, c, sx, ce, units }: Props) {
    const { selectedCurve, setSelectedCurveId, orphanFits, onRestoreFitCurves } = controller;
    const curves = controller.curves as Curve[];
    return h('div', { style: { paddingTop: 2 } },
        h('div', {
            style: {
                padding: '8px 10px 6px', color: c.textDim, fontSize: 10,
                fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em',
            },
        }, sx.importedTitle),
        orphanFits.length > 0 && h('div', {
            style: {
                margin: '0 8px 8px', padding: 8, borderRadius: 6,
                backgroundColor: c.accent + (c.light ? '0d' : '16'),
                display: 'flex', flexDirection: 'column', gap: 6,
            },
        },
            h('div', { style: { color: c.textDim, fontSize: 10.5, lineHeight: 1.45 } },
                sx.orphanFits(orphanFits.length)),
            h(ActionButton, { c, label: sx.restoreFitCurves, onClick: onRestoreFitCurves }),
        ),
        !curves.length
            ? h('div', { style: { padding: '4px 10px 12px', color: c.textDim, fontSize: 11, fontStyle: 'italic' } }, sx.noOverlays)
            : curves.map(curve => h(CurveEditorCard, {
                key: curve.id, curve, selected: selectedCurve?.id === curve.id,
                onSelect: () => setSelectedCurveId(curve.id), controller, c, sx, ce, units,
            })),
    );
}

export function ImportTab({ controller, c, sx, t }: Omit<Props, 'ce' | 'units'> & { t: typeof en }) {
    const { loading, onImport, fileName, queue } = controller;
    const ce = t.curveEditor;
    return h('div', {
        className: 'tfs-spectrum-import-container',
        style: { flex: 1, minHeight: 0, minWidth: 0 },
    },
        h('div', { className: 'tfs-spectrum-import-layout' },
            h('div', { className: 'tfs-spectrum-import-sidebar' },
                h(SidePanel, { c, width: '100%' },
                    h(ImportFilePanel, {
                        c, title: sx.importTitle, label: loading ? sx.importing : queue.remaining ? t.batchMeasurements.nextFile(queue.remaining) : sx.import,
                        onImport, loading, fileName, clearQueue: queue.remaining ? queue.clear : undefined, clearQueueLabel: t.batchMeasurements.clearQueue, hint: sx.importHint,
                        extra: h(ActionButton, {
                            c, label: ce.newCurve, title: ce.newCurveTip,
                            onClick: controller.curveEditor.openNew,
                        }),
                    }),
                    h(ConfigurePanel, { controller, c, sx, units: t.units }),
                    h(ImportedCurves, { controller, c, sx, ce, units: t.units }),
                ),
            ),
            h('div', { className: 'tfs-spectrum-import-preview' },
                h(SpectrumPreview, { controller, c, sx, t }),
            ),
        ),
    );
}
