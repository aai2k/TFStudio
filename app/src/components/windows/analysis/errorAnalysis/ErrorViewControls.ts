import { ChoiceGroup, FieldLabel, NumInput, ResponseChoice, SelectField } from '../chrome/controls.js';
import { SettingRow } from '../chrome/popover.js';
import { SideChoice } from '../chrome/sideChoice.js';
import { FieldSettingRows } from '../eFieldEvaluation/EFieldControls.js';
import { DelayQuantity, DelaySettingRows } from '../gdGddEvaluation/GDControls.js';
import { SpectralRange, VerticalRange } from '../opticalEvaluation/SetupPanel.js';
import { switchSpectralUnit } from '../../../../utils/physics/spectralAxis.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { autoYRange } from '../gdGddEvaluation/viewModel.js';
import type { DelayMonteCarloView, ErrorAnalysisSession, FieldMonteCarloView, SpectrumMonteCarloView } from './monteCarloTypes.js';
import type { useErrorAnalysis } from './useErrorAnalysis.js';

declare const React: typeof import('react');
const { createElement: h } = React;
type State = ReturnType<typeof useErrorAnalysis>;
type Props = { c: Palette; t: typeof en; state: State };
const POLARIZATIONS = ['avg', 's', 'p'] as const;
const VIEW_KINDS = ['spectrum', 'field', 'delay'] as const;

function ViewPicker({ c, t, state }: Props) {
    const ea = t.errorAnalysis;
    return h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' } },
        h(FieldLabel, { c }, ea.viewLabel),
        h(SelectField, {
            c, value: state.view.kind, options: VIEW_KINDS.map(id => ({ id, label: ea.views[id] })),
            onChange: viewKind => state.setParams({ viewKind: viewKind as ErrorAnalysisSession['viewKind'] }),
        }),
    );
}

function SpectralCurve({ c, state }: Pick<Props, 'c' | 'state'>) {
    return h(ChoiceGroup, {
        ariaLabel: 'T/R/A', activeId: state.char, onSelect: state.setChar, c, tour: 'quantity',
        items: ['T', 'R', 'A'].map(id => ({ id, label: id })),
    });
}

function ViewSide({ c, t, state }: Props) {
    const { view } = state;
    if (view.kind !== 'spectrum') {
        const offered = view.kind === 'field' ? state.sides : { front: true, back: true };
        return h(SideChoice, {
            c, labels: t.eField, activeId: view.side, offered,
            onSelect: side => state.setParams(view.kind === 'field' ? { fieldSide: side } : { delaySide: side }),
        });
    }
    return h(ChoiceGroup, {
        c, label: t.eField.side, activeId: view.side,
        items: [
            { id: 'front', label: t.eField.front, color: '#1e88e5' },
            { id: 'back', label: t.eField.back, color: '#e53935' },
            { id: 'total', label: t.errorAnalysis.sides.total },
        ],
        onSelect: spectrumSide => state.setParams({ spectrumSide: spectrumSide as ErrorAnalysisSession['spectrumSide'] }),
    });
}

function ViewPolarization({ c, t, state }: Props) {
    const key = state.view.kind === 'spectrum' ? 'polarization' : state.view.kind === 'field' ? 'fieldPolarization' : 'delayPolarization';
    const labels = { avg: t.eField.polAvg, s: t.eField.polS, p: t.eField.polP };
    return h(ChoiceGroup, {
        c, label: t.eField.pol, activeId: state.view.polarization,
        items: POLARIZATIONS.map(id => ({ id, label: labels[id] })),
        onSelect: value => state.setParams({ [key]: value }),
    });
}

export function ErrorViewControls(props: Props) {
    const { c, t, state } = props;
    const { view } = state;
    return h(React.Fragment, null,
        h(ViewPicker, props),
        h(ViewSide, props),
        view.kind === 'spectrum' && h(SpectralCurve, props),
        view.kind === 'delay' && h(DelayQuantity, {
            c, text: t.gdgdd, quantity: view.quantity,
            onSelect: delayQuantity => state.setParams({ delayQuantity: delayQuantity as DelayMonteCarloView['quantity'], delayYMin: null, delayYMax: null }),
        }),
        view.kind === 'delay' && h(ResponseChoice, {
            c, t, activeId: view.response,
            onSelect: delayResponse => state.setParams({ delayResponse: delayResponse as DelayMonteCarloView['response'] }),
        }),
        h(ViewPolarization, props),
    );
}

