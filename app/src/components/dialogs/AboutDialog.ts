import APP_ICON from '../../../src-tauri/icons/128x128.png';
import APP_ICON_2X from '../../../src-tauri/icons/128x128@2x.png';
import stepNotice from '../../features/coatingAppearance/cadNotices.txt?raw';
import type en from '../../constants/locales/en.js';
declare const React: typeof import('react');
declare const __TFS_BUILD_DATE__: string | undefined;
type Colors = { accent: string; panel: string; border: string; text: string; textDim: string };
type Host = Window & { electronAPI?: { openExternal?: (url: string) => void; getAppVersion?: () => Promise<string> } };

/**
 * About dialog component
 * Displays application information, version, and author details
 */

// Build date baked into the bundle at build time by tools/build-renderer.mjs
// (esbuild `define`). In dev (raw ES modules, no bundler) the identifier is
// never defined → `typeof` is 'undefined' → no build date shown. This is the
// actual build date, NOT the runtime date (which was the old bug).
const BUILD_DATE = (typeof __TFS_BUILD_DATE__ !== 'undefined') ? __TFS_BUILD_DATE__ : null;

const UNLOCK_CLICKS = 7;

// A link opened by the system (browser or mail client) rather than in the app.
function externalLink(h: typeof React.createElement, c: Colors, { url, label, marginBottom }: { url: string; label: string; marginBottom: string }) {
  return h('a', {
    href: '#',
    onClick: (e) => {
      e.preventDefault();
      if ((window as Host).electronAPI && (window as Host).electronAPI!.openExternal) {
        (window as Host).electronAPI!.openExternal!(url);
      }
    },
    style: {
      color: c.accent,
      fontSize: '14px',
      textDecoration: 'none',
      display: 'block',
      marginBottom
    },
    onMouseEnter: (e) => {
      (e.target as HTMLElement).style.textDecoration = 'underline';
    },
    onMouseLeave: (e) => {
      (e.target as HTMLElement).style.textDecoration = 'none';
    }
  }, label);
}

