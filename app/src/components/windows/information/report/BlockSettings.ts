/**
 * Settings of one block, in a panel that opens over the page rather than
 * pushing it aside. The controls are the same ones the source window uses,
 * plus the report-only choices: plot size and table step.
 */

import {
    NumInput, ChoiceGroup, CheckField, SelectField, RangeField, ResponseChoice, valueOptions,
} from '../../analysis/chrome/controls.js';
import { SettingRow, SettingDivider } from '../../analysis/chrome/popover.js';
import { AoiChips } from '../../analysis/opticalEvaluation/AoiChips.js';
import { CurveGroup } from '../../analysis/opticalEvaluation/controls.js';
import { CURVE_GROUPS } from '../../analysis/opticalEvaluation/model.js';
import { SpectralRange, VerticalRange } from '../../analysis/opticalEvaluation/SetupPanel.js';
import { ANALYSIS_DEFAULTS } from '../../../../constants/analysisDefaults.js';
import { BUILTIN_TYPES, withDefaults } from '../../../../utils/report/blocks.js';
import { switchSpectralUnit } from '../../../../utils/physics/spectralAxis.js';
import { blockName } from './blockText.js';
import { TextArea, AngleListField, PanelButton } from './controls.js';
import { RAIL_WIDTH } from './BlockRail.js';
import { DISPERSION_QUANTITY_KEYS } from '../../../../utils/report/sections/dispersion.js';
import {
    describeReportMonteCarloView, monteCarloReportSide, monteCarloReportViewName, reportMonteCarloViews,
} from '../../../../utils/report/reportData/monteCarlo.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { MonteCarloReportSelection } from '../../../../utils/report/reportData/monteCarlo.js';
import type { CompletedMonteCarloView } from '../../analysis/errorAnalysis/monteCarloTypes.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type Words = typeof en.report.window;
type Settings = { plot: string; tableStep: number; lambdaStart: number; lambdaEnd: number; lambdaStep: number; wavenumberStep: number; thetas: number[]; spectralUnit: string; yAuto: boolean; yMin: number; yMax: number; yScale: string; curves: Record<string, boolean>; lambda: number | null; theta: number; stackDiagram: boolean; columns: string | number; extended: boolean; groupPeriods: boolean; table: boolean; text: string; characteristic: string; pol: string; observer: string; illuminant: string; step: number; exposure: string; polarization: string; target: string; side: string; quantities: Record<string, boolean>; showPsi: boolean; showDelta: boolean; envelope: boolean } & MonteCarloReportSelection;
type SetField = (key: string, value: unknown) => void;
type Common = { c: Palette; W: Words; s: Settings; set: SetField };
type FormProps = Common & { t: typeof en; patch: (changes: object) => void; design?: SavedDesign | null; monteCarloViews?: CompletedMonteCarloView[] };
const { createElement: h } = React;

const FONT = 'system-ui, -apple-system, sans-serif';
const LAMBDA = { positive: true };

function plotItems(W: Words) {
    return (['none', 's', 'm', 'l'] as const).map(id => ({ id, label: W.plotSizes[id] }));
}

function PlotRow({ c, W, s, set }: Common) {
    return h(SettingRow, { c, label: W.plot },
        h(ChoiceGroup, { c, items: plotItems(W), activeId: s.plot, onSelect: id => set('plot', id) }));
}

// A table is on when its step is positive. Field tables sample by row so the
// step has the same meaning on physical and optical depth axes.
function TableRow({ c, W, s, set, points = false }: Common & { points?: boolean }) {
    const on = s.tableStep > 0;
    return h(SettingRow, { c, label: W.tableEvery },
        h(CheckField, { c, label: '', checked: on, onChange: e => set('tableStep', e.target.checked ? 10 : 0) }),
        h(NumInput, { c, value: on ? s.tableStep : 10, positive: true, integer: points, step: 1, width: 56, disabled: !on, onChange: v => set('tableStep', v) }),
        h('span', { style: { fontSize: 11, color: c.textDim } }, points ? W.mcPoints : W.nm));
}

