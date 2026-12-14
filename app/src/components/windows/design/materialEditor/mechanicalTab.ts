/**
 * Material Editor — the Mechanical page of the material form.
 *
 * The constants the stress calculations read, in the units the catalogs that
 * publish them use. Each is independent of the others: a material whose stress
 * was measured but whose modulus was never looked up carries the stress alone,
 * so every box stands on its own and an empty one means unknown, not zero.
 */

import { MECHANICAL_FIELDS, MECHANICAL_UNITS, mechanicalBoundViolation } from '../../../../utils/materials/mechanical.js';
import { unitLabel, type EditorColors } from './materialEditorUI.js';
import { MaterialNumber } from './MaterialNumber.js';
import type * as ReactTypes from 'react';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof ReactTypes;
type Props = { draft: { mechanical?: Record<string, string> }; set: (key: string, value: Record<string, string>) => void;
    me: typeof en.materialEditor; units: typeof en.units; c: EditorColors; inputStyle: ReactTypes.CSSProperties; labelStyle: ReactTypes.CSSProperties };

const { createElement: h } = React;
const steps = {
    youngsModulusGPa: 1, poissonsRatio: 0.01, linearExpansionPerK: 0.1, dnDtPerK: 0.1,
    intrinsicStressMPa: 1, referenceTemperatureC: 1, surfaceEnergyJm2: 0.01,
};

export function renderMechanicalTab({ draft, set, me, units, c, inputStyle, labelStyle }: Props) {
    const block = draft.mechanical || {};
    return h('div', { style: { paddingTop: 8 } },
        h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 8px' } },
            MECHANICAL_FIELDS.map(field => {
                const unit = (units as Record<string, string>)[MECHANICAL_UNITS[field]];
                const label = unitLabel(me.mechanicalFields[field], unit);
                return h('div', { key: field, style: { display: 'flex', flexDirection: 'column', gap: 2 } },
                    h('span', { style: { ...labelStyle, whiteSpace: 'normal' } }, label),
                    h(MaterialNumber, {
                        c, label, step: steps[field], style: inputStyle, value: block[field] || '',
                        accepts: value => !mechanicalBoundViolation({ [field]: value }),
                        onChange: text => set('mechanical', { ...block, [field]: text }),
                    })
                );
            })
        ),
        h('div', { style: { fontSize: 10, color: c.textDim, marginTop: 8, fontStyle: 'italic' } }, me.mechanicalHint)
    );
}
