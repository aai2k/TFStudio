/**
 * Needle Variation synthesis window.
 *
 * The Top Designs panel shows the Pareto-optimal generations: designs not
 * dominated simultaneously in layer count and MF value.
 *
 * State + orchestration live in useNeedleVariation.js; this shell just renders.
 */

import { poolCatalogs } from '../synthesisShared/synthesisHelpers.js';
import { SynthesisShell } from '../synthesisShared/synthesisShell.js';
import {
    MFTrendChart, ControlBar, LeftSidebar, GenerationsTable, TopDesignsPanel,
} from './needlePanels.js';
import { useNeedleVariation } from './useNeedleVariation.js';
import { useReportWindowProgress } from '../../windowProgress.js';

import type { Palette } from '../../../../constants/colorPalettes.ts';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
const { createElement: h } = React;

export function NeedleVariation({ c, theme, t }: { c: Palette; theme: string; t: typeof en }) {
    const s = useNeedleVariation(t);
    useReportWindowProgress(s.running ? 'running' : null);
    const tn = s.tn;

    const catalogs = poolCatalogs(s.design, t.pool.designCatalog);

    return h(SynthesisShell, {
        c, trendLabel: tn.mfTrend, tableLabel: tn.generations,
        controlBar: h(ControlBar, {
            running: s.running, phase: s.phase, generation: s.generation, layerCount: s.layerCount,
            mf: s.mf, mfBest: s.mfBest, canReset: s.canReset,
            onRun: s.runOpt, onStop: () => s.stopOpt(''),
            onReset: () => (s.resetOpt as (side?: string) => void)(),
            onResetSide: (sd: string) => s.resetOpt(sd),
            onClearHistory: s.clearHistoryOpt, hasHistory: s.hasHistory,
            onBest: s.bestOpt,
            statusMsg: s.statusMsg, design: s.design, t, c,
        }),
        sidebar: h(LeftSidebar, {
            catalogs, selectedCats: s.selectedCats, onToggleCat: s.handleToggleCat,
            onSelectAllCats: s.handleSelectAllCats, onClearCats: s.handleClearCats,
            excludedMats: s.excludedMats, onToggleMat: s.handleToggleMat,
            maxLayers: s.maxLayers, deltaNm: s.deltaNm, dMin: s.dMin, dlsIter: s.dlsIter,
            targetMF: s.targetMF, maxMNT: s.maxMNT, operands: s.design.meritOperands,
            onMaxLayers: s.setMaxLayers, onDeltaNm: s.setDeltaNm, onDMin: s.handleDMin, onDlsIter: s.setDlsIter,
            onTargetMF: s.setTargetMF,
            running: s.running, c, t,
        }),
        trend: h(MFTrendChart, { generations: s.generations, c, theme, emptyMsg: tn.noTrendYet, t }),
        table: h(GenerationsTable, {
            generations: s.generations as (typeof s.generations[number] & { id: string })[], bestMF: s.bestMFVal,
            onRestore: s.handleRestore, showSide: s.showSideCol, c, t,
        }),
        topDesigns: h(TopDesignsPanel, { topDesigns: s.topDesigns as (typeof s.topDesigns[number] & { id: string })[], bestMF: s.bestMFVal, onRestore: s.handleRestore, c, t }),
    });
}