function RangeRows({ c, W, s, set }: Common) {
    return [
        h(SettingRow, { c, key: 'range', label: W.range },
            h(RangeField, { c, label: '', from: { value: s.lambdaStart, onChange: v => set('lambdaStart', v), ...LAMBDA }, to: { value: s.lambdaEnd, onChange: v => set('lambdaEnd', v), ...LAMBDA } })),
        h(SettingRow, { c, key: 'step', label: W.step },
            h(NumInput, { c, value: s.lambdaStep, positive: true, step: 0.5, width: 56, onChange: v => set('lambdaStep', v) }),
            h('span', { style: { fontSize: 11, color: c.textDim } }, W.nm)),
        h(SettingRow, { c, key: 'angles', label: W.angles },
            h(AngleListField, { c, value: s.thetas, onChange: v => set('thetas', v) })),
    ];
}

// The spectrum block carries the Optical Evaluation window's own controls, so
// an angle list, a range in its unit or a vertical scale is set here exactly as
// it is set there.
function spectrumRows({ c, t, W, s, set, patch }: FormProps) {
    const oe = t.opticalEval;
    const params = {
        lambdaStart: s.lambdaStart, lambdaEnd: s.lambdaEnd, lambdaStep: s.lambdaStep, wavenumberStep: s.wavenumberStep,
    };
    const setParams = (next: typeof params | ((current: typeof params) => typeof params)) => {
        const merged = typeof next === 'function' ? next(params) : { ...params, ...next };
        patch({
            lambdaStart: merged.lambdaStart, lambdaEnd: merged.lambdaEnd,
            lambdaStep: merged.lambdaStep, wavenumberStep: merged.wavenumberStep,
        });
    };
    return [
        h(SettingRow, { c, key: 'aoi', label: oe.aoi, wrap: true },
            h(AoiChips, { values: s.thetas, onChange: v => set('thetas', v), c, oe })),
        h(SettingDivider, { c, key: 'd1' }),
        h(SpectralRange, {
            key: 'range', c, oe, units: t.units, params: params as Parameters<typeof SpectralRange>[0]['params'], setParams: setParams as Parameters<typeof SpectralRange>[0]['setParams'],
            spectralUnit: s.spectralUnit, setSpectralUnit: v => patch(switchSpectralUnit(s, v)),
        }),
        h(VerticalRange, {
            key: 'y', c, oe,
            yAuto: s.yAuto, setYAuto: v => set('yAuto', v),
            yMin: s.yMin, setYMin: v => set('yMin', v),
            yMax: s.yMax, setYMax: v => set('yMax', v),
            yScale: s.yScale, setYScale: v => set('yScale', v),
        }),
        h(SettingRow, { c, key: 'curves', label: W.curves, wrap: true },
            CURVE_GROUPS.map(group => h(CurveGroup, {
                key: group.q, group, showCurves: s.curves, c, yScale: s.yScale, oe,
                onToggle: key => set('curves', { ...s.curves, [key]: !s.curves[key] }),
                polLabels: { avg: oe.polAvg, s: oe.polSShort, p: oe.polPShort },
            }))),
        h(SettingDivider, { c, key: 'd2' }),
        h(PlotRow, { key: 'plot', c, W, s, set }),
        h(TableRow, { key: 'table', c, W, s, set }),
    ];
}

// Wavelength of a profile: the design's reference wavelength, or a typed one.
function LambdaRow({ c, W, s, set, design }: Common & { design?: SavedDesign | null }) {
    const useRef = s.lambda == null;
    const ref = design?.referenceWavelength ?? 550;
    return h(SettingRow, { c, label: W.wavelength },
        h(CheckField, { c, label: W.useRef, checked: useRef, onChange: e => set('lambda', e.target.checked ? null : ref) }),
        h(NumInput, { c, value: useRef ? ref : s.lambda, ...LAMBDA, step: 10, width: 64, disabled: useRef, onChange: v => set('lambda', v) }));
}

