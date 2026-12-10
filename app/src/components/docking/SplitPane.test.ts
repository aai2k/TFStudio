import { cleanup, fireEvent, render } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import { SplitPane } from './SplitPane.js';
import { makeGroup, makeSplit } from './treeUtils.js';

afterEach(cleanup);

it.each(['h', 'v'] as const)('drags a %s split from its visible minimum and keeps the third pane in place', direction => {
    const lengths = [80, 400, 480];
    const total = 960;
    const node = makeSplit(direction, lengths.map(() => makeGroup()));
    node.sizes = [5, 45, 50]; // Restored at a narrower window size.
    const commit = vi.fn();
    const { container } = render(h(SplitPane, {
        node, c: getPalette(), onSizesChange: commit, children: ['A', 'B', 'C'],
    }));
    const split = container.firstElementChild!;
    const pos = direction === 'h' ? 'clientX' : 'clientY';
    const rect = (length: number) => new DOMRect(0, 0, length, length);
    vi.spyOn(split, 'getBoundingClientRect').mockReturnValue(rect(total + 10));
    lengths.forEach((length, i) => {
        vi.spyOn(split.children[i * 2]!, 'getBoundingClientRect').mockReturnValue(rect(length));
    });
    const divider = split.children[1]!;
    fireEvent.mouseDown(divider, { [pos]: 80 });
    fireEvent.mouseMove(document, { [pos]: 105 });
    fireEvent.mouseUp(document);
    const pixels = (call: number) => (commit.mock.calls[call]![0] as number[]).map(share => Math.round(share * total / 100));
    expect(pixels(0)).toEqual([105, 375, 480]);

    fireEvent.mouseDown(divider, { [pos]: 80 });
    fireEvent.mouseMove(document, { [pos]: 120 });
    fireEvent.mouseMove(document, { [pos]: -200 });
    fireEvent.mouseUp(document);
    expect(pixels(1)).toEqual(lengths);
});
