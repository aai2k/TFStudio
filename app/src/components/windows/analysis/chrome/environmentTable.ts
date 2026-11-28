/**
 * The results table of a window that draws every environment at once, All in
 * its Environment droplist (environmentChoice.js): each environment's rows in
 * turn, after a column naming the environment.
 *
 * `tables` are `{ env, table }`, `env` the environment, `{ number, label }`,
 * and `table` the window's own `{ columns, rows }` for it, null where there is
 * nothing to list; the columns are the same in every environment. `label`
 * heads the new column, t.environments.environment. Null when no environment
 * has a table.
 */
type Table<Column, Row> = { columns: readonly Column[]; rows: readonly Row[] };
type Entry<Column, Row> = { env: { label: string }; table: Table<Column, Row> | null | undefined };

export function environmentTable<Column, Row extends object>(tables: readonly Entry<Column, Row>[], label: string) {
    const listed = tables.filter((entry): entry is Entry<Column, Row> & { table: Table<Column, Row> } => Boolean(entry.table));
    if (!listed.length) return null;
    return {
        columns: [{ key: 'env', label, align: 'left' }, ...listed[0]!.table.columns],
        rows: listed.flatMap(({ env, table }) => table.rows.map(row => ({ env: env.label, ...row }))),
    };
}
