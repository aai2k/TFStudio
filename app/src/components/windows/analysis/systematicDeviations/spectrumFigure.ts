import { ANALYSIS_DEFAULTS } from '../../../../constants/analysisDefaults.js';
import { lineSeries } from '../../../ui/chartOptions.js';
import { percentSpectrumOption } from '../chrome/plot.js';
import type { Channel, Spectrum } from './tableModel.js';
import type en from '../../../../constants/locales/en.js';
type Args = { channel: Channel | 'all'; showBaseline: boolean; colors?: Record<Channel, string>; sd: typeof en.systematicDeviations };
type OptionArgs = Args & { c: Parameters<typeof percentSpectrumOption>[0]['c']; lambdaAxis: string };

const percent = (values: number[]) => values.map(value => value * 100);

// `sd` is t.systematicDeviations, which names the two curves in the legend.
export function buildSpectrumSeries(baseline: Spectrum | null, deviated: Spectrum | null, {
    channel, showBaseline, colors = ANALYSIS_DEFAULTS.systematicDeviations.colors, sd,
}: Args) {
    if (!deviated) return [];
    const series = [];
    const channels: Channel[] = channel === 'all' ? ['T', 'R', 'A'] : [channel];
    for (const key of channels) {
        if (showBaseline && baseline) {
            const reference = lineSeries({
                x: baseline.lambda, y: percent(baseline[key]), name: `${key} ${sd.baseline}`,
                color: colors[key], dash: 'dot', width: 1.4, silent: true,
            });
            reference.lineStyle!.opacity = 0.6;
            series.push(reference);
        }
        series.push(lineSeries({
            x: deviated.lambda, y: percent(deviated[key]), name: `${key} ${sd.deviated}`,
            color: colors[key], width: 2,
        }));
    }
    return series;
}

export function buildSpectrumOption(baseline: Spectrum | null, deviated: Spectrum | null, { channel, showBaseline, colors, c, lambdaAxis, sd }: OptionArgs) {
    return percentSpectrumOption({
        c, fileName: 'deviations', lambdaAxis,
        series: buildSpectrumSeries(baseline, deviated, { channel, showBaseline, colors, sd }),
    });
}