// The angle of a block that prints one.
function AngleRow({ c, W, s, set, max = 89 }: Common & { max?: number }) {
    return h(SettingRow, { c, label: W.angle },
        h(NumInput, { c, value: s.theta, min: 0, max, step: 1, width: 56, onChange: v => set('theta', v) }));
}

// The color block copies the first of Color Evaluation's angles, which go as
// far as its angle list does, and shows its patch at one of the window's
// exposures.
const COLOR_ANGLE_TOP = ANALYSIS_DEFAULTS.colorEvaluation.lists.thetas.max;
const EXPOSURES = ANALYSIS_DEFAULTS.colorEvaluation.enums.exposure.options;

const polItems = (W: Words) => [{ id: 'avg', label: W.polAvg }, { id: 's', label: 's' }, { id: 'p', label: 'p' }];

function monteCarloRows({ c, t, W, s, set, patch, monteCarloViews = [] }: FormProps) {
    const view = s.mcView ?? 'spectrum';
    const side = s.mcSide ?? '';
    const key = s.mcViewKey ?? '';
    const sides = view === 'spectrum' ? ['front', 'back', 'total'] : ['front', 'back'];
    const results = reportMonteCarloViews(monteCarloViews, s);
    const resultOptions = results.map(entry => ({ id: entry.key, label: describeReportMonteCarloView(entry, t) }));
    if (key && !results.some(entry => entry.key === key)) resultOptions.push({ id: key, label: W.mcUnavailableResult });
    return [
        h(SettingRow, { c, key: 'view', label: W.mcView },
            h(SelectField, {
                c, width: 216, value: view,
                options: ['spectrum', 'field', 'delay'].map(id => ({ id, label: monteCarloReportViewName(id, W) })),
                onChange: id => patch({ mcView: id, mcSide: id === 'spectrum' || side !== 'total' ? side : '', mcViewKey: '' }),
            })),
        h(SettingRow, { c, key: 'side', label: W.mcSide },
            h(SelectField, {
                c, width: 216, value: side,
                options: [{ id: '', label: W.mcAnySide }, ...sides.map(id => ({ id, label: monteCarloReportSide(id, W) }))],
                onChange: id => patch({ mcSide: id, mcViewKey: '' }),
            })),
        h(SettingRow, { c, key: 'result', label: W.mcResult },
            h(SelectField, {
                c, width: 216, value: key,
                options: [{ id: '', label: W.mcLatestResult }, ...resultOptions], onChange: id => set('mcViewKey', id),
            })),
        h('div', { key: 'hint', style: { fontSize: 10, color: c.textDim, lineHeight: 1.5, marginBottom: 6 } }, W.monteCarloHint),
        h(PlotRow, { key: 'plot', c, W, s, set }),
        h(TableRow, { key: 'table', c, W, s, set, points: view === 'field' }),
        h(SettingRow, { c, key: 'envelope', label: '' },
            h(CheckField, { c, label: W.envelope, checked: !!s.envelope, onChange: e => set('envelope', e.target.checked) })),
    ];
}

