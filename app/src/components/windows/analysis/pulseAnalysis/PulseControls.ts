import { AutoStopButton } from '../chrome/AutoStopButton.js';
import { ActionButton, ChoiceGroup, NumInput, ResponseChoice, SelectField } from '../chrome/controls.js';
import { ControlRow } from '../chrome/layout.js';
import { MaterialBandSetting } from '../chrome/materialBands.js';
import { NoticeBadge, SettingDivider, SettingRow, SettingsMenu } from '../chrome/popover.js';
import {
    transformLimitedOmegaWidth, wavelengthWidthFromOmegaWidth,
} from '../../../../utils/physics/pulsePropagation.js';
import { gddFromTarget } from './usePulseAnalysis.js';
import { usePulseAnalysis } from './usePulseAnalysis.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type Colors = Parameters<typeof SettingsMenu>[0]['c'] & Parameters<typeof ActionButton>[0]['c'];
type Text = typeof en.pulseAnalysis;
type Translation = typeof en;
type Analysis = ReturnType<typeof usePulseAnalysis>;
type Common = { c: Colors; text: Text; analysis: Analysis };
type SessionProps = { c: Colors; text: Text; session: Analysis['session']; setField: Analysis['setField'] };

const { createElement: h } = React;

const dimText = (c: Colors): import('react').CSSProperties => ({ color: c.textDim, fontSize: 11, whiteSpace: 'nowrap' });

/**
 * The switches that decide which curve is drawn: time or spectrum, R or T, the
 * polarization, and where the output sits in time. The pulse, its chirp and the
 * geometry live in the Settings panel.
 */
export function PulseControls({ c, t, text, analysis, notices, busy }: Common & { t: Translation; notices: Parameters<typeof NoticeBadge>[0]['notices']; busy: boolean }) {
    const { session, setField } = analysis;
    return h(ControlRow, {
        c,
        trailing: [
            h(AutoStopButton, { key: 'stop', running: busy, c, label: text.stop, onClick: analysis.stop }),
            h(NoticeBadge, { key: 'notices', c, notices, label: t.analysisChrome.notices }),
            h(PulseSetup, { key: 'setup', c, t, text, analysis }),
        ],
    },
        h(ChoiceGroup, {
            c, ariaLabel: text.domain, activeId: session.domain,
            onSelect: value => setField('domain', value),
            items: [
                { id: 'time', label: text.domains.time },
                { id: 'spectrum', label: text.domains.spectrum },
            ],
        }),
        // The whole part is computed in transmission alone.
        h(ResponseChoice, {
            c, t, activeId: session.target, onSelect: value => setField('target', value),
            ids: session.side === 'whole' ? ['T'] : ['T', 'R'],
        }),
        h(ChoiceGroup, {
            c, label: text.pol, activeId: session.pol, onSelect: value => setField('pol', value),
            items: [{ id: 'avg', label: text.avg }, { id: 's', label: 's' }, { id: 'p', label: 'p' }],
        }),
        session.domain === 'time' && h(ChoiceGroup, {
            c, ariaLabel: text.timeAxis, activeId: session.timeAxis,
            onSelect: value => setField('timeAxis', value),
            items: [
                { id: 'removed', label: text.timeAxes.removed, title: text.timeAxisRemovedTip },
                { id: 'absolute', label: text.timeAxes.absolute, title: text.timeAxisAbsoluteTip },
            ],
        }),
    );
}

function ModelSpectrumRows({ c, text, session, setField }: SessionProps) {
    const shaped = session.shape === 'gaussian' || session.shape === 'sech2';
    const equivalentNm = shaped && session.duration > 0
        ? wavelengthWidthFromOmegaWidth(session.centerWavelength,
            transformLimitedOmegaWidth(session.shape, session.duration))
        : NaN;
    return [
        h(SettingRow, { key: 'shape', c, label: text.shape },
            h(SelectField, {
                c, width: 150, value: session.shape, onChange: value => setField('shape', value),
                options: (['gaussian', 'sech2', 'superGaussian'] as const).map(id => ({ id, label: text.shapes[id] })),
            }),
        ),
        shaped && h(SettingRow, { key: 'duration', c, label: text.duration },
            h(NumInput, {
                c, width: 64, positive: true, step: 1, value: session.duration,
                title: text.durationTip, onChange: value => setField('duration', value as number),
            }),
            Number.isFinite(equivalentNm)
                && h('span', { style: dimText(c) }, text.bandwidthEquivalent(equivalentNm.toFixed(1))),
        ),
        !shaped && h(SettingRow, { key: 'bandwidth', c, label: text.bandwidth },
            h(NumInput, {
                c, width: 64, positive: true, step: 5, value: session.bandwidth,
                title: text.bandwidthTip, onChange: value => setField('bandwidth', value as number),
            }),
        ),
        !shaped && h(SettingRow, { key: 'order', c, label: text.order },
            h(NumInput, {
                c, width: 64, positive: true, step: 1, value: session.order,
                title: text.orderTip, onChange: value => setField('order', value as number),
            }),
        ),
    ];
}

