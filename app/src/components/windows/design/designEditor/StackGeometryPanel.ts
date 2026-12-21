import { DebouncedInput } from '../../../ui/DebouncedInput.js';
import { Checkbox } from '../../../ui/Checkbox.js';
import { NumberField, stepWriteOptions } from '../../../ui/numberField.js';
import { parseNumberStrict } from '../../../../utils/misc/numberParsing.ts';
import { usePersistentBool } from '../../../ui/usePersistentState.js';
import { materialHasNoK, rescaleLayersPreserveQWOT } from './units.js';
import { Sep, MediaCol } from './ui.js';
import { ConeAngleControl } from './ConeAngleControl.js';
import { StackDiagram } from './StackDiagram.js';
import { EnvironmentRow, FieldTag } from './EnvironmentRow.js';
import { hasEnvironments } from '../../../../utils/environments/environments.js';
import { useWindowSession } from '../../windowSession.js';
import { designEditorSession } from './sessionState.js';
import { fieldEdit, fieldValue, missingConstantsWords } from '../environments/environmentFields.js';
import type { ComponentProps, CSSProperties, ReactNode } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { useDesign } from '../../../../state/DesignContext.js';
import type { useCurrentEnvironment } from '../environments/currentEnvironment.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Design = ReturnType<typeof useDesign>['design'];
type Props = { design: Design; media: Design & { substrate: { material: string; thickness: number } }; current: ReturnType<typeof useCurrentEnvironment>; updateDesign: ReturnType<typeof useDesign>['updateDesign']; refLambda: number; c: Palette; t: typeof en };
type Step = { continues: boolean };

const { createElement: h } = React;

/**
 * A field of the current environment (environmentFields.js): the value it
 * shows, the change an edit makes, and in environment 2 or later the tag that
 * says whether the environment sets it. `props` are the Settings' own; `set`
 * takes a number field's step as its second argument.
 */
export function settingsField({ design, current, updateDesign, c, t }: Props, key: string) {
    const field = { key };
    const { value, own } = fieldValue(design, current.id, field);
    const set = (next: unknown, step?: Step) => updateDesign(fieldEdit(design, current.id, field, next), stepWriteOptions(step));
    const tag = current.index > 0 && h(FieldTag, { own, number: current.number, onReset: () => set(null), c, t });
    return { value, set, tag };
}

// The temperature of the current environment, on a design with environments:
// environment 1's is the one the design's thicknesses and materials hold at.
// Under it, the materials lacking a constant of the temperature model, which
// the temperature then leaves as they are.
function TemperatureRow({ field, fldLabel, unit, numStyle, t, design, current, c }: Pick<Props, 't' | 'design' | 'current' | 'c'> & { field: ReturnType<typeof settingsField>; fldLabel: (text: string, title?: string) => ReactNode; unit: (text: string) => ReactNode; numStyle: CSSProperties }) {
    const te = t.environments;
    const lacking = missingConstantsWords(design, current.id, t);
    return h(React.Fragment, null,
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, padding: '4px 0' } },
            fldLabel(te.temperature, te.temperatureTip),
            field.tag,
            h(DebouncedInput, {
                value: field.value as number,
                title: te.temperatureTip,
                onChange: (s) => { const v = parseNumberStrict(s as string); if (!isNaN(v) && v > -273.15) field.set(v); },
                style: numStyle,
            }),
            unit(t.units.celsius)),
        lacking && h('div', {
            title: lacking.hover,
            style: { fontSize: 10, color: c.warning || '#ef9800', padding: '0 0 4px' },
        }, te.constantsMissingFor(lacking.names)));
}

/**
 * Media (incident / substrate / exit), substrate thickness, reference λ₀,
 * the temperature and cone-angle averaging: the collapsible content beneath
 * the always-visible stack diagram. The media, the substrate, the temperature
 * and the cone are the current environment's (`current`,
 * useCurrentEnvironment's); λ₀ is the design's own in every environment. The
 * temperature is shown on a design with environments, whose other
 * environments can be at temperatures of their own.
 */