const FORMS: Record<string, (props: FormProps) => import('react').ReactNode> = {
    facts: ({ c, W, s, set }) => h(CheckField, { c, label: W.stackDiagram, checked: !!s.stackDiagram, onChange: e => set('stackDiagram', e.target.checked) }),
    layers: ({ c, W, s, set }) => [
        h(SettingRow, { c, key: 'columns', label: W.columns },
            h(ChoiceGroup, {
                c, items: [{ id: 'auto', label: W.auto }, ...['1', '2', '3', '4'].map(id => ({ id, label: id }))],
                activeId: String(s.columns), onSelect: id => set('columns', id === 'auto' ? 'auto' : Number(id)),
            })),
        h(SettingRow, { c, key: 'extended', label: '' },
            h(CheckField, { c, label: W.extended, checked: !!s.extended, onChange: e => set('extended', e.target.checked) })),
        h(SettingRow, { c, key: 'grouped', label: '' },
            h(CheckField, { c, label: W.groupPeriods, checked: !!s.groupPeriods, onChange: e => set('groupPeriods', e.target.checked) })),
    ],
    materials: ({ c, W, s, set }) => h(CheckField, { c, label: W.asTable, checked: !!s.table, onChange: e => set('table', e.target.checked) }),
    notes: ({ c, W, s, set }) => [
        h(TextArea, { key: 'text', c, value: s.text, width: 296, onChange: v => set('text', v) }),
        h('div', { key: 'hint', style: { fontSize: 10, color: c.textDim, marginTop: 4 } }, W.notesHint),
    ],
    spectrum: spectrumRows,
    color: ({ c, W, t, s, set }) => [
        h(SettingRow, { c, key: 'char', label: W.characteristic },
            h(ResponseChoice, { c, t, activeId: s.characteristic, onSelect: id => set('characteristic', id) })),
        h(SettingRow, { c, key: 'pol', label: W.polarization },
            h(ChoiceGroup, { c, items: polItems(W), activeId: s.pol, onSelect: id => set('pol', id) })),
        h(AngleRow, { key: 'angle', c, W, s, set, max: COLOR_ANGLE_TOP }),
        h(SettingRow, { c, key: 'observer', label: W.observer },
            h(ChoiceGroup, { c, items: [{ id: '2', label: '2°' }, { id: '10', label: '10°' }], activeId: String(s.observer), onSelect: id => set('observer', id) })),
        h(SettingRow, { c, key: 'illuminant', label: W.illuminant },
            h(SelectField, { c, value: s.illuminant, options: valueOptions(['D65', 'D50', 'A', 'E']), width: 80, onChange: v => set('illuminant', v) })),
        h(SettingRow, { c, key: 'step', label: W.step },
            h(NumInput, { c, value: s.step, positive: true, step: 1, width: 56, onChange: v => set('step', v) }),
            h('span', { style: { fontSize: 11, color: c.textDim } }, W.nm)),
        h(SettingRow, { c, key: 'exposure', label: t.colorEval.exposure },
            h(ChoiceGroup, {
                c, items: EXPOSURES.map((id: string) => ({ id, label: (t.colorEval.exposures as Record<string, string>)[id] })),
                activeId: s.exposure, onSelect: id => set('exposure', id),
            })),
    ],
    integrals: ({ c, W, s, set }) => [
        h(AngleRow, { key: 'angle', c, W, s, set }),
        h(SettingRow, { c, key: 'pol', label: W.polarization },
            h(ChoiceGroup, { c, items: polItems(W), activeId: s.polarization, onSelect: id => set('polarization', id) })),
    ],
    gdGdd: ({ c, W, t, s, set }) => [
        ...RangeRows({ c, W, s, set }).slice(0, 2),
        h(AngleRow, { key: 'angle', c, W, s, set }),
        h(SettingRow, { c, key: 'target', label: W.target },
            h(ResponseChoice, { c, t, activeId: s.target, onSelect: id => set('target', id) }),
            h(ChoiceGroup, { c, items: [{ id: 'front', label: W.sides.front }, { id: 'back', label: W.sides.back }], activeId: s.side, onSelect: id => set('side', id) })),
        h(SettingRow, { c, key: 'pol', label: W.polarization },
            h(ChoiceGroup, { c, items: polItems(W), activeId: s.pol, onSelect: id => set('pol', id) })),
        h(SettingRow, { c, key: 'quantities', label: W.quantities, wrap: true },
            DISPERSION_QUANTITY_KEYS.map(key => h(CheckField, {
                label: key === 'phase' ? W.phase : (W.dispersionNames as Record<string, string>)[key],
                key, c, checked: !!s.quantities?.[key],
                onChange: e => set('quantities', { ...s.quantities, [key]: e.target.checked }),
            }))),
        h(SettingDivider, { c, key: 'd' }),
        h(PlotRow, { key: 'plot', c, W, s, set }),
        h(TableRow, { key: 'table', c, W, s, set }),
    ],
    ellipsometry: ({ c, W, s, set }) => [
        ...RangeRows({ c, W, s, set }),
        h(SettingRow, { c, key: 'show', label: W.curves },
            h(CheckField, { c, label: 'Ψ', checked: !!s.showPsi, onChange: e => set('showPsi', e.target.checked) }),
            h(CheckField, { c, label: 'Δ', checked: !!s.showDelta, onChange: e => set('showDelta', e.target.checked) })),
        h(SettingDivider, { c, key: 'd' }),
        h(PlotRow, { key: 'plot', c, W, s, set }),
        h(TableRow, { key: 'table', c, W, s, set }),
    ],
    efield: ({ c, W, s, set, design }) => [
        h(LambdaRow, { key: 'lambda', c, W, s, set, design }),
        h(AngleRow, { key: 'angle', c, W, s, set }),
        h(SettingRow, { c, key: 'pol', label: W.polarization },
            h(ChoiceGroup, { c, items: polItems(W), activeId: s.pol, onSelect: id => set('pol', id) })),
        h(PlotRow, { key: 'plot', c, W, s, set }),
    ],
    riProfile: ({ c, W, s, set, design }) => [
        h(LambdaRow, { key: 'lambda', c, W, s, set, design }),
        h(PlotRow, { key: 'plot', c, W, s, set }),
    ],
    monteCarlo: monteCarloRows,
    worksheet: ({ c, W }) => h('div', { style: { fontSize: 10, color: c.textDim, lineHeight: 1.5 } }, W.worksheetHint),
};