type SpectrumStatus = { rows?: readonly unknown[]; source?: string };
type SpectrumFileError = { parse: true } | { parse?: false; reason: string };

function spectrumStatus(text: Text, spectrum: SpectrumStatus | null | undefined, fileError: SpectrumFileError | null) {
    if (fileError?.parse) return text.fileParseError;
    if (fileError) return text.fileReadError(fileError.reason);
    if (!spectrum?.rows?.length) return text.noFile;
    return spectrum.source ? text.fileRows(spectrum.source, spectrum.rows.length) : text.typedRows(spectrum.rows.length);
}

function FileSpectrumRow({ c, text, analysis }: Common) {
    const { spectrum, canPick, loadSpectrum, editSpectrum, fileError } = analysis;
    return h(SettingRow, { c, label: text.file, wrap: true },
        h(ActionButton, {
            c, label: text.loadFile, title: text.loadFileTip, disabled: !canPick, onClick: loadSpectrum,
        }),
        h(ActionButton, { c, label: text.editSpectrum, title: text.editSpectrumTip, onClick: editSpectrum }),
        h('span', { style: { ...dimText(c), whiteSpace: 'normal' } }, spectrumStatus(text, spectrum, fileError)),
    );
}

/**
 * The carrier. A model spectrum sits on it; a spectrum from the design does
 * not move with it, and it is where the typed GDD and TOD and the spectrum's
 * own phase are taken about, so the spectrum's centroid is shown beside it.
 */
function CentreRow({ c, text, analysis }: Common) {
    const { session, setField, spectrumCentre } = analysis;
    const fromFile = session.source === 'file';
    return h(SettingRow, { c, label: text.center },
        h(NumInput, {
            c, width: 72, positive: true, step: 10, value: session.centerWavelength,
            title: fromFile ? text.centerTipFile : text.centerTip,
            onChange: value => setField('centerWavelength', value as number),
        }),
        fromFile && Number.isFinite(spectrumCentre)
            && h('span', { style: dimText(c) }, text.centroid(spectrumCentre.toFixed(2))),
    );
}

function ChirpRows({ c, text, analysis }: Common) {
    const { session, setField, gddTarget, fillGddFromTarget } = analysis;
    const bounces = Math.max(1, Math.round(session.passes));
    return [
        h(SettingRow, { key: 'gdd', c, label: text.gdd },
            h(NumInput, { c, width: 72, step: 10, value: session.gdd, onChange: value => setField('gdd', value as number) }),
            h(ActionButton, {
                c, label: text.fromTarget, disabled: gddTarget === null, onClick: fillGddFromTarget,
                title: gddTarget === null
                    ? text.noTargetTip
                    : text.fromTargetTip(gddFromTarget(gddTarget, bounces).toFixed(1), gddTarget.toFixed(1), bounces),
            }),
        ),
        h(SettingRow, { key: 'tod', c, label: text.tod },
            h(NumInput, { c, width: 72, step: 10, value: session.tod, onChange: value => setField('tod', value as number) }),
        ),
    ];
}

function GeometryRows({ c, text, session, setField }: SessionProps) {
    return [
        h(SettingRow, { key: 'side', c, label: text.side },
            h(ChoiceGroup, {
                c, ariaLabel: text.side, activeId: session.side, onSelect: value => setField('side', value),
                items: [
                    { id: 'front', label: text.front, color: '#1e88e5' },
                    { id: 'back', label: text.back, color: '#e53935' },
                    { id: 'whole', label: text.whole, title: text.wholeTip },
                ],
            }),
        ),
        h(SettingRow, { key: 'aoi', c, label: text.aoi },
            h(NumInput, {
                c, width: 60, min: 0, max: 89, step: 1, value: session.theta,
                onChange: value => setField('theta', value as number),
            }),
        ),
        h(SettingRow, { key: 'bounces', c, label: text.bounces },
            h(NumInput, {
                c, width: 60, min: 1, step: 1, value: session.passes, title: text.bouncesTip,
                onChange: value => setField('passes', Math.max(1, Math.round(value as number))),
            }),
        ),
    ];
}

function PulseSetup({ c, t, text, analysis }: Common & { t: Translation }) {
    const { session, setField } = analysis;
    return h(SettingsMenu, {
        c, t, windowId: 'pulseAnalysis', label: t.analysisChrome.settings, width: 340,
    },
        h(SettingRow, { c, label: text.source },
            h(ChoiceGroup, {
                c, ariaLabel: text.source, activeId: session.source,
                onSelect: value => setField('source', value),
                items: [{ id: 'model', label: text.sourceModel }, { id: 'file', label: text.sourceFile }],
            }),
        ),
        session.source === 'file'
            ? h(FileSpectrumRow, { c, text, analysis })
            : h(ModelSpectrumRows, { c, text, session, setField }),
        h(CentreRow, { c, text, analysis }),
        h(SettingDivider, { c }),
        h(ChirpRows, { c, text, analysis }),
        h(SettingDivider, { c }),
        h(GeometryRows, { c, text, session, setField }),
        h(MaterialBandSetting, { c, t, checked: session.showMaterialBands, onChange: value => setField('showMaterialBands', value) }),
    );
}