function SpectrumSettings({ c, t, state, view }: Props & { view: SpectrumMonteCarloView }) {
    const { session, setParams } = state;
    const params = {
        lambdaStart: session.lambdaStart,
        lambdaEnd: session.lambdaEnd,
        lambdaStep: session.lambdaStep,
        wavenumberStep: session.wavenumberStep,
        thetas: [view.theta],
    };
    return h(React.Fragment, null,
        h(SettingRow, { c, label: t.opticalEval.aoi },
            h(NumInput, { value: view.theta, min: 0, max: 89, step: 1, c, width: 60, onChange: theta => state.setParams({ theta: theta ?? 0 }) }),
        ),
        h(SpectralRange, {
            c, oe: t.opticalEval, units: t.units, params, spectralUnit: session.spectralUnit,
            setSpectralUnit: spectralUnit => state.setParams(switchSpectralUnit(session, spectralUnit) as Partial<ErrorAnalysisSession>),
            setParams: next => {
                const { lambdaStart, lambdaEnd, lambdaStep, wavenumberStep } = typeof next === 'function' ? next(params) : next;
                state.setParams({ lambdaStart, lambdaEnd, lambdaStep, wavenumberStep });
            },
        }),
        h(VerticalRange, {
            c, oe: t.opticalEval, quantity: view.char, yScale: view.yScale ?? 'percent',
            yAuto: session.spectrumYAuto, yMin: session.spectrumYMin, yMax: session.spectrumYMax,
            setYAuto: spectrumYAuto => setParams({ spectrumYAuto }),
            setYMin: spectrumYMin => setParams({ spectrumYMin }),
            setYMax: spectrumYMax => setParams({ spectrumYMax }),
            setYScale: spectrumYScale => setParams({ spectrumYScale: spectrumYScale as ErrorAnalysisSession['spectrumYScale'] }),
        }),
    );
}

function FieldSettings({ c, t, state, view }: Props & { view: FieldMonteCarloView }) {
    return h(FieldSettingRows, {
        c, ef: t.eField,
        state: {
            lambda: view.wavelengthNm, theta: view.theta, display: view,
            axisRefFromDesign: state.session.fieldAxisFromDesign, axisRefLambda: view.axisRefNm,
            setLambda: fieldWavelength => state.setParams({ fieldWavelength }),
            setTheta: fieldTheta => state.setParams({ fieldTheta: fieldTheta ?? 0 }),
            setQuantity: fieldQuantity => state.setParams({ fieldQuantity: fieldQuantity as FieldMonteCarloView['quantity'] }),
            setComponent: fieldComponent => state.setParams({ fieldComponent: fieldComponent as FieldMonteCarloView['component'] }),
            setXUnit: fieldXUnit => state.setParams({ fieldXUnit: fieldXUnit as FieldMonteCarloView['xUnit'] }),
            setAxisRefFromDesign: fieldAxisFromDesign => state.setParams({ fieldAxisFromDesign }),
            setAxisRefLambda: fieldAxisReference => state.setParams({ fieldAxisReference }),
        },
    });
}

function DelaySettings({ c, t, state, view, axisRange }: Props & { view: DelayMonteCarloView; axisRange: ReturnType<typeof autoYRange> }) {
    const { session, setParams } = state;
    return h(DelaySettingRows, {
        c, t, text: t.gdgdd, autoRange: axisRange,
        state: {
            theta: view.theta, lamStart: view.lambdaStart, lamEnd: view.lambdaEnd,
            yMin: session.delayYMin, yMax: session.delayYMax, yAuto: session.delayYAuto,
            showRef: session.delayShowReference,
            refLam: session.delayReference ?? state.shownDesign?.referenceWavelength ?? 550,
            setTheta: delayTheta => setParams({ delayTheta: delayTheta ?? 0 }),
            setLamStart: delayStart => setParams({ delayStart: delayStart ?? view.lambdaStart }),
            setLamEnd: delayEnd => setParams({ delayEnd: delayEnd ?? view.lambdaEnd }),
            setYMin: delayYMin => setParams({ delayYMin }),
            setYMax: delayYMax => setParams({ delayYMax }),
            setYAuto: delayYAuto => setParams(previous => ({
                delayYAuto: typeof delayYAuto === 'function' ? delayYAuto(previous.delayYAuto) : delayYAuto,
            })),
            setShowRef: delayShowReference => setParams(previous => ({
                delayShowReference: typeof delayShowReference === 'function' ? delayShowReference(previous.delayShowReference) : delayShowReference,
            })),
            setRefLam: delayReference => setParams({ delayReference }),
        },
    });
}

export function ErrorViewSettings(props: Props & { axisRange: ReturnType<typeof autoYRange> }) {
    const { view } = props.state;
    if (view.kind === 'field') return h(FieldSettings, { ...props, view });
    if (view.kind === 'delay') return h(DelaySettings, { ...props, view });
    return h(SpectrumSettings, { ...props, view });
}
