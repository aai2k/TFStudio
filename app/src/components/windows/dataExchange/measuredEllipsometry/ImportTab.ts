import type { ComponentProps, ChangeEvent } from 'react';
import type en from '../../../../constants/locales/en.js';
import type { makeMeasuredCurve, parseSpectrumTable } from '../../../../utils/io/spectrumTable.js';
import type { chartData } from './model.js';

declare const React: typeof import('react');
type Curve = ReturnType<typeof makeMeasuredCurve>;
type CardController = ComponentProps<typeof CurveCard>['controller'];
type Controller = CardController & {
    parsed: ReturnType<typeof parseSpectrumTable> | null; previewCurves: Curve[]; hasBackCoating: boolean;
    aoi: number | null; setAoi: (value: number | null) => void; side: string; setSide: (value: string) => void;
    deltaConvention: string; setDeltaConvention: (value: string) => void;
    colIdx: number; setColIdx: (value: number) => void; name: string; setName: (value: string) => void;
    xUnit: string; setXUnit: (value: string) => void; quantity: string | null; setColQuantity: (value: string) => void;
    previewColumn: Curve | null; onAddSelected: () => void; onAddAll: () => void;
    orphanFits: unknown[]; onRestoreFitCurves: () => void; curves: Curve[]; selectedCurve: Curve | null;
    setSelectedCurveId: (id: string) => void; queue: { remaining: number; clear: () => void }; loading: boolean; onImport: () => void; fileName: string;
    preview: ReturnType<typeof chartData>; panelWidth: number | null; setPanelWidth: (value: number) => void;
    curveEditor: CardController['curveEditor'] & { openNew: () => void };
};
type Props = { controller: Controller; c: ComponentProps<typeof PanelSection>['c']; mx: typeof en.measuredEllipsometry; ce: typeof en.curveEditor; units: typeof en.units };

import { ActionButton, ChoiceGroup, NumInput, SelectField } from '../../analysis/chrome/controls.js';
import { CenteredMessage, PlotArea, SidePanel } from '../../analysis/chrome/layout.js';
import { EllipsometryChart } from '../../analysis/ellipsometryEvaluation/EllipsometryChart.js';
import { X_UNITS, X_UNIT_KEYS } from '../../../../utils/io/spectrumTable.js';
import { FieldRow, ImportFilePanel, ImportLayout, PanelSection, textInputStyle } from '../chrome/panel.js';
import { deltaConventionItems } from './model.js';
import { CurveCard, QUANTITY_ITEMS } from './curveCards.js';

const { createElement: h, Fragment } = React;

const UNIT_IDS = [X_UNITS.NM, X_UNITS.UM, X_UNITS.EV];

/**
 * What the file leaves unsaid, stored on the curve when it is added and
 * editable on its card afterwards.
 *
 * The angle is asked for only when the file states none: a curve measured at
 * normal incidence carries nothing about the film, and a file that states no
 * angle is the ordinary way to arrive there. It covers every column the file
 * leaves without one, not only the one being configured, because "Add all
 * typed columns" adds those columns too and they would otherwise be stamped
 * with a setting the panel never showed. The sign of Δ is asked for once the
 * file holds a Δ column, because no file states it and every Δ column takes
 * it. The side is asked for when the design has a coating on each face and the
 * header names neither.
 */
function ColumnConditions({ controller, c, mx }: Pick<Props, 'controller' | 'c' | 'mx'>) {
    const {
        parsed, previewCurves, hasBackCoating,
        aoi, setAoi, side, setSide, deltaConvention, setDeltaConvention,
    } = controller;
    const anyColumnWithoutAngle = parsed!.columns.some(column => !Number.isFinite(column.aoi));
    const hasDelta = (previewCurves || []).some(curve => curve.quantity === 'DEL');
    return h(Fragment, null,
        anyColumnWithoutAngle && h(FieldRow, { c, label: mx.aoiLabel },
            h(NumInput, { value: aoi, onChange: setAoi, min: 0, max: 89.9, step: 0.1, width: 64, c }),
            h('span', { style: { color: c.textDim, fontSize: 11 } }, '°'),
        ),
        anyColumnWithoutAngle && !(aoi! > 0) && h('div', {
            role: 'alert', style: { color: c.error, fontSize: 10.5, lineHeight: 1.45 },
        }, mx.aoiRequired),
        hasDelta && h(FieldRow, { c, label: mx.deltaConventionLabel },
            h(ChoiceGroup, { c, activeId: deltaConvention, onSelect: setDeltaConvention, items: deltaConventionItems(mx) }),
        ),
        hasBackCoating && !parsed!.side && h(FieldRow, { c, label: mx.sideLabel },
            h(ChoiceGroup, {
                c, activeId: side, onSelect: setSide,
                items: [{ id: 'front', label: mx.sideFront }, { id: 'back', label: mx.sideBack }],
            }),
        ),
    );
}

