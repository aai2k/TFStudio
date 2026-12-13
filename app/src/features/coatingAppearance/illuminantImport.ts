import { X_UNITS, xToNm } from '../../utils/io/spectrumTable.js';
import { sniffLayout } from '../../utils/io/spectrumTable/layoutSniff.js';
import { parseNumber, splitFields } from '../../utils/io/spectrumTable/numberParsing.js';
import { RANGE_MIN, RANGE_MAX } from '../../utils/physics/colorimetry/tables.js';
import { resolveSourceSpec } from '../../utils/physics/spectralWeightings.js';
import { appearanceWavelengths, type ImportedIlluminant } from './illuminants.js';

type FileProblem = 'illuminantFileFormat' | 'illuminantFileUnits' | 'illuminantFileRange' | 'illuminantFilePower';

export class IlluminantFileError extends Error {
    constructor(readonly code: FileProblem) {
        super(code);
    }
}

const wavelengthHeader = /^(?:wavelength|lambda|λ|wl)(?=$|[\s_[(,;])/i;

function wavelengthUnit(header: string, delimiter: string) {
    // Whitespace-delimited headings can contain a unit in brackets after the first word.
    const label = delimiter === ' '
        ? header.replace(wavelengthHeader, '').match(/^(?:_\S+|\s*[(\[][^)\]]+[\])])/)?.[0] ?? ''
        : splitFields(header, delimiter)[0]!.replace(wavelengthHeader, '');
    const unit = label.trim().replace(/^[_[(]+|[\])]$/g, '').trim();
    if (!unit || /^(?:nm|nanomet(?:er|re)s?)$/i.test(unit)) return X_UNITS.NM;
    if (/^(?:[µμu]m|micromet(?:er|re)s?|microns?)$/i.test(unit)) return X_UNITS.UM;
    throw new IlluminantFileError('illuminantFileUnits');
}

function spdRow(line: string, delimiter: string, decimal: string): [number, number] {
    const fields = splitFields(line, delimiter);
    if (fields.length !== 2 || line.includes('%')) throw new IlluminantFileError('illuminantFileFormat');
    const wavelength = parseNumber(fields[0], decimal), power = parseNumber(fields[1], decimal);
    if (!Number.isFinite(wavelength) || wavelength <= 0) throw new IlluminantFileError('illuminantFileFormat');
    if (!Number.isFinite(power) || power < 0) throw new IlluminantFileError('illuminantFilePower');
    return [wavelength, power];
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

export function parseIlluminantFile(text: string, name: string): ImportedIlluminant {
    const lines = text.split(/\r\n?|\n/).map(line => line.trim()).filter(line => line && !/^(?:#|\/\/)/.test(line));
    const header = wavelengthHeader.test(lines[0] ?? '') ? lines.shift()! : '';
    const { delimiter, decimal } = sniffLayout(lines.slice(0, 2000));
    const unit = wavelengthUnit(header, delimiter);
    const rows = lines.map(line => {
        const [wavelength, power] = spdRow(line, delimiter, decimal);
        const nm = xToNm(wavelength, unit);
        if (!Number.isFinite(nm)) throw new IlluminantFileError('illuminantFileFormat');
        return [nm, power];
    });
    const { sampler, lamMin, lamMax, rawTable } = resolveSourceSpec({ id: 'custom', table: rows });
    if (rawTable?.some(([nm], i) => i > 0 && nm === rawTable[i - 1]![0])) {
        throw new IlluminantFileError('illuminantFileFormat');
    }
    if (rows.length < 2 || lamMin > RANGE_MIN || lamMax < RANGE_MAX) {
        throw new IlluminantFileError('illuminantFileRange');
    }
    const sampled = projectPower(rawTable ?? [], sampler);
    const peak = Math.max(...sampled);
    if (!(peak > 0) || !Number.isFinite(peak)) throw new IlluminantFileError('illuminantFilePower');
    return { name, power: sampled.map(power => power / peak) };
}
