import type { SurfaceResult } from '../surfaceRunner.js';

// Fit the eight corners of the coating box at the initial camera angles.
// ECharts GL uses a 50° vertical field of view for its perspective camera.
function cameraDistance(width: number, height: number, boxWidth: number, boxDepth: number, boxHeight: number) {
    const turn = Math.abs(BETA) * Math.PI / 180;
    const tilt = ALPHA * Math.PI / 180;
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

const ALPHA = 32;
const BETA = -23;

export function depthView({ width, height }: { width?: number; height?: number }) {
    const w = Math.max(1, (width || 640) - 90);
    const h = Math.max(1, (height || 480) - 40);
    const boxWidth = Math.max(105, Math.min(210, 115 * w / h));
    const boxDepth = 128;
    const boxHeight = 72;
    const distance = cameraDistance(w, h, boxWidth, boxDepth, boxHeight);
    return {
        left: 8, right: 82, top: 28, bottom: 12, width: 'auto', height: 'auto',
        boxWidth, boxDepth, boxHeight,
        viewControl: { alpha: ALPHA, beta: BETA, distance, maxDistance: Math.max(400, distance * 2) },
    };
}

// Interface columns are samples of the field itself. Follow the same samples
// across wavelengths on the mesh, and draw their projections on the flat map.
export function interfaceLines(result: SurfaceResult, yEdges?: number[]) {
    const columns = result.interfaces;
    if (!columns?.length) return [];
    if (yEdges) return [{
        type: 'line', silent: true, symbol: 'none', z: 5,
        lineStyle: { color: 'rgba(255,255,255,0.8)', width: 1, type: 'dashed', shadowColor: '#222', shadowBlur: 2 },
        data: columns.flatMap(i => [[result.x[i], yEdges[0]], [result.x[i], yEdges.at(-1)], null]),
    }];
    return columns.map(i => ({
        type: 'line3D', silent: true, animation: false,
        lineStyle: { color: '#ffffff', width: 1.5, opacity: 0.8 },
        data: result.y.map((y, j) => [result.x[i], y, result.z[j]![i]]),
    }));
}
