import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import { CurveGrid } from './CurveGrid.js';
import { emptyTable } from './curveTable.js';
import { useCurveEditor } from './useCurveEditor.js';
import { editorLabels } from './editorLabels.js';

afterEach(cleanup);

function CurveSheet() {
    const ce = en.curveEditor;
    const initialTable = { ...emptyTable('weight'), rows: [[400, 1], [550, 2], [700, 3]] };
    const editor = useCurveEditor({ initialTable, ce, onApply: () => {} });
    return <CurveGrid editor={editor} labels={editorLabels(en, editor.table)} c={getPalette()} ce={ce}/>;
}

it('edits, navigates, selects a block and undoes changes through the shared spreadsheet', () => {
    const outerKey = vi.fn();
    render(<div onKeyDown={outerKey}><CurveSheet/></div>);
    const table = screen.getByRole<HTMLTableElement>('table');
    const shell = table.parentElement!.parentElement!;
    const cell = (i: number) => table.tBodies[0]!.rows[i]!.cells[2]!;
    fireEvent.mouseDown(cell(0), { button: 0 });
    fireEvent.mouseUp(document);
    fireEvent.keyDown(shell, { key: '5' });
    fireEvent.keyDown(within(cell(0)).getByRole('textbox'), { key: 'Enter' });
    expect(cell(0).textContent).toBe('5');
    expect(cell(1).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(shell, { key: 'ArrowDown', shiftKey: true });
    expect(table.querySelectorAll('[aria-selected=true]')).toHaveLength(2);
    outerKey.mockClear();
    fireEvent.keyDown(shell, { key: 'z', ctrlKey: true });
    expect(outerKey).not.toHaveBeenCalled();
    expect(cell(0).textContent).toBe('1');
});
