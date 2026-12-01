import { niceAxisBounds } from '../../../../ui/chartOptions.js';

/** Cell boundaries in axis order, clipped to the sampled interval. */
export function heatmapEdges(values: number[]) {
    const first = values[0]!;
    const last = values[values.length - 1]!;
    if (first === last) {
        const bounds = niceAxisBounds(first, last);
        if (!bounds) return [];
        return Array.from({ length: values.length + 1 },
            (_, index) => bounds.min + (bounds.max - bounds.min) * index / values.length);
    }
    return [first, ...values.slice(1).map((value, i) => (values[i]! + value) / 2), last];
}

/** The cell whose bounds contain a value, for ascending or descending axes. */
export function heatmapSample(edges: number[], value: number) {
    const direction = edges[0]! <= edges[edges.length - 1]! ? 1 : -1;
    let first = 0;
    let last = edges.length - 2;
    while (first < last) {
        const middle = Math.floor((first + last) / 2);
        if (direction * (value - edges[middle + 1]!) < 0) last = middle;
        else first = middle + 1;
    }
    return first;
}

/** Consecutive source pixels of equal physical width or height can share one blit. */
export function heatmapBands(edges: number[], stride: number) {
    const last = edges.length - 1;
    const bands: { start: number; end: number; from: number; to: number }[] = [];
    let width: number | undefined;
    for (let at = 0; at < last; at += stride) {
        const from = edges[at]!;
        const to = edges[Math.min(last, at + stride)]!;
        const nextWidth = to - from;
        const band = bands[bands.length - 1];
        if (band && Math.abs(nextWidth - width!) < 1e-9) {
            band.end++;
            band.to = to;
        } else {
            const start = at / stride;
            bands.push({ start, end: start + 1, from, to });
            width = nextWidth;
        }
    }
    return bands;
}
