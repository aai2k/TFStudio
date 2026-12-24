import { createElement as h } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { BUILTIN_COATINGS } from '../../../../utils/coatingLibrary/builtin/index.js';
import { EntryDetail } from './EntryDetail.js';

vi.mock('./PreviewPlot.js', () => ({ PreviewPlot: () => null }));
vi.mock('../../analysis/useAnalysisEvaluation.js', () => ({
    useAnalysisEvaluation: (_enabled: boolean, kind: string) => ({
        data: kind === 'entryMetrics' ? {
            rows: [{ channel: 'T', pol: 'avg', stat: 'max', unit: '%', values: [0.9842] }],
            shape: [{ channel: 'T', pol: 'avg', stat: 'center', unit: 'nm', value: 656.3 }],
        } : null,
    }),
}));

afterEach(cleanup);

it('allows copying library layer thicknesses and computed properties but leaves headings unselectable', () => {
    const entry = BUILTIN_COATINGS.find(item => item.id === 'bp-halpha-656-tio2-sio2-21l')!;
    const ts = en.coatingLibrary;
    render(h(EntryDetail, {
        entry, c: getPalette(), ts, units: en.units, summaries: en.specification.summaries,
        lambdaAxis: en.spectralAxis.lambdaShort, noCoverage: en.coatingChooser.noCoverage,
    }));
    const thickness = entry.layers[0]!.thickness.toFixed(2);
    expect(screen.getAllByText(thickness)[0]!.closest('.tf-copyable')).toBeTruthy();
    expect(screen.getByText('98.42 %').closest('.tf-copyable')).toBeTruthy();
    expect(screen.getByText('656.3 nm').closest('.tf-copyable')).toBeTruthy();
    expect(screen.getByText(ts.thicknessNm).closest('.tf-copyable')).toBeNull();
    expect(screen.getByText(ts.totalThickness).closest('.tf-copyable')).toBeNull();
});
