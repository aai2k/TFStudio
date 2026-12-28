import { DIVIDER_SIZE, resizeAdjacentSizes } from './paneSize.js';
import { startDividerDrag } from '../ui/dividerDrag.js';
import type { MouseEvent, ReactNode } from 'react';
import type { DockSplit } from './treeUtils.js';

declare const React: typeof import('react');
type PanelSplit = Pick<DockSplit, 'direction' | 'sizes'> & { children: { id: string }[] };
type Props = { node: DockSplit | PanelSplit; minimumSizes?: number[]; c: { border: string; accent: string }; onSizesChange: (sizes: number[]) => void; children: ReactNode };

const { createElement: h, Fragment } = React;

type Drag = Pick<Props, 'onSizesChange'> & { isH: boolean; minima: number[]; docked: boolean };

function startResize(e: MouseEvent<HTMLElement>, dividerIdx: number, { isH, minima, docked, onSizesChange }: Drag) {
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

  // Update flex weights directly so plots receive their ResizeObserver events
  // during the drag. Unaffected panes retain their measured share.
  let latest = lengths[dividerIdx];

  startDividerDrag(e, {
    axis: isH ? 'h' : 'v',
    commitOnRelease: docked,
    track: (move) => {
      const coord = isH ? move.clientX : move.clientY;
      const next = resizeAdjacentSizes(lengths, dividerIdx, coord - startCoord, minima);
      // Past a pane's minimum the clamp returns the same sizes however much
      // further the cursor travels, so there is nothing to move or re-render.
      if (next[dividerIdx] === latest) return null;
      latest = next[dividerIdx];
      const sizes = next.map(length => length / totalPx * 100);
      panes.forEach((pane, i) => { pane.style.flexGrow = String(sizes[i]); });
      return sizes;
    },
    commit: onSizesChange,
  });
}

export function SplitPane({ node, c, onSizesChange, children, minimumSizes }: Props) {
  const isH = node.direction === 'h';
  const childArray = Array.isArray(children) ? children : [children];
  const count = node.children.length;
  // A chart and table inside one tool use compact dividers. Only the
  // workspace supplies minimum sizes for a tree of docked windows.
  const minima = minimumSizes ?? node.children.map(() => 80);
  const drag = { isH, minima, docked: !!minimumSizes, onSizesChange };
  const required = minima.reduce((sum, size) => sum + size, 0);
  const dividers = (count - 1) * DIVIDER_SIZE;
  // When the workspace cannot fit all the tools, give each the same
  // fraction of its minimum, leaving every divider reachable.
  const minimum = (size: number) => `min(${size}px, calc((100% - ${dividers}px) * ${size} / ${required}))`;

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
            [isH ? 'minWidth' : 'minHeight']: minimum(minima[idx]!),
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            flexBasis: 0,
            flexGrow: node.sizes[idx] ?? 1
          }
        }, childArray[idx]),

        idx < node.children.length - 1 && h('div', {
          onMouseDown: (e) => startResize(e, idx, drag),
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
