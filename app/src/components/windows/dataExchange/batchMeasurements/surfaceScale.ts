import type { XY } from './model.js';
import type { Point, Triangle } from './surfaceModel.js';

export const palette = ['#364175', '#32729a', '#329e9c', '#85bd81', '#dad068', '#f5d45d'];

export function surfaceRange(points: Point[], triangles: Triangle[]): XY {
    // A flat film must stay flat even if interpolation introduces roundoff.
    const first = points[0]!.z;
    if (points.every(point => point.z === first)) return [first, first];
    const range: XY = [Infinity, -Infinity];
    for (const group of [points, ...triangles]) for (const p of group) {
        range[0] = Math.min(range[0], p.z); range[1] = Math.max(range[1], p.z);
    }
    return range;
}

export function color(z: number, [low, high]: XY) {
    if (low === high) return palette[2]!;
    const fraction = Math.max(0, Math.min(1, (z - low) / (high - low)));
    const index = fraction * (palette.length - 1), from = Math.floor(index), to = Math.min(palette.length - 1, from + 1);
    const channels = [1, 3, 5].map(start => {
        const a = parseInt(palette[from]!.slice(start, start + 2), 16), b = parseInt(palette[to]!.slice(start, start + 2), 16);
        return Math.round(a + (index - from) * (b - a));
    });
    return 'rgb(' + channels.join(',') + ')';
}

export function legendLabels([low, high]: XY) {
    const levels = low === high ? [0.5] : [0, 1 / 3, 2 / 3, 1];
    const values = levels.map(f => low + f * (high - low));
    for (let digits = 6; ; digits++) {
        const labels = values.map(value => Math.abs(value) < 0.001 && value !== 0
            ? value.toExponential(digits - 1) : Number(value.toPrecision(digits)).toString());
        if (new Set(labels).size === levels.length || digits === 17) {
            return levels.map((fraction, i) => ({ fraction, text: labels[i]! }));
        }
    }
}
