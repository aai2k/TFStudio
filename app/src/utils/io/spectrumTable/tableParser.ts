// Delimited spectrum-table parser (see spectrumTable.js for the public API
// this backs).

import { X_UNITS } from './constants.ts';
import { parseNumber, splitFields } from './numberParsing.ts';
import { sniffLayout } from './layoutSniff.ts';
import {
    detectHeaderLayout, isDataMarkerLine, uniqueColumnNames,
} from './headerLayout.ts';
import { buildColumn, columnDescriptors, columnXUnit, primaryXIndex } from './columnModel.ts';
import { columnsUnderConditions } from './rowConditions.ts';

// How many non-empty lines are read to find the delimiter and the decimal mark.
const SNIFF_LINES = 2000;

// Failure/empty result shape shared by every early exit of parseSpectrumTable.
function emptyTable(error: string, extra: object = {}) {
    return {
        ok: false, error,
        delimiter: ',', decimal: '.',
        headerText: '', headerLines: [], nRows: 0, skippedRows: 0,
        xUnit: X_UNITS.UNKNOWN, x: [], columns: [], aoi: null, aois: [],
        pol: null, side: null,
        ...extra,
    };
}

// Polarization and incidence side, when a file states them in its header. Only
// a recognised value counts: a header that mentions the condition without
// naming one of these settings reads as absent, leaving the import panel's own
// setting untouched. A file cannot silently change a condition it never
// declared.
function headerPolarization(headerLines: string[]) {
    const AVERAGE = /^(?:avg|ave|average|mean|unpolari[sz]ed|natural|random)$/;
    for (const line of headerLines) {
        const hit = String(line || '').match(/\bpolari[sz]ation\b\s*[:=]?\s*([a-z]+)/i);
        if (!hit) continue;
        const value = hit[1]!.toLowerCase();
        if (value === 's' || value === 'p') return value;
        if (AVERAGE.test(value)) return 'avg';
    }
    return null;
}

// "front side" and "back side" name the side a measurement was taken from;
// "backside", written as one word, is a property of the sample ("backside
// polished") far more often than a statement about the measurement, so a
// separator is required.
function headerSide(headerLines: string[]) {
    for (const line of headerLines) {
        const text = String(line || '');
        const hit = text.match(/\b(front|back)[\s-]+side\b/i)
            || text.match(/\b(?:incidence|measurement)\s+side\b\s*[:=]?\s*(front|back)\b/i);
        if (hit) return hit[1]!.toLowerCase();
    }
    return null;
}

/**
 * Fields of one data row, or null if the line is not data.
 *
 * A data row is a wavelength followed by at least one value. Some instruments
 * tag every row with the measurement it belongs to, as ADAP does with
 * `uR 402.5238 0.0 0.237728 0.01`, so a leading non-numeric field is accepted
 * when everything after it is a number. That last part is what keeps prose out:
 * "Integration Time (sec): 1.0" has a non-numeric field after the first one.
 */
function dataRowFields(line: string, delimiter: string, decimal: string, allowTag = false) {
    if (!line.trim()) return null;
    const fields = splitFields(line, delimiter);
    if (fields.length >= 2
        && Number.isFinite(parseNumber(fields[0]!, decimal))
        && Number.isFinite(parseNumber(fields[1]!, decimal))) {
        return fields;
    }
    if (allowTag && fields.length >= 3
        && !Number.isFinite(parseNumber(fields[0]!, decimal))
        && fields.slice(1).every(field => Number.isFinite(parseNumber(field, decimal)))) {
        return fields.slice(1);
    }
    return null;
}

// Column count = the modal field count among data rows (robust to a stray
// ragged row).
function modalFieldCount(dataRows: string[][]) {
    const counts: Record<string, number> = {};
    for (const r of dataRows) counts[r.length] = (counts[r.length] || 0) + 1;
    return +Object.keys(counts).reduce((a, b) => counts[b]! > counts[a]! ? b : a);
}

/**
 * Where the numbers start, and whether the rows carry a leading tag.
 *
 * A marker line says where the header ends. Without one the first line holding
 * two numbers has to stand in, and a header full of numeric settings then puts
 * its own values into the spectrum: a PerkinElmer PEDS export opens with the
 * excitation wavelength and the scan range. The marker is only a hint, so a
 * file that closes with one rather than introducing its data with one still
 * imports. Row tags are the last reading tried, because "Wavelength,1,2,3" is a
 * header naming its samples by number, and taking it for a tag and three values
 * would eat the only line carrying the column names.
 */
function locateData(rawLines: string[], delimiter: string, decimal: string) {
    const markerIndex = rawLines.findIndex(isDataMarkerLine);
    const findFrom = (start: number, allowTag: boolean) => {
        for (let i = start; i < rawLines.length; i++) {
            if (dataRowFields(rawLines[i]!, delimiter, decimal, allowTag)) return i;
        }
        return -1;
    };
    const attempts: [number, boolean][] = markerIndex >= 0
        ? [[markerIndex + 1, false], [markerIndex + 1, true], [0, false], [0, true]]
        : [[0, false], [0, true]];
    for (const [start, allowTag] of attempts) {
        const firstData = findFrom(start, allowTag);
        if (firstData >= 0) return { firstData, allowTag };
    }
    return { firstData: -1, allowTag: false };
}

/**
 * Every data row from `firstData` on, and a count of the lines between them
 * that held none.
 *
 * A blank or comment line inside the block is stepped over rather than ending
 * it, because instruments append statistics footers, and those simply never
 * match a data row. The count matters: a Shimadzu export can alternate a value
 * row with an empty one, and losing half a measurement in silence is worse than
 * losing it loudly.
 */
