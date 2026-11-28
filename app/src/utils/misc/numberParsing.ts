// Number parsing utilities
// Handles commas, dots, and scientific notation (both 'e' and 'E')

// Normalize thousands/decimal separators to a JS-parseable form:
//  - single comma, no dot   → comma is the decimal ("1,5" → "1.5")
//  - many commas, no dot     → US thousands grouping, strip commas
//  - many dots, no comma     → EU thousands grouping, strip dots
//  - both present            → the separator appearing LAST is the decimal, the
//                              other is grouping (handles US "1,000.5" and
//                              EU "1.000,5" → 1000.5)
// A string that matches none of these is returned unchanged.
const _normalizeSeparators = (str: string) => {
    const dotCount = (str.match(/\./g) || []).length;
    const commaCount = (str.match(/,/g) || []).length;
    if (commaCount === 1 && dotCount === 0) return str.replace(',', '.');
    if (commaCount > 1 && dotCount === 0) return str.replace(/,/g, '');
    if (dotCount > 1 && commaCount === 0) return str.replace(/\./g, '');
    if (commaCount > 0 && dotCount > 0) {
        return str.lastIndexOf(',') > str.lastIndexOf('.')
            ? str.replace(/\./g, '').replace(/,/g, '.')   // EU: dot=thousands, comma=decimal
            : str.replace(/,/g, '');                      // US: comma=thousands, dot=decimal
    }
    return str;
};

// Whether a string uses a separator as thousands grouping, by the same reading
// _normalizeSeparators applies: one mark repeated, or both marks present.
const _usesGrouping = (str: string) => {
    const dotCount = (str.match(/\./g) || []).length;
    const commaCount = (str.match(/,/g) || []).length;
    return dotCount > 1 || commaCount > 1 || (dotCount > 0 && commaCount > 0);
};

// A number written with grouping: one to three digits, then groups of exactly
// three behind the grouping mark, then an optional decimal part behind the
// other mark ("1,000,000", "1.000,5", "1,000.5").
const _GROUPED = /^[-+]?\d{1,3}([.,])\d{3}(?:\1\d{3})*(?:(?!\1)[.,]\d*)?(?:[eE][-+]?\d+)?$/;

// Repeated separators that are not grouping in threes: a typo such as "550..5"
// or a list such as "0,5,1". Read as grouping they would become 5505 or 51.
const _malformedGrouping = (str: string) => _usesGrouping(str) && !_GROUPED.test(str);

/**
 * Parse a number string that may contain:
 * - Comma or dot as decimal separator
 * - Scientific notation with 'e' or 'E' (1.2e-3, 1.2E-3)
 * - Leading/trailing whitespace
 *
 * Examples:
 * - "1.5" → 1.5
 * - "1,5" → 1.5
 * - "1.2e-3" → 0.0012
 * - "1.2E-3" → 0.0012
 * - "1,2e-3" → 0.0012
 * - "-3.14" → -3.14
 * - "-3,14" → -3.14
 *
 * @param {string|number} value - The value to parse
 * @returns {number} Parsed number, or 0 if invalid
 */
export const parseNumber = (value: unknown): number => {
    // If already a number, return it
    if (typeof value === 'number') {
        return isNaN(value) || !isFinite(value) ? 0 : value;
    }

    // If not a string, try to convert
    if (typeof value !== 'string') {
        const num = Number(value);
        return isNaN(num) || !isFinite(num) ? 0 : num;
    }

    // Trim whitespace
    let str = value.trim();

    // If empty, return 0
    if (!str) return 0;

    str = _normalizeSeparators(str);

    // Scientific notation: parseFloat only understands lowercase 'e' (1.2E-3 → 1.2e-3).
    str = str.replace(/E/g, 'e');

    const num = parseFloat(str);
    return isNaN(num) || !isFinite(num) ? 0 : num;
};

/**
 * The same separators as parseNumber, but a value that is not a number reads as
 * NaN instead of 0.
 *
 * Use this wherever an empty or half-typed cell has to be skipped rather than
 * taken as a real zero: a blank n in a data grid is a row still being entered,
 * not a material with an index of nothing. Repeated separators count as
 * thousands grouping only in groups of three, so a typo such as "550..5" or a
 * list such as "0,5,1" is refused rather than read as 5505 or 51.
 *
 * @param {string|number} value
 * @returns {number} the value, or NaN
 */
export const parseNumberStrict = (value: unknown): number => {
    if (typeof value === 'number') return value;
    if (typeof value !== 'string') return Number(value);
    const trimmed = value.trim();
    if (_malformedGrouping(trimmed)) return NaN;
    const text = _normalizeSeparators(trimmed).replace(/E/g, 'e');
    return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/.test(text) ? Number(text) : NaN;
};

/**
 * Validate if a string is a valid number input
 * Returns true if the input can be parsed as a valid number
 * Allows partial inputs during typing (e.g., "-", "1.", "1.2e-")
 *
 * @param {string} value - The value to validate
 * @returns {boolean} True if valid or partial valid input
 */
export const isValidNumberInput = (value: unknown): boolean => {
    let result;

    if (!value || typeof value !== 'string') {
        result = false;
    } else {
        const trimmed = value.trim();

        // Allow partial inputs during typing
        // These are valid intermediate states:
        // "-" (typing negative number)
        // "." or "," (typing decimal)
        // "1." or "1," (decimal point entered)
        // "1e" or "1E" (starting exponent)
        // "1e-" or "1E-" (negative exponent started)
        // "1.2e" or "1,2E" (exponent started)
        const isSoleSignOrSeparator = trimmed === '-' || trimmed === '+' || trimmed === '.' || trimmed === ',';
        const endsInSeparatorOrExponent = trimmed.endsWith('.') || trimmed.endsWith(',') || /[eE][-+]?$/.test(trimmed);
        const isIntermediateState = isSoleSignOrSeparator || endsInSeparatorOrExponent;

        // Check for obviously invalid characters
        // Valid: digits, one decimal separator (. or ,), minus sign, e/E for exponent
        const validChars = /^[-+]?[\d.,]*[eE]?[-+]?\d*$/;

        if (!trimmed) {
            result = false;
        } else if (!validChars.test(trimmed)) {
            result = false;
        } else if (isIntermediateState) {
            result = true;
        } else {
            // Try to parse - if it results in a valid number, it's valid
            result = isFinite(parseNumber(trimmed));
        }
    }

    return result;
};

/**
 * Check if input contains invalid/restricted symbols for number entry
 * @param {string} value - The value to check
 * @returns {boolean} True if contains invalid symbols
 */
export const hasInvalidSymbols = (value: unknown): boolean => {
    if (!value || typeof value !== 'string') return false;

    // Allow: digits (0-9), decimal separators (. or ,), minus/plus signs, e/E for scientific notation, whitespace
    const validPattern = /^[\d.,\s+\-eE]*$/;
    return !validPattern.test(value);
};
