import type { SurfaceResult } from '../surfaceRunner.js';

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
