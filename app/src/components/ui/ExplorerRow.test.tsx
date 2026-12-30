import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { FileRow } from './ExplorerRow.js';

afterEach(cleanup);

function rowProps(name = 'visible.scan.py') {
    return {
        name, c: getPalette(), t: en, isSelected: true, isRenaming: false,
        onClick: vi.fn(), onStartRename: vi.fn(), onCommitRename: vi.fn(), onCancelRename: vi.fn(),
        onDuplicate: vi.fn(), onDelete: vi.fn(),
    };
}

it.each(['visible.scan.py', 'visible.scan.js'])('selects only the stem and commits the full name of %s', name => {
    const props = rowProps(name);
    const view = render(<FileRow {...props} depth={1} />);
    const file = screen.getByRole('button', { name });
    expect(file.title).toBe(name);
    fireEvent.keyDown(file, { key: 'F2' });
    expect(props.onStartRename).toHaveBeenCalledOnce();
    view.rerender(<FileRow {...props} depth={1} isRenaming />);
    const input = screen.getByRole<HTMLInputElement>('textbox');
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe('visible.scan'.length);
    const next = name.replace('visible', 'uv');
    fireEvent.change(input, { target: { value: next } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(props.onCommitRename).toHaveBeenCalledWith(next);
    expect(props.onClick).not.toHaveBeenCalled();
});

it.each(['file', 'design'] as const)('shows a labeled dot until the %s is saved', kind => {
    const props = rowProps();
    const view = render(<FileRow {...props} kind={kind} isDirty />);
    const dot = screen.getByRole('img', { name: en.explorer.unsavedChanges });
    expect(dot.title).toBe(en.explorer.unsavedChanges);
    expect(dot.textContent).toBe('●');
    view.rerender(<FileRow {...props} kind={kind} />);
    expect(screen.queryByTitle(en.explorer.unsavedChanges)).toBeNull();
});

it('keeps hover actions separate from opening the file and disables them while busy', () => {
    const props = rowProps();
    const view = render(<FileRow {...props} />);
    const file = screen.getByRole('button', { name: props.name });
    expect(file.closest('[draggable="true"]')).toBeNull();
    fireEvent.mouseEnter(file);
    const duplicate = screen.getByRole<HTMLButtonElement>('button', { name: en.explorer.duplicate });
    fireEvent.click(duplicate);
    expect(props.onDuplicate).toHaveBeenCalledOnce();
    expect(props.onClick).not.toHaveBeenCalled();
    fireEvent.keyDown(file, { key: 'Enter' });
    fireEvent.keyDown(file, { key: 'Delete' });
    view.rerender(<FileRow {...props} disabled />);
    expect(duplicate.disabled).toBe(true);
    fireEvent.keyDown(file, { key: 'Enter' });
    fireEvent.keyDown(file, { key: 'Delete' });
    expect(props.onClick).toHaveBeenCalledOnce();
    expect(props.onDelete).toHaveBeenCalledOnce();
});
