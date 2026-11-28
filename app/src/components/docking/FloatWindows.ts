/**
 * The torn-off tools on screen. Each is a real OS window, but it renders inside
 * the main React tree, so the design and the run state behind it are the ones
 * the docked windows are using.
 */

import { FloatFrame } from './FloatFrame.js';
import { PopoutWindow } from './PopoutWindow.js';
import { FloatToolHost } from './ToolContent.js';
import { helpAnchorFor } from './windowRegistry.js';

import type { MutableRefObject } from 'react';
import type { Palette } from '../../constants/colorPalettes.ts';
import type { DockFloat } from './layoutStorage.js';
declare const React: typeof import('react');
type Point = { x: number; y: number };
type FrameProps = Parameters<typeof FloatFrame>[0];
const { createElement: h } = React;

export function FloatWindows({
  floats, c, theme, t, locale, ribbonStyle, onCreateDesign, missingMaterialIds,
  floatWinsRef, onDock, onClose, onDragOver, onDrop,
}: { floats: DockFloat[]; c: Palette; theme: string; t: FrameProps['t'] & Parameters<typeof FloatToolHost>[0]['t'] & { windowTitles?: Record<string, string> };
  locale: string; ribbonStyle: string; onCreateDesign?: (design: object) => void; missingMaterialIds: string[];
  floatWinsRef: MutableRefObject<Map<string, Window>>; onDock: (id: string, target: null) => void;
  onClose: (id: string) => void; onDragOver: (point: Point) => void; onDrop: (id: string, point: Point) => void }) {
  return floats.map(f => {
    const title = (t && t.windowTitles && t.windowTitles[f.toolId]) || f.title;
    return h(PopoutWindow, {
      key: f.id,
      id: f.id,
      title,
      bounds: f.bounds,
      background: c.panel,
      onClose: () => onClose(f.id),
      onWindowReady: (win: Window) => floatWinsRef.current.set(f.id, win),
      children: (win: Window | null) => h(FloatFrame, {
        c, t, locale, ribbonStyle, win,
        toolId: f.toolId,
        title,
        helpAnchor: helpAnchorFor(f.toolId),
        onDock: () => onDock(f.id, null),
        onClose: () => onClose(f.id),
        onDragOver,
        onDrop: (screenPoint: Point) => onDrop(f.id, screenPoint),
      },
        h(FloatToolHost, {
          toolId: f.toolId, copyId: f.id, c, theme, t, onCreateDesign, missingMaterialIds,
        })
      ),
    });
  });
}
