import { ribbonDefaults } from '../../utils/theme/appearance.js';
import { setSizes, tabsIn, adoptTabIds } from './treeUtils.js';
import { splitMinima } from './paneSize.js';
import { SplitPane } from './SplitPane.js';
import { TabGroup } from './TabGroup.js';
import { useDesign } from '../../state/DesignContext.js';
import { useUnresolvedMaterials } from '../../utils/materials/useUnresolvedMaterials.js';
import { ReplaceMaterialsDialog } from '../dialogs/ReplaceMaterialsDialog.js';
import { MissingMaterialsBanner } from '../materials/MissingMaterialsNotice.js';
import { helpAnchorFor, runsInBackground } from './windowRegistry.js';
import { releaseWindowCopy } from '../windows/windowSession.js';
import { ToolContent } from './ToolContent.js';
import { EmptyDropTarget, EmptyWorkspace } from './EmptyStates.js';
import type { DockPlacement } from './DockMenu.js';
import { FloatWindows } from './FloatWindows.js';
import { LAYOUT_PRESETS, makePresetTree } from './layoutPresets.js';
import { saveLayout, loadSavedLayout } from './layoutStorage.js';
import { answerToolRequest, useDockTree } from './useDockTree.js';
import { useFloatWindows } from './useFloatWindows.js';
import { useTabDrag } from './useTabDrag.js';
import { useRefinementWorkspaceShortcut, WindowShortcutHost } from './windowShortcuts.js';

// Re-export for any external consumer that historically imported these from here.
export { TOOL_CONFIGS, TOOL_LABELS, helpAnchorFor } from './windowRegistry.js';
export { ToolContent, FloatToolHost } from './ToolContent.js';
export { EmptyDropTarget } from './EmptyStates.js';
export { LAYOUT_PRESETS } from './layoutPresets.js';
export { hasNativeWindows, saveLayout, clampToScreen, loadSavedLayout } from './layoutStorage.js';
export { previewSize, startDragPreview } from './dragPreview.js';

import type { ReactElement, Dispatch, SetStateAction } from 'react';
import type { Palette } from '../../constants/colorPalettes.ts';
import type { DockNode, DockTab } from './treeUtils.js';
declare const React: typeof import('react');
type TabProps = Parameters<typeof TabGroup>[0];
type ToolProps = Parameters<typeof ToolContent>[0];
type FloatProps = Parameters<typeof FloatWindows>[0];
type Context = Pick<TabProps, 'c' | 'dragActive' | 'dragSrcGroupId' | 'dragInsertRef' | 'dropTargetRef' | 'forcedZone' | 'locale' | 'ribbonStyle'> & {
  theme: string; t: TabProps['t'] & ToolProps['t']; setTree: Dispatch<SetStateAction<DockNode | null>>;
  setInputDialog?: ToolProps['setInputDialog']; onCreateDesign?: ToolProps['onCreateDesign'];
  handleTabClick: TabProps['onTabClick']; handleTabClose: TabProps['onTabClose']; handleTabDragStart: TabProps['onTabDragStart'];
  handleGroupFocus: TabProps['onGroupFocus']; hasActiveDesign: boolean; missingMaterialIds: string[]; onReplaceMaterials: () => void };
type LayoutRequest = { type: 'preset'; id: string; ts: number } | { type: 'restore' | 'save'; ts: number };
const { createElement: h, useState, useEffect, useRef } = React;

// ── Recursive tree renderer ────────────────────────────────────────────────
//
// A plain function rather than a component, so the element tree it builds is
// exactly the tree the nodes describe. Wrapping each node in a component of its
// own would add a level to every pane, and what a pane must not do is remount:
// that is the chart clearing and redrawing on a design switch.

