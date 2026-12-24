import type { CSSProperties, ReactNode } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { CoatingEntry } from '../../../../utils/coatingLibrary/types.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Strings = typeof en.coatingLibrary;
type Units = typeof en.units;
type Metric = { channel: string; pol: string; stat: string; unit: string };
type MetricAnswer = { rows: (Metric & { values: (number | null)[] })[]; shape: (Metric & { value: number | null })[] };
type Metrics = { error: string } | ({ error?: undefined; bands: number[][] } & MetricAnswer);
type Spec = ReturnType<typeof useEntrySpec>;
type EntryProps = { entry: CoatingEntry; c: Palette; ts: Strings; units: Units };

import { materialLabel } from '../../../../utils/materials/catalogManager.js';
import {
    COATING_TAGS, bandsText, entryDesign, entryQualifiers, tagGroupOf, totalThickness,
} from '../../../../utils/coatingLibrary/entryModel.js';
import { entryMetricsOf, entryMetricsRequest } from '../../../../utils/coatingLibrary/entryProperties.js';
import { useAnalysisEvaluation } from '../../analysis/useAnalysisEvaluation.js';
import { validateEntry } from '../../../../utils/coatingLibrary/validateEntry.js';
import { aggregateVerdict, qualifierSummary } from '../../../../utils/synthesis/qualifiers.js';
import { useCatalogRevision } from '../../../../utils/materials/useCatalogRevision.js';
import { useFineSpecification } from '../specification/useSpecificationResults.js';
import { PreviewPlot } from './PreviewPlot.js';
import { StackStrip, entryMaterialColors } from './StackStrip.js';
import { Chip, KeyValue, SectionTitle, TAG_GROUP_COLORS, TypeBadge, angleText, percent } from './ui.js';

const { createElement: h, useMemo } = React;

function Swatch({ color, c }: { color?: string | null; c: Palette }) {
    return h('span', {
        style: {
            display: 'inline-block', width: 10, height: 10, borderRadius: 2, marginRight: 6,
            verticalAlign: 'middle', background: color || c.textDim, border: `1px solid ${c.border}`,
        },
    });
}

const cellStyle = (c: Palette, align: CSSProperties['textAlign'] = 'left'): CSSProperties => ({
    padding: '3px 8px', fontSize: 12, textAlign: align, borderBottom: `1px solid ${c.border}`,
    fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
});

// Substrate at the top, layer 1 next, the incident medium at the bottom: the
// same orientation as the Design Editor.
function StackTable({ entry, catalogRevision, c, ts }: Omit<EntryProps, 'units'> & { catalogRevision: number }) {
    const colors = useMemo(() => entryMaterialColors(entry), [entry, catalogRevision]);
    return h('table', { style: { borderCollapse: 'collapse', width: '100%', maxWidth: 420 } },
        h('thead', null, h('tr', null,
            h('th', { style: { ...cellStyle(c, 'right'), color: c.textDim, fontWeight: 500 } }, ts.layerNo),
            h('th', { style: { ...cellStyle(c), color: c.textDim, fontWeight: 500 } }, ts.material),
            h('th', { style: { ...cellStyle(c, 'right'), color: c.textDim, fontWeight: 500 } }, ts.thicknessNm))),
        h('tbody', { className: 'tf-copyable' },
            h('tr', null,
                h('td', { style: cellStyle(c) }),
                h('td', { colSpan: 2, style: { ...cellStyle(c), color: c.textDim, fontStyle: 'italic' } },
                    h(Swatch, { color: colors.get(entry.substrate), c }),
                    `${ts.substrate}: ${materialLabel(entry.substrate)}`)),
            entry.layers.map((layer, i) => h('tr', { key: i },
                h('td', { style: { ...cellStyle(c, 'right'), color: c.textDim } }, i + 1),
                h('td', { style: cellStyle(c) },
                    h(Swatch, { color: colors.get(layer.material), c }),
                    materialLabel(layer.material)),
                h('td', { style: cellStyle(c, 'right') }, layer.thickness.toFixed(2)))),
            h('tr', null,
                h('td', { style: cellStyle(c) }),
                h('td', { colSpan: 2, style: { ...cellStyle(c), color: c.textDim, fontStyle: 'italic' } },
                    `${ts.incidentMedium}: ${materialLabel(entry.incidentMedium)}`))));
}

