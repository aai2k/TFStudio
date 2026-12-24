// Root path row: path + Browse / Reset / Open buttons (single Data Folder).
// `entry` comes from the folders object returned by paths:list.
// `moving` disables all buttons when true (Moving… busy state).
import { buttonStyle } from './ui.js';
import type { Colors } from './ui.js';
import type en from '../../../constants/locales/en.js';

declare const React: typeof import('react');
const { createElement: h } = React;

const pathStyle = (c: Colors): import('react').CSSProperties => ({
  fontSize: '12px', color: c.text, fontFamily: 'monospace',
  wordBreak: 'break-all', marginTop: '2px',
});

export const FolderRow = ({ entry, label, onBrowse, onReset, onOpen, moving, c, t }: { entry: { key: string; path: string; overridden: boolean }; label?: string; onBrowse: (key: string) => void; onReset: (key: string) => void; onOpen: (key: string) => void; moving?: boolean; c: Colors; t: typeof en }) =>
  h('div', {
    style: {
      display: 'flex', alignItems: 'flex-start', gap: '12px',
      padding: '10px 0', borderBottom: `1px solid ${c.border}`,
    },
  },
    h('div', { style: { flex: 1, minWidth: 0 } },
      h('div', { style: { fontSize: '13px', fontWeight: '600', color: c.text } },
        label || (t.settings.folders as unknown as Record<string, string>)[entry.key] || entry.key),
      h('div', { className: 'tf-copyable', style: pathStyle(c) }, entry.path),
      !entry.overridden && h('div', { style: { fontSize: '11px', color: c.textDim, marginTop: '2px' } },
        t.settings.folders.defaultLabel),
    ),
    h('div', { style: { display: 'flex', gap: '6px', flexShrink: 0 } },
      h('button', {
        onClick: () => onBrowse(entry.key),
        disabled: moving,
        style: { ...buttonStyle(c), opacity: moving ? 0.45 : 1, cursor: moving ? 'default' : 'pointer' },
      }, t.settings.folders.browse),
      h('button', {
        onClick: () => onReset(entry.key),
        disabled: !entry.overridden || moving,
        style: {
          ...buttonStyle(c),
          opacity: (!entry.overridden || moving) ? 0.45 : 1,
          cursor: (!entry.overridden || moving) ? 'default' : 'pointer',
        },
      }, t.settings.folders.reset),
      h('button', {
        onClick: () => onOpen(entry.key),
        disabled: moving,
        style: { ...buttonStyle(c), opacity: moving ? 0.45 : 1, cursor: moving ? 'default' : 'pointer' },
      }, t.settings.folders.open)
    )
  );