function collectDataRows(rawLines: string[], firstData: number, delimiter: string, decimal: string, allowTag: boolean) {
    const dataRows: string[][] = [];
    let skippedRows = 0;
    let pendingSkips = 0;
    for (let i = firstData; i < rawLines.length; i++) {
        const row = dataRowFields(rawLines[i]!, delimiter, decimal, allowTag);
        if (row) {
            dataRows.push(row);
            skippedRows += pendingSkips;
            pendingSkips = 0;
        } else if (rawLines[i]!.trim() !== '' && !isDataMarkerLine(rawLines[i]!)) {
            pendingSkips++;
        }
    }
    return { dataRows, skippedRows };
}

/**
 * The header without the name of the label column, when the rows start with a
 * label the parser drops and the header names that column too: one name more
 * than the columns read. Left in, every name sits over its left neighbour's
 * numbers.
 *
 * A header split on spaces is left as it is. That line is as often a sentence,
 * such as ADAP's "Measured data written by ADAP", as a row of names.
 */
function withoutLabelName(layout: ReturnType<typeof detectHeaderLayout>, allowTag: boolean, nCols: number, delimiter: string) {
    if (!allowTag || delimiter === ' ' || layout.names.length !== nCols + 1) return layout;
    const drop = <T>(list: T[]) => (list.length === nCols + 1 ? list.slice(1) : list);
    return { ...layout, names: drop(layout.names), units: drop(layout.units), sampleNames: drop(layout.sampleNames) };
}

/**
 * Parse a delimited spectrum table.
 *
 * @param {string} text  raw file text
 * @param {object} [opts]
 *   opts.delimiter  force ',' | ';' | '\t' | ' '  (default: sniff)
 *   opts.decimal    force '.' | ','               (default: detect)
 * @returns {{
 *   ok: boolean, error?: string,
 *   delimiter: string, decimal: string,
 *   headerText: string, headerLines: string[], nRows: number,
 *   skippedRows: number,   lines inside the data block that held no row
 *   xUnit: string, x: number[],
 *   columns: Array<{ index:number, name:string, unit:string, sampleName:string,
 *     xIndex:number, x:number[], xUnit:string, values:number[],
 *     quantity:(string|null), isPercent:boolean, isAbsorbance:boolean }>
 * }}
 *
 * The first numeric column is X; every remaining numeric column is a Y
 * candidate. X is returned in the SOURCE unit (not yet converted) so callers
 * can show/override the detected unit; makeMeasuredCurve does the nm conversion.
 */
export function parseSpectrumTable(text: string, opts: { delimiter?: string; decimal?: string } = {}) {
    if (typeof text !== 'string' || text.trim() === '') {
        return emptyTable('Empty file');
    }

    const rawLines = text.replace(/\r\n?/g, '\n').split('\n');

    // Non-empty lines to read the delimiter and the decimal mark from; the
    // data block can start below a header of a hundred lines.
    const sample = rawLines.filter(l => l.trim()).slice(0, SNIFF_LINES);
    const { delimiter, decimal } = sniffLayout(sample, opts);

    const { firstData, allowTag } = locateData(rawLines, delimiter, decimal);
    if (firstData < 0) {
        return emptyTable('No numeric data rows found', { delimiter, decimal, headerLines: rawLines });
    }
    const headerLines = rawLines.slice(0, firstData)
        .filter(line => line.trim() !== '' && !isDataMarkerLine(line));
    if (headerLines.some(line => /^\s*Angle of Incidence\s*,\s*Psi\s*,\s*Delta\s*$/i.test(line))) {
        return emptyTable('Angle-only ellipsometry has no wavelength column', { delimiter, decimal, headerLines });
    }

    const { dataRows, skippedRows } = collectDataRows(rawLines, firstData, delimiter, decimal, allowTag);
    const nCols = modalFieldCount(dataRows);
    const layout = withoutLabelName(detectHeaderLayout(headerLines, delimiter, decimal, nCols), allowTag, nCols, delimiter);
    const { names: columnNames, units: columnUnits, sampleNames } = layout;
    const headerText = headerLines.join('\n');

    // Parse all columns first so later columns that repeat the primary X axis
    // can become sample boundaries instead of being offered as Y data.
    const allValues: number[][] = Array.from({ length: nCols }, () => []);
    for (const r of dataRows) {
        if (r.length < nCols) continue;        // skip ragged short rows
        for (let c = 0; c < nCols; c++) {
            const field = r[c]!;
            const value = parseNumber(field, decimal);
            allValues[c]!.push(value);
            // Keep the raw number for scale overrides. Only fill a missing column unit.
            if (field.endsWith('%') && Number.isFinite(value)) columnUnits[c] ||= '%';
        }
    }
    const primaryX = primaryXIndex(columnNames, allValues);
    const x = allValues[primaryX]!;

    const xUnit = columnXUnit(columnUnits[primaryX], columnNames[primaryX], headerText, x);

    const namedColumns = uniqueColumnNames(columnDescriptors({
        nCols, allValues, headerText, columnNames, columnUnits, sampleNames, primaryX,
    }));
    const builtColumns = namedColumns.map(column => buildColumn({
        ...column,
        hasColumnNames: columnNames.length > 0,
        headerText,
    }));
    const { columns, aois } = columnsUnderConditions(builtColumns, {
        headerLines, decimal, headerAois: layout.aois,
    });

    return {
        ok: true, delimiter, decimal, headerText, headerLines,
        nRows: x.length, skippedRows, xUnit, x, columns,
        aoi: aois.length === 1 ? aois[0] : null,
        aois,
        pol: headerPolarization(headerLines),
        side: headerSide(headerLines),
    };
}
