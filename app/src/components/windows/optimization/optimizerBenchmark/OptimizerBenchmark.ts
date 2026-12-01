/**
 * Optimizer Benchmark — DEV/QA diagnostic window.
 *
 * Runs the cross-optimizer benchmark IN-APP with live updates: every
 * (design case × optimizer × setting) cell is a run of the backend, several
 * at once, so the UI never freezes and results stream into the table
 * row-by-row (synthesis cells stream a live best-MF while running).
 *
 * PERSISTENCE: the run state lives in a MODULE-LEVEL store (not component
 * state), so switching docking tabs away and back keeps the results — and a run
 * in progress KEEPS RUNNING (its jobs are not tied to the component
 * lifecycle). Completed runs are also snapshotted to localStorage so they
 * survive an app reload.
 *
 * Internal diagnostic (English-only by design — opened from the dev-only View
 * menu), benchmarking the fixed built-in suite, independent of the open design.
 */
import { useOptimizerBenchmark } from './useOptimizerBenchmark.js';
import { ConfigPanel } from './ConfigPanel.js';
import { ProgressBar } from './ProgressBar.js';
import { ResultsArea } from './ResultsArea.js';
import { useReportWindowProgress } from '../../windowProgress.js';

import type { Palette } from '../../../../constants/colorPalettes.ts';
declare const React: typeof import('react');
const { createElement: h } = React;

export function OptimizerBenchmark({ c }: { c: Palette }) {
    const state = useOptimizerBenchmark();
    useReportWindowProgress(state.running ? state.pct : null);
    const props = { ...state, c };
    return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', background: c.bg, color: c.text, overflow: 'hidden' } },
        h(ConfigPanel, props),
        h(ProgressBar, props),
        h(ResultsArea, props));
}
