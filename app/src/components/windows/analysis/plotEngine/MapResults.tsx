import { useMemo, type Dispatch, type SetStateAction } from 'react';
import { ExportMenu, useCsvExport } from '../../../ui/ExportMenu.js';
import { csvFromRows, ResultsGrid, ResultsSection, type ResultsColumn } from '../../../ui/ResultsSection.js';
import { surfaceColumns, surfaceRows } from './resultTable.js';
import type { SurfaceResult } from './surfaceRunner.js';
import type en from '../../../../constants/locales/en.js';
import type { Palette } from '../../../../constants/colorPalettes.js';

type Row = { x: number; y: number; z: number };
type Props = {
    c: Palette; t: typeof en; design: { name?: string }; result: SurfaceResult | null;
    titles: { x: string; y: string; z?: string }; fileSuffix: string;
    open: boolean; setOpen: Dispatch<SetStateAction<boolean>>; pending?: boolean;
};

/** Create a row per grid point only when the table or an export needs them. */
export function MapResults({ c, t, design, result, titles, fileSuffix, open, setOpen, pending }: Props) {
    const dt = t.dataTable;
    const columns = (surfaceColumns(t, result) as ResultsColumn<Row>[]).map(column => ({
        ...column, label: titles[column.key as keyof Row] ?? column.label,
    }));
    const count = result?.ok ? result.x.length * result.y.length : 0;
    const rows = useMemo(() => open ? surfaceRows(result) as Row[] : null, [result, open]);
    const csv = useCsvExport(
        () => csvFromRows(columns, rows ?? surfaceRows(result) as Row[]),
        () => `${(design.name || 'design').replace(/[^\w.-]+/g, '_')}_${fileSuffix}.csv`,
    );
    return <ResultsSection c={c} label={dt.results} count={count} countLabel={dt.rowCount} pending={pending}
        open={open} setOpen={setOpen} actions={
            <ExportMenu c={c} enabled={count > 0} {...csv} labels={{
                export: dt.export, copyCsv: dt.copyCsv, saveCsv: dt.saveCsv,
                copied: dt.csvCopied, saved: dt.csvSaved,
            }} />
        }>
        {rows && <ResultsGrid columns={columns} rows={rows} c={c} />}
    </ResultsSection>;
}
