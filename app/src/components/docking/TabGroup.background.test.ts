import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement as h, useEffect, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { setWindowProgress, useReportWindowProgress, type WindowProgress } from '../windows/windowProgress.js';
import { WindowCopyProvider } from '../windows/windowSession.js';
import { useWindowVisible } from '../windows/windowVisibility.js';
import { TabGroup } from './TabGroup.js';
import { makeGroup } from './treeUtils.js';

const gd = { id: 'tab-progress-gd', toolId: 'gd-gdd', title: en.windowTitles['gd-gdd'] };
const editor = { id: 'tab-progress-editor', toolId: 'design-editor', title: en.windowTitles['design-editor'] };

afterEach(() => {
    cleanup();
    setWindowProgress(gd.id, null);
    vi.unstubAllGlobals();
});

it('keeps work and its result in an inactive tab and displays its live progress', () => {
    const disposed = vi.fn();
    let update!: (progress: WindowProgress, result?: string) => void;

    function Analysis() {
        const [progress, setProgress] = useState<WindowProgress>('running');
        const [result, setResult] = useState('Pending');
        useReportWindowProgress(progress);
        const visible = useWindowVisible();
        useEffect(() => {
            update = (next, answer) => {
                setProgress(next);
                if (answer !== undefined) setResult(answer);
            };
            return disposed;
        }, []);
        return h('output', { 'data-visible': visible }, result);
    }

    const group = makeGroup([gd, editor]);
    const props = {
        c: getPalette('Light'), t: en, locale: 'en', dragActive: false,
        onTabClick: vi.fn(), onTabClose: vi.fn(), onTabDragStart: vi.fn(),
        runsInBackground: (id: string) => id === gd.toolId,
        renderContent: (tab: typeof gd) => tab.id === gd.id
            ? h(WindowCopyProvider, { copyId: tab.id }, h(Analysis)) : 'Editor content',
    };
    const draw = (activeTab: number) => h(TabGroup, { ...props, node: { ...group, activeTab } });
    const view = render(draw(0));
    const output = screen.getByText('Pending');
    expect(screen.getByTitle(`${gd.title} · ${en.windowChrome.working}`)).toBeVisible();
    expect(output).toHaveAttribute('data-visible', 'true');

    view.rerender(draw(1));
    expect(screen.getByText('Editor content')).toBeVisible();
    expect(disposed).not.toHaveBeenCalled();
    expect(output).toHaveAttribute('data-visible', 'false');
    expect(output).not.toBeVisible();

    act(() => update(22));
    expect(screen.getByTitle(`${gd.title} · ${en.windowChrome.workingPercent(22)}`)).toBeVisible();

    act(() => update(null, 'Completed result'));
    expect(screen.getByTitle(gd.title)).toBeVisible();
    view.rerender(draw(0));
    expect(screen.getByText('Completed result')).toBe(output);
    expect(output).toBeVisible();
    expect(screen.queryByText('Editor content')).toBeNull();

    view.unmount();
    expect(disposed).toHaveBeenCalledOnce();
});

it('keeps the title active while any of its calculation sources are still running', () => {
    function Sources({ main }: { main: number | null }) {
        useReportWindowProgress(main);
        useReportWindowProgress('running');
        return null;
    }

    const props = {
        c: getPalette('Light'), t: en, locale: 'en', dragActive: false, node: makeGroup([gd]),
        onTabClick: vi.fn(), onTabClose: vi.fn(), onTabDragStart: vi.fn(), runsInBackground: () => true,
    };
    const draw = (main: number | null) => h(TabGroup, {
        ...props, renderContent: tab => h(WindowCopyProvider, { copyId: tab.id }, h(Sources, { main })),
    });
    const view = render(draw(65));
    expect(screen.getByTitle(`${gd.title} · ${en.windowChrome.workingPercent(65)}`)).toBeVisible();
    view.rerender(draw(null));
    expect(screen.getByTitle(`${gd.title} · ${en.windowChrome.working}`)).toBeVisible();
});

it('removes temporary tab overflow when a progress suffix disappears', () => {
    let remeasure = () => {};
    vi.stubGlobal('ResizeObserver', class {
        constructor(callback: () => void) { remeasure = callback; }
        observe() {}
        disconnect() {}
    });
    const view = render(h(TabGroup, {
        c: getPalette('Light'), t: en, locale: 'en', dragActive: false, node: makeGroup([gd]),
        onTabClick: vi.fn(), onTabClose: vi.fn(), onTabDragStart: vi.fn(),
        runsInBackground: () => true, renderContent: () => null,
    }));
    const bar = view.container.querySelector('.tabstrip-noscrollbar')!;
    let tabsWidth = 190;
    Object.defineProperties(bar, {
        clientWidth: { get: () => screen.queryByTitle(en.docking.allTabs) ? 170 : 200 },
        scrollWidth: { get: () => tabsWidth },
    });

    act(() => remeasure());
    expect(screen.queryByTitle(en.docking.allTabs)).toBeNull();
    act(() => setWindowProgress(gd.id, 22));
    tabsWidth = 220;
    act(() => remeasure());
    const button = screen.getByTitle(en.docking.allTabs);
    Object.defineProperty(button, 'offsetWidth', { value: 30 });
    fireEvent.click(button);
    expect(screen.getAllByText('· 22%')).toHaveLength(2);
    for (const badge of screen.getAllByText('· 22%')) expect(badge).toHaveStyle({ flexShrink: '0' });

    act(() => setWindowProgress(gd.id, null));
    tabsWidth = 190;
    act(() => remeasure());
    expect(screen.queryByTitle(en.docking.allTabs)).toBeNull();

    tabsWidth = 220;
    act(() => remeasure());
    expect(screen.getByTitle(en.docking.allTabs)).toBeVisible();
    expect(screen.getAllByText(gd.title)).toHaveLength(1);
});
