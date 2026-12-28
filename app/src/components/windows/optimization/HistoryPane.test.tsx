import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../constants/colorPalettes.js';
import en from '../../../constants/locales/en.js';
import { releaseWindowCopy, WindowCopyProvider } from '../windowSession.js';
import { HistoryPanel } from './refinement/HistoryPanel.js';
import { TopDesignsPanel } from './synthesisShared/TopDesignsPanel.js';

afterEach(() => {
    cleanup();
    releaseWindowCopy('a');
    releaseWindowCopy('b');
});

const generation = { id: 1, genNum: 2, mf: 0.01, layerCount: 50 };
const entry = {
    id: '1', label: 'DLS', method: 'dls', runNum: 1, runMethod: 'dls', iter: 3, mf: 0.01, omf: null,
    stacks: {}, layerCount: 50, layerSide: 'frontLayers' as const, mfHistory: [],
};

it.each(['synthesis', 'refinement'])('resizes %s history per window and keeps Restore working', kind => {
    const restore = vi.fn();
    const props = { c: getPalette(), onRestore: restore };
    const synthesis = kind === 'synthesis';
    const renderPanel = (id: string) => render(
        <WindowCopyProvider copyId={id}>
            {synthesis
                ? <TopDesignsPanel {...props} topDesigns={[generation]} bestMF={generation.mf} genPrefix="Gen "
                    labels={{ ...en.needle, layers: en.synthesisShell.layers }} />
                : <HistoryPanel {...props} entries={[entry]} selectedId={null} onSelect={vi.fn()} t={en} />}
        </WindowCopyProvider>,
    );
    const first = renderPanel('a');
    const divider = screen.getByRole('separator', { name: synthesis ? en.needle.topDesigns : en.refinement.history.title });
    const panel = divider.parentElement!;
    Object.defineProperty(first.container, 'clientHeight', { value: 600 });
    vi.spyOn(panel, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 400, parseFloat(panel.style.height) || 100));
    const drag = (distance: number) => {
        fireEvent.mouseDown(divider, { clientY: 300 });
        fireEvent.mouseMove(document, { clientY: 300 - distance });
        fireEvent.mouseUp(document);
    };
    drag(80);
    expect(panel.style.height).toBe('180px');
    drag(-500);
    expect(panel.style.height).toBe('48px');
    drag(500);
    expect(panel.style.height).toBe('300px');
    fireEvent.doubleClick(divider);
    expect(panel.style.height).toBe('');
    fireEvent.keyDown(divider, { key: 'ArrowUp' });
    first.unmount();
    const second = renderPanel('b');
    expect(screen.getByRole('separator').parentElement!.style.height).toBe('');
    second.unmount();
    renderPanel('a');
    expect(screen.getByRole('separator').parentElement!.style.height).toBe('124px');
    fireEvent.click(screen.getByRole('button'));
    expect(restore).toHaveBeenCalledWith(synthesis ? generation : entry);
});
