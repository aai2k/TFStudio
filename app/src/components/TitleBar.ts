/**
 * Custom title bar component
 * Replaces the default OS title bar with minimize, maximize, and close buttons
 */

import { UpdateBadge } from './ui/UpdateBadge.js';
import { useUpdate } from './ui/UpdateContext.js';
import { QuickAccessBar } from './QuickAccessBar.js';
import { DEFAULT_QUICK_ACCESS } from './dialogs/settings/QuickAccessPane.js';
import { tablerIcon } from './ui/tablerIcons.js';
import type { ReactNode } from 'react';
import type { useAppSettings } from '../hooks/useAppSettings.js';
import type { electronApi } from '../backend/electronApi.js';

declare const React: typeof import('react');
type Settings = ReturnType<typeof useAppSettings>;
type Colors = Settings['c'];
type Host = Window & { electronAPI?: Partial<Pick<typeof electronApi, 'onWindowMaximized' | 'onWindowUnmaximized' | 'windowControl'>> };
const host = window as Host;

function QuickBtn({ title, c, onClick, icon }: { title?: string; c: Colors; onClick: () => void; icon: ReactNode }) {
  const [hov, setHov] = React.useState(false);
  return React.createElement('button', {
    onClick, title,
    onMouseEnter: () => setHov(true),
    onMouseLeave: () => setHov(false),
    style: {
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      width: 26, height: 24, flexShrink: 0,
      border: 'none', borderRadius: 3,
      backgroundColor: hov ? c.hover : 'transparent',
      color: c.text, cursor: 'pointer', outline: 'none',
      transition: 'background-color 0.1s'
    }
  }, icon);
}

