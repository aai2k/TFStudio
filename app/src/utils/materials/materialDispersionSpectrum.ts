import type { DispersionSpectrum } from '../../components/windows/analysis/materialDispersion/useDispersionMaterial.js';
import type { ResultsColumn } from '../../components/ui/ResultsSection.js';
import type en from '../../constants/locales/en.js';

export type MaterialDispersionRow = { lambda: number | undefined; outside: string; phase: number;
    gd: number | null | undefined; gdd: number | null | undefined; cdc: number;
    tod: number | null | undefined; groupIndex: number | null | undefined };

/**
 * Bulk-material phase, GD, GDD, CDC and TOD over a range of wavelengths for a
 * slab of one material, as the Material Dispersion window plots and tabulates
 * them and the API's materialDispersion returns them.
 */

import { chromaticDispersionCoefficient } from '../physics/thinFilmMath.js';
import { toSignificantFigures } from '../math/significantFigures.js';

// The spectrum itself, `{ lambda, values, materialName, knotSamples, invalid, model, phaseModel,
// phaseContinuousOrder }`, is the backend's (the `materialDispersion` analysis): the phase, GD,
// GDD, TOD and group index of a slab of the material on a grid of 2000 steps over the range,
// never finer than 0.2 nm, with a sample on each table knot in range. `values` holds one result
// per wavelength of `lambda`, `knotSamples` the one-sided values at each knot, `invalid` the
// results that have no value. What is here words and tabulates it.

// CDC is GDD taken against wavelength, so its magnitude is set by the
// conversion rather than by the material, and the table writes it to
// significant figures rather than decimals.
const CDC_SIGNIFICANT_FIGURES = 5;

/**
 * One row per wavelength of `spectrum`: the wavelength, nm; `outside`, the
 * material's name where the value was taken outside its data, else ''; the
 * phase, degrees; GD, fs; GDD, fs²; CDC, fs/nm; TOD, fs³; and the group index.
 * A sample with no value has NaN in each.
 */
export function materialDispersionRows(spectrum: DispersionSpectrum): MaterialDispersionRow[] {
    return spectrum.values.map((value, index) => ({
        lambda: spectrum.lambda[index],
        outside: value.outsideRange ? spectrum.materialName : '',
        phase: value.valid ? (value.phaseRad as number) * 180 / Math.PI : NaN,
        gd: value.valid ? value.gdFs : NaN,
        gdd: value.valid ? value.gddFs2 : NaN,
        cdc: value.valid ? chromaticDispersionCoefficient(value.gddFs2 as number, spectrum.lambda[index] as number) : NaN,
        tod: value.valid ? value.todFs3 : NaN,
        groupIndex: value.valid ? value.groupIndex : NaN,
    }));
}

/**
 * The window's results table: its columns (materialDispersionColumns) and
 * materialDispersionRows.
 */
export function materialDispersionTable(spectrum: DispersionSpectrum | null, text: typeof en.gdgdd, lambdaAxis: string, outsideLabel: string) {
    if (!spectrum) return { columns: [], rows: [] };
    const outside = spectrum.values.some(value => value.outsideRange);
    return { columns: materialDispersionColumns(text, lambdaAxis, outsideLabel, outside), rows: materialDispersionRows(spectrum) };
}

/**
 * The columns of the window's results table, keyed as materialDispersionRows
 * and headed with `text` (t.gdgdd), `lambdaAxis` and `outsideLabel`. The
 * Outside column is there only when `outside`, a row having been taken
 * outside the material's data.
 */
export function materialDispersionColumns(text: typeof en.gdgdd, lambdaAxis: string, outsideLabel: string, outside: boolean): ResultsColumn<MaterialDispersionRow>[] {
    // Rows taken from outside the material's data are marked with the material,
    // the same name the plot's shaded band carries. The plot says which part of
    // the curve is not measurement; without this column a row copied out of the
    // table, or read from the exported file, would not.
    // The group index is a symbol and reads the same everywhere.
    return [
        { key: 'lambda', label: lambdaAxis, align: 'left', fmt: value => (value as number).toFixed(2) },
        ...(outside
            ? [{ key: 'outside', label: outsideLabel, align: 'left', fmt: (value: string) => value || '' } satisfies ResultsColumn<MaterialDispersionRow>]
            : []),
        { key: 'phase', label: text.phaseAxis, fmt: value => (value as number).toFixed(2) },
        { key: 'gd', label: text.gdAxis, fmt: value => (value as number).toFixed(3) },
        { key: 'gdd', label: text.gddAxis, fmt: value => (value as number).toFixed(3) },
        {
            key: 'cdc', label: text.cdcAxis,
            fmt: value => (Number.isFinite(value) ? toSignificantFigures(value, CDC_SIGNIFICANT_FIGURES) : ''),
        },
        { key: 'tod', label: text.todAxis, fmt: value => (value as number).toFixed(3) },
        { key: 'groupIndex', label: 'nᵧ', fmt: value => (value as number).toFixed(6) },
    ];
}
