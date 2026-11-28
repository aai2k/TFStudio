import { mediumName, workingAoi } from './model.js';
import { AxisToggle, StepHeader, fieldLabel, inputStyle } from './ui.js';
import { SpectrumPlot } from './SpectrumPlot.js';
import type { Curve } from './SpectrumPlot.js';
import { useFilterCurve } from './useFilterBackend.js';

import type { Palette } from '../../../../constants/colorPalettes.ts';
import type en from '../../../../constants/locales/en.js';
import type { WizardParams } from './model.js';
declare const React: typeof import('react');
const { createElement: h, useMemo } = React;

// ── Step 6: Adjust to incident medium ─────────────────────────────────────────
export function StepAdjust({ p, set, c, t }: { p: WizardParams; set: (key: string, value: unknown) => void; c: Palette; t: typeof en }) {
    const T = t.filterDesign;
    const aoi = workingAoi(p);
    // The backend builds the whole step-6 assembly, and at a working angle it
    // solves the design reference as well; the one answer gives both the layer
    // count and the plot.
    const view = useMemo(
        () => (p.selected ? { kind: 'built', mirrors: p.selected.mirrors, spacers: p.selected.spacers, arMode: p.arMode } : null),
        [p.selected, p.arMode]);
    const { curve: result, failed } = useFilterCurve(p, view, { aoi, pol: p.pol });
    const curve = result as Curve | null;
    const layerCount = curve?.layerCount || 0;

    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        h(StepHeader, { step: 6, title: T.step6.title, c, T }),
        !p.selected && h('div', { style: { fontSize: 12, color: c.warning || '#ef9800' } }, T.step6.noSelection),
        h('div', { style: { display: 'flex', gap: 16 } },
            h('div', { style: { width: 200, display: 'flex', flexDirection: 'column', gap: 8 } },
                h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, T.step6.arHeader),
                [['none', T.step6.arNone], ['1layer', T.step6.ar1], ['vcoat', T.step6.arV]].map(([v, l]) =>
                    h('label', { key: v, style: { display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, color: c.text, cursor: 'pointer' } },
                        h('input', { type: 'radio', checked: p.arMode === v, onChange: () => set('arMode', v) }), l)),
                h('label', { style: fieldLabel(c) }, h('span', {}, T.step6.name),
                    h('input', { type: 'text', value: p.name, onChange: (e) => set('name', e.target.value), style: inputStyle(c, '100%') }))),
            h('div', { style: { flex: 1 } },
                h(AxisToggle, { value: p.logAxis, onChange: (v) => set('logAxis', v), c, t }),
                h(SpectrumPlot, { curve, failed, p, c, height: 280, logAxis: p.logAxis,
                    lambdaAxis: t.spectralAxis.lambdaShort }),
                h('div', { style: { fontSize: 12, color: c.textDim, marginTop: 4 } },
                    T.step6.summary(layerCount, mediumName(p.incidentMedium), aoi)))));
}