/** Style of a panel that opens over the page, beside the rail. */
export function overlayPanelStyle(c: Palette, width: number): import('react').CSSProperties {
    return {
        position: 'absolute', left: RAIL_WIDTH + 8, top: 8, zIndex: 50, width,
        maxHeight: 'calc(100% - 16px)', overflowY: 'auto',
        padding: 10, backgroundColor: c.panel, border: `1px solid ${c.border}`, borderRadius: 6,
        boxShadow: '0 6px 20px rgba(0,0,0,0.35)', fontFamily: FONT, fontSize: 11, color: c.text,
    };
}

/** Catcher behind an overlay panel: a click anywhere else closes it. */
export function OverlayCatcher({ onClose }: { onClose: () => void }) {
    return h('div', { onClick: onClose, style: { position: 'absolute', inset: 0, zIndex: 49 } });
}

export function BlockSettingsPanel({ c, W, t, block, index, count, design, monteCarloViews, onChange, onMove, onRemove, onClose }: { c: Palette; W: Words; t: typeof en; block: { id: string; type: string; settings: object }; index: number; count: number; design?: SavedDesign | null; monteCarloViews?: CompletedMonteCarloView[]; onChange: (id: string, changes: object) => void; onMove: (id: string, delta: number) => void; onRemove: (id: string) => void; onClose: () => void }) {
    // Completed with the type's defaults, so a block made before a setting
    // existed still shows every control.
    const s = withDefaults(block.type, block.settings) as Settings;
    const patch = (changes: object) => onChange(block.id, changes);
    const set = (key: string, value: unknown) => patch({ [key]: value });
    const Form = FORMS[block.type];
    const builtin = BUILTIN_TYPES.includes(block.type);
    return [
        h(OverlayCatcher, { key: 'catcher', onClose }),
        h('div', { key: 'panel', style: overlayPanelStyle(c, 340) },
            h('div', { style: { fontSize: 12, fontWeight: 600, paddingBottom: 6 } }, blockName(W, block.type)),
            Form ? Form({ c, W, t, s, set, patch, design, monteCarloViews }) : null,
            h('div', { style: { display: 'flex', gap: 6, marginTop: 10, paddingTop: 8, borderTop: `1px solid ${c.border}` } },
                h(PanelButton, { c, label: W.moveUp, disabled: index === 0, onClick: () => onMove(block.id, -1) }),
                h(PanelButton, { c, label: W.moveDown, disabled: index >= count - 1, onClick: () => onMove(block.id, 1) }),
                h(PanelButton, { c, label: W.remove, disabled: builtin, tone: c.error, onClick: () => { onRemove(block.id); onClose(); } }),
            ),
        ),
    ];
}
