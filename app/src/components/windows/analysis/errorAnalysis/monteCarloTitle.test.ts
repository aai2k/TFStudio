import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement as h, useState } from 'react';
import { expect, it, vi } from 'vitest';
import { TabGroup } from '../../../docking/TabGroup.js';
import { makeGroup } from '../../../docking/treeUtils.js';
import { runsInBackground } from '../../../docking/windowRegistry.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { releaseWindowCopy, WindowCopyProvider } from '../../windowSession.js';
import { useErrorAnalysis } from './useErrorAnalysis.js';

const tab = { id: 'mc-title', toolId: 'error-analysis', title: 'Monte Carlo' };
const otherTab = { id: 'other-title', toolId: 'test-tool', title: 'Other tab' };
const group = makeGroup([tab, otherTab]);
const c = getPalette('Light');
const activeDesign = {
    ...makeDefaultDesign('AR', 'mc-title-design'),
    frontLayers: [{ id: 'a', material: 'builtin:TiO2', thickness: 100 }],
};

function TrialControls() {
    const { handleRun, selectedView } = useErrorAnalysis({ design: activeDesign, evalMode: 'front', noLayersMessage: 'no layers' });
    return h('button', { onClick: () => { void handleRun(); } }, selectedView ? 'View ready' : 'Run trials');
}

function DockedTools() {
    const [activeTab, setActiveTab] = useState(0);
    return h(TabGroup, {
        node: { ...group, activeTab }, c, dragActive: false, locale: 'en', t: en,
        onTabClick: (_group, index) => setActiveTab(index), onTabClose: () => {}, onTabDragStart: () => {},
        runsInBackground,
        renderContent: ({ id }) => id === tab.id && h(WindowCopyProvider, { copyId: id }, h(TrialControls)),
    });
}

it('shows both Monte Carlo phases in the same title while its tab is inactive', async () => {
    vi.useFakeTimers();
    let finishSampling: (value: object) => void = () => {};
    let finishView: (value: object) => void = () => {};
    let progress = { i: 4, total: 10 };
    const analysisEvaluate = vi.fn((operation: string) => {
        if (operation === 'monteCarloRun') return new Promise<object>(resolve => { finishSampling = resolve; });
        if (operation === 'monteCarloView') return new Promise<object>(resolve => { finishView = resolve; });
        return Promise.resolve(operation === 'monteCarloProgress' ? progress : true);
    });
    vi.stubGlobal('electronAPI', { analysisEvaluate });
    const label = (percent: number) => `${tab.title} · ${en.windowChrome.workingPercent(percent)}`;
    const view = render(h(DockedTools));
    try {
        fireEvent.click(screen.getByRole('button', { name: 'Run trials' }));
        await act(() => vi.advanceTimersByTimeAsync(200));
        expect(screen.getByTitle(label(40))).toBeTruthy();

        fireEvent.click(screen.getByTitle(otherTab.title));
        expect(screen.queryByRole('button', { name: 'Run trials' })).toBeNull();
        progress = { i: 6, total: 10 };
        await act(() => vi.advanceTimersByTimeAsync(200));
        expect(screen.getByTitle(label(60))).toBeTruthy();

        const records = [{ i: 1, dThkF: [1] }, { i: 2, dThkF: [2] }];
        await act(async () => { finishSampling({ nTrials: records.length, seed: 1, trials: records }); });
        expect(screen.getByTitle(label(0))).toBeTruthy();
        progress = { i: 1, total: records.length };
        await act(() => vi.advanceTimersByTimeAsync(200));
        expect(screen.getByTitle(label(50))).toBeTruthy();
        await act(async () => {
            finishView({ x: [500], mean: [40], theory: [40], stdev: [0], envLower: [40], envUpper: [40], validCounts: [2] });
        });
        fireEvent.click(screen.getByTitle(tab.title));
        expect(screen.getByRole('button', { name: 'View ready' })).toBeTruthy();
        const operations = analysisEvaluate.mock.calls.map(([operation]) => operation);
        expect(operations.filter(operation => operation === 'monteCarloRun')).toHaveLength(1);
        expect(operations.filter(operation => operation === 'monteCarloView')).toHaveLength(1);
        expect(operations).not.toContain('monteCarloStop');
    } finally {
        view.unmount();
        releaseWindowCopy(tab.id);
        vi.unstubAllGlobals();
        vi.useRealTimers();
    }
});
