import type { DragEvent, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import type { Palette } from '../../constants/colorPalettes.js';
import type en from '../../constants/locales/en.js';

declare const React: typeof import('react');
const { createElement: h, useState, useRef, useEffect } = React;

type Colors = Pick<Palette, 'accent' | 'bg' | 'hover' | 'iconFile' | 'text' | 'textDim'>;
type Click = MouseEvent<HTMLElement>;
export const INDENT_STEP = 12;

export function revealMenuItem(t: typeof en, onClick: () => void) {
  const windows = (window as Window & { electronAPI?: { platform?: string } }).electronAPI?.platform === 'win32';
  return {
    id: 'show-in-file-manager',
    label: windows ? t.explorer.openInExplorer : t.explorer.openInFileManager,
    icon: 'external-link', onClick,
  };
}

export function UnsavedDot({ c, title }: { c: Pick<Palette, 'accent'>; title: string }) {
  return h('span', {
    role: 'img', 'aria-label': title, title,
    style: { color: c.accent, fontSize: 10, flexShrink: 0, lineHeight: 1 }
  }, '●');
}

export function FileIcon({ color }: { color?: string }) {
  return h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', style: { flexShrink: 0 } },
    h('path', { d: 'M4 2h5.5L13 5.5V14H4V2z', fill: color || '#6fb3d2', opacity: 0.85 }),
    h('path', { d: 'M9 2v4h4', stroke: color || '#6fb3d2', strokeWidth: 1, fill: 'none', opacity: 0.6 }));
}

export function IconBtn({ title, onClick, children, c, disabled }: {
  title: string; onClick: (event: Click) => void; children?: ReactNode; c: Colors; disabled?: boolean;
}) {
  return h('button', {
    className: 'tf-explorer-action', title, 'aria-label': title, onClick, disabled,
    style: {
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      width: 22, height: 22, border: 'none', borderRadius: 3, padding: 0,
      color: c.textDim, flexShrink: 0
    }
  }, children);
}

type RenameProps = {
  initialValue: string; selectStem?: boolean; disabled?: boolean; c: Colors;
  onCommit: (name: string) => void; onCancel: () => void;
};

export function RenameInput({ initialValue, selectStem, disabled, onCommit, onCancel, c }: RenameProps) {
  const [val, setVal] = useState(initialValue);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = ref.current;
    if (!input || disabled) return;
    input.focus();
    const dot = initialValue.lastIndexOf('.');
    input.setSelectionRange(0, selectStem && dot > 0 ? dot : initialValue.length);
  }, [initialValue, selectStem, disabled]);

  function commit() {
    const name = val.trim();
    if (name && name !== initialValue) onCommit(name);
    else onCancel();
  }

  return h('input', {
    ref, disabled,
    value: val,
    onChange: (e) => setVal(e.target.value),
    onKeyDown: (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
      e.stopPropagation();
    },
    onBlur: disabled ? undefined : commit,
    onClick: (e) => e.stopPropagation(),
    style: {
      flex: 1, minWidth: 0,
      backgroundColor: c.bg,
      color: c.text,
      border: `1px solid ${c.accent}`,
      borderRadius: 2,
      padding: '0 4px',
      fontSize: 13,
      height: 20,
      fontFamily: 'system-ui, -apple-system, sans-serif',
      outline: 'none'
    }
  });
}

type Actions = {
  c: Colors; tipRename: string; tipDelete: string; disabled?: boolean; children?: ReactNode;
  onStartRename: () => void; onDelete: () => void;
};