export function renderNode(node: DockNode | null, ctx: Context): ReactElement | null {
  if (!node) return null;

  if (node.type === 'split') {
    return h(SplitPane, {
      key:            node.id,
      node, c: ctx.c, minimumSizes: splitMinima(node),
      onSizesChange:  (newSizes: number[]) => ctx.setTree(prev => setSizes(prev, node.id, newSizes)),
      children: node.children.map(child => renderNode(child, ctx)),
    });
  }

  if (node.type === 'tabs') {
    return h(TabGroup, {
      key:             node.id,
      node, c: ctx.c,
      dragActive:      ctx.dragActive,
      dragSrcGroupId:  ctx.dragSrcGroupId,
      dragInsertRef:   ctx.dragInsertRef,
      dropTargetRef:   ctx.dropTargetRef,
      forcedZone:      ctx.forcedZone,
      onTabClick:      ctx.handleTabClick,
      onTabClose:      ctx.handleTabClose,
      onTabDragStart:  ctx.handleTabDragStart,
      onGroupFocus:    ctx.handleGroupFocus,
      renderContent:   (tab: DockTab) => h(ToolContent, {
        copyId: tab.id,
        toolId: tab.toolId,
        c: ctx.c, theme: ctx.theme, t: ctx.t,
        setInputDialog: ctx.setInputDialog,
        onCreateDesign: ctx.onCreateDesign,
        hasActiveDesign: ctx.hasActiveDesign,
        missingMaterialIds: ctx.missingMaterialIds,
        onReplaceMaterials: ctx.onReplaceMaterials,
      }),
      helpAnchorFor, runsInBackground,
      locale: ctx.locale, t: ctx.t, ribbonStyle: ctx.ribbonStyle
    });
  }

  return null;
}

// ── DockingLayout ─────────────────────────────────────────────────────────────

