import { pointsFromTable } from '../../components/windows/dataExchange/curveEditor/curveApply.js';
import type { Table } from '../../components/windows/dataExchange/curveEditor/curveTable.js';
import { RANGE_MIN, RANGE_MAX } from '../../utils/physics/colorimetry/tables.js';
import { resolveSourceSpec } from '../../utils/physics/spectralWeightings.js';
import { appearanceWavelengths, type ImportedIlluminant } from './illuminants.js';

export type LampAttachment = ImportedIlluminant & { table: Table };
type FileProblem = 'illuminantFileFormat' | 'illuminantFileRange' | 'illuminantFilePower';

export class IlluminantFileError extends Error {
    constructor(readonly code: FileProblem) {
        super(code);
    }
}

// Macleod, 5th ed., Eqs. 12.1-3, p. 459. Integrate the source against
// linearly interpolated response functions on the Appearance grid. Include
// measured knots between nodes so a narrow line retains its area and centroid.
function projectPower(table: number[][], sample: (nm: number) => number) {
    const step = appearanceWavelengths[1]! - RANGE_MIN;
    const knots = table.filter(([nm]) => nm! > RANGE_MIN && nm! < RANGE_MAX && (nm! - RANGE_MIN) % step !== 0);
    for (const nm of appearanceWavelengths) knots.push([nm, sample(nm)]);
    knots.sort((a, b) => a[0]! - b[0]!);
    const scale = knots.reduce((max, row) => Math.max(max, row[1]!), 0);
    if (!(scale > 0)) throw new IlluminantFileError('illuminantFilePower');
    const power = appearanceWavelengths.map(() => 0);
    knots.forEach(([nm, value], i) => {
        const width = ((knots[i + 1]?.[0] ?? RANGE_MAX) - (knots[i - 1]?.[0] ?? RANGE_MIN)) / 2;
        const area = (value! / scale) * width / step;
        const position = (nm! - RANGE_MIN) / step;
        const left = Math.min(power.length - 2, Math.floor(position));
        const fraction = position - left;
        power[left] = power[left]! + area * (1 - fraction);
        power[left + 1] = power[left + 1]! + area * fraction;
    });
    // The color integrator gives the first and last nodes half weight.
    power[0] = 2 * power[0]!;
    power[power.length - 1] = 2 * power[power.length - 1]!;
    return power;
}

/** Keep the editor's original units and samples apart from the normalized render grid. */
export function illuminantFromTable(table: Table): LampAttachment {
    const rows = pointsFromTable(table);
    if (!table.source || rows.length !== table.rows.length || rows.some(([nm], i) => nm! <= 0 || nm === rows[i - 1]?.[0])) {
        throw new IlluminantFileError('illuminantFileFormat');
    }
    if (rows.some(([, power]) => power! < 0)) throw new IlluminantFileError('illuminantFilePower');
    const { sampler, lamMin, lamMax } = resolveSourceSpec({ id: 'custom', table: rows });
    if (rows.length < 2 || lamMin > RANGE_MIN || lamMax < RANGE_MAX) {
        throw new IlluminantFileError('illuminantFileRange');
    }
    const sampled = projectPower(rows, sampler);
    const peak = Math.max(...sampled);
    if (!(peak > 0) || !Number.isFinite(peak)) throw new IlluminantFileError('illuminantFilePower');
    return { name: table.source, table, power: sampled.map(power => power / peak) };
}
