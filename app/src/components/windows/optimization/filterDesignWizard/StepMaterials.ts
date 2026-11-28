import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { WizardParams, Setup } from './model.js';
declare const React: typeof import('react');
type Props = { p: WizardParams; set: (key: string, value: unknown) => void; c: Palette; t: typeof en; setup: (Setup & { recommended?: { recommended: number; q: number }; substrateIndex?: number | null }) | null };

import { MaterialPicker } from '../../../ui/MaterialPicker.js';
import { CheckField, NumField, StepHeader, fieldLabel, inputStyle } from './ui.js';
import { mediumName } from './model.js';

const { createElement: h } = React;

// ── Step 1: Materials ─────────────────────────────────────────────────────────
export function StepMaterials({ p, set, c, t, setup }: Props) {
    const T = t.filterDesign;
    const lossy = setup ? !setup.lossless : false;
    const nSub = setup?.substrateIndex;
    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h(StepHeader, { step: 1, title: T.step1.title, c, T }),
        h('div', { style: { fontSize: 12, color: c.textDim, display: 'flex', gap: 20 } },
            h('span', {}, `${T.step1.substrate}: ${nSub ? `n=${nSub.toFixed(3)}` : '—'}`),
            h('span', {}, `${T.step1.incident}: ${mediumName(p.incidentMedium)}`)),
        h('p', { style: { margin: 0, fontSize: 12, color: c.textDim } }, T.step1.intro),
        h('div', { style: { display: 'grid', gridTemplateColumns: '160px 1fr', gap: 10, alignItems: 'center', maxWidth: 480 } },
            // The wizard designs a new stack and resolves its materials against
            // the catalogs, so a definition embedded in the open design is not
            // offered here: it would not resolve in the design this produces.
            h('label', { style: { fontSize: 12, color: c.textDim } }, `${T.step1.matH} (H)`),
            h(MaterialPicker, { value: p.matH, onChange: (v: string) => set('matH', v), c, t, catalogsOnly: true }),
            h('label', { style: { fontSize: 12, color: c.textDim } }, `${T.step1.matL} (L)`),
            h(MaterialPicker, { value: p.matL, onChange: (v: string) => set('matL', v), c, t, catalogsOnly: true }),
            h('label', { style: { fontSize: 12, color: c.textDim } }, T.step1.substrate),
            h(MaterialPicker, { value: p.substrateMaterial, onChange: (v: string) => set('substrateMaterial', v), c, t, catalogsOnly: true }),
            h('label', { style: { fontSize: 12, color: c.textDim } }, T.step1.incident),
            h(MaterialPicker, { value: p.incidentMedium, onChange: (v: string) => set('incidentMedium', v), c, t, catalogsOnly: true })),
        h('div', { style: { display: 'flex', gap: 16, alignItems: 'flex-end', marginTop: 4 } },
            h(CheckField, { label: T.step1.oblique, value: p.oblique, c, onChange: (v) => set('oblique', v) }),
            p.oblique && h(NumField, { label: T.step1.angle, value: p.aoi, min: 0, max: 89, step: 0.5, suffix: '°', c, width: 80, onChange: (v) => set('aoi', v) }),
            p.oblique && h('label', { style: fieldLabel(c) }, h('span', {}, T.step1.pol),
                h('select', { value: p.pol, onChange: (e: import('react').ChangeEvent<HTMLSelectElement>) => set('pol', e.target.value), style: inputStyle(c, 90) },
                    [['avg', T.step1.polAvg], ['s', 's'], ['p', 'p']].map(([v, l]) => h('option', { key: v, value: v }, l))))),
        lossy && h('div', { style: { marginTop: 4, padding: '8px 12px', borderRadius: 4, backgroundColor: 'rgba(239,152,0,0.15)', border: `1px solid ${c.warning || '#ef9800'}`, fontSize: 12, color: c.text } },
            T.step1.lossyWarn));
}
