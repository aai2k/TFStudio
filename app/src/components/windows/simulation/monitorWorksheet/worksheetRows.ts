type OptionalMeasurement = number | 'Infinity' | null;

/** Row fields read from the Monitor Worksheet response. The JSON carries infinite errors as strings. */
export interface MonitorWorksheetRow {
    step: number;
    chip: number;
    onChip: number;
    material: string;
    lambda: number;
    signal: number;
    turningPoints: number;
    amplitude: OptionalMeasurement;
    swingIn: number;
    swingOut: number;
    cutoffRatio: OptionalMeasurement;
    terminationErrNm: OptionalMeasurement;
    crystalNm: number | null;
    initialLevel: OptionalMeasurement;
    poor: boolean;
    strategy: 'time' | 'turning' | 'level';
    thickness: number;
    xCut: number;
    curve: { x: number[]; y: number[]; thickness: number[] } | null;
}

const pct = (value: OptionalMeasurement) => (value == null ? null : Number(value) * 100);

/** The rows the table displays, with signals as percentages and the material's name and id. */
export function worksheetRows(rows: readonly MonitorWorksheetRow[], matNames?: Readonly<Record<string, string>>) {
    return rows.map(row => ({
        step: row.step,
        chip: row.chip,
        onChip: row.onChip,
        material: matNames?.[row.material] || row.material,
        materialId: row.material,
        lambda: row.lambda,
        signal: pct(row.signal),
        turningPoints: row.turningPoints,
        amplitude: pct(row.amplitude),
        swingIn: pct(row.swingIn),
        swingOut: pct(row.swingOut),
        cutoffRatio: row.cutoffRatio,
        terminationErrNm: row.terminationErrNm,
        // A quartz monitor is set in kilo-angstroms.
        crystal: row.crystalNm != null ? row.crystalNm / 100 : null,
        initialLevel: pct(row.initialLevel),
        poor: row.poor,
        strategy: row.strategy,
    }));
}

export type WorksheetDisplayRow = ReturnType<typeof worksheetRows>[number];
