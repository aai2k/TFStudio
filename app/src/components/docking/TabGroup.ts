import { ribbonDefaults } from '../../utils/theme/appearance.js';
import type { MouseEvent as ReactMouseEvent, MutableRefObject, ReactNode } from 'react';
import type { Palette } from '../../constants/colorPalettes.ts';
import type { DockGroup, DockTab as Tab } from './treeUtils.js';
declare const React: typeof import('react');
const { createElement: h, useState, useRef, useCallback, useEffect } = React;
import { HelpButton } from '../ui/HelpButton.js';
import { toolIcon } from '../ribbonIcons.js';
import { iconColorForTool } from '../Toolbar.js';
import { trackTabDrag, useTabDropTarget } from './useTabDrag.js';
import { attachTabWheelScroll } from './tabWheel.js';
import { observeResize } from '../ui/observeResize.js';
import { tablerIcon } from '../ui/tablerIcons.js';
import { useWindowProgressTitle } from '../windows/windowProgress.js';
import type { WindowProgressWords } from '../windows/windowProgress.js';
import { WindowVisibilityProvider, useWindowVisible } from '../windows/windowVisibility.js';

export function TabIcon({ toolId, ribbonStyle, light, dim }: { toolId: string; ribbonStyle: string; light: boolean; dim?: boolean }) {
  const icon = toolIcon(toolId, ribbonStyle, light, 14);
  if (!icon) return null;
  const tint = iconColorForTool(toolId, ribbonStyle);
  return h('span', {
    style: {
      display: 'flex', flexShrink: 0, height: 14, color: tint || 'inherit',
      opacity: ribbonStyle === 'minimalist' ? (dim ? 0.7 : 0.9) : (dim ? 0.85 : 1),
    }
  }, icon);
}

export function WindowTitle({ title, progress }: { title: string; progress: string }) {
  return h('span', { className: 'tf-window-title', 'data-title': title },
    h('span', { className: 'tf-window-title-content' },
      h('span', { className: 'tf-window-title-name' }, title),
      progress && h('span', { className: 'tf-window-title-progress', 'aria-hidden': true },
        progress === '…' ? progress : `· ${progress}`)));
}

// Drop targets are a compass at the centre of the group rather than five
// translucent slabs over it: the buttons are small and explicit, the pane stays
// readable while dragging, and a drop that misses them all means "not here".
//
// `box` positions each button inside a 108×108 pad centred on the pane;
// `preview` is the share of the pane the drop would take, shaded so the result
// is visible before the mouse is released.
const PAD = 108;
const BTN = 32;
const MID = (PAD - BTN) / 2;
const ZONES = [
  { id: 'center', arrow: null,
    box: { left: MID, top: MID },
    preview: { inset: 0 } },
  { id: 'top',    arrow: 'M6 10.5L11 5.5L16 10.5',
    box: { left: MID, top: MID - BTN - 4 },
    preview: { left: 0, right: 0, top: 0, height: '50%' } },
  { id: 'bottom', arrow: 'M6 5.5L11 10.5L16 5.5',
    box: { left: MID, top: MID + BTN + 4 },
    preview: { left: 0, right: 0, bottom: 0, height: '50%' } },
  { id: 'left',   arrow: 'M10.5 5L5.5 10L10.5 15',
    box: { left: MID - BTN - 4, top: MID },
    preview: { top: 0, bottom: 0, left: 0, width: '50%' } },
  { id: 'right',  arrow: 'M5.5 5L10.5 10L5.5 15',
    box: { left: MID + BTN + 4, top: MID },
    preview: { top: 0, bottom: 0, right: 0, width: '50%' } },
];

// A menu choice can preview a split without starting a drag or intercepting clicks.
function placementPreview(id: string | null, c: Palette) {
  const zone = ZONES.find(z => z.id === id);
  return zone && h('div', {
    style: {
      position: 'absolute', ...zone.preview, zIndex: 200,
      backgroundColor: c.accent + '33',
      border: `1px solid ${c.accent}`,
      boxSizing: 'border-box', pointerEvents: 'none',
    }
  });
}

