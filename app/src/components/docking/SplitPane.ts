import { resizeAdjacentSizes } from './treeUtils.js';
import { startDividerDrag } from '../ui/dividerDrag.js';
import type { MouseEvent, ReactNode } from 'react';
import type { DockSplit } from './treeUtils.js';

declare const React: typeof import('react');
type Props = { node: DockSplit; c: { border: string; accent: string }; onSizesChange: (sizes: number[]) => void; children: ReactNode };

const { createElement: h, Fragment, useRef, useCallback } = React;

const DIVIDER_SIZE = 5; // px

// Panes and dividers alternate in the container, so pane i is at 2i.
const paneAt = (container: HTMLElement, idx: number) => (container?.children?.[idx * 2] || null) as HTMLElement | null;

const paneSize = (sizes: number[], idx: number, count: number) =>
  `calc(${sizes[idx] ?? 50}% - ${(count - 1) * DIVIDER_SIZE / count}px)`;

export function SplitPane({ node, c, onSizesChange, children }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isH = node.direction === 'h';
  const childArray = Array.isArray(children) ? children : [children];

  const startResize = useCallback((dividerIdx: number, e: MouseEvent<HTMLElement>) => {
    e.stopPropagation();

    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const totalPx = isH ? rect.width : rect.height;
    const startCoord = isH ? e.clientX : e.clientY;
    const startSizes = [...node.sizes];

    // The two adjacent panes are sized directly, which the browser lays out on
    // the very next frame and is what drives each plot's ResizeObserver; see
    // dividerDrag.js for why the drag stays out of React.
    const sizeProp = isH ? 'width' : 'height';
    const count = node.children.length;
    let latestSizes = startSizes;

    startDividerDrag(e, {
      axis: isH ? 'h' : 'v',
      track: (move) => {
        const coord = isH ? move.clientX : move.clientY;
        const deltaPct = ((coord - startCoord) / totalPx) * 100;
        const next = resizeAdjacentSizes(startSizes, dividerIdx, deltaPct);
        // Past a pane's minimum the clamp returns the same sizes however much
        // further the cursor travels, so there is nothing to move or re-render.
        if (next.every((size, idx) => size === latestSizes[idx])) return null;
        latestSizes = next;
        for (const idx of [dividerIdx, dividerIdx + 1]) {
          const pane = paneAt(container, idx);
          if (pane) pane.style[sizeProp] = paneSize(next, idx, count);
        }
        return next;
      },
      commit: onSizesChange,
    });
  }, [node, isH, onSizesChange]);

  return h('div', {
    ref: containerRef,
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
      // Same helper the drag writes with, so a render mid-drag reproduces the
      // pane exactly rather than snapping it.
      const sizeVal = paneSize(node.sizes, idx, node.children.length);
      // A pane and the divider after it are one fragment keyed by the child. As
      // an unkeyed array they were told apart by position, so removing a pane
      // beside this one moved it to another position and mounted it again.
      return h(Fragment, { key: child.id },
        h('div', {
          style: {
            [isH ? 'width' : 'height']: sizeVal,
            [isH ? 'minWidth' : 'minHeight']: '80px',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            flexShrink: 0,
            flexGrow: 0
          }
        }, childArray[idx]),

        idx < node.children.length - 1 && h('div', {
          onMouseDown: (e) => startResize(idx, e),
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