export function RowActions({ c, tipRename, tipDelete, disabled, onStartRename, onDelete, children }: Actions) {
  return h('div', {
    onClick: e => e.stopPropagation(),
    style: { display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }
  },
    children,
    h(IconBtn, { title: tipRename, c, disabled, onClick: () => onStartRename() },
      h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none' },
        h('path', { d: 'M11 2l3 3-8 8H3v-3l8-8z', stroke: 'currentColor', strokeWidth: 1.2, strokeLinejoin: 'round', fill: 'none' }))),
    h(IconBtn, { title: tipDelete, c, disabled, onClick: () => onDelete() },
      h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none' },
        h('path', { d: 'M4 5h8M6 5V3h4v2M6 7v5M10 7v5M5 5l1 8h4l1-8', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round', fill: 'none' })))
  );
}

type FileRowProps = {
  name: string; c: Colors; t: typeof en; kind?: 'file' | 'design'; depth?: number; icon?: ReactNode;
  isSelected: boolean; isActive?: boolean; isContextTarget?: boolean; isDirty?: boolean; disabled?: boolean;
  onClick: (event: Click) => void; onDoubleClick?: () => void; onContextMenu?: (event: Click) => void;
  onDragStart?: (event: DragEvent<HTMLElement>) => void; onDragEnd?: () => void;
  isRenaming: boolean; onStartRename: () => void; onCommitRename: (name: string) => void; onCancelRename: () => void;
  onDelete: () => void; onDuplicate: () => void;
};

function rowKeys(props: FileRowProps, event: KeyboardEvent<HTMLElement>) {
  if (props.disabled) return;
  if (event.key === 'F2') { event.preventDefault(); props.onStartRename(); }
  if (event.key === 'Delete') { event.preventDefault(); props.onDelete(); }
  if (event.key === 'Enter') {
    event.preventDefault();
    if (props.onDoubleClick) props.onDoubleClick();
    else event.currentTarget.click();
  }
}

function fileName(props: FileRowProps) {
  const { c, t, name, kind, isDirty, disabled, isRenaming, onCommitRename, onCancelRename } = props;
  const design = kind === 'design';
  if (isRenaming) return h(RenameInput, {
    c, initialValue: name, selectStem: !design, disabled, onCommit: onCommitRename, onCancel: onCancelRename,
  });
  const truncate = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
  return h('span', {
    style: {
      ...truncate, flex: 1, minWidth: 0, fontSize: 13, color: c.text,
      fontFamily: 'system-ui, -apple-system, sans-serif',
      display: 'flex', alignItems: 'center', gap: 4
    }
  },
    design ? h('span', { style: truncate }, name) : h('button', {
      type: 'button', title: name, 'aria-label': name, 'aria-pressed': props.isSelected, disabled,
      onKeyDown: e => rowKeys(props, e),
      style: { ...truncate, border: 'none', background: 'transparent', color: 'inherit',
        flex: 1, minWidth: 0, textAlign: 'left', font: 'inherit', cursor: 'inherit' }
    }, name),
    isDirty && h(UnsavedDot, { c, title: t.explorer.unsavedChanges })
  );
}

export function FileRow(props: FileRowProps) {
  const [hover, setHover] = useState(false);
  const { c, t, depth, isSelected, isActive, isContextTarget, isRenaming, disabled,
    onClick, onDoubleClick, onContextMenu, onDragStart, onDragEnd, onStartRename, onDelete, onDuplicate } = props;
  const design = props.kind === 'design';
  const bg = isSelected ? c.accent + '40' : isActive ? c.accent + '25' : hover ? c.hover : 'transparent';

  return h('div', {
    onMouseEnter: () => setHover(true),
    onMouseLeave: () => setHover(false),
    onClick: disabled ? undefined : onClick,
    onDoubleClick: disabled ? undefined : onDoubleClick,
    onContextMenu: disabled ? undefined : onContextMenu,
    draggable: !!onDragStart && !isRenaming && !disabled,
    onDragStart, onDragEnd,
    onKeyDown: design ? e => rowKeys(props, e) : undefined,
    tabIndex: design ? 0 : undefined,
    style: {
      display: 'flex', alignItems: 'center', gap: 2,
      paddingLeft: (design ? 32 : 6) + (depth ?? 0) * INDENT_STEP, paddingRight: 6, height: 22,
      backgroundColor: bg, opacity: disabled ? 0.6 : undefined,
      cursor: disabled ? 'default' : 'pointer', userSelect: 'none', outline: 'none',
      boxShadow: isContextTarget ? `inset 0 0 0 1px ${c.accent}` : 'none',
      borderLeft: isSelected ? `2px solid ${c.accent}` : '2px solid transparent'
    }
  },
    props.icon ?? h(FileIcon, { color: c.iconFile }),
    h('div', { style: { width: 4, flexShrink: 0 } }),
    fileName(props),
    !isRenaming && hover && h(RowActions, {
      c, tipRename: t.explorer.renameF2, tipDelete: t.explorer.delete, disabled, onStartRename, onDelete,
    },
      h(IconBtn, { title: t.explorer.duplicate, c, disabled, onClick: () => onDuplicate() },
        h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none' },
          h('path', { d: 'M5 3h6.5L14 5.5V11H5V3z', stroke: 'currentColor', strokeWidth: 1.2, fill: 'none' }),
          h('path', { d: 'M2 5h1M2 5v8h8v-1', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round', fill: 'none' })))
    )
  );
}
