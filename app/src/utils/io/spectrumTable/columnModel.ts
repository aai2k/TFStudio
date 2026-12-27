/**
 * Turning parsed fields into columns: which of them repeat the wavelength axis,
 * which sample each belongs to, and what each one measures.
 *
 * A file may carry one wavelength column per sample, as Cary does, so "column
 * two onwards is data" is not enough; grouping the columns is what tells a
 * measurement from a repeated axis.
 */

import { X_UNITS } from './constants.ts';
import {
    detectXUnit, guessXUnitFromRange, detectQuantity, detectPolarizedQuantity, detectIsPercent, isAbsorbanceHeader, isAxisHeading,
} from './headerHeuristics.ts';
import { groupSampleName } from './headerLayout.ts';

function isMonotonic(values: number[]) {
    if (values.length < 2 || values.some(value => !Number.isFinite(value))) return false;
    let nondecreasing = true, nonincreasing = true, changed = false;
    for (let i = 1; i < values.length; i++) {
        if (values[i]! < values[i - 1]!) nondecreasing = false;
        if (values[i]! > values[i - 1]!) nonincreasing = false;
        if (values[i] !== values[i - 1]) changed = true;
    }
    return changed && (nondecreasing || nonincreasing);
}

function isRepeatedX(values: number[], primaryX: number[]) {
    if (values.length !== primaryX.length || !isMonotonic(values)) return false;
    return values.every((value, index) => {
        const reference = primaryX[index]!;
        if (!Number.isFinite(value) || !Number.isFinite(reference)) return false;
        return Math.abs(value - reference) <= Math.max(1e-9, 1e-7 * Math.max(1, Math.abs(reference)));
    });
}

/**
 * Which column is the wavelength axis.
 *
 * The first column while it runs one way, which is what an axis does. An
 * imaging ellipsometer opens with the region index instead, repeated once per
 * region, and puts the wavelength third; there a name decides.
 *
 * Reading the first column before the names matters for a file with no name
 * row, where a metadata line above the numbers is read as one. `X axis mode:
 * Wavelengths` would otherwise hand the axis to whichever column that line
 * lined up with, and the counts of an Ocean Optics scan became its wavelengths.
 */
const X_AXIS_LABEL = /wavelength|lambda|λ|\benergy\b|wavenumber/i;

// A header can carry more names than the rows have columns, and a name past
// the last column has no numbers to be an axis of.
function primaryXIndex(columnNames: string[], allValues: number[][] = []) {
    if (isMonotonic(allValues[0] || [])) return 0;
    const named = (columnNames || []).findIndex(name => X_AXIS_LABEL.test(name || ''));
    return named > 0 && named < allValues.length ? named : 0;
}

/**
 * One descriptor per Y column, each pointing at the X column it belongs to.
 *
 * A file may repeat its wavelength column once per sample, as Cary does. Those
 * repeats are not curves: each one opens a new group, and the columns after it
 * measure against it rather than against the first column. A column before the
 * primary axis measures against the primary axis.
 */
type Descriptor = { index: number; baseName: string; unit: string; sampleName: string; xIndex: number; x: number[]; xUnit: string; values: number[] };

function columnDescriptors({
    nCols, allValues, headerText, columnNames, columnUnits, sampleNames, primaryX = 0,
}: { nCols: number; allValues: number[][]; headerText: string; columnNames: string[]; columnUnits: string[]; sampleNames: string[]; primaryX?: number }): Descriptor[] {
    const x = allValues[primaryX]!;
    const xIndices = [primaryX];
    for (let index = 0; index < nCols; index++) {
        if (index !== primaryX && isRepeatedX(allValues[index]!, x)) xIndices.push(index);
    }
    xIndices.sort((left, right) => left - right);
    const descriptors = [];
    for (let index = 0; index < nCols; index++) {
        if (xIndices.includes(index)) continue;
        const xIndex = xIndices.filter(candidate => candidate < index).at(-1) ?? primaryX;
        const groupEnd = xIndices[xIndices.indexOf(xIndex) + 1] ?? nCols;
        descriptors.push({
            index,
            baseName: columnNames[index] || `Column ${index + 1}`,
            unit: columnUnits[index] || '',
            sampleName: groupSampleName(sampleNames, xIndex, groupEnd),
            xIndex,
            x: allValues[xIndex]!,
            xUnit: columnXUnit(columnUnits[xIndex], columnNames[xIndex], headerText, allValues[xIndex]!),
            values: allValues[index]!,
        });
    }
    return descriptors;
}

/** A title like "Filter 1550 nm" can mention a different unit from the axis. */
function columnXUnit(unit: string | undefined, name: string | undefined, headerText: string, values: number[]) {
    const heading = name && isAxisHeading(name) ? name : undefined;
    for (const label of [unit, heading, headerText]) {
        if (!label) continue;
        const declared = detectXUnit(label);
        if (declared !== X_UNITS.UNKNOWN) return declared;
    }
    return guessXUnitFromRange(values);
}

function buildColumn({ index, name, baseName, unit, sampleName, xIndex, x, xUnit, values, hasColumnNames, headerText }: Descriptor & { name: string; hasColumnNames: boolean; headerText: string }) {
    const hdr = `${headerText}\n${baseName}`;
    const rawCounts = /^\[?counts?\]?$/i.test(unit.trim());
    // ADAP tags these rows SE and writes tan Ψ and cos Δ under PSI and DELTA.
    const adap = /^\s*SE\s+PSI\s+DELTA\s*$/im.test(headerText) && /^\s*AOI[\t ]+\d/im.test(headerText);
    const isAbsorbance = isAbsorbanceHeader(baseName) || (!hasColumnNames && isAbsorbanceHeader(headerText));
    const percentText = unit ? `${baseName} ${unit}` : hdr;
    // A heading that names its polarization with its quantity, such as Rs, is
    // read before the whole header, whose other columns would otherwise decide
    // what this one holds.
    const polarized = detectPolarizedQuantity(baseName);
    const quantity = rawCounts ? null : (polarized?.quantity || detectQuantity(baseName) || detectQuantity(unit)
        || detectQuantity(headerText, { angular: false }));
    const angular = quantity === 'PSI' || quantity === 'DEL';
    const inDegrees = /(?:\(\s*(?:deg|°)\s*\)|\[\s*(?:deg|°)\s*\])/i.test(baseName)
        || /^\s*\[?(?:deg|°)\]?\s*$/i.test(unit);
    return {
        index,
        name,
        unit,
        sampleName,
        xIndex,
        x,
        xUnit,
        values: adap && quantity === 'PSI' ? values.map(value => Math.atan(value) * 180 / Math.PI) : values,
        quantity,
        pol: polarized?.pol ?? null,
        rawCounts,
        cosDelta: adap && quantity === 'DEL' ? true : (inDegrees ? false : undefined),
        isPercent: angular || isAbsorbance || rawCounts ? false : detectIsPercent(percentText, values),
        isAbsorbance,
    };
}

export { buildColumn, columnDescriptors, columnXUnit, primaryXIndex };
