import type en from '../../../../constants/locales/en.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { withHerpinRecords } from '../../../../utils/materials/designMaterials.js';
import { formatChartReadout } from '../../../ui/chartOptions.js';
import type { ResultsColumn } from '../../../ui/ResultsSection.js';
import type { Session } from './sessionState.js';

type ComplexSpectrum = { re: (number | null)[]; im: (number | null)[] };
export type MaterialSeries = { id: string; name: string; s: ComplexSpectrum; p: ComplexSpectrum; outside: boolean[] };
export type Response = { wavelength: number[]; series: MaterialSeries[] };

type RequestSettings = Pick<Session, 'incidentMedium' | 'step' | 'angle' | 'normalization'> & {
    materials: string[]; from: number; to: number;
};

export function requestForMaterials(design: SavedDesign | null, settings: RequestSettings) {
    const { materials, incidentMedium } = settings;
    // Material references on this carrier retain selected catalog and embedded definitions
    // when the analysis transport serializes them. No coating stack is evaluated.
    return {
        ...settings,
        design: {
            name: 'materials', incidentMedium, exitMedium: incidentMedium,
            substrate: { material: materials[0]!, thickness: 1 },
            frontLayers: materials.slice(1).map(material => ({ material, thickness: 0 })),
            backLayers: [],
            materials: withHerpinRecords(design)?.materials,
        },
    };
}

export function seriesName(material: MaterialSeries, series: MaterialSeries[]) {
    return series.some(other => other.name === material.name && other.id !== material.id)
        ? material.id : material.name;
}

type Row = {
    wavelength: number; material: string; sRe: number | null; sIm: number | null;
    pRe: number | null; pIm: number | null; outside: boolean;
};

export function resultRows(result: Response | null): Row[] {
    if (!result) return [];
    return result.series.flatMap(material => {
        const name = seriesName(material, result.series);
        return result.wavelength.map((wavelength, i) => ({
            wavelength, material: name, sRe: material.s.re[i]!, sIm: material.s.im[i]!,
            pRe: material.p.re[i]!, pIm: material.p.im[i]!, outside: material.outside[i]!,
        }));
    });
}

const numberCell = (value: number | null) => value === null ? '' : formatChartReadout(value, 7);

export function resultColumns(t: typeof en): ResultsColumn<Row>[] {
    return [
        { key: 'material', label: t.admittance.colMaterial, align: 'left' },
        { key: 'wavelength', label: t.spectralAxis.lambdaShort, fmt: numberCell },
        { key: 'sRe', label: 'Re(ηₛ)', fmt: numberCell }, { key: 'sIm', label: 'Im(ηₛ)', fmt: numberCell },
        { key: 'pRe', label: 'Re(ηₚ)', fmt: numberCell }, { key: 'pIm', label: 'Im(ηₚ)', fmt: numberCell },
        { key: 'outside', label: t.materialRange.outsideColumn, fmt: outside => outside ? '✓' : '' },
    ];
}
