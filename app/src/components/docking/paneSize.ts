import { LAYER_TABLE, LAYER_TABLE_MIN_WIDTH } from '../windows/design/designEditor/layerTableLayout.js';
import type { DockDirection, DockNode, DockSplit } from './treeUtils.js';

export const DIVIDER_SIZE = 5;
const DOCKED_MIN_WIDTH = 320;

/** Minimum content size including the tab strip. Wider tools scroll inside the pane. */
export function toolMinimum(toolId: string) {
  switch (toolId) {
    case 'design-editor':
      // The layer table scrolls independently. Keep the whole row visible on tear-off.
      return { width: DOCKED_MIN_WIDTH, height: 320, floatWidth: LAYER_TABLE_MIN_WIDTH + 2 * LAYER_TABLE.scrollInset + 12 };
    case 'optical-eval': return { width: DOCKED_MIN_WIDTH, height: 340, floatWidth: 420 };
    // Keep room for the preview alongside each fixed-width sidebar.
    case 'spectrum-exchange':
    case 'measured-ellipsometry':
    case 'zemax-coatings':
    case 'codev-coatings':
    case 'variator': return { width: 380 + 280, height: 320 };
    case 'needle-manual':
    case 'needle':
    case 'gradual':
    case 'structural': return { width: 200 + 280, height: 320 };
    default: return { width: DOCKED_MIN_WIDTH, height: 240 };
  }
}

/** Tabs share a rectangle. Side-by-side panes share only their height, stacked ones only their width. */
function paneMinimum(node: DockNode, direction: DockDirection): number {
  if (node.type === 'tabs') {
    if (direction === 'h') return DOCKED_MIN_WIDTH;
    return Math.max(toolMinimum('').height, ...node.tabs.map(tab => toolMinimum(tab.toolId).height));
  }
  const sizes = node.children.map(child => paneMinimum(child, direction));
  if (node.direction !== direction) return Math.max(0, ...sizes);
  return sizes.reduce((sum, size) => sum + size, 0) + (sizes.length - 1) * DIVIDER_SIZE;
}

export function splitMinima(node: DockSplit) {
  return node.children.map(child => paneMinimum(child, node.direction));
}

/** Resize from measured pixels so a restored split starts at its visible boundary. */
export function resizeAdjacentSizes(sizes: number[], dividerIdx: number, delta: number, minima: number[]) {
  const before = sizes[dividerIdx]!;
  const after = sizes[dividerIdx + 1]!;
  const lower = minima[dividerIdx]! - before;
  const upper = after - minima[dividerIdx + 1]!;
  if (lower >= upper) return sizes;
  const shift = Math.max(lower, Math.min(upper, delta));
  const next = [...sizes];
  next[dividerIdx] = before + shift;
  next[dividerIdx + 1] = after - shift;
  return next;
}
