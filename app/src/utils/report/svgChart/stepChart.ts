import { lineChartSVG } from './lineChart.js';
import type { ChartConfig } from './lineChart.js';

// Small filled-step n(z) staircase (refractive-index profile).
export function stepChartSVG(cfg: ChartConfig & { z?: number[]; n?: (number | null)[]; label?: string }) {
  const { z = [], n = [] } = cfg;
  const series = [{ x: z, y: n, color: '#6a1b9a', label: cfg.label || 'n' }];
  return lineChartSVG({ ...cfg, series });
}
