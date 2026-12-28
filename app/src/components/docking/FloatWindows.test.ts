import { cleanup, fireEvent, render } from '@testing-library/react';
import { createElement as h, StrictMode, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { FloatWindows } from './FloatWindows.js';
import { makeGroup, tabsIn, type DockNode } from './treeUtils.js';
import { useFloatWindows } from './useFloatWindows.js';

vi.mock('./ToolContent.js', () => ({ FloatToolHost: () => null }));
vi.mock('./windowRegistry.js', () => ({ helpAnchorFor: () => null }));

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const appearance = {
    c: getPalette('Light'), theme: 'Light', t: en, locale: 'en', ribbonStyle: 'classic', missingMaterialIds: [],
};
const tab = { id: 'tool-1', title: 'Optical Evaluation', toolId: 'optical-eval' };

function openTool() {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const stop = vi.fn();
    const win = Object.assign(frame.contentWindow!, {
        close: () => frame.remove(),
        electronAPI: { onWindowState: () => stop },
    });
    vi.spyOn(window, 'open').mockReturnValue(win);
    const float = {
        ...tab,
        bounds: { left: 10, top: 20, width: 720, height: 520 },
    };
    const windows = new Map<string, Window>();
    const draw = (floats: typeof float[]) => h(FloatWindows, {
        ...appearance, floats, floatWinsRef: { current: windows },
        onDock: vi.fn(), onClose: vi.fn(), onDragOver: vi.fn(), onDrop: vi.fn(),
    });
    const view = render(draw([float]));
    return { unmount: view.unmount, windows, win, stop, replaceLayout: () => view.rerender(draw([])) };
}

it('drops the native window reference when a layout replaces the floating tools', () => {
    const { windows, win, replaceLayout } = openTool();
    expect(windows.get('tool-1')).toBe(win);
    replaceLayout();
    expect(windows.has('tool-1')).toBe(false);
});

it('unsubscribes from native window state when the tool goes away', () => {
    const { unmount, stop } = openTool();
    unmount();
    expect(stop).toHaveBeenCalledOnce();
});

it('returns the original tab to the layout if the host denies its window', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const onClose = vi.fn();
    function Layout() {
        const [tree, setTree] = useState<DockNode | null>(() => makeGroup([tab]));
        const { tearOff, floats, floatWinsRef, dockFloat } = useFloatWindows({
            setTree, placeTab: vi.fn(), lastGroupRef: { current: null }, setDragActive: vi.fn(), setForcedZone: vi.fn(),
        });
        return h('div', null,
            h('button', { onClick: () => tearOff(tab, { x: 30, y: 40 }) }, 'Detach'),
            h('output', null, tabsIn(tree).map(t => t.id).join(',')),
            h(FloatWindows, { ...appearance, floats, floatWinsRef, onDock: dockFloat, onClose, onDragOver: vi.fn(), onDrop: vi.fn() }));
    }
    const view = render(h(StrictMode, null, h(Layout)));
    fireEvent.click(view.getByText('Detach'));
    expect(window.open).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(view.getByRole('status').textContent).toBe(tab.id);
});
