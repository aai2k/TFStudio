// P-function profile: clicking a sample selects its insertion candidate.
import { matColor } from '../synthesisShared/synthesisHelpers.js';
import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import {
    cartesianOption, formatChartReadout, itemTooltip, lineSeries, scatterSeries, valueAxis,
} from '../../../ui/chartOptions.js';
import { buildBoundaryGuides, buildLayerLabels, buildZoneBands } from './plotShapes.js';
import type { EChartsType, SeriesOption } from 'echarts';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { Candidate } from './insertion.js';
import type { buildPlotData } from './model.js';
declare const React: typeof import('react');
type Data = ReturnType<typeof buildPlotData>;
type Props = Data & { selected: (Candidate & { z: number }) | null; onPick: (candidate: Candidate) => void; design: Partial<SavedDesign> | null; c: Palette; tn: (typeof en)['needleManual']; units: (typeof en)['units']; theme?: unknown };

const { createElement: h, useEffect, useRef } = React;

export function PFunctionPlot({ materials, boundaries, bands, totalZ, selected, onPick, design, c, tn, units }: Props) {
    const divRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<EChartsType>(null);
    const pickRef = useRef(onPick);
    pickRef.current = onPick;

    useEffect(() => {
        const series: SeriesOption[] = materials.map(material => lineSeries({
            data: material.xs.map((x, index) => ({ value: [x, material.ys[index]], candidate: material.cands[index] })),
            name: material.name, color: material.color, width: 1.5, symbol: 'circle', symbolSize: 5,
        }));
        const allY = materials.flatMap(material => material.ys).filter((value): value is number => Number.isFinite(value));
        const yMin = allY.length ? Math.min(...allY) : -1;
        if (series.length) {
            series[0]!.markArea = {
                silent: true,
                data: buildZoneBands(bands, selected).map(band => [
                    { xAxis: band.x0, itemStyle: { color: band.color, opacity: band.opacity, borderColor: band.selected ? band.color : 'transparent', borderWidth: band.selected ? 1 : 0 } },
                    { xAxis: band.x1 },
                ]),
            };
            const guides = buildBoundaryGuides(
                boundaries, selected, c.border || '#3a3a3a', selected ? matColor(selected.materialId, design) : c.border,
            );
            series[0]!.markLine = {
                silent: true, symbol: 'none', label: { show: false },
                data: [
                    { yAxis: 0, lineStyle: { color: '#888', type: 'dotted', width: 1 } },
                    ...guides.map(guide => ({ xAxis: guide.x, lineStyle: { color: guide.color, type: guide.dash, width: guide.width } })),
                ],
            };
            series[0]!.markPoint = {
                silent: true, symbolSize: 1,
                data: buildLayerLabels({
                    bands, totalZ, selected, textColor: c.text || '#ccc', dimColor: c.textDim || '#888',
                }).map(label => ({
                    coord: [label.x, yMin],
                    label: { show: true, formatter: label.text, position: 'insideBottom', color: label.color, fontSize: 9 },
                })),
            };
        }
        if (selected) {
            const marker = scatterSeries({
                data: [[selected.z, selected.grad]], name: '', color: '#fff',
                symbol: 'circle', symbolSize: 11, silent: true,
            });
            marker.itemStyle!.color = 'transparent';
            marker.itemStyle!.borderColor = matColor(selected.materialId, design);
            marker.itemStyle!.borderWidth = 2.5;
            series.push(marker);
        }
        const chart = drawChart(divRef.current, chartRef, cartesianOption({
            colors: c,
            grid: { left: 56, right: 8, top: 6, bottom: 72 },
            tooltip: {
                ...itemTooltip(c),
                formatter: params => {
                    const { seriesName, value } = params as unknown as { seriesName: string; value: [number, number] };
                    return `${seriesName || 'Candidate'}`
                        + `<br/>z: ${formatChartReadout(value[0])} ${units.nm}`
                        + `<br/>∂MF/∂d: ${formatChartReadout(value[1])}`;
                },
            },
            legend: {
                show: true, type: 'scroll', orient: 'horizontal', left: 0, right: 0, bottom: 0,
                pageIconSize: 9, pageTextStyle: { color: c.text, fontSize: 9 },
                textStyle: { color: c.text, fontSize: 10 }, itemGap: 12,
            },
            xAxis: valueAxis({ name: `${tn.depthAxis} z (${units.nm})`, color: c.text, gridColor: c.border, min: 0, max: totalZ || 1, nameGap: 24 }),
            yAxis: valueAxis({ name: `∂MF/∂d  (${tn.pAxisNote})`, color: c.text, gridColor: c.border, scale: true, nameGap: 42 }),
            series,
        }));
        if (chart) {
            chart.off('click');
            chart.on('click', params => {
                const candidate = (params?.data as { candidate?: Candidate } | undefined)?.candidate;
                if (candidate) pickRef.current?.(candidate);
            });
        }
    });
    useChartTeardown(divRef, chartRef);
    return h('div', { ref: divRef, style: { width: '100%', height: '100%' } });
}
