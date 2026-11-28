/**
 * What the material will contain, shown before it is written.
 *
 * The preview is built from the material record itself rather than from the fit
 * a second time, so the curve and the table on screen are the numbers that go
 * into the catalog and cannot drift from them.
 */

import { axisTooltip, cartesianOption, lineSeries, valueAxis } from '../../../ui/chartOptions.js';
import { legendAbove, plotMargin } from '../../analysis/chrome/plot.js';
import { characterizedMaterial } from './model.js';
import type { FitResult } from './model.js';
import type { ResultsColumn } from '../../../ui/ResultsSection.js';
import type { LineSeriesOption } from 'echarts';

type Material = { tabData?: number[][] | null };
type Row = { lambda: number; n: number; k: number };
type Palette = NonNullable<NonNullable<Parameters<typeof cartesianOption>[0]>['colors']> & { text: string; grid: string };

const INDEX_COLOR = '#4fc3f7';
const EXTINCTION_COLOR = '#ff8a65';

/** The material a save would write, under a placeholder id and name. */
export function previewMaterial(result: FitResult) {
    return characterizedMaterial(result, { id: 'preview' });
}

/** Its stored table, as rows for a results grid. */
export function previewRows(material: Material) {
    return (material.tabData || []).map(([lambda, n, k]) => ({ lambda: lambda!, n: n!, k: k! }));
}

export function previewColumns(labels: { lambda: string }): ResultsColumn<Row>[] {
    return [
        { key: 'lambda', label: labels.lambda, align: 'right', fmt: value => value.toFixed(1) },
        { key: 'n', label: 'n', fmt: value => value.toFixed(5) },
        {
            key: 'k',
            label: 'k',
            fmt: value => (value > 0 ? value.toExponential(3) : '0'),
        },
    ];
}

export function buildPreviewOption(material: Material, palette: Palette, lambdaAxis: string) {
    const rows = material.tabData || [];
    const lambda = rows.map(row => row[0]!);
    const absorbing = rows.some(row => row[2]! > 0);
    const series = [
        lineSeries({
            x: lambda, y: rows.map(row => row[1]!), name: 'n',
            color: INDEX_COLOR, width: 2, yAxisIndex: 0,
        }),
        absorbing && lineSeries({
            x: lambda, y: rows.map(row => row[2]!), name: 'k',
            color: EXTINCTION_COLOR, width: 2, yAxisIndex: 1,
        }),
    ].filter((item): item is LineSeriesOption => Boolean(item));

    return cartesianOption({
        colors: palette,
        grid: { ...plotMargin({ rightAxis: absorbing }), top: 26, bottom: 34 },
        legend: legendAbove({ color: palette.text }),
        tooltip: axisTooltip({ colors: palette }),
        xAxis: valueAxis({ name: lambdaAxis, color: palette.text, gridColor: palette.grid, wavelength: true }),
        yAxis: [
            valueAxis({
                name: 'n', color: INDEX_COLOR, gridColor: palette.grid,
                position: 'left', scale: true,
            }),
            {
                ...valueAxis({
                    name: 'k', color: EXTINCTION_COLOR, gridColor: palette.grid,
                    position: 'right', splitLine: false, min: 0, scale: true,
                }),
                show: absorbing,
            },
        ],
        series,
    });
}
