/**
 * What the status bar's monitors can read, and the readings.
 *
 * The tables below say which quantities a monitor can have, in which unit and with how many
 * decimals. A reading is a merit row evaluated on the design, which the backend does; this
 * file holds no physics.
 */
type MonitorMeta = { mode: string; unit: string; decimals: number; phase?: boolean; level?: boolean; frontOnly?: boolean; noPol?: boolean; noGeometry?: boolean };
export const DIRECT_MONITOR_META: Record<string, MonitorMeta> = {
    GD:       { mode: 'point', unit: 'fs', decimals: 3, phase: true },
    GDT:      { mode: 'point', unit: 'fs', decimals: 3, phase: true },
    GDD:      { mode: 'point', unit: 'fs2', decimals: 3, phase: true },
    GDDT:     { mode: 'point', unit: 'fs2', decimals: 3, phase: true },
    TOD:      { mode: 'point', unit: 'fs3', decimals: 3, phase: true },
    TODT:     { mode: 'point', unit: 'fs3', decimals: 3, phase: true },
    GDFLAT:   { mode: 'band', unit: 'fs', decimals: 3, phase: true, level: true },
    GDTFLAT:  { mode: 'band', unit: 'fs', decimals: 3, phase: true, level: true },
    GDDFLAT:  { mode: 'band', unit: 'fs2', decimals: 3, phase: true, level: true },
    GDDTFLAT: { mode: 'band', unit: 'fs2', decimals: 3, phase: true, level: true },
    TODFLAT:  { mode: 'band', unit: 'fs3', decimals: 3, phase: true, level: true },
    TODTFLAT: { mode: 'band', unit: 'fs3', decimals: 3, phase: true, level: true },
    EFMX:     { mode: 'point', unit: 'none', decimals: 4, frontOnly: true },
    PSI:      { mode: 'point', unit: 'deg', decimals: 3, frontOnly: true, noPol: true },
    DEL:      { mode: 'point', unit: 'deg', decimals: 3, frontOnly: true, noPol: true },
    PR:       { mode: 'point', unit: 'deg', decimals: 3, phase: true },
    PT:       { mode: 'point', unit: 'deg', decimals: 3, phase: true },
    MXWT:     { mode: 'band', unit: 'nm', decimals: 2 },
    MXWR:     { mode: 'band', unit: 'nm', decimals: 2 },
    MXWA:     { mode: 'band', unit: 'nm', decimals: 2 },
    MNWT:     { mode: 'band', unit: 'nm', decimals: 2 },
    MNWR:     { mode: 'band', unit: 'nm', decimals: 2 },
    MNWA:     { mode: 'band', unit: 'nm', decimals: 2 },
    TT:       { mode: 'fact', unit: 'nm', decimals: 2, noGeometry: true },
    STR:      { mode: 'fact', unit: 'newtonPerM', decimals: 2, noGeometry: true },
    MNT:      { mode: 'layers', unit: 'nm', decimals: 3, noGeometry: true },
    MXT:      { mode: 'layers', unit: 'nm', decimals: 3, noGeometry: true },
};

export const FACT_MONITOR_META: Record<string, { unit: string; decimals: number }> = {
    layerCount:       { unit: 'none', decimals: 0 },
    totalThickness:   { unit: 'nm', decimals: 2 },
    materialCount:    { unit: 'none', decimals: 0 },
    minThickness:     { unit: 'nm', decimals: 3 },
    maxThickness:     { unit: 'nm', decimals: 3 },
};

export const DERIVED_MONITOR_META: Record<string, { unit: string; decimals: number }> = {
    fwhm:     { unit: 'nm', decimals: 2 },
    edgeLeft: { unit: 'nm', decimals: 2 },
    edgeRight:{ unit: 'nm', decimals: 2 },
};

// The step flag a monitor searches a band for its peak at, and scans a FWHM or
// edge monitor's band at: 0.1 nm (operandModel.js extremumStepNm), ten times
// finer than a merit row's default. The status bar works its monitors out on
// the analysis worker and follows a run four times a second, so the cost,
// which grows with the width of the band, never holds up the interface.
export const MONITOR_FLAG = 2;

// The reading of one monitor on a design. The backend's statusMonitors operation works
// the readings out; where it is not there the status bar shows none.
export function computeMonitor() {
    return null;
}
