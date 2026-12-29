/**
 * Dragging a tab: the live preview that follows the cursor, and what letting go
 * does. A drop lands in one of three places, a reorder inside the group it came
 * from, a zone on the compass, or nothing at all, which tears the tool off into
 * a window of its own.
 */

import { groupForTab, moveToGroup, moveToSplit, reorderTab } from './treeUtils.js';
import { toScreenPoint } from './PopoutWindow.js';
import { hasNativeWindows } from './layoutStorage.js';
import { startDragPreview } from './dragPreview.js';
import { zoneToAction } from './dropZones.js';

import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { Palette } from '../../constants/colorPalettes.ts';
import type { DockNode, DockTab } from './treeUtils.js';
declare const React: typeof import('react');
type Tree = DockNode | null;
type Insert = { groupId: string; insertIdx: number };
type Target = { groupId: string; zone: string };
const { useRef, useCallback, useEffect, useState } = React;

// A lost release, Escape or blur also cancels a held tab before it crosses the drag threshold.
export function trackTabDrag(onMove: (e: MouseEvent) => void, cancel: () => void, signal: AbortSignal) {
  document.addEventListener('mousemove', e => {
    if (e.buttons & 1) onMove(e);
    else cancel();
  }, { signal });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    cancel();
  }, { signal, capture: true });
  window.addEventListener('blur', cancel, { signal });
}

// A native window drag can return the pointer to a compass just before it
// disappears. Only a tab drag owns this target. Detached windows use forcedZone.
export function useTabDropTarget(groupId: string, source: string | null | undefined, target?: MutableRefObject<Target | null>) {
  const [hovZone, setHovZone] = useState<string | null>(null);
  useEffect(() => {
    if (source == null) setHovZone(null);
  }, [source]);

  function handleZoneEnter(zone: string) {
    if (source == null) return;
    setHovZone(zone);
    if (target) target.current = { groupId, zone };
  }

  function handleZoneLeave(zone: string) {
    setHovZone(current => current === zone ? null : current);
    if (target?.current?.groupId === groupId && target.current.zone === zone) target.current = null;
  }

  return { hovZone, handleZoneEnter, handleZoneLeave };
}

// Same-group reorder: move tab to insertIdx position.
function reorderWithinGroup(prev: Tree, tabId: string, fromGroupId: string, insert: Insert) {
  const group = groupForTab(prev, tabId);
  if (!group) return prev;
  const fromIdx = group.tabs.findIndex(t => t.id === tabId);
  if (fromIdx === -1) return prev;
  // insertIdx is "insert before this position"; adjust for removal
  let toIdx = insert.insertIdx > fromIdx ? insert.insertIdx - 1 : insert.insertIdx;
  if (toIdx === fromIdx) return prev;
  return reorderTab(prev, fromGroupId, fromIdx, toIdx);
}

// A drop on the compass: the centre joins the group, an edge splits it. A lone
// tab dropped on the edge of its own group would split the group away from
// itself, so it stays where it is.
function dropOnTarget(prev: Tree, tabId: string, fromGroupId: string, target: Target) {
  const { groupId, zone } = target;
  if (zone === 'center') {
    if (groupId === fromGroupId) return prev;
    return moveToGroup(prev, tabId, groupId);
  }
  const action = zoneToAction(zone);
  if (!action) return prev;
  const group = groupForTab(prev, tabId);
  if (group && group.id === groupId && group.tabs.length === 1) return prev;
  return moveToSplit(prev, tabId, groupId, action.direction, action.side);
}

export function useTabDrag({ c, t, setTree, tearOff, setDragActive, setDragSrcGroupId }: { c: Palette; t: { windowTitles?: Record<string, string> }; setTree: Dispatch<SetStateAction<Tree>>; tearOff: (tab: DockTab, point: { x: number; y: number }, rect?: DOMRect) => void; setDragActive: Dispatch<SetStateAction<boolean>>; setDragSrcGroupId: Dispatch<SetStateAction<string | null>> }) {
  const dropTargetRef  = useRef<Target | null>(null);  // { groupId, zone }
  const dragInsertRef = useRef<Insert | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);

  const handleTabDragStart = useCallback((e: MouseEvent, tab: DockTab, fromGroupId: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    cancelRef.current?.();

    const source = document.querySelector<HTMLElement>(`[data-dockgroup-root="${fromGroupId}"]`);
    const sourceRect = source?.getBoundingClientRect();

    setDragSrcGroupId(fromGroupId);
    const ghost = startDragPreview({
      c,
      title: (t && t.windowTitles && t.windowTitles[tab.toolId]) || tab.title,
      sourceRect,
      isActive: source?.dataset.activeTabId === tab.id,
      clientX: e.clientX,
      clientY: e.clientY,
    });

    document.documentElement.classList.add('tf-tab-dragging');
    setDragActive(true);

    const listeners = new AbortController();
    function finish() {
      listeners.abort();
      document.documentElement.classList.remove('tf-tab-dragging');
      ghost.end();
      cancelRef.current = null;
      dropTargetRef.current = null;
      dragInsertRef.current = null;
      setDragSrcGroupId(null);
      setDragActive(false);
    }

    function onUp(ue: MouseEvent) {
      const target = dropTargetRef.current;
      const insert = dragInsertRef.current;
      finish();

      // Let go anywhere that is not a drop target and the tool leaves the layout
      // for a window of its own: over the explorer, over the ribbon, or off the
      // frame entirely. Chromium keeps delivering the drag's mouse events to
      // this document after the pointer crosses the frame, so a drop on the
      // desktop arrives here too, with client coordinates outside the viewport.
      const missed = !target && !insert;

      if (missed) {
        // Tearing off needs a real OS window, and the browser build has none to
        // give: window.open there makes a popup the blocker may eat, and the
        // tab has already left the tree, so the tool would vanish with it. In
        // the browser a drop on nothing leaves the tab where it was.
        if (hasNativeWindows()) {
          tearOff(tab, toScreenPoint(window, ue.clientX, ue.clientY), sourceRect);
        }
      } else if (insert && insert.groupId === fromGroupId) {
        setTree(prev => reorderWithinGroup(prev, tab.id, fromGroupId, insert));
      } else if (target) {
        setTree(prev => dropOnTarget(prev, tab.id, fromGroupId, target) as Tree);
      }
    }

    // Losing the release must also remove the layer covering the plots.
    cancelRef.current = finish;
    const { signal } = listeners;
    document.addEventListener('mouseup', onUp, { signal });
    trackTabDrag(ghost.move, finish, signal);
  }, [c, t, tearOff, setTree, setDragActive, setDragSrcGroupId]);

  useEffect(() => () => cancelRef.current?.(), []);

  return { dropTargetRef, dragInsertRef, handleTabDragStart };
}