type Zone = { groupId: string; zone: string };
type ChromeWords = WindowProgressWords & { close: string; help: string };
type Props = { node: DockGroup; c: Palette; dragActive: boolean; dragSrcGroupId?: string | null;
  dragInsertRef?: MutableRefObject<{ groupId: string; insertIdx: number } | null>; dropTargetRef?: MutableRefObject<Zone | null>;
  forcedZone?: { groupId: string | null; zone: string | null } | null; onTabClick: (groupId: string, index: number) => void; onTabClose: (id: string) => void;
  onTabDragStart: (event: MouseEvent, tab: Tab, groupId: string) => void; onGroupFocus?: (id: string) => void;
  renderContent: (tab: Tab) => ReactNode; runsInBackground: (toolId: string) => boolean;
  helpAnchorFor?: (id: string) => string; locale: string;
  t: { docking?: { allTabs?: string; close?: string }; windowTitles?: Record<string, string>; windowChrome: ChromeWords }; ribbonStyle?: string };
export function TabGroup({ node, c, dragActive, dragSrcGroupId, dragInsertRef, dropTargetRef, forcedZone, onTabClick, onTabClose, onTabDragStart, onGroupFocus, renderContent, runsInBackground, helpAnchorFor, locale, t, ribbonStyle = ribbonDefaults.style }: Props) {
  const { hovZone, handleZoneEnter, handleZoneLeave } = useTabDropTarget(node.id, dragSrcGroupId, dropTargetRef);
  const litZone = forcedZone?.groupId === node.id ? forcedZone.zone : hovZone;
  const [insertAtIdx, setInsertAtIdx] = useState(-1);  // insertion cursor for same-group reorder
  const [overflowing, setOverflowing] = useState(false);  // tabs exceed the strip width
  const [menuOpen,    setMenuOpen]    = useState(false);   // overflow tab-list dropdown
  const [menuPos,     setMenuPos]     = useState<{ top: number; right: number } | null>(null);    // {top,right} screen coords for the dropdown
  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const ovBtnRef  = useRef<HTMLButtonElement | null>(null);

  const dk = (t && t.docking) || {};
  const allTabs = dk.allTabs || 'All windows';
  // Localized tab label resolved live from the toolId, so persisted layouts
  // (which baked the English title in at creation) re-localize on language switch.
  const titleFor = (tab: Tab) => (t && t.windowTitles && t.windowTitles[tab.toolId]) || tab.title;

  const isSameGroupDrag = dragActive && dragSrcGroupId === node.id;
  // A lone tab cannot split its own pane. Keep the hit areas so a release
  // there still leaves the tab in place instead of tearing it off.
  const hideCompass = isSameGroupDrag && node.tabs.length === 1;

  // Clear insertion cursor when same-group drag ends
  useEffect(() => {
    if (!isSameGroupDrag) setInsertAtIdx(-1);
  }, [isSameGroupDrag]);

  // Localized titles can change width even when the strip itself does not resize.
  useEffect(() => {
    const bar = tabBarRef.current;
    if (!bar) return;
    const measure = () => {
      // The button takes space only while needed. Add its width back when
      // checking whether every title would fit without it.
      const available = bar.clientWidth + (ovBtnRef.current?.offsetWidth ?? 0);
      const clipped = bar.scrollWidth > available + 1;
      setOverflowing(clipped);
      if (!clipped) setMenuOpen(false);
    };
    measure();
    const ro = observeResize(bar, measure);
    Array.from(bar.children).forEach(tab => ro?.observe(tab));
    return () => ro?.disconnect();
  }, [node.tabs]);

  // React delegates wheel events through a passive listener, which cannot cancel
  // vertical page scrolling. A native non-passive listener keeps wheel input on
  // an overflowing tab strip horizontal without emitting a browser warning.
  useEffect(() => {
    const bar = tabBarRef.current;
    if (!bar) return;
    return attachTabWheelScroll(bar);
  }, []);

  // Keep the active tab visible: scroll it into view when the selection changes
  // (e.g. via the overflow dropdown, or when a far-off tab is activated).
  useEffect(() => {
    const bar = tabBarRef.current;
    if (!bar) return;
    const el = bar.querySelector(`[data-tabidx="${node.activeTab}"]`);
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [node.activeTab, node.tabs.length]);

  // Open the overflow menu, anchoring it to the button's SCREEN position. The
  // menu must render with position:fixed because the tab bar and the TabGroup
  // root are both overflow:hidden — an absolutely-positioned menu would be
  // clipped and appear "hidden behind the window".
  const toggleMenu = useCallback((e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setMenuOpen(open => {
      if (!open && ovBtnRef.current) {
        const r = ovBtnRef.current.getBoundingClientRect();
        setMenuPos({ top: r.bottom, right: Math.max(4, window.innerWidth - r.right) });
      }
      return !open;
    });
  }, []);

  const handleTabBarMouseMove = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    if (!isSameGroupDrag) return;
    const bar = tabBarRef.current;
    if (!bar) return;
    const tabEls = bar.querySelectorAll('[data-tabidx]');
    let idx = node.tabs.length; // default: after last tab
    for (const el of tabEls) {
      const rect = el.getBoundingClientRect();
      if (e.clientX < rect.left + rect.width / 2) {
        idx = parseInt(el.getAttribute('data-tabidx')!, 10);
        break;
      }
    }
    setInsertAtIdx(idx);
    if (dragInsertRef) dragInsertRef.current = { groupId: node.id, insertIdx: idx };
  }, [isSameGroupDrag, node.id, node.tabs.length, dragInsertRef]);

  const handleTabBarMouseLeave = useCallback(() => {
    if (!isSameGroupDrag) return;
    setInsertAtIdx(-1);
    if (dragInsertRef) dragInsertRef.current = null;
  }, [isSameGroupDrag, dragInsertRef]);

  const activeTab = node.tabs[node.activeTab] ?? node.tabs[0];
  const focusGroup = () => onGroupFocus?.(node.id);

  return h('div', {
    onClickCapture: focusGroup,
    onFocusCapture: focusGroup,
    // Measured when a tab is torn off, so the drag preview is the shape of the
    // window being dragged rather than a generic box.
    'data-dockgroup-root': node.id,
    'data-active-tab-id': activeTab?.id,
    style: {
      display: 'flex', flexDirection: 'column',
      width: '100%', height: '100%',
      overflow: 'hidden', position: 'relative',
      border: `1px solid ${c.border}`
    }
  },
    // ── Tab bar ───────────────────────────────────────────────────────────────
    h('div', {
      style: {
        display: 'flex', alignItems: 'stretch', flexShrink: 0,
        height: 30, backgroundColor: c.bg,
        borderBottom: `1px solid ${c.border}`,
        overflow: 'hidden', position: 'relative'
      }
    },
      // Scrollable tab strip (flex-fills the bar; tabs themselves never shrink).
      h('div', {
        ref: tabBarRef,
        onMouseMove:  handleTabBarMouseMove,
        onMouseLeave: handleTabBarMouseLeave,
        // hide the horizontal scrollbar — scrolling is via wheel / active-tab
        // auto-scroll / the overflow dropdown, so a visible bar would just add clutter
        className: 'tabstrip-noscrollbar',
        style: {
          display: 'flex', alignItems: 'stretch', flex: 1, minWidth: 0,
          overflowX: 'auto', overflowY: 'hidden',
          scrollbarWidth: 'none'
        }
      },
        node.tabs.map((tab, idx) =>
          h(DockTab, {
            key: tab.id, tab, idx,
            displayTitle: titleFor(tab),
            words: t.windowChrome,
            isActive: idx === node.activeTab,
            c, ribbonStyle,
            showInsertBefore: isSameGroupDrag && insertAtIdx === idx,
            showInsertAfter:  isSameGroupDrag && insertAtIdx === node.tabs.length && idx === node.tabs.length - 1,
            accentColor: c.accent,
            onClick: () => onTabClick(node.id, idx),
            onClose: () => onTabClose(tab.id),
            onDragStart: (e) => onTabDragStart(e, tab, node.id)
          })
        )
      ),

      // Overflow "all tabs" dropdown — appears only when tabs are clipped.
      overflowing && h('div', { style: { position: 'relative', flexShrink: 0, display: 'flex', alignItems: 'stretch' } },
        h('button', {
          ref: ovBtnRef,
          title: allTabs,
          onClick: toggleMenu,
          style: {
            display: 'flex', alignItems: 'center', gap: 3,
            border: 'none', borderLeft: `1px solid ${c.border}`,
            background: menuOpen ? c.hover : c.bg, color: c.text,
            cursor: 'pointer', padding: '0 8px', fontSize: 11,
            fontFamily: 'system-ui, -apple-system, sans-serif'
          }
        },
          h('span', { style: { fontWeight: 600 } }, node.tabs.length),
          h('svg', { width: 9, height: 9, viewBox: '0 0 8 8', fill: 'none' },
            h('path', { d: 'M1 2.5L4 5.5L7 2.5', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' })
          )
        ),
        menuOpen && h('div', {
          // click-catcher closes the menu
          onClick: () => setMenuOpen(false),
          style: { position: 'fixed', inset: 0, zIndex: 9998 }
        }),
        menuOpen && menuPos && h('div', {
          role: 'group', 'aria-label': allTabs,
          onClick: (e) => e.stopPropagation(),
          style: {
            position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 9999,
            minWidth: 200, maxWidth: 320, maxHeight: 360, overflowY: 'auto',
            userSelect: 'none', WebkitUserSelect: 'none',
            background: c.panel, border: `1px solid ${c.border}`, borderRadius: 4,
            boxShadow: '0 4px 16px rgba(0,0,0,0.35)', padding: '4px 0'
          }
        },
          node.tabs.map((tab, idx) =>
            h('div', {
              key: tab.id,
              onClick: (e) => { e.stopPropagation(); setMenuOpen(false); onTabClick(node.id, idx); },
              style: {
                display: 'flex', alignItems: 'center', gap: 8,
                padding: '5px 12px', cursor: 'pointer', fontSize: 12,
                color: idx === node.activeTab ? c.text : c.textDim,
                background: idx === node.activeTab ? c.accent + '22' : 'transparent',
                fontFamily: 'system-ui, -apple-system, sans-serif',
                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
              },
              onMouseEnter: (e) => { if (idx !== node.activeTab) e.currentTarget.style.background = c.hover; },
              onMouseLeave: (e) => { if (idx !== node.activeTab) e.currentTarget.style.background = 'transparent'; }
            },
              h(TabIcon, { toolId: tab.toolId, ribbonStyle, light: c.light, dim: idx !== node.activeTab }),
              h(OverflowTabTitle, { tab, title: titleFor(tab), words: t.windowChrome }),
              h('span', {
                onClick: (e) => { e.stopPropagation(); onTabClose(tab.id); },
                title: dk.close || 'Close',
                style: { flexShrink: 0, display: 'flex', alignItems: 'center', color: c.textDim, padding: '0 2px' }
              }, tablerIcon('x', 12))
            )
          )
        )
      ),

      // Help "?" anchored to the active tab
      activeTab && helpAnchorFor && h('div', {
        style: { display: 'flex', alignItems: 'center', padding: '0 8px', flexShrink: 0 }
      },
        h(HelpButton, {
          c,
          anchor: helpAnchorFor(activeTab.toolId),
          locale,
          size: 18,
          title: t.windowChrome.help
        })
      )
    ),

    // ── Content ───────────────────────────────────────────────────────────────
    h('div', {
      // Tag the active tool panel so the tutorial coach can spotlight the actual
      // tool window (e.g. the optimizer) rather than its ribbon button.
      'data-tutorial-tool': activeTab ? activeTab.toolId : undefined,
      style: {
        flex: 1, overflow: 'hidden', position: 'relative',
        backgroundColor: c.panel
      }
    },
      node.tabs.map(tab => h(DockPanel, {
        key: tab.id, tab, active: tab === activeTab, retained: runsInBackground(tab.toolId), renderContent,
      })),

      // ── Drop compass ─────────────────────────────────────────────────────
      // A drag inside this window highlights a button through mouseenter. A drag
      // coming from a torn-off window has no pointer in this document, so the
      // layout hit-tests the buttons by screen position and names the winner in
      // `forcedZone` instead. `data-dockzone` is what that hit test reads.
      !hideCompass && placementPreview(litZone, c),
      dragActive && h('div', {
          // Intercept tab drags between buttons so the plot underneath
          // cannot show a tooltip or crosshair over the preview.
          'data-dock-overlay': '',
          style: { position: 'absolute', inset: 0, zIndex: 200, pointerEvents: 'auto' }
        },
          h('div', {
            style: {
              position: 'absolute', left: '50%', top: '50%',
              width: PAD, height: PAD, marginLeft: -PAD / 2, marginTop: -PAD / 2,
              pointerEvents: 'none', opacity: hideCompass ? 0 : 1,
            }
          },
            ZONES.map(zone => {
              const on = litZone === zone.id;
              return h('div', {
                key: zone.id,
                'data-dockzone': zone.id,
                'data-dockgroup': node.id,
                onMouseEnter: () => handleZoneEnter(zone.id),
                onMouseLeave: () => handleZoneLeave(zone.id),
                style: {
                  position: 'absolute', ...zone.box, width: BTN, height: BTN,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  backgroundColor: on ? c.accent : c.panel,
                  border: `1px solid ${on ? c.accent : c.border}`,
                  borderRadius: 4,
                  color: on ? '#fff' : c.textDim,
                  boxShadow: '0 2px 8px rgba(0,0,0,0.4)',
                  transition: 'background-color 0.1s, color 0.1s, border-color 0.1s',
                  boxSizing: 'border-box', pointerEvents: 'all',
                }
              },
                zone.arrow
                  ? h('svg', { width: 21, height: 21, viewBox: '0 0 21 21', fill: 'none' },
                      h('path', {
                        d: zone.arrow, stroke: 'currentColor', strokeWidth: 1.6,
                        strokeLinecap: 'round', strokeLinejoin: 'round',
                      }))
                  // Centre: a tab joining the group it is dropped on.
                  : h('svg', { width: 21, height: 21, viewBox: '0 0 21 21', fill: 'none' },
                      h('rect', { x: 3.5, y: 4.5, width: 14, height: 12, rx: 1, stroke: 'currentColor', strokeWidth: 1.4 }),
                      h('path', { d: 'M3.5 8.5h14M11 4.5v4', stroke: 'currentColor', strokeWidth: 1.4 }))
              );
            })
          )
        )
    )
  );
}

// ── Individual tab ──────────────────────────────────────────────────────────

function DockPanel({ tab, active, retained, renderContent }: {
  tab: Tab; active: boolean; retained: boolean; renderContent: Props['renderContent'];
}) {
  const visible = useWindowVisible(active);
  const [visited, setVisited] = useState(active);
  if (active && !visited) setVisited(true);
  if (!active && (!retained || !visited)) return null;
  return h(WindowVisibilityProvider, { visible }, h('div', {
    inert: !active,
    'aria-hidden': !active,
    style: { position: 'absolute', inset: 0, overflow: 'hidden', visibility: active ? 'visible' : 'hidden', opacity: active ? 1 : 0 },
  }, renderContent(tab)));
}

function OverflowTabTitle({ tab, title, words }: { tab: Tab; title: string; words: WindowProgressWords }) {
  const progress = useWindowProgressTitle(tab.id, title, words);
  return h('span', { title: progress.description, 'aria-label': progress.description,
    style: { display: 'flex', alignItems: 'center', gap: 4, flex: 1, minWidth: 0 } },
    h(WindowTitle, { title, progress: progress.short }));
}

function DockTab({ tab, idx, isActive, c, ribbonStyle, displayTitle, words, showInsertBefore, showInsertAfter, accentColor, onClick, onClose, onDragStart }: { tab: Tab; idx: number; isActive: boolean; c: Palette; ribbonStyle: string; displayTitle: string; words: ChromeWords; showInsertBefore: boolean; showInsertAfter: boolean; accentColor?: string; onClick: () => void; onClose: () => void; onDragStart: (event: MouseEvent) => void }) {
  const [hov,      setHov]      = useState(false);
  const pendingDragRef = useRef<(() => void) | null>(null);
  const progress = useWindowProgressTitle(tab.id, displayTitle, words);

  const handleMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // WebKit can start selecting the workspace before the drag threshold.
    // Commit the current field just as a normal click outside it would.
    e.preventDefault();
    const active = e.currentTarget.ownerDocument.activeElement;
    if (active instanceof HTMLElement) active.blur();
    const startX = e.clientX, startY = e.clientY;
    const listeners = new AbortController();
    const { signal } = listeners;

    const onMove = (me: MouseEvent) => {
      if (Math.hypot(me.clientX - startX, me.clientY - startY) > 5) {
        cleanup();
        onDragStart(me);
      }
    };
    const cleanup = () => {
      listeners.abort();
      pendingDragRef.current = null;
    };

    pendingDragRef.current?.();
    pendingDragRef.current = cleanup;
    document.addEventListener('mouseup', cleanup, { signal });
    trackTabDrag(onMove, cleanup, signal);
  };

  useEffect(() => () => pendingDragRef.current?.(), []);

  const insertLine = (showInsertBefore || showInsertAfter) ? h('div', {
    style: {
      position: 'absolute',
      [showInsertAfter ? 'right' : 'left']: -1,
      top: 2, bottom: 2, width: 2,
      backgroundColor: accentColor || '#007acc',
      borderRadius: 1, zIndex: 10, pointerEvents: 'none'
    }
  }) : null;

  return h('div', {
    'data-tabidx': idx,
    onMouseDown: handleMouseDown,
    onClick,
    onMouseEnter: () => setHov(true),
    onMouseLeave: () => setHov(false),
    title: progress.description,
    'aria-label': progress.description,
    style: {
      position: 'relative',
      display: 'flex', alignItems: 'center', gap: 5,
      padding: '0 8px 0 12px', flexShrink: 0,
      maxWidth: 180,
      backgroundColor: isActive ? c.panel : hov ? c.hover : 'transparent',
      color: isActive ? c.text : c.textDim,
      borderRight: `1px solid ${c.border}`,
      borderBottom: isActive ? `2px solid ${c.accent}` : '2px solid transparent',
      cursor: 'grab', userSelect: 'none',
      fontSize: 12, fontFamily: 'system-ui, -apple-system, sans-serif',
      transition: 'background-color 0.1s',
      overflow: 'visible'
    }
  },
    insertLine,
    h(TabIcon, { toolId: tab.toolId, ribbonStyle, light: c.light, dim: !isActive }),
    h(WindowTitle, { title: displayTitle, progress: progress.short }),
    h(TabClose, { c, title: words.close, visible: hov || isActive, onClose }),
  );
}

function TabClose({ c, title, visible, onClose }: { c: Palette; title: string; visible: boolean; onClose: () => void }) {
  const [hovered, setHovered] = useState(false);
  return h('span', {
    onMouseDown: (e) => e.stopPropagation(),
    onClick: (e) => { e.stopPropagation(); onClose(); },
    onMouseEnter: () => setHovered(true),
    onMouseLeave: () => setHovered(false),
    title,
    style: {
      flexShrink: 0, width: 16, height: 16,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      borderRadius: 3,
      opacity: visible ? 1 : 0,
      backgroundColor: hovered ? 'rgba(220,50,50,0.88)' : 'transparent',
      color: hovered ? '#fff' : c.textDim,
      transition: 'opacity 0.12s, background-color 0.12s, color 0.12s',
      cursor: 'pointer',
    }
  },
    h('svg', { width: 8, height: 8, viewBox: '0 0 8 8', fill: 'none' },
      h('path', { d: 'M1 1l6 6M7 1L1 7', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' })
    )
  );
}
