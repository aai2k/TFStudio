import { formatChartNumber } from '../../../../ui/chartOptions.js';
import type { Palette } from '../../../../../constants/colorPalettes.js';

type Extent = { min: number; max: number };
type Box = { boxWidth: number; boxDepth: number; boxHeight: number };
type Pane = { width?: number; height?: number };

// Fit the eight corners of the box at the initial camera angles.
// ECharts GL uses a 50° vertical field of view for its perspective camera.
function cameraDistance(width: number, height: number, box: Box, turn: number, tilt: number) {
    const { boxWidth, boxDepth, boxHeight } = box;
    const focal = height / Math.tan(25 * Math.PI / 180);
    // Allow space for the titles and ticks without losing the mesh in small docks.
    const sx = focal / Math.max(width * 0.6, width - 136);
    const sy = focal / Math.max(height * 0.6, height - 66);
    let distance = 0;
    for (const x of [-boxWidth / 2, boxWidth / 2]) {
        for (const y of [-boxDepth / 2, boxDepth / 2]) {
            const across = x * Math.cos(turn) + y * Math.sin(turn);
            const along = x * Math.sin(turn) - y * Math.cos(turn);
            for (const z of [-boxHeight / 2, boxHeight / 2]) {
                const up = along * Math.sin(tilt) + z * Math.cos(tilt);
                const towards = z * Math.sin(tilt) - along * Math.cos(tilt);
                distance = Math.max(distance, towards + Math.max(Math.abs(up) * sy, Math.abs(across) * sx));
            }
        }
    }
    return distance;
}

// Perspective magnifies the lower, near corner more than the upper, far
// corner. Lower the target until both project equally far from the midpoint.
// Compensate in distance so the depth of every corner stays the same.
function centeredCamera(box: Box, width: number, height: number, alpha: number, beta: number) {
    const turn = Math.abs(beta) * Math.PI / 180;
    const tilt = alpha * Math.PI / 180;
    const fit = cameraDistance(width, height, box, turn, tilt);
    const along = (box.boxWidth * Math.sin(turn) + box.boxDepth * Math.cos(turn)) / 2;
    const up = along * Math.sin(tilt) + box.boxHeight / 2 * Math.cos(tilt);
    const near = along * Math.cos(tilt) - box.boxHeight / 2 * Math.sin(tilt);
    const drop = up * near / (fit * Math.cos(tilt));
    const distance = fit + drop * Math.sin(tilt);
    return { alpha, beta, center: [0, -drop, 0], distance, maxDistance: Math.max(400, distance * 2) };
}

export function surfaceView({ width, height }: Pane, depth: boolean) {
    // Reserve the color bar and half a line below the grid for the near ticks.
    // ECharts GL needs auto sizing for right and bottom to take effect.
    const margin = depth
        ? { left: 8, right: 82, top: 12, bottom: 28 }
        : { left: 8, right: 66, top: 0, bottom: 16 };
    const w = Math.max(1, (width || 640) - margin.left - margin.right);
    const available = Math.max(1, (height || 480) - margin.top - margin.bottom);
    // In a tall split, fit a shorter viewport around the same midpoint.
    // Otherwise even the starting distance can exceed GL's far plane (2000).
    const h = Math.min(available, 3 * w);
    const inset = (available - h) / 2;
    margin.top += inset;
    margin.bottom += inset;
    const box = depth
        ? { boxWidth: Math.max(105, Math.min(210, 115 * w / h)), boxDepth: 128, boxHeight: 72 }
        : { boxWidth: 110, boxDepth: 110, boxHeight: 76 };
    return {
        ...margin, width: 'auto', height: 'auto', ...box,
        viewControl: depth ? centeredCamera(box, w, h, 32, -23) : centeredCamera(box, w, h, 24, -42),
    };
}

// GL positions text in box units, but draws the characters in pixels.
// Increase the gaps as the box shrinks and thin out the ticks in split panes.
export function surfaceLayout(pane: Pane, depth: boolean) {
    const grid3D = surfaceView(pane, depth);
    const height = Math.max(1, (pane.height || 480) - grid3D.top - grid3D.bottom);
    const scale = Math.max(1, 2 * grid3D.viewControl.distance / height);
    const splitNumber = Math.max(2, Math.round(5 / scale));
    const compact = scale > 1.2;
    const axis = (gap: number, margin: number, title = true) => ({
        nameGap: gap, splitNumber,
        axisLabel: { margin, show: scale < 3 },
        nameTextStyle: { opacity: title && scale < 3 ? 1 : 0 },
    });
    const horizontal = axis(24 * scale, 8 * scale);
    // At the field map's angle the wavelength title faces the left edge.
    // The color bar already labels Z when space for its title runs out.
    return {
        grid3D,
        xAxis3D: depth && compact ? { ...horizontal, splitNumber: 1 } : horizontal,
        yAxis3D: depth ? axis(20, 8, scale < 1.8) : horizontal,
        zAxis3D: compact ? axis(32 * scale, 18 * scale, !depth && scale < 1.8) : horizontal,
    };
}

// A sweep may end just beyond a regular tick (e.g. 140 and 141.3 nm).
// Keep the exact endpoint and leave that adjacent grid line unlabelled.
function meshTickFormat(bounds: Extent | null | undefined) {
    if (!bounds) return formatChartNumber;
    const gap = (bounds.max - bounds.min) * 0.06;
    return (value: number) => {
        const edge = Math.min(value - bounds.min, bounds.max - value);
        return edge > 0 && edge < gap ? '' : formatChartNumber(value);
    };
}

export function axis3D(name: string, c: Palette, bounds: Extent | null | undefined, layout: ReturnType<typeof surfaceLayout>['xAxis3D']) {
    return {
        type: 'value', name, nameGap: layout.nameGap, splitNumber: layout.splitNumber,
        ...(bounds || {}),
        nameTextStyle: { ...layout.nameTextStyle, color: c.text, fontSize: 11 },
        axisLabel: { ...layout.axisLabel, color: c.text, fontSize: 9, formatter: meshTickFormat(bounds) },
        axisLine: { lineStyle: { color: c.border } },
        splitLine: { lineStyle: { color: c.border } },
        axisPointer: { lineStyle: { color: c.text } },
    };
}