export function DockingLayout({ c, theme, toolRequests, onWindowListChange, layoutRequest, t, setInputDialog, locale, ribbonStyle = ribbonDefaults.style, onCreateProject, onCreateDesign }: { c: Palette; theme: string; toolRequests?: { toolId: string; region?: string; focusExisting?: boolean }[]; onWindowListChange?: (ids: string[]) => void; layoutRequest?: LayoutRequest | null; t: Context['t'] & FloatProps['t'] & NonNullable<Parameters<typeof EmptyWorkspace>[0]['t']>; setInputDialog?: ToolProps['setInputDialog']; locale: string; ribbonStyle?: string; onCreateProject?: () => void; onCreateDesign?: ToolProps['onCreateDesign'] }) {
  const { design, updateDesign, hasActiveDesign } = useDesign();
  const missingMaterialIds = useUnresolvedMaterials(design);
  const [dragActive, setDragActive]   = useState(false);
  const [dragSrcGroupId, setDragSrcGroupId] = useState<string | null>(null);
  const [forcedZone, setForcedZone]   = useState<{ groupId: string | null; zone: string | null } | null>(null); // zone lit by a drag from a float
  const [dockPreview, setDockPreview] = useState<DockPlacement | null>(null);
  const [replaceMaterialsOpen, setReplaceMaterialsOpen] = useState(false);
  const openCopies = useRef(new Set<string>());

  const {
    tree, setTree, treeRef, lastGroupRef, openTool, placeTab,
    handleTabClick, handleTabClose, handleGroupFocus,
  } = useDockTree();
  const {
    floats, setFloats, floatsRef, floatWinsRef, floatsWithBounds,
    tearOff, closeFloatWindow, dockFloat, handleFloatDragOver, handleFloatDrop,
  } = useFloatWindows({ setTree, placeTab, lastGroupRef, setDragActive, setForcedZone });
  const shortcutHost = useRefinementWorkspaceShortcut({
    tree, focusedGroup: lastGroupRef, floats, floatWindows: floatWinsRef.current,
    openRefinement: () => openTool('refinement', { focusExisting: true }),
  });

  const { dropTargetRef, dragInsertRef, handleTabDragStart } = useTabDrag({
    c, t, setTree, tearOff, setDragActive, setDragSrcGroupId,
  });

  useEffect(() => {
    if (!toolRequests?.length) return;
    answerToolRequest(toolRequests[toolRequests.length - 1]!, {
      tree: treeRef.current, floats: floatsRef.current, floatWins: floatWinsRef.current, openTool,
    });
  }, [toolRequests, openTool, treeRef, floatsRef, floatWinsRef]);

  // ── Layout requests (presets / restore) ───────────────────────────────────
  useEffect(() => {
    if (!layoutRequest) return;
    // A rearranged layout builds fresh tabs, and a fresh tab is a fresh copy of
    // its tool holding none of the controls the user had set. Tools the new
    // layout keeps open therefore take over the ids they already had.
    const keepOpen = (next: DockNode | null | undefined) => (prev: DockNode | null) => adoptTabIds(next, [...tabsIn(prev), ...floatsRef.current]) as DockNode | null;
    if (layoutRequest.type === 'preset') {
      const preset = LAYOUT_PRESETS[layoutRequest.id as keyof typeof LAYOUT_PRESETS];
      if (preset) { setTree(keepOpen(makePresetTree(preset.tools))); setFloats([]); }
    } else if (layoutRequest.type === 'restore') {
      const saved = loadSavedLayout(tabsIn(treeRef.current), floatsRef.current);
      if (saved) {
        setTree(saved.tree);
        setFloats(saved.floats);
      }
    } else if (layoutRequest.type === 'save') {
      saveLayout(treeRef.current, floatsWithBounds());
    }
    // `treeRef` and `floatsWithBounds` read refs, so the effect needs neither
    // the tree nor the floats as a dep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutRequest]);

  // Report the list of open tools to the parent whenever the tree changes.
  // WITHOUT this, the parent's `openWindowIds` stays [] forever, so its
  // "auto-arrange the default preset only when nothing is open" guard is always
  // satisfied → EVERY design switch re-applies the filter-design preset, which
  // rebuilds the tree with fresh node ids and REMOUNTS every window. That remount
  // is the OE-plot flicker (the chart clears then redraws; the Design Editor
  // has no canvas so it looks fine). Reporting the real list keeps the layout
  // stable across switches.
  useEffect(() => {
    // Torn-off tools are still open, so they belong on this list too. Leaving
    // them off would let the parent believe the workspace is empty and re-apply
    // a preset over a layout the user is using.
    const open = [...tabsIn(tree), ...floats];
    const ids = new Set(open.map(tab => tab.id));
    // Applying a layout can close a copy without using its close button.
    [...openCopies.current].filter(id => !ids.has(id)).forEach(releaseWindowCopy);
    openCopies.current = ids;
    onWindowListChange?.(open.map(tab => tab.toolId));
  }, [tree, floats, onWindowListChange]);

  // Everything the tree renderer reads, gathered so the recursion carries one
  // argument rather than fifteen. Rebuilt per render on purpose: renderNode runs
  // during render and rebuilds the element tree anyway, so memoizing this would
  // save one object and cost a dependency list that has to stay in step with it.
  const nodeCtx: Context = {
    c, theme, t, locale, ribbonStyle, setTree, setInputDialog, onCreateDesign,
    dragActive, dragSrcGroupId, dragInsertRef, dropTargetRef, forcedZone: dragActive ? forcedZone : dockPreview,
    handleTabClick, handleTabClose, handleTabDragStart, handleGroupFocus,
    hasActiveDesign, missingMaterialIds,
    onReplaceMaterials: () => setReplaceMaterialsOpen(true),
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  return h(WindowShortcutHost.Provider, { value: shortcutHost }, h('div', {
    'data-tour': 'docking',
    style: {
      flex: 1, display: 'flex', flexDirection: 'column',
      overflow: 'hidden', backgroundColor: c.bg,
      position: 'relative'
    }
  },
    h(MissingMaterialsBanner, {
      ids: missingMaterialIds, c, t,
      onRepair: () => setReplaceMaterialsOpen(true),
    }),
    tree && renderNode(tree, nodeCtx),
    !tree && !hasActiveDesign && h(EmptyWorkspace, { c, t, onCreateProject }),
    // The last detached tool still needs a drop target over the blank workspace.
    !tree && dragActive && h(EmptyDropTarget, {
      c, t, lit: !!(forcedZone && forcedZone.zone === 'center'),
    }),
    replaceMaterialsOpen && h(ReplaceMaterialsDialog, {
      design, updateDesign, c, t, onClose: () => setReplaceMaterialsOpen(false),
    }),

    h(FloatWindows, {
      floats, c, theme, t, locale, ribbonStyle, onCreateDesign, missingMaterialIds,
      floatWinsRef, tree, lastGroupRef,
      onDock: dockFloat, onPreview: setDockPreview,
      onClose: closeFloatWindow,
      onDragOver: handleFloatDragOver,
      onDrop: handleFloatDrop,
    })
  ));
}