export function AboutDialog({ c, t, onClose, gamesUnlocked = false, onUnlockGames }: { c: Colors; t: typeof en; onClose: () => void; gamesUnlocked?: boolean; onUnlockGames?: () => void }) {
  const { createElement: h, useState, useEffect } = React;
  const [version, setVersion] = useState('0.1.0');
  const [versionClicks, setVersionClicks] = useState(0);

  useEffect(() => {
    // Get version from electron API
    if ((window as Host).electronAPI && (window as Host).electronAPI!.getAppVersion) {
      (window as Host).electronAPI!.getAppVersion!().then(v => setVersion(v));
    }
  }, []);

  // Seven clicks on the version add the Games window to the application menu.
  // The message shows on the click that does it, not on later visits.
  const countVersionClick = () => {
    if (gamesUnlocked) return;
    const next = versionClicks + 1;
    setVersionClicks(next);
    if (next >= UNLOCK_CLICKS) onUnlockGames?.();
  };

  return h('div', {
    style: {
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.7)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 10000
    }
  },
    h('div', {
      style: {
        backgroundColor: c.panel,
        border: `1px solid ${c.border}`,
        borderRadius: '12px',
        padding: '32px',
        width: 'min(500px, calc(100vw - 24px))', maxHeight: 'calc(100vh - 24px)', overflowY: 'auto', boxSizing: 'border-box',
        maxWidth: '500px',
        boxShadow: '0 8px 32px rgba(0, 0, 0, 0.5)',
        textAlign: 'center'
      }
    },
      // App icon
      h('img', {
        src: APP_ICON,
        srcSet: `${APP_ICON_2X} 2x`,
        alt: 'TFStudio',
        style: {
          width: '144px',
          height: '144px',
          marginBottom: '16px',
          objectFit: 'contain'
        }
      }),

      // App name
      h('h2', {
        style: {
          margin: '0 0 8px 0',
          color: c.text,
          fontSize: '28px',
          fontWeight: '600',
          fontFamily: 'system-ui, -apple-system, sans-serif'
        }
      }, 'TFStudio'),

      // Version
      h('div', {
        className: 'tf-copyable',
        onClick: countVersionClick,
        // A double or triple click selects the text; the seven clicks should not.
        // Dragging across it still selects it, so the version can be copied.
        onMouseDown: (e) => { if (e.detail > 1) e.preventDefault(); },
        style: {
          color: c.textDim,
          fontSize: '14px',
          marginBottom: versionClicks >= UNLOCK_CLICKS ? '6px' : '24px'
        }
      }, `${t.dialogs.about.version} ${version}`),

      versionClicks >= UNLOCK_CLICKS && h('div', {
        style: {
          color: c.accent,
          fontSize: '13px',
          marginBottom: '18px'
        }
      }, t.dialogs.about.gamesFound),

      // Build date (baked at build time; hidden in dev where it's unknown).
      BUILD_DATE && h('div', {
        style: {
          color: c.textDim,
          fontSize: '13px',
          marginBottom: '8px'
        }
      }, `${t.dialogs.about.build}: ${new Date(BUILD_DATE + 'T12:00:00').toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      })}`),

      // Divider
      h('div', {
        style: {
          height: '1px',
          backgroundColor: c.border,
          margin: '24px 0'
        }
      }),


      // Website
      h('div', {
        style: {
          color: c.textDim,
          fontSize: '13px',
          marginBottom: '8px'
        }
      }, t.dialogs.about.website),

      externalLink(h, c, { url: 'https://github.com/aai2k/TFStudio', label: 'GitHub', marginBottom: '16px' }),

      // Contact email
      h('div', {
        style: {
          color: c.textDim,
          fontSize: '13px',
          marginBottom: '8px'
        }
      }, t.dialogs.about.contact),

      externalLink(h, c, { url: 'mailto:achapovskyai@gmail.com', label: 'achapovskyai@gmail.com', marginBottom: '24px' }),

      // Divider
      h('div', {
        style: {
          height: '1px',
          backgroundColor: c.border,
          margin: '0 0 16px 0'
        }
      }),

      // Copyright and licence
      h('div', {
        style: {
          color: c.textDim,
          fontSize: '12px',
          marginBottom: '4px'
        }
      }, t.dialogs.about.copyright),

      h('div', {
        style: {
          color: c.textDim,
          fontSize: '12px',
          marginBottom: '12px'
        }
      }, t.dialogs.about.license),

      h('details', { style: { textAlign: 'left', fontSize: 12, marginBottom: 12, color: c.text } },
        h('summary', { style: { cursor: 'pointer' } }, t.dialogs.about.stepLicenses),
        h('pre', { tabIndex: 0, style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
          maxHeight: 180, overflowY: 'auto', fontSize: 11 } }, stepNotice)),

      // Third-party trademarks. Named here rather than in the windows that read
      // these file formats: one notice is the convention, and per-window notices
      // would repeat the same text in every import and export dialog.
      h('div', {
        style: {
          color: c.textDim,
          fontSize: '11px',
          lineHeight: '1.5',
          textAlign: 'left',
          marginBottom: '24px'
        }
      }, t.dialogs.about.trademarks),

      // Close button
      h('button', {
        onClick: onClose,
        style: {
          padding: '10px 32px',
          backgroundColor: c.accent,
          color: '#ffffff',
          border: 'none',
          borderRadius: '6px',
          fontSize: '14px',
          fontWeight: '500',
          cursor: 'pointer',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          transition: 'background-color 0.15s'
        },
        onMouseEnter: (e) => {
          (e.target as HTMLElement).style.backgroundColor = '#5ba0f2';
        },
        onMouseLeave: (e) => {
          (e.target as HTMLElement).style.backgroundColor = c.accent;
        }
      }, t.dialogs.about.close)
    )
  );
}