function ConfigurePanel({ controller, c, mx, units }: Omit<Props, 'ce'>) {
    const {
        parsed, colIdx, setColIdx, name, setName, xUnit, setXUnit,
        quantity, setColQuantity, previewColumn, onAddSelected, onAddAll,
    } = controller;
    const column = parsed?.columns?.[colIdx] || null;
    if (!parsed || !column) return null;
    return h(PanelSection, { c, title: mx.configure },
        h('div', { style: { color: c.textDim, fontSize: 10.5 } }, mx.detected(parsed.nRows, parsed.columns.length)),
        h(FieldRow, { c, label: mx.unitLabel },
            h(ChoiceGroup, {
                c, activeId: xUnit, onSelect: setXUnit,
                items: UNIT_IDS.map(id => ({ id, label: units[X_UNIT_KEYS[id] as keyof typeof units] })),
            }),
        ),
        parsed.columns.length > 1 && h(FieldRow, { c, label: mx.columnLabel },
            h(SelectField, {
                c, value: String(colIdx), onChange: value => setColIdx(+value), width: '100%',
                options: parsed.columns.map((col, index) => ({ id: String(index), label: col.name })),
            }),
        ),
        h(FieldRow, { c, label: mx.quantityLabel },
            h(ChoiceGroup, { c, activeId: quantity || '', onSelect: setColQuantity, items: QUANTITY_ITEMS }),
        ),
        !quantity && h('div', { style: { color: c.textDim, fontSize: 10.5, lineHeight: 1.45 } }, mx.pickQuantity),
        h(FieldRow, { c, label: mx.nameLabel },
            h('input', { value: name, onChange: (event: ChangeEvent<HTMLInputElement>) => setName(event.target.value), style: textInputStyle(c) }),
        ),
        h(ColumnConditions, { controller, c, mx }),
        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
            h(ActionButton, {
                c, label: mx.addColumn, onClick: onAddSelected,
                disabled: !quantity || !previewColumn?.x.length,
            }),
            parsed.columns.length > 1 && h(ActionButton, { c, label: mx.addAll, onClick: onAddAll }),
        ),
    );
}

// Fit targets whose curves are not on the design, with the way to get them back.
function OrphanFits({ controller, c, mx }: Pick<Props, 'controller' | 'c' | 'mx'>) {
    const { orphanFits, onRestoreFitCurves } = controller;
    if (!orphanFits.length) return null;
    return h('div', {
        style: {
            margin: '0 8px 8px', padding: 8, borderRadius: 6,
            backgroundColor: c.accent + (c.light ? '0d' : '16'),
            display: 'flex', flexDirection: 'column', gap: 6,
        },
    },
        h('div', { style: { color: c.textDim, fontSize: 10.5, lineHeight: 1.45 } },
            mx.orphanFits(orphanFits.length)),
        h(ActionButton, { c, label: mx.restoreFitCurves, onClick: onRestoreFitCurves }),
    );
}

/** What is on the design, one card per curve. */
function ImportedCurves({ controller, c, mx, ce }: Omit<Props, 'units'>) {
    const { curves, selectedCurve, setSelectedCurveId } = controller;
    return h('div', { style: { paddingTop: 2 } },
        h('div', {
            style: {
                padding: '8px 10px 6px', color: c.textDim, fontSize: 10,
                fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em',
            },
        }, mx.importedTitle),
        h(OrphanFits, { controller, c, mx }),
        curves.length
            ? curves.map(curve => h(CurveCard, {
                key: curve.id, curve, selected: selectedCurve?.id === curve.id,
                onSelect: () => setSelectedCurveId(curve.id), controller, c, mx, ce,
            }))
            : h('div', {
                style: { padding: '0 10px 10px', color: c.textDim, fontSize: 11, fontStyle: 'italic' },
            }, mx.noCurves),
    );
}

export function ImportTab({ controller, c, mx, ce, units, t }: Props & { t: typeof en }) {
    const { loading, onImport, fileName, queue, preview, panelWidth, setPanelWidth } = controller;
    return h(ImportLayout, { c, panelWidth, onPanelWidthChange: setPanelWidth },
        h(SidePanel, { c, width: '100%' },
            h(ImportFilePanel, {
                c, title: mx.importTitle, label: loading ? mx.importing : queue.remaining ? t.batchMeasurements.nextFile(queue.remaining) : mx.import,
                onImport, loading, fileName, clearQueue: queue.remaining ? queue.clear : undefined, clearQueueLabel: t.batchMeasurements.clearQueue, hint: mx.importHint,
                extra: h(ActionButton, {
                    c, label: ce.newCurve, title: ce.newCurveTip,
                    onClick: controller.curveEditor.openNew,
                }),
            }),
            h(ConfigurePanel, { controller, c, mx, units }),
            h(ImportedCurves, { controller, c, mx, ce }),
        ),
        h(PlotArea, null,
            preview
                ? h(EllipsometryChart, {
                    data: preview, c, xLabel: preview.xLabel, spectral: true,
                    show: { psi: preview.psi.length > 0, delta: preview.delta.length > 0 },
                })
                : h(CenteredMessage, { c, message: mx.previewEmpty }),
        ),
    );
}
