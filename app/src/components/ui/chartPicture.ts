/**
 * Save a chart as a PNG drawn in the Light theme, whatever theme the app is in.
 * A picture goes into reports and slides, where a dark plot reads as a black
 * box. Both the save icon on every chart (chartOptions.js chartToolbox) and a
 * window's Export come here, so they save the same file.
 *
 * The chart on screen is left alone: the picture is drawn by a copy of it,
 * with every theme colour in its option swapped for the Light theme's colour
 * of the same role. Curve colours are not theme colours and stay as they are.
 */

import type { EChartsOption, EChartsType, LineSeriesOption } from 'echarts';
import type { electronApi } from '../../backend/electronApi.js';
import { getPalette, type PaletteSeed } from '../../constants/colorPalettes.ts';
import { getCurrentLocale, getLocale } from '../../constants/locales/index.js';
import { currentPalette } from '../../utils/theme/appearance.ts';
import { drawPicture } from './plotSurface.js';

// The palette roles a chart option takes its colours from. Where two roles of
// the app's theme share a colour, the earlier one decides what it becomes.
const ROLES = [
    'bg', 'panel', 'text', 'textDim', 'border', 'borderStrong', 'field', 'accent',
    'accentHover', 'hover', 'selected', 'success', 'warning', 'error', 'info',
] as const satisfies readonly (keyof PaletteSeed)[];

type PictureSaveFeature = { name: string; pixelRatio?: number };
type PictureChart = Pick<EChartsType, 'getOption' | 'getWidth' | 'getHeight'> &
    Partial<Pick<EChartsType, 'isDisposed'>>;
type PictureHost = Window & { electronAPI?: Pick<typeof electronApi, 'saveChartPicture'> };
const pictureAnnotations = new WeakMap<PictureChart, LineSeriesOption>();

/** Include a live DOM overlay when the plot is saved as a picture. */
export function setChartPictureAnnotation(chart: PictureChart, annotation?: LineSeriesOption) {
    if (annotation) pictureAnnotations.set(chart, annotation);
    else pictureAnnotations.delete(chart);
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object'
    && [Object.prototype, null].includes(Object.getPrototypeOf(value));

/** A function that gives a colour of `from` as the colour of the same role in `to`. */
function recolorer(from: PaletteSeed, to: PaletteSeed) {
    const swap = new Map<string, string>();
    for (const role of ROLES) {
        const color = from[role]?.toLowerCase?.();
        const replacement = to[role];
        if (color && replacement && !swap.has(color)) swap.set(color, replacement);
    }
    return (value: string) => {
        const color = value.toLowerCase();
        const replacement = swap.get(color);
        if (replacement !== undefined) return replacement;
        // A theme colour with an alpha byte, as in `${c.panel}dd`.
        const base = color.length === 9 ? swap.get(color.slice(0, 7)) : null;
        return base ? base + color.slice(7) : value;
    };
}

function recolored(value: unknown, recolor: (color: string) => string): unknown {
    if (typeof value === 'string') return recolor(value);
    if (Array.isArray(value)) return value.map(item => recolored(item, recolor));
    if (!isPlainObject(value)) return value;
    const copy: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) copy[key] = recolored(item, recolor);
    return copy;
}

/**
 * The option `option` is drawn with in the Light theme, given the palette
 * `from` it was built in. Series draw in one pass (`progressive: 0`), so the
 * copy is complete the moment it is read.
 */
export function lightOption(option: EChartsOption, from?: PaletteSeed | null): EChartsOption {
    const light = getPalette('Light');
    // Recoloring copies the option's structure and only replaces string values.
    const copy = recolored(option, recolorer(from || light, light)) as EChartsOption;
    const series = Array.isArray(copy.series) ? copy.series : copy.series ? [copy.series] : [];
    return {
        ...copy,
        animation: false,
        series: series.map(item => ({ ...item, progressive: 0 })),
    };
}

/**
 * Save the chart's picture under the file name and scale its save icon carries.
 * Returns false when the desktop save dialog is canceled.
 */
export async function saveChartPicture(chart: PictureChart | null | undefined) {
    const text = getLocale(getCurrentLocale());
    if (!chart || chart.isDisposed?.()) throw new Error(text.chart.notShown);
    const option = chart.getOption() as EChartsOption | undefined;
    const toolbox = option?.toolbox;
    const feature = (Array.isArray(toolbox) ? toolbox[0] : toolbox)?.feature;
    const save = feature?.mySaveAsImage as PictureSaveFeature | undefined;
    if (!option || !save) throw new Error(text.chart.notShown);
    const annotation = pictureAnnotations.get(chart);
    // getOption() returns component arrays, including series.
    const withAnnotation = annotation && Array.isArray(option.series)
        ? { ...option, series: [...option.series, annotation] }
        : option;
    const picture = drawPicture(lightOption(withAnnotation, currentPalette()), {
        width: chart.getWidth(), height: chart.getHeight(), pixelRatio: save.pixelRatio,
        backgroundColor: getPalette('Light').panel, excludeComponents: ['toolbox'],
    });
    const name = `${save.name}.png`;
    const host = (window as PictureHost).electronAPI;
    if (host?.saveChartPicture) return host.saveChartPicture(picture, name, text.chart.saveImage);

    const link = document.createElement('a');
    link.href = picture;
    link.download = name;
    link.click();
    return true;
}
