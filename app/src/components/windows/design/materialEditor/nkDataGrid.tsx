import { useState, type CSSProperties, type RefObject } from 'react';
import { parseNumberStrict } from '../../../../utils/misc/numberParsing.js';
import { Spreadsheet, ROW_HEIGHT } from '../../../ui/grid/Spreadsheet.js';
import { spreadsheetHistory } from '../../../ui/grid/spreadsheetKeys.js';
import { ResizeBar } from '../../../ui/resizeBar.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { ActionButton } from '../../analysis/chrome/controls.js';
import { MaterialNumber } from './MaterialNumber.js';
import { materialField, type EditorColors } from './materialEditorUI.js';
import { cellText, type NkRow } from './nkTable.js';
import { useNkSheet, type SheetProps } from './useNkSheet.js';
import type en from '../../../../constants/locales/en.js';

type Props = SheetProps & {
    c: EditorColors; me: typeof en.materialEditor; ce: typeof en.curveEditor; lambdaAxis: string;
    cellWarning: (row: NkRow, key: string) => string | null;
    height: number | null; onHeightChange: (height: number) => void;
};
type Sheet = ReturnType<typeof useNkSheet>;

const strip: CSSProperties = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 5 };

function ReduceRows({ sheet, props, close }: { sheet: Sheet; props: Props; close: () => void }) {
    const { c, me, ce } = props;
    const [value, setValue] = useState(String(Math.min(100, sheet.rows.length - 1)));
    const size = parseNumberStrict(value);
    const valid = Number.isInteger(size) && size >= 2 && size < sheet.rows.length;
    const apply = () => { if (valid) { sheet.actions.reduce(size); close(); } };
    return <div style={{ ...strip, padding: 8, background: c.panel, borderRadius: 4 }}>
        <label style={strip}>{me.rowsToKeep}
            <MaterialNumber c={c} label={me.rowsToKeep} autoFocus integer min={2} max={sheet.rows.length - 1}
                style={{ ...materialField(c), width: 84 }} value={value} onChange={setValue}
                onKeyDown={e => {
                    if (e.key === 'Enter') { e.preventDefault(); apply(); }
                    if (e.key === 'Escape') { e.stopPropagation(); close(); }
                }} />
        </label>
        <span style={{ color: c.textDim }}>/ {sheet.rows.length}</span>
        <ActionButton c={c} label={me.reduce} disabled={!valid} onClick={apply}/>
        <ActionButton c={c} label={ce.cancel} onClick={close}/>
        <small style={{ flexBasis: '100%', color: c.textDim }}>{me.reduceHint}</small>
    </div>;
}

function headings(sheet: Sheet, { lambdaAxis, c }: Props, ref: RefObject<HTMLTableSectionElement | null>) {
    const { columns } = sheet.grid;
    const select = (key: string) => key === '#' ? sheet.actions.selectAll() : sheet.actions.selectColumn(key);
    return <thead ref={ref} style={{ position: 'sticky', top: 0, background: c.panel, zIndex: 1 }}>
        <tr>{['#', ...columns].map(key => (
            <th key={key} style={{ padding: 0, borderRight: '1px solid ' + c.border }}>
                <button type="button" onClick={() => select(key)} style={{
                    cursor: 's-resize', width: '100%', padding: '4px 6px', border: 0, textAlign: 'right',
                    background: 'transparent', color: c.textDim, fontSize: 11, fontWeight: 600,
                }}>{key === 'lam' ? lambdaAxis : key}</button>
            </th>
        ))}<th/></tr>
    </thead>;
}

function SheetTools({ sheet, props }: { sheet: Sheet; props: Props }) {
    const { c, ce, me } = props;
    const { actions, rows, multiple, sel, pasteProblem } = sheet;
    const [reducing, setReducing] = useState(false);
    const closeReduction = () => {
        setReducing(false);
        sel.tableRef.current?.focus({ preventScroll: true });
    };
    return <>
        <div style={strip}>
            <ActionButton c={c} onClick={actions.add} label={me.addRow}>{tablerIcon('plus', 13)}</ActionButton>
            {rows.length > 1 && <ActionButton c={c} onClick={actions.sort} label={me.sortRows}/>}
            {!!rows.length && <ActionButton c={c} onClick={actions.zeroK} label="k = 0" title={me.zeroK}/>}
            {rows.length > 2 && <ActionButton c={c} onClick={() => setReducing(!reducing)} label={me.reduceRows}/>}
            <ActionButton c={c} onClick={actions.deleteRows} disabled={!sel.focusCell} label={ce.deleteRows}/>
            <div style={{ display: 'flex', gap: 5, marginInlineStart: 'auto', paddingInlineEnd: 8 }}>
                <ActionButton c={c} onClick={actions.undo} disabled={!sheet.canUndo} label={ce.undo}/>
                <ActionButton c={c} onClick={actions.redo} disabled={!sheet.canRedo} label={ce.redo}/>
            </div>
        </div>
        {reducing && rows.length > 2 && <ReduceRows sheet={sheet} props={props} close={closeReduction}/>}
        {pasteProblem
            ? <small role="alert" style={{ color: '#ef5350' }}>{pasteProblem === 'mismatch'
                ? me.pasteMismatch : me.pasteInvalidNumber(pasteProblem.row, pasteProblem.column)}</small>
            : <small style={{ color: c.textDim }}>{rows.length ? (multiple ? me.fillSelectionHint : me.selectCellsHint) : me.noRows}</small>}
    </>;
}

export function NKDataGrid(props: Props) {
    const { c, ce, height, onHeightChange } = props;
    const sheet = useNkSheet(props);
    const { grid, rows, actions } = sheet;
    const widths = [42, ...grid.columns.map(() => null), 24];
    return <div onKeyDown={spreadsheetHistory(actions)} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <SheetTools sheet={sheet} props={props}/>
        <Spreadsheet editor={sheet} c={c} rows={rows} grid={grid} layout={{ widths, minWidth: 0 }}
            fillTip={ce.fillHandleTip} renderHead={ref => headings(sheet, props, ref)}
            cellText={cellText} problem={props.cellWarning} {...sheet.clipboard}
            paneStyle={{ maxHeight: height ?? 240, overflowX: 'hidden', border: '1px solid ' + c.border, borderRadius: 3 }}
            trailing={i => <button type="button" title={ce.deleteRows} tabIndex={-1}
                style={{ color: c.textDim, cursor: 'pointer', border: 0, background: 'transparent', padding: 2 }}
                onClick={() => actions.deleteOne(i)}>{tablerIcon('trash', 13)}</button>}
            below={ref => rows.length > 0 && <ResizeBar c={c} boxRef={ref} minHeight={4 * ROW_HEIGHT} onHeightChange={onHeightChange}/>}/>
    </div>;
}
