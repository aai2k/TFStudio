/**
 * The torn-off tools on screen. Each is a real OS window, but it renders inside
 * the main React tree, so the design and the run state behind it are the ones
 * the docked windows are using.
 */

import { DockMenu, type DockPlacement, type PlacementLabels } from './DockMenu.js';
import type { DockNode } from './treeUtils.js';
import { FloatFrame } from './FloatFrame.js';
import { PopoutWindow } from './PopoutWindow.js';
import { FloatToolHost } from './ToolContent.js';
import { helpAnchorFor } from './windowRegistry.js';
import { useWindowProgressTitle } from '../windows/windowProgress.js';

import type { MutableRefObject } from 'react';
import type { Palette } from '../../constants/colorPalettes.ts';
import { floatMinimum, type DockFloat } from './layoutStorage.js';
declare const React: typeof import('react');
type Point = { x: number; y: number };
type FrameProps = Parameters<typeof FloatFrame>[0];
const { createElement: h } = React;

type Props = { c: Palette; theme: string; t: FrameProps['t'] & Parameters<typeof FloatToolHost>[0]['t'] & { windowTitles?: Record<string, string>; docking: { placement: PlacementLabels } };
  locale: string; ribbonStyle: string; onCreateDesign?: (design: object) => void; missingMaterialIds: string[];
  floatWinsRef: MutableRefObject<Map<string, Window>>; onDock: (id: string, target: DockPlacement | null) => void;
  onPreview: (target: DockPlacement | null) => void;
  onClose: (id: string) => void; onDragOver: (point: Point) => void; onDrop: (id: string, point: Point | null) => void };

type Layout = { tree: DockNode | null; lastGroupRef: MutableRefObject<string | null> };

export function FloatWindows({ floats, ...props }: Props & Layout & { floats: DockFloat[] }) {
  return floats.map(float => h(FloatingTool, { key: float.id, float, ...props }));
}

function FloatingTool({ float, c, theme, t, locale, ribbonStyle, onCreateDesign, missingMaterialIds,
  floatWinsRef, onDock, onClose, onDragOver, onDrop, tree, lastGroupRef, onPreview,
}: Props & Layout & { float: DockFloat }) {
  const { id, toolId, bounds } = float;
  const title = t.windowTitles?.[toolId] || float.title;
  const progress = useWindowProgressTitle(id, title, t.windowChrome);
  const popupId = float.popupId ?? id;
  return h(PopoutWindow, {
    key: popupId,
    id: popupId,
    title: progress.nativeTitle,
    bounds,
    minSize: floatMinimum(toolId, window.screen),
    background: c.panel,
    onBlocked: () => onDock(id, null),
    onClose: () => onClose(id),
    onWindowReady: (win: Window) => {
      const windows = floatWinsRef.current;
      windows.set(id, win);
      return () => {
        if (windows.get(id) === win) windows.delete(id);
      };
    },
    children: (win: Window | null) => h(FloatFrame, {
      c, t, locale, ribbonStyle, win, toolId, title, progress,
      helpAnchor: helpAnchorFor(toolId),
      onDock: () => onDock(id, null),
      dockMenu: tree ? h(DockMenu, {
        tree, lastGroupRef, labels: t.docking.placement, titles: t.windowTitles, onPreview,
        onPick: target => onDock(id, target),
      }) : null,
      onClose: () => onClose(id),
      onDragOver,
      onDrop: (screenPoint: Point | null) => onDrop(id, screenPoint),
    },
      h(FloatToolHost, {
        toolId, copyId: id, c, theme, t, onCreateDesign, missingMaterialIds,
      })
    ),
  });
}
