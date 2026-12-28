import { efieldOption } from './chartModel.js';
import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';

import type { EChartsType } from 'echarts';
import type { Palette } from '../../../../constants/colorPalettes.ts';
import type en from '../../../../constants/locales/en.js';
import type { FieldProfile, Display } from './profileViewModel.js';
declare const React: typeof import('react');
const { createElement: h, useLayoutEffect, useRef } = React;

export function EFieldChart({ profileData, sets, pol, matColorMap, c, ef, display }: { profileData: FieldProfile; sets: { env: { number: number; label: string }; profile: FieldProfile | null | undefined }[] | null; pol: string; matColorMap: Record<string, string>; c: Palette; ef: typeof en.eField; display: Display }) {
    const divRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<EChartsType | null>(null);
    const curve = useAnalysisColors('eFieldEvaluation');
    const colors = {
        bgColor: c.bg || '#1e1e1e',
        paperColor: c.panel || '#252526',
        gridColor: c.border || '#3a3a3a',
        textColor: c.text || '#cccccc',
        accentColor: c.accent || '#007acc',
    };

    useLayoutEffect(() => {
        drawChart(divRef.current, chartRef,
            efieldOption(profileData, pol, matColorMap, colors, { curve, tr: ef, display, sets }));
    });

    useChartTeardown(divRef, chartRef);
    return h('div', { ref: divRef, style: { width: '100%', height: '100%' } });
}
