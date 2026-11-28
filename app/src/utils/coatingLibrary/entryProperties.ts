import type { CoatingEntry } from './types.js';
type Entry = CoatingEntry;

/**
 * The figures a coating family is read by, and what the backend is asked for to give them.
 *
 * What an engineer reads off each family is a list of [channel, statistic] pairs. Band
 * statistics (avg, min, max) are reported per design band. The rest describe the whole coating:
 * `center` and `fwhm` of the peak inside the band where the channel peaks, with the half-maximum
 * points found outside it; `notch-center` and `notch-width` of the dip, from the wavelengths where
 * T crosses 50%; `edge` where T crosses half its peak over the whole band envelope; `extinction`
 * the ratio of p to s transmittance. They are worked out by the backend (the analysis
 * `entryMetrics`, analysis/entry_metrics.rs), which a peak's centre and width read as the Central
 * wavelength and FWHM checks the claims use.
 */

import { entryDesign, totalThickness } from './entryModel.js';

export const PROPERTY_SETS: Record<string, string[][]> = {
    ar: [['R', 'avg'], ['R', 'max'], ['T', 'avg']],
    mirror: [['R', 'min'], ['R', 'avg'], ['A', 'avg']],
    edge: [['T', 'avg'], ['T', 'min'], ['T', 'max'], ['T', 'edge']],
    bandpass: [['T', 'max'], ['T', 'avg'], ['T', 'center'], ['T', 'fwhm']],
    notch: [['T', 'min'], ['T', 'avg'], ['T', 'notch-center'], ['T', 'notch-width']],
    beamsplitter: [['R', 'avg'], ['T', 'avg'], ['A', 'avg']],
    polarizer: [['T', 'avg'], ['R', 'avg'], ['T', 'extinction']],
    dichroic: [['R', 'avg'], ['R', 'min'], ['T', 'avg'], ['T', 'min'], ['T', 'edge']],
    lowE: [['T', 'avg'], ['R', 'avg'], ['A', 'avg']],
    chirped: [['R', 'min'], ['R', 'avg']],
    nd: [['T', 'avg'], ['R', 'avg'], ['A', 'avg']],
    other: [['T', 'avg'], ['R', 'avg'], ['A', 'avg']],
};

export function propertySet(entry: Entry) {
    return PROPERTY_SETS[entry.type] || PROPERTY_SETS.other!;
}

/** The `entryMetrics` payload for an entry: its coating as a design, its bands and the figures its family reads. */
export function entryMetricsRequest(entry: Entry) {
    return {
        design: entryDesign(entry), bands: entry.bands, band: entry.band, aoi: entry.aoi,
        polarization: entry.polarization, properties: propertySet(entry),
    };
}

/**
 * The family's properties for an entry from the backend's answer: `rows` hold one value per
 * design band (fractions), `shape` one value for the whole coating (nm, or a ratio), plus layer
 * count and total thickness (nm).
 */
export function entryMetricsOf<Rows, Shape>(entry: Entry, answer: { rows: Rows; shape: Shape }) {
    return {
        layerCount: entry.layers.length, totalThickness: totalThickness(entry), bands: entry.bands,
        rows: answer.rows, shape: answer.shape,
    };
}