function Paragraph({ c, children }: { c: Palette; children?: ReactNode }) {
    return h('div', { style: { fontSize: 12, lineHeight: 1.45, color: c.text, whiteSpace: 'pre-wrap' } }, children);
}

// "Rs avg", "T FWHM": the channel with its polarization, then the statistic.
function metricLabel(row: Metric, ts: Strings) {
    const channel = row.pol === 's' || row.pol === 'p' ? `${row.channel}${row.pol}` : row.channel;
    return `${channel} ${(ts.stats as Record<string, string>)[row.stat]}`;
}

function metricValue(row: Metric, value: number | null | undefined, units: Units) {
    if (value == null || !Number.isFinite(value)) return '?';
    if (row.unit === '%') return percent(value);
    if (row.unit === 'nm') return `${value.toFixed(value < 100 ? 2 : 1)} ${units.nm}`;
    return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} : 1`;
}

// The numbers that matter for this family (PROPERTY_SETS): one column per
// design band for the band statistics, then the whole-coating figures such as
// an edge wavelength or a passband width.
function Properties({ entry, metrics, c, ts, units }: EntryProps & { metrics: Metrics }) {
    if (metrics.error) return null;
    const ready = metrics as Extract<Metrics, { error?: undefined }>;
    const head = (key: string | number, text: string, align: CSSProperties['textAlign']) => h('th', {
        key, style: { ...cellStyle(c, align), color: c.textDim, fontWeight: 500 },
    }, text);
    return h('div', null,
        h('table', { style: { borderCollapse: 'collapse', maxWidth: 520 } },
            h('thead', null, h('tr', null,
                head('metric', '', 'left'),
                ready.bands.map((band, i) => head(i, `${band[0]}-${band[1]} ${units.nm}`, 'right')))),
            h('tbody', null, ready.rows.map((row, r) => h('tr', { key: r },
                h('td', { style: { ...cellStyle(c), color: c.textDim } }, metricLabel(row, ts)),
                row.values.map((value, i) => h('td', { key: i, className: 'tf-copyable', style: cellStyle(c, 'right') },
                    metricValue(row, value, units))))))),
        h('div', { style: { maxWidth: 420, marginTop: 6 } },
            ready.shape.map((row, i) => h(KeyValue, { key: i, label: metricLabel(row, ts), value: metricValue(row, row.value, units), c })),
            h(KeyValue, { label: ts.layerCount, value: String(entry.layers.length), c }),
            h(KeyValue, { label: ts.totalThickness, value: `${totalThickness(entry).toFixed(1)} ${units.nm}`, c })));
}

function Tags({ entry, c }: Pick<EntryProps, 'entry' | 'c'>) {
    if (entry.tags.length === 0) return null;
    return h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 } },
        entry.tags.map(tag => h(Chip, {
            key: tag, label: tag, c, title: COATING_TAGS[tag] || tag,
            color: (TAG_GROUP_COLORS as Record<string, string>)[tagGroupOf(tag) || ''] || TAG_GROUP_COLORS.context,
        })));
}

function SpecList({ spec, c, ts, summaries, units }: { spec: Spec; c: Palette; ts: Strings; summaries: typeof en.specification.summaries; units: Units }) {
    if (spec.qualifiers.length === 0) {
        return h('div', { style: { fontSize: 12, color: c.textDim, fontStyle: 'italic' } }, ts.noSpec);
    }
    // Every claim states its own angle and polarization, since a beamsplitter
    // or polarizer is specified by s and p claims at one angle and a claim's
    // angle is what its number means.
    return h('div', { style: { maxWidth: 480 } }, spec.qualifiers.map((qualifier, i) => {
        const result = spec.results[i];
        const label = qualifier.label || `${qualifier.kind} ${qualifier.channel || ''}`.trim();
        return h('div', {
            key: qualifier.id,
            style: { display: 'flex', gap: 10, alignItems: 'baseline', fontSize: 12, padding: '2px 0' },
        },
            h('span', {
                style: { color: result?.pass ? c.success : c.error, fontWeight: 600, minWidth: 34 },
            }, result?.pass ? ts.pass : ts.fail),
            h('span', { style: { color: c.textDim, flex: 1 } }, label),
            h('span', { style: { color: c.textDim, fontVariantNumeric: 'tabular-nums', minWidth: 44, textAlign: 'right' } },
                angleText(qualifier, ts)),
            h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, qualifierSummary(result, summaries, units)));
    }));
}

/**
 * The entry's claims as the Specification window reads them: each at its own
 * Step from the backend (useFineSpecification), pending until it answers for
 * this entry.
 */
export function useEntrySpec(entry: CoatingEntry, catalogRevision: number) {
    const quick = useMemo(() => {
        const qualifiers = entryQualifiers(entry);
        const results = qualifiers.map(() => ({ value: null, pass: null }));
        return { qualifiers, results, verdict: aggregateVerdict(results) };
    }, [entry, catalogRevision]);
    const designs = useMemo(() => [{ ...entryDesign(entry), qualifiers: quick.qualifiers }], [entry, quick]);
    const fine = useFineSpecification(designs, true)?.[0];
    return useMemo(() => (fine ? { ...quick, results: fine, verdict: aggregateVerdict(fine) } : quick), [quick, fine]);
}

export function EntryDetail({ entry, c, ts, summaries, lambdaAxis, noCoverage, units }: EntryProps & {
    summaries: typeof en.specification.summaries; lambdaAxis: string; noCoverage: string;
}) {
    // A material the entry uses computes from its catalog when one holds it, so
    // a catalog edit changes the checks, the numbers and the colours while the
    // entry stays the same.
    const catalogRevision = useCatalogRevision();
    const problems = useMemo(() => validateEntry(entry), [entry, catalogRevision]);
    const request = useMemo(() => entryMetricsRequest(entry), [entry, catalogRevision]);
    const figures = useAnalysisEvaluation<MetricAnswer>(problems.length === 0, 'entryMetrics', request).data;
    const metrics = useMemo<Metrics>(() => {
        if (problems.length) return { error: problems[0]! };
        return figures ? entryMetricsOf(entry, figures) : { error: 'pending' };
    }, [entry, problems, figures]);
    const spec = useEntrySpec(entry, catalogRevision);
    const pol = (ts.pols as Record<string, string>)[entry.polarization] || entry.polarization;

    return h('div', { style: { padding: '10px 14px 18px' } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            h('span', { style: { fontSize: 15, fontWeight: 600, color: c.text } }, entry.name),
            h(TypeBadge, { type: entry.type, ts })),
        h('div', { style: { fontSize: 12, color: c.text, marginTop: 4 } },
            h('span', { style: { color: c.textDim } }, `${ts.aoi} `),
            h('span', { style: { fontWeight: 600 } }, `${entry.aoi}°`),
            h('span', { style: { color: c.textDim } }, ` · ${ts.polarization} `),
            h('span', { style: { fontWeight: 600 } }, pol),
            h('span', { style: { color: c.textDim } },
                ` · ${ts.band} ${bandsText(entry, units.nm)} · ${ts.layersShort(entry.layers.length)}`
                + ` · ${ts.referenceWavelength} ${entry.referenceWavelength} ${units.nm}`)),
        h('div', { style: { margin: '8px 0 2px', maxWidth: 520 } }, h(StackStrip, { entry, c, units, height: 10 })),
        h(Tags, { entry, c }),

        problems.length > 0 && h('div', null,
            h(SectionTitle, { c }, ts.problemsHeading),
            problems.map((problem, i) => h('div', { key: i, style: { fontSize: 12, color: c.error } }, problem))),

        entry.use && h('div', null, h(SectionTitle, { c }, ts.useHeading), h(Paragraph, { c }, entry.use)),
        entry.limitations && h('div', null, h(SectionTitle, { c }, ts.limitationsHeading), h(Paragraph, { c }, entry.limitations)),

        h(SectionTitle, { c }, ts.previewHeading),
        h(PreviewPlot, { entry, c, ts, lambdaAxis, noCoverage }),

        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '0 40px' } },
            h('div', null,
                h(SectionTitle, { c }, ts.stackHeading),
                h(StackTable, { entry, catalogRevision, c, ts })),
            h('div', { style: { minWidth: 260, flex: 1 } },
                h(SectionTitle, { c }, `${ts.propertiesHeading} · ${angleText(entry, ts)}`),
                h(Properties, { entry, metrics, c, ts, units }),
                h(SectionTitle, { c }, ts.specHeading),
                h(SpecList, { spec, c, ts, summaries, units }))),

        entry.source && h('div', null, h(SectionTitle, { c }, ts.sourceHeading),
            h('div', { style: { fontSize: 11, color: c.textDim, lineHeight: 1.45, whiteSpace: 'pre-wrap' } }, entry.source)));
}
