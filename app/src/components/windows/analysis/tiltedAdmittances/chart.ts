import type { Palette } from '../../../../constants/colorPalettes.js';
import {
    axisTooltip, cartesianOption, dimmedBandSeries, lineSeries, valueAxis,
} from '../../../ui/chartOptions.js';
import { legendUnderTitle, plotMargin } from '../chrome/plot.js';
import { seriesName, type Response } from './model.js';
import type { Session } from './sessionState.js';

type ChartOptions = {
    result: Response; component: Session['component']; title: string; lambdaAxis: string;
    c: Palette; colors: Record<string, string>; bands: Parameters<typeof dimmedBandSeries>[0];
};

export function tiltedChart({ result, component, title, lambdaAxis, c, colors, bands }: ChartOptions) {
    const curves = result.series.flatMap((material, index) => (['s', 'p'] as const).map(pol =>
        lineSeries({
            x: result.wavelength, y: material[pol][component],
            name: `${seriesName(material, result.series)} · ${pol}`,
            color: colors[pol], dash: index === 0 ? 'solid' : 'dashed',
        })));
    return cartesianOption({
        colors: c, fileName: 'tilted-admittances', grid: plotMargin({ titleRow: true }),
        title: { text: title, left: 0, top: 2, textStyle: { color: c.text, fontSize: 11, fontWeight: 'normal' } },
        legend: legendUnderTitle({ color: c.text }), tooltip: axisTooltip({ colors: c }),
        xAxis: valueAxis({ name: lambdaAxis, color: c.text, gridColor: c.border, wavelength: true }),
        yAxis: valueAxis({ name: component === 're' ? 'Re(η)' : 'Im(η)', color: c.text, gridColor: c.border, scale: true }),
        series: [...curves, ...dimmedBandSeries(bands, c)],
    });
}
