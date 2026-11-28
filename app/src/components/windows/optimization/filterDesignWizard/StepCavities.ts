import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { WizardParams, Setup } from './model.js';
declare const React: typeof import('react');
type Props = { p: WizardParams; set: (key: string, value: unknown) => void; c: Palette; t: typeof en; setup: (Setup & { recommended?: { recommended: number; q: number }; substrateIndex?: number | null }) | null };

import { shapeFactor } from './model.js';
import { IntField, StepHeader } from './ui.js';

const { createElement: h, useEffect } = React;

// ── Step 3: Number of cavities ────────────────────────────────────────────────
export function StepCavities({ p, set, c, t, setup }: Props) {
    const T = t.filterDesign;
    const sf = shapeFactor(p);
    const rec = setup?.recommended;
    useEffect(() => { if (p.cavities == null && rec) set('cavities', rec.recommended); }, [rec]); // eslint-disable-line
    if (!rec) return h(StepHeader, { step: 3, title: T.step3.title, c, T });
    const N = p.cavities ?? rec.recommended;
    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 14 } },
        h(StepHeader, { step: 3, title: T.step3.title, c, T }),
        h('p', { style: { margin: 0, fontSize: 13, color: c.text } }, T.step3.recommend(Math.max(1, rec.recommended - 1))),
        h(IntField, { label: T.step3.cavities, value: N, min: 1, max: 10, c, onChange: (v) => set('cavities', v) }),
        h('p', { style: { margin: 0, fontSize: 11, color: c.textDim } }, T.step3.hint(sf.toFixed(2), rec.q.toFixed(2))));
}
