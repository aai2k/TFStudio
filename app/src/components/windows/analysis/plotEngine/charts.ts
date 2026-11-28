/**
 * The Plot Engine's charts: the curve chart, and the surface chart, one grid drawn as a flat map
 * or a mesh, with the pure option builder kept apart from the component that owns a chart
 * instance so it stays testable without a DOM.
 */

export { buildSurfaceOption } from './charts/surfaceOption.js';
export { SurfaceChart } from './charts/SurfaceChart.js';
export { buildCurveSeries, MultiCurveChart } from './charts/CurveChart.js';