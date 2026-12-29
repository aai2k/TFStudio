import { cleanup, fireEvent, render } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import { startDividerDrag } from '../ui/dividerDrag.js';
import { splitMinima, toolMinimum } from './paneSize.js';
import { SplitPane } from './SplitPane.js';
import { makeGroup, makeSplit } from './treeUtils.js';

afterEach(() => {
    fireEvent.mouseUp(document);
    vi.useRealTimers();
    cleanup();
});

const standard = toolMinimum('');
const editor = toolMinimum('design-editor');
const tools = (...ids: string[]) => makeGroup(ids.map(toolId => ({ id: toolId, toolId, title: toolId })));

function divider(node: Parameters<typeof SplitPane>[0]['node'], lengths: number[], index = 0, workspace = true) {
    const total = lengths.reduce((sum, length) => sum + length, 0);
    const commit = vi.fn();
    const { container } = render(h(SplitPane, {
        minimumSizes: workspace && 'type' in node ? splitMinima(node) : undefined,
        node, c: getPalette(), onSizesChange: commit, children: node.children.map(child => child.id),
    }));
    const split = container.firstElementChild!;
    const pos = node.direction === 'h' ? 'clientX' : 'clientY';
    const panes = lengths.map((length, i) => {
        const pane = split.children[i * 2] as HTMLElement;
        vi.spyOn(pane, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, length, length));
        return pane;
    });
    const pixels = (share: number) => Math.round(share * total / 100);
    return {
        panes, commit,
        down: () => fireEvent.mouseDown(split.children[index * 2 + 1]!, { [pos]: 100 }),
        move: (distance: number) => fireEvent.mouseMove(document, { [pos]: 100 + distance }),
        saved: () => (commit.mock.lastCall![0] as number[]).map(pixels),
        visible: () => panes.map(pane => pixels(Number(pane.style.flexGrow))),
    };
}

it.each(['h', 'v'] as const)('drags a %s split from its visible minimum and keeps the third pane in place', direction => {
    const first = direction === 'h' ? standard.width : standard.height;
    const lengths = [first, 500, 480];
    const node = makeSplit(direction, lengths.map(() => tools('history')));
    node.sizes = [5, 45, 50]; // Restored at a narrower window size.
    const drag = divider(node, lengths);
    drag.down();
    drag.move(25);
    fireEvent.mouseUp(document);
    expect(drag.saved()).toEqual([first + 25, 475, 480]);

    drag.down();
    drag.move(40);
    drag.move(-280);
    fireEvent.mouseUp(document);
    expect(drag.saved()).toEqual(lengths);
});

it.each(['release', 'blur'])('moves the divider immediately and commits only on %s', end => {
    vi.useFakeTimers();
    const drag = divider(makeSplit('h', [tools('history'), tools('history')]), [500, 500]);
    drag.down();
    expect(document.documentElement.classList.contains('tf-split-resizing-h')).toBe(true);
    drag.move(20);
    expect(drag.visible()).toEqual([520, 480]);
    vi.advanceTimersByTime(40);
    drag.move(80);
    expect(drag.commit).not.toHaveBeenCalled();
    if (end === 'blur') fireEvent.blur(window);
    else fireEvent.mouseUp(document);
    expect(drag.saved()).toEqual([580, 420]);
    expect(document.documentElement.classList.contains('tf-split-resizing-h')).toBe(false);
    drag.move(10);
    fireEvent.mouseUp(document);
    expect(drag.commit).toHaveBeenCalledTimes(1);
});

it('lets either docked tool shrink to 320 px even with a wide inactive tab', () => {
    const node = makeSplit('h', [tools('design-editor', 'variator'), tools('optical-eval')]);
    const drag = divider(node, [600, 600]);
    drag.down();
    drag.move(-500);
    expect(drag.visible()).toEqual([320, 880]);
    drag.move(500);
    fireEvent.mouseUp(document);
    expect(drag.saved()).toEqual([880, 320]);
});

it('reserves the wider of the stacked rows and includes their internal dividers', () => {
    const row = makeSplit('h', [tools('design-editor'), tools('history')]);
    const stack = makeSplit('v', [tools('history'), row]);
    const drag = divider(makeSplit('h', [tools('history'), stack, tools('history')]), [400, 900, 600], 1);
    drag.down();
    drag.move(-500);
    const width = editor.width + 5 + standard.width;
    expect(drag.visible()).toEqual([400, width, 1500 - width]);
    drag.move(900);
    fireEvent.mouseUp(document);
    expect(drag.saved()).toEqual([400, 1500 - standard.width, standard.width]);
});

it('reserves height for the tallest tab even when it is hidden', () => {
    const group = tools('history', 'optical-eval');
    const drag = divider(makeSplit('v', [group, tools('history')]), [450, 450]);
    drag.down();
    drag.move(-400);
    fireEvent.mouseUp(document);
    const height = toolMinimum('optical-eval').height;
    expect(drag.saved()).toEqual([height, 900 - height]);
});

it('keeps undersized panes in proportion to their minima without overwriting the saved split', () => {
    const halves = [editor.width / 2, standard.width / 2];
    const drag = divider(makeSplit('h', [tools('design-editor'), tools('history')]), halves);
    expect(drag.panes[0]!.style.minWidth).toContain(`${editor.width}px`);
    expect(drag.panes[1]!.style.minWidth).toContain(`${standard.width}px`);
    drag.down();
    drag.move(80);
    fireEvent.mouseUp(document);
    expect(drag.commit).not.toHaveBeenCalled();
});

it('still persists ordinary panel drags once per frame and flushes the last move on blur', () => {
    vi.useFakeTimers();
    const commit = vi.fn();
    startDividerDrag({ preventDefault: vi.fn(), currentTarget: document.body }, {
        axis: 'v', track: event => event.clientY, commit,
    });
    fireEvent.mouseMove(document, { clientY: 10 });
    fireEvent.mouseMove(document, { clientY: 20 });
    vi.advanceTimersByTime(40);
    expect(commit.mock.calls).toEqual([[20]]);
    fireEvent.mouseMove(document, { clientY: 30 });
    fireEvent.blur(window);
    vi.advanceTimersByTime(40);
    expect(commit.mock.calls).toEqual([[20], [30]]);
});

it.each(['id only', 'empty tabs'])('keeps the compact split inside a tool with %s children', kind => {
    vi.useFakeTimers();
    const drag = divider(kind === 'id only'
        ? { direction: 'v', sizes: [50, 50], children: [{ id: 'grid' }, { id: 'chart' }] }
        : makeSplit('v', [makeGroup(), makeGroup()]), [150, 150], 0, false);
    expect(drag.panes[0]!.style.minHeight).toContain('80px');
    drag.down();
    drag.move(-120);
    vi.advanceTimersByTime(40);
    expect(drag.saved()).toEqual([80, 220]);
    drag.move(120);
    fireEvent.mouseUp(document);
    expect(drag.saved()).toEqual([220, 80]);
});