export function TitleBar({ c, activeDesign, isDirty, t, onToolAction, onMenuAction, quickAccess, onRefreshAll }: { c: Colors; activeDesign: { name: string } | null; isDirty: boolean; t: Settings['t']; onToolAction: (id: string) => void; onMenuAction: (id: string) => void; quickAccess: string[]; onRefreshAll?: () => void }) {
  // Which tools sit here is a preference; the shipped list stands until the user
  // changes it. An empty list is a choice and is left empty.
  const quickTools = Array.isArray(quickAccess) ? quickAccess : DEFAULT_QUICK_ACCESS;
  const update = useUpdate();
  const [isMaximized, setIsMaximized] = React.useState(false);

  React.useEffect(() => {
    // Listen for maximize/unmaximize events from main process
    if (host.electronAPI) {
      if (host.electronAPI.onWindowMaximized) {
        host.electronAPI.onWindowMaximized(() => setIsMaximized(true));
      }
      if (host.electronAPI.onWindowUnmaximized) {
        host.electronAPI.onWindowUnmaximized(() => setIsMaximized(false));
      }
    }
  }, []);

  const handleMinimize = () => {
    if (host.electronAPI && host.electronAPI.windowControl) host.electronAPI.windowControl('minimize');
  };

  const handleMaximize = () => {
    if (host.electronAPI && host.electronAPI.windowControl) host.electronAPI.windowControl('maximize');
  };

  const handleClose = () => {
    if (host.electronAPI && host.electronAPI.windowControl) host.electronAPI.windowControl('close');
  };

  return React.createElement('div', {
    // Include the title and empty Quick Access space. Tauri skips buttons.
    'data-tauri-drag-region': 'deep',
    style: {
      position: 'relative',
      display: 'grid', gridTemplateColumns: 'minmax(138px, 1fr) auto minmax(138px, 1fr)', alignItems: 'center',
      height: '32px',
      backgroundColor: c.bg,
      borderBottom: `1px solid ${c.border}`,
      WebkitAppRegion: 'drag',
      WebkitUserSelect: 'none',
      userSelect: 'none'
    }
  },
    // Left side - Refresh all, which is not a ribbon tool and so stays put
    // whatever quick access holds, then quick access, then the update
    // indicator, which takes no room at all while there is nothing to report.
    React.createElement('div', {
      style: { height: '100%', minWidth: 0, display: 'flex', alignItems: 'center', gap: 1, paddingLeft: 6, paddingRight: 4 }
    },
      onRefreshAll && React.createElement('div', {
        style: { display: 'flex', alignItems: 'center', WebkitAppRegion: 'no-drag' }
      },
        React.createElement(QuickBtn, {
          c, title: t?.titleBar?.refreshAll,
          icon: tablerIcon('refresh', 15), onClick: onRefreshAll,
        }),
        quickTools.length > 0 && React.createElement('div', {
          style: { width: 1, height: 16, margin: '0 4px', backgroundColor: c.border }
        })
      ),
      React.createElement(QuickAccessBar, { ids: quickTools, t, onToolAction, onMenuAction }),
      t && update && React.createElement(UpdateBadge, {
        c, t,
        status: update.status,
        latest: update.latest!,
        onClick: update.onBadgeClick,
      })
    ),

    React.createElement('div', {
      style: {
        maxWidth: 'min(50vw, max(0px, calc(100vw - 276px)))', minWidth: 0, overflowX: 'clip',
        pointerEvents: 'none',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0,
        fontFamily: 'system-ui, -apple-system, sans-serif',
        lineHeight: '13px'
      }
    },
      React.createElement('div', {
        style: { fontSize: '11px', fontWeight: '400', color: c.textDim, letterSpacing: '0.08em', textTransform: 'uppercase' }
      }, 'TFStudio'),
      activeDesign && React.createElement('div', {
        style: { fontSize: '12px', lineHeight: '17px', fontWeight: '600', color: c.text, display: 'flex', alignItems: 'center', maxWidth: '100%', gap: 4 }
      },
        React.createElement('span', { title: activeDesign.name, style: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 } }, activeDesign.name),
        isDirty && React.createElement('span', {
          role: 'img', 'aria-label': t.explorer.unsavedChanges,
          style: { width: 6, height: 6, flexShrink: 0, borderRadius: '50%', backgroundColor: c.accent }
        })
      )
    ),

    // Right side - Window controls
    React.createElement('div', {
      style: {
        display: 'flex',
        height: '100%', justifySelf: 'end',
        WebkitAppRegion: 'no-drag'
      }
    },
      // Minimize button
      React.createElement('button', {
        onClick: handleMinimize,
        style: {
          width: '46px',
          height: '100%',
          border: 'none',
          backgroundColor: 'transparent',
          color: c.text,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'background-color 0.15s',
          outline: 'none'
        },
        onMouseEnter: (e) => { e.currentTarget.style.backgroundColor = c.hover; },
        onMouseLeave: (e) => { e.currentTarget.style.backgroundColor = 'transparent'; }
      },
        React.createElement('svg', { width: 11, height: 11, viewBox: '0 0 11 11', fill: 'none' },
          React.createElement('path', { d: 'M1 5.5h9', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' })
        )
      ),

      // Maximize/Restore button
      React.createElement('button', {
        onClick: handleMaximize,
        style: {
          width: '46px',
          height: '100%',
          border: 'none',
          backgroundColor: 'transparent',
          color: c.text,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'background-color 0.15s',
          outline: 'none'
        },
        onMouseEnter: (e) => { e.currentTarget.style.backgroundColor = c.hover; },
        onMouseLeave: (e) => { e.currentTarget.style.backgroundColor = 'transparent'; }
      },
        isMaximized
          ? // Restore icon: two overlapping squares (stroke-based)
            React.createElement('svg', { width: 11, height: 11, viewBox: '0 0 11 11', fill: 'none' },
              React.createElement('path', { d: 'M3.5 1.5h6v6', stroke: 'currentColor', strokeWidth: 1, strokeLinejoin: 'round' }),
              React.createElement('rect', { x: 0.5, y: 3.5, width: 7, height: 7, stroke: 'currentColor', strokeWidth: 1 })
            )
          : // Maximize icon: single square
            React.createElement('svg', { width: 11, height: 11, viewBox: '0 0 11 11', fill: 'none' },
              React.createElement('rect', { x: 0.5, y: 0.5, width: 10, height: 10, stroke: 'currentColor', strokeWidth: 1 })
            )
      ),

      // Close button
      React.createElement('button', {
        onClick: handleClose,
        style: {
          width: '46px',
          height: '100%',
          border: 'none',
          backgroundColor: 'transparent',
          color: c.text,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'background-color 0.15s, color 0.15s',
          outline: 'none'
        },
        onMouseEnter: (e) => { e.currentTarget.style.backgroundColor = '#e81123'; e.currentTarget.style.color = '#ffffff'; },
        onMouseLeave: (e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = c.text; }
      },
        React.createElement('svg', { width: 11, height: 11, viewBox: '0 0 11 11', fill: 'none' },
          React.createElement('path', { d: 'M1 1l9 9M10 1L1 10', stroke: 'currentColor', strokeWidth: 1, strokeLinecap: 'round' })
        )
      )
    )
  );
}