export function StackSettingsFields(props: Props) {
    const { design, media, current, updateDesign, refLambda, c, t } = props;
    const [{ keepPhysical }, setField] = useWindowSession(designEditorSession, design);
    const de = t.designEditor;
    const incident = settingsField(props, 'incidentMedium');
    const substrate = settingsField(props, 'substrateMaterial');
    const thickness = settingsField(props, 'substrateThickness');
    const exit = settingsField(props, 'exitMedium');
    const many = hasEnvironments(design);
    // Compact numeric input shared by thickness + λ₀.
    const numStyle: CSSProperties = {
        width: 58, height: 22, backgroundColor: c.bg, color: c.text,
        border: `1px solid ${c.border}`, borderRadius: 3, fontSize: 12,
        fontFamily: 'system-ui, -apple-system, sans-serif',
        padding: '0 4px', outline: 'none', textAlign: 'right',
    };
    const unit = (txt: string) => h('span', { style: { fontSize: 11, color: c.textDim } }, txt);
    const fldLabel = (txt: string, title?: string) => h('span', {
        title, style: { fontSize: 11, color: c.textDim, whiteSpace: 'nowrap' },
    }, txt);
    // A burst of steps belongs to one design in one environment.
    const burstKey = `${design.id}|${current.id}`;
    const setRefLambda = (next: number | null, step?: Step) => {
        if (next == null) return;
        // Thicknesses are stored in nm. Only the default QWOT mode rewrites them.
        updateDesign({
            referenceWavelength: next,
            ...(!keepPhysical && {
                frontLayers: rescaleLayersPreserveQWOT(design.frontLayers, refLambda, next, design.materials),
                backLayers: rescaleLayersPreserveQWOT(design.backLayers, refLambda, next, design.materials),
            }),
        }, stepWriteOptions(step));
    };
    return h('div', { style: { maxHeight: 260, overflowY: 'auto', paddingTop: 6 } },
        many && h(EnvironmentRow, { design, current, c, t }),
        // Three media on one row: Incident · Substrate · Exit.
        h('div', { style: { display: 'flex', gap: 8, alignItems: 'flex-end', padding: '2px 0' } },
            h(MediaCol, { label: de.incidentMedium, tag: incident.tag, materialId: incident.value as string, onChange: incident.set, c, t }),
            h(MediaCol, { label: de.substrate, tag: substrate.tag, materialId: substrate.value as string, onChange: substrate.set, c, t }),
            h(MediaCol, { label: de.exitMedium, tag: exit.tag, materialId: exit.value as string, onChange: exit.set, c, t }),
        ),
        materialHasNoK(media.substrate.material, design.materials) && h('div', {
            title: de.substrateNoK,
            style: { display: 'flex', alignItems: 'center', gap: 5, padding: '2px 0', fontSize: 10, color: c.warning || '#ef9800' },
        },
            h('span', null, '⚠'),
            h('span', null, de.substrateNoK)
        ),
        // Keep each number with its label and unit when the dock is narrow.
        h('div', { style: { display: 'flex', alignItems: 'center', columnGap: 24, rowGap: 6, padding: '4px 0', flexWrap: 'wrap' } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
                fldLabel(de.substrateThick, de.substrateThickTip),
                thickness.tag,
                h(NumberField, {
                    value: (thickness.value ?? 1.0) as number, onChange: thickness.set, min: 0, step: 0.1,
                    spin: true, burstKey, c, style: numStyle,
                }),
                unit(t.units.mm),
            ),
            h('div', { style: { display: 'flex', alignItems: 'center', columnGap: 14, rowGap: 4, flexWrap: 'wrap' } },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 5 } },
                    fldLabel(de.refLambdaShort, de.refLambdaTip),
                    h(NumberField, {
                        value: refLambda, onChange: setRefLambda, positive: true, step: 1,
                        title: de.refLambdaTip, spin: true, burstKey: `${burstKey}|${keepPhysical}`, c, style: numStyle,
                        'data-tour': 'reference-wavelength',
                    }),
                    unit(t.units.nm),
                ),
                h('label', {
                    title: de.keepPhysicalTip,
                    style: { display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap', fontSize: 11, color: c.text, cursor: 'pointer' },
                }, h(Checkbox, {
                    c, compact: true, checked: keepPhysical,
                    onChange: event => setField('keepPhysical', event.target.checked),
                }), de.keepPhysical),
            ),
        ),
        many && h(TemperatureRow, { field: settingsField(props, 'temperatureC'), fldLabel, unit, numStyle, t, design, current, c }),
        h(Sep, { c }),
        // Cone-angle averaging (convergent/divergent beam)
        h(ConeAngleControl, { design, updateDesign, c, t, field: current.index > 0 ? settingsField(props, 'cone') as ComponentProps<typeof ConeAngleControl>['field'] : null })
    );
}

/**
 * The stack diagram and the Settings under it. `media` is the design with the
 * current environment's media and substrate (environmentMedia), which the
 * diagram draws.
 */
export function StackGeometryPanel({ design, media, current, updateDesign, refLambda, c, t }: Props) {
    const de = t.designEditor;
    // Stack-geometry diagram is always visible; the media / λ₀ / cone settings
    // collapse so the layer list keeps its vertical space (persisted).
    const [settingsOpen, setSettingsOpen] = usePersistentBool('de.settingsOpen', true);

    return h('div', {
        style: {
            borderTop: `1px solid ${c.border}`, backgroundColor: c.panel,
            padding: '8px 10px', flexShrink: 0
        }
    },
        h('div', { style: { fontSize: 10, fontWeight: 600, color: c.textDim, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 1 } },
            de.stackGeometry),
        h(StackDiagram, { design: media, c, t }),
        // Collapsible settings header (StackDiagram above stays always visible).
        h('div', {
            onClick: () => setSettingsOpen(!settingsOpen),
            title: de.settingsToggleTip,
            'data-tour': 'stack-settings',
            style: {
                display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer',
                marginTop: 8, paddingTop: 6, borderTop: `1px solid ${c.border}`,
                fontSize: 10, fontWeight: 600, color: c.textDim,
                textTransform: 'uppercase', letterSpacing: 1, userSelect: 'none',
            },
        },
            h('span', { style: { fontSize: 9 } }, settingsOpen ? '▼' : '▶'),
            h('span', null, de.settingsSection),
        ),
        settingsOpen && h(StackSettingsFields, { design, media, current, updateDesign, refLambda, c, t })
    );
}
