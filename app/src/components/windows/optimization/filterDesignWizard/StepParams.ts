import { materialLabel } from '../../../../utils/materials/catalogManager.js';
import { materialWithoutIndex, shapeFactor } from './model.js';
import { AxisToggle, NumField, StepHeader } from './ui.js';
import { SpectrumPlot } from './SpectrumPlot.js';
import type { Curve } from './SpectrumPlot.js';
import { useFilterCurve } from './useFilterBackend.js';

import type { Palette } from '../../../../constants/colorPalettes.ts';
import type en from '../../../../constants/locales/en.js';
import type { WizardParams, Setup } from './model.js';
declare const React: typeof import('react');
const { createElement: h } = React;

const IDEAL = { kind: 'ideal' };

// ── Step 2: Filter parameters ─────────────────────────────────────────────────
export function StepParams({ p, set, c, t, setup }: { p: WizardParams; set: (key: string, value: unknown) => void; c: Palette; t: typeof en; setup: Setup | null }) {
    const T = t.filterDesign;
    const sf = shapeFactor(p);
    // The step-2 preview is the IDEAL TARGET schematic (a smooth bell
    // through the two spec points), NOT a real multilayer response.
    const { curve: result, failed } = useFilterCurve(p, IDEAL);
    const curve = result as Curve | null;
    const levelLines = [
        { y: p.passLevel, color: '#43a047', x0: p.lambda0_nm - p.passHalf_nm, x1: p.lambda0_nm + p.passHalf_nm },
        { y: p.stopLevel, color: '#e53935', x0: p.lambda0_nm - p.stopHalf_nm, x1: p.lambda0_nm + p.stopHalf_nm },
    ];
    const unindexed = materialWithoutIndex(p, setup);
    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h(StepHeader, { step: 2, title: T.step2.title, c, T }),
        unindexed && h('div', { style: { padding: '8px 12px', borderRadius: 4, backgroundColor: 'rgba(239,152,0,0.15)', border: `1px solid ${c.warning || '#ef9800'}`, fontSize: 12, color: c.text } },
            T.step2.noIndex(materialLabel(unindexed) || unindexed, p.lambda0_nm)),
        h('div', { style: { display: 'flex', gap: 18 } },
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 200 } },
                h(NumField, { label: T.step2.lambda0, value: p.lambda0_nm, positive: true, step: 0.1, suffix: t.units.nm, c, onChange: (v) => set('lambda0_nm', v) }),
                h(NumField, { label: `Δλ @ T=${p.passLevel}%`, value: p.passHalf_nm, min: 0.05, max: 250, step: 0.05, suffix: t.units.nm, c, onChange: (v) => set('passHalf_nm', v) }),
                h(NumField, { label: `Δλ @ T=${p.stopLevel}%`, value: p.stopHalf_nm, min: 0.05, max: 1000, step: 0.05, suffix: t.units.nm, c, onChange: (v) => set('stopHalf_nm', v) }),
                h(NumField, { label: T.step2.shapeFactor, value: sf, min: 1, max: 50, step: 0.1, c, onChange: (v) => { if (v! > 0) set('stopHalf_nm', +(p.passHalf_nm * v!).toFixed(4)); } }),
                h('div', { style: { display: 'flex', gap: 10 } },
                    h(NumField, { label: T.step2.passLevel, value: p.passLevel, min: 1, max: 99.9, step: 0.01, suffix: '%', c, width: 80, onChange: (v) => set('passLevel', v) }),
                    h(NumField, { label: T.step2.stopLevel, value: p.stopLevel, min: 0.001, max: 50, step: 0.01, suffix: '%', c, width: 80, onChange: (v) => set('stopLevel', v) }))),
            h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column' } },
                h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 } },
                    h('div', { style: { fontSize: 11, color: c.textDim } }, T.step2.previewHint),
                    h(AxisToggle, { value: p.logAxis, onChange: (v) => set('logAxis', v), c, t })),
                h(SpectrumPlot, { curve, failed, p, c, height: 300, levelLines, logAxis: p.logAxis,
                    lambdaAxis: t.spectralAxis.lambdaShort }))));
}
