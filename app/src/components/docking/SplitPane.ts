import { resizeAdjacentSizes } from './treeUtils.js';
import { startDividerDrag } from '../ui/dividerDrag.js';
import type { MouseEvent, ReactNode } from 'react';
import type { DockSplit } from './treeUtils.js';

declare const React: typeof import('react');
type Props = { node: DockSplit; c: { border: string; accent: string }; onSizesChange: (sizes: number[]) => void; children: ReactNode };

const { createElement: h, Fragment } = React;

const DIVIDER_SIZE = 5; // px
const MIN_PANE_SIZE = 80; // px

function startResize(e: MouseEvent<HTMLElement>, dividerIdx: number, isH: boolean, onSizesChange: Props['onSizesChange']) {
  e.stopPropagation();

  const container = e.currentTarget.parentElement;
  if (!container) return;
  // A restored ratio can already be at a CSS minimum. Start at the visible
  // boundary and divide only the space actually available to the panes.
  const panes = Array.from(container.children).filter((_, i) => i % 2 === 0) as HTMLElement[];
  const dimension = isH ? 'width' : 'height';
  const lengths = panes.map(pane => pane.getBoundingClientRect()[dimension]);
  const totalPx = lengths.reduce((sum, size) => sum + size, 0);
  if (totalPx <= 0) return;
  const startCoord = isH ? e.clientX : e.clientY;
  const startSizes = lengths.map(length => length / totalPx * 100);
  const minPercent = Math.min(100 / panes.length, Math.max(5, MIN_PANE_SIZE / totalPx * 100));

  // Update flex weights directly so plots receive their ResizeObserver events
  // during the drag. Unaffected panes retain their measured share.
  let latestSizes = startSizes;

  startDividerDrag(e, {
    axis: isH ? 'h' : 'v',
    track: (move) => {
      const coord = isH ? move.clientX : move.clientY;
      const deltaPct = ((coord - startCoord) / totalPx) * 100;
      const next = resizeAdjacentSizes(startSizes, dividerIdx, deltaPct, minPercent);
      // Past a pane's minimum the clamp returns the same sizes however much
      // further the cursor travels, so there is nothing to move or re-render.
      if (next.every((size, idx) => size === latestSizes[idx])) return null;
      latestSizes = next;
      panes.forEach((pane, i) => { pane.style.flexGrow = String(next[i]); });
      return next;
    },
    commit: onSizesChange,
  });
}

export function SplitPane({ node, c, onSizesChange, children }: Props) {
  const isH = node.direction === 'h';
  const childArray = Array.isArray(children) ? children : [children];
  const count = node.children.length;
  const minPaneSize = `min(${MIN_PANE_SIZE}px, calc((100% - ${(count - 1) * DIVIDER_SIZE}px) / ${count}))`;

  return h('div', {
    style: {
      display: 'flex',
      flexDirection: isH ? 'row' : 'column',
      width: '100%',
      height: '100%',
      overflow: 'hidden',
      flex: 1
    }
  },
    node.children.map((child, idx) => {
      // A pane and the divider after it are one fragment keyed by the child. As
      // an unkeyed array they were told apart by position, so removing a pane
      // beside this one moved it to another position and mounted it again.
      return h(Fragment, { key: child.id },
        h('div', {
          style: {
            [isH ? 'minWidth' : 'minHeight']: minPaneSize,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            flexBasis: 0,
            flexGrow: node.sizes[idx] ?? 1
          }
        }, childArray[idx]),

        idx < node.children.length - 1 && h('div', {
          onMouseDown: (e) => startResize(e, idx, isH, onSizesChange),
          style: {
            [isH ? 'width' : 'height']: DIVIDER_SIZE,
            [isH ? 'minWidth' : 'minHeight']: DIVIDER_SIZE,
            flexShrink: 0,
            cursor: isH ? 'col-resize' : 'row-resize',
            backgroundColor: c.border,
            zIndex: 2,
            transition: 'background-color 0.12s',
            position: 'relative'
          },
          onMouseEnter: (e) => { e.currentTarget.style.backgroundColor = c.accent; },
          onMouseLeave: (e) => { e.currentTarget.style.backgroundColor = c.border; }
        })
      );
    })
  );
}
