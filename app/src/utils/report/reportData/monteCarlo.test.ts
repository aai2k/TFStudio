import { errorAnalysisSession } from '../../../components/windows/analysis/errorAnalysis/sessionState.js';
import { storeView } from '../../../components/windows/analysis/errorAnalysis/useTrialView.js';
import { releaseWindowCopy } from '../../../components/windows/windowSession.js';
import { expect, it, vi } from 'vitest';
import en from '../../../constants/locales/en.js';
import { environmentDesign } from '../../environments/environments.js';
import { makeDefaultDesign } from '../../io/newDesign.js';
import { monteCarloRequest } from '../../physics/errorAnalysis/monteCarloRequest.js';
import type { SavedDesign } from '../../io/newDesign.js';
import { blocksFromTemplate, newBlock, normalizeTemplate, templateFromBlocks } from '../blocks.js';
import { gatherDesignData } from '../reportData.js';
import { buildMonteCarlo } from '../sections/monteCarlo.js';
import { monteCarloResultOptions, selectReportMonteCarlo } from './monteCarlo.js';
import type { MonteCarloReportRun } from './monteCarlo.js';
import type { CompletedMonteCarloView } from '../../../components/windows/analysis/errorAnalysis/monteCarloTypes.js';

const design = makeDefaultDesign('Report');
const environment = { id: 'base', number: 1, name: 'Room temperature' };
const field: CompletedMonteCarloView = {
    resultId: 'captured-field', completionOrder: 2,
    key: 'field-back-550',
    view: {
        kind: 'field', side: 'back', theta: 15, polarization: 'p', wavelengthNm: 550,
        quantity: 'amplitude', component: 'normal', xUnit: 'nm', axisRefNm: 550,
    },
    environment,
    corridorSigma: 2,
    showEnvelope: true,
    spread: {
        x: [0, 10, 10, 20], theory: [2, 4, 6, 8], mean: [3, 5, 7, 9], stdev: [0.5, 1, 0.5, 2],
        envLower: [1, 3, 5, 7], envUpper: [4, 7, 8, 12], validCounts: [42, 42, 42, 42], layerBounds: [0, 10, 20],
    },
};
const delay: CompletedMonteCarloView = {
    resultId: 'captured-delay', completionOrder: 3,
    key: 'delay-front',
    view: {
        kind: 'delay', side: 'front', theta: 20, polarization: 's',
        lambdaStart: 500, lambdaEnd: 540, response: 'T', quantity: 'gdd',
    },
    environment,
    corridorSigma: 1,
    showEnvelope: false,
    spread: {
        x: [500, 510, 520, 530, 540], theory: [-2, -3, null, -5, -6], mean: [-4, -5, null, -7, -8],
        stdev: [1, 2, null, 3, 1], envLower: [-5, -7, null, -10, -9], envUpper: [-3, -3, null, -4, -7],
        validCounts: [42, 30, 0, 42, 42],
    },
};
const spectrum: CompletedMonteCarloView = {
    resultId: 'captured-spectrum', completionOrder: 1,
    key: 'spectrum-total',
    view: {
        kind: 'spectrum', side: 'total', theta: 0, polarization: 'avg', char: 'T', lambdaStart: 500,
        lambdaEnd: 600, lambdaStep: 100, wavenumberStep: 100, evenIn: 'wavelength', spectralUnit: 'um',
    },
    environment,
    corridorSigma: 1,
    showEnvelope: false,
    spread: {
        x: [500, 600], theory: [80, 90], mean: [82, 91], stdev: [1, 2],
        envLower: [78, 89], envUpper: [85, 94], validCounts: [42, 42],
    },
};
const run: MonteCarloReportRun = {
    nTrials: 42, seed: 714, char: 'T', lambda: [], theory: [], mean: [], stdev: [], lower: [],
    upper: [], envLower: [], envUpper: [], spec: null, trials: null, environments: null,
    settings: { corridorSigma: 1, rmsRelPct: 1, rmsAbsNm: 0.2, rmsReN: 0, rmsImN: 0, distribution: 'gaussian', theta: 0, polarization: 'avg' },
    viewResults: [spectrum, field, delay],
};

it('keeps a view with the seed and yield of the window that computed it', () => {
    const snapshot = monteCarloRequest<SavedDesign>(design, {}, { samplesOnly: true });
    const fieldRun = { ...run, snapshot, seed: 1, viewResults: [field] };
    const delayRun = { ...run, snapshot, seed: 2, viewResults: [delay] };
    const second = makeDefaultDesign('Another report');
    const runs = () => errorAnalysisSession.valuesForCopies(design, 'result').filter(r => r !== null);
    const changed = vi.fn();
    const unsubscribe = errorAnalysisSession.watch(changed);
    try {
        errorAnalysisSession.write(design, { result: fieldRun }, 'report-field');
        errorAnalysisSession.write(design, { result: delayRun }, 'report-delay');
        errorAnalysisSession.write(second, { result: null }, 'report-empty');
        expect(selectReportMonteCarlo(runs(), { mcView: 'field', mcViewKey: field.key }).result).toBe(fieldRun);
        expect(selectReportMonteCarlo(runs(), { mcView: 'delay' }).result).toBe(delayRun);
        changed.mockClear();
        releaseWindowCopy('report-delay');
        expect(changed).toHaveBeenCalledOnce();
        expect(runs()).toEqual([fieldRun]);
    } finally {
        unsubscribe();
        releaseWindowCopy('report-empty');
        releaseWindowCopy('report-field');
        releaseWindowCopy('report-delay');
    }
});

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const cells = (page: Document) => Array.from(page.querySelectorAll('tbody tr'),
    row => Array.from(row.querySelectorAll('td'), cell => cell.textContent));

function completeField(copyId: string, seed: number, mean: number) {
    const snapshot = monteCarloRequest<SavedDesign>(design, {}, { samplesOnly: true, seed });
    const spec = { nTrials: 42, evaluated: 42, passCount: mean, yield: mean / 42, yieldInterval: null, perQualifier: [] };
    errorAnalysisSession.write(design, { result: { ...run, snapshot, spec, seed, viewResults: [] } }, copyId);
    storeView(snapshot, copyId, {
        key: field.key, view: field.view, environment,
        spread: { ...field.spread, mean: field.spread.x.map(() => mean) },
    });
    return errorAnalysisSession.peek(design, copyId).result!.viewResults![0]!;
}

it('follows view completion across copies and keeps the order through settings changes and cached views', () => {
    const selection = { mcView: 'field' };
    const runs = () => errorAnalysisSession.valuesForCopies(design, 'result').filter(r => r !== null);
    const latest = () => selectReportMonteCarlo(runs(), selection).view;
    try {
        const first = completeField('order-first', 101, 15);
        const second = completeField('order-second', 202, 30);
        expect(latest()).toBe(second);

        const edited = errorAnalysisSession.write(design, { nTrials: 99, corridorSigma: 3 }, 'order-first');
        expect(runs()[0]?.seed).toBe(101);
        expect(latest()).toBe(second);
        storeView(edited.result!.snapshot, 'order-first', first);
        const updated = runs()[0]!.viewResults![0]!;
        expect(updated).toMatchObject({ resultId: first.resultId, completionOrder: first.completionOrder, corridorSigma: 3 });
        expect(latest()).toBe(second);

        const snapshot = edited.result!.snapshot;
        const view = { ...field.view, theta: 45 };
        storeView(snapshot, 'order-first', { key: 'field-45', environment, view, spread: field.spread });
        const newest = latest();
        expect(newest?.view).toBe(view);
        storeView(snapshot, 'order-first', updated);
        expect(latest()).toBe(newest);

        const recomputed = completeField('order-second', 202, 30);
        expect(recomputed.resultId).not.toBe(second.resultId);
        expect(latest()).toBe(recomputed);
        expect(selectReportMonteCarlo(runs(), { ...selection, mcViewKey: second.resultId }).view).toBeNull();
    } finally {
        releaseWindowCopy('order-first');
        releaseWindowCopy('order-second');
    }
});

it('round-trips two seeds with the same view through a template and marks the closed result unavailable', async () => {
    const runs = () => errorAnalysisSession.valuesForCopies(design, 'result').filter(r => r !== null);
    const selection = { mcView: 'field', mcSide: 'back' };
    const first = completeField('report-first', 101, 15);
    const second = completeField('report-second', 202, 30);
    try {
        const { options } = monteCarloResultOptions(runs(), selection, en);
        expect(options).toHaveLength(3);
        expect(first.resultId).not.toBe(second.resultId);
        const blocks = [101, 202].map(seed => {
            const option = options.find(o => o.label.startsWith(en.report.mcSeed(seed) + ' · '))!;
            return newBlock('monteCarlo', { ...selection, mcViewKey: option.id });
        });
        const saved = templateFromBlocks('Both seeds', blocks);
        const restored = blocksFromTemplate(normalizeTemplate(JSON.parse(JSON.stringify(saved)))).filter(b => b.type === 'monteCarlo');
        const pages = async () => {
            const data = await gatherDesignData(design, restored, { monteCarlo: runs });
            return restored.map(block => parse(buildMonteCarlo({ block, data, settings: { tableStep: 10, ...block.settings }, tr: en.report })));
        };
        const [firstPage, secondPage] = await pages();
        expect(firstPage!.body.textContent).toContain('seed 101');
        expect(firstPage!.body.textContent).toContain('15 of 42');
        expect(cells(firstPage!)[0]?.[2]).toBe('15');
        expect(secondPage!.body.textContent).toContain('seed 202');
        expect(secondPage!.body.textContent).toContain('30 of 42');
        expect(cells(secondPage!)[0]?.[2]).toBe('30');

        const oldSelection = { ...selection, mcViewKey: field.key };
        expect(selectReportMonteCarlo(runs(), oldSelection).view).toBeNull();
        expect(monteCarloResultOptions(runs(), oldSelection, en).options.at(-1)?.label).toBe(en.report.window.mcUnavailableResult);
        releaseWindowCopy('report-first');
        const [missing, retained] = await pages();
        expect(missing!.body.textContent).toContain(en.report.window.mcUnavailableResult);
        expect(missing!.querySelector('table, svg')).toBeNull();
        expect(missing!.body.textContent).not.toContain('seed 202');
        expect(cells(retained!)).toEqual(cells(secondPage!));
        expect(selectReportMonteCarlo(runs(), oldSelection).view).toBe(second);
        expect(monteCarloResultOptions(runs(), oldSelection, en).value).toBe(second.resultId);
        expect(selectReportMonteCarlo(runs(), { ...selection, mcViewKey: first.resultId }).result).toBeNull();
    } finally {
        releaseWindowCopy('report-first');
        releaseWindowCopy('report-second');
    }
});

it('prints distinct completed Monte Carlo views from the same recorded run', async () => {
    const blocks = [
        newBlock('monteCarlo', { mcView: 'field', mcSide: 'back', mcViewKey: field.key, envelope: true }),
        newBlock('monteCarlo', { mcView: 'delay', mcSide: 'front' }),
        newBlock('monteCarlo', { tableStep: 100 }),
    ];
    const getRun = vi.fn(() => ({ result: run }));
    const data = await gatherDesignData(design, blocks, { monteCarlo: getRun });
    const pages = blocks.map(block => parse(buildMonteCarlo({
        block, data, settings: { tableStep: 10, ...block.settings }, tr: en.report,
    })));
    const [fieldPage, delayPage, spectrumPage] = pages as [Document, Document, Document];

    expect(getRun).toHaveBeenCalledTimes(3);
    for (const page of pages) expect(page.body.textContent).toContain('seed 714');
    expect(fieldPage.body.textContent).toContain('Back · Environment 1 · Room temperature');
    expect(fieldPage.body.textContent).toContain('550 nm');
    expect(fieldPage.querySelector('thead')?.textContent).toContain('V/m');
    expect(fieldPage.querySelector('svg line[stroke-dasharray="3 3"]')).toBeTruthy();
    expect(cells(fieldPage)).toEqual([
        ['0', '2', '3', '0.5', '2', '4', '1', '4', '42'],
        ['10', '4', '5', '1', '3', '7', '3', '7', '42'],
        ['10', '6', '7', '0.5', '6', '8', '5', '8', '42'],
        ['20', '8', '9', '2', '5', '13', '7', '12', '42'],
    ]);

    expect(delayPage.querySelector('thead')?.textContent).toContain('fs²');
    expect(delayPage.querySelectorAll('polyline')).toHaveLength(8);
    expect(cells(delayPage)[2]).toEqual(['520', '–', '–', '–', '–', '–', '0']);
    expect(cells(delayPage)[1]?.at(-1)).toBe('30');
    expect(spectrumPage.querySelector('thead')?.textContent).toContain(en.spectralAxis.um);
    expect(cells(spectrumPage)[0]).toEqual(['0.5', '80', '82', '1', '81', '83', '42']);
});

it('uses the latest matching view by default and keeps explicit results tied to the selected settings', () => {
    const newerField = { ...field, key: 'field-back-650', resultId: 'captured-field-650', completionOrder: 4 };
    const updated = { ...run, viewResults: [field, newerField] };
    expect(selectReportMonteCarlo([updated], { mcView: 'field', mcSide: 'back' }).view).toBe(newerField);
    expect(selectReportMonteCarlo([updated], { mcView: 'field', mcViewKey: field.key }).view).toBe(field);
    expect(selectReportMonteCarlo([updated], { mcView: 'field', mcSide: 'front', mcViewKey: field.key }).view).toBeNull();
    expect(selectReportMonteCarlo([updated], { mcView: 'field', mcViewKey: 'missing' }).view).toBeNull();
});

it('keeps an older spectrum result and reports when a newer view is unavailable', async () => {
    const block = newBlock('monteCarlo');
    const legacy = { ...run, viewResults: undefined, lambda: [500], theory: [0.80], mean: [0.82],
        stdev: [0.01], lower: [0.81], upper: [0.83], envLower: [0.78], envUpper: [0.85] };
    const external = { monteCarlo: () => ({ result: legacy }) };
    const oldData = await gatherDesignData(design, [block], external);
    const oldPage = parse(buildMonteCarlo({ block, data: oldData, tr: en.report, settings: { tableStep: 10 } }));
    expect(Number(cells(oldPage)[0]?.[2])).toBe(82);

    const settings = { tableStep: 10, mcView: 'field', mcSide: 'back' };
    const fieldData = await gatherDesignData(design, [{ ...block, settings }], external);
    const fieldPage = parse(buildMonteCarlo({ block, data: fieldData, tr: en.report, settings }));
    expect(fieldPage.body.textContent).toContain(en.report.mcNoView('Electric field · Back'));
    expect(fieldPage.querySelector('svg')).toBeNull();
});

it('identifies the captured design and warns about optical edits while retaining the historical curves', async () => {
    const nominal = {
        ...design, name: 'Mirror & filter',
        frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness: 100 }],
    };
    const historical = { ...run, snapshot: monteCarloRequest<SavedDesign>(nominal, {}, {}) };
    const selection = { mcView: 'field', mcViewKey: field.key };
    const block = newBlock('monteCarlo', selection);
    const settings = { tableStep: 10, ...selection };
    const render = async (current: typeof nominal) => {
        const data = await gatherDesignData(current, [block], { monteCarlo: () => ({ result: historical }) });
        return parse(buildMonteCarlo({ block, data, settings, tr: en.report }));
    };
    const renamed = await render({ ...nominal, name: 'Renamed', notes: 'Current project notes' });
    expect(renamed.body.textContent).toContain(en.report.mcSnapshot('Mirror & filter'));
    expect(renamed.body.textContent).not.toContain(en.report.mcChangedCoating);

    const changed = await render({ ...nominal, frontLayers: [{ ...nominal.frontLayers[0]!, thickness: 110 }] });
    expect(changed.querySelector('.tf-warn')?.textContent).toBe(en.report.mcChangedCoating);
    expect(cells(changed)).toEqual(cells(renamed));

    for (const edit of [
        { cone: { enabled: true, angle: 5 } },
        { environments: [{ id: 'alternate', incidentMedium: 'builtin:BK7' }] },
        { qualifiers: [{ id: 'new-check', enabled: true }] },
    ]) {
        expect(selectReportMonteCarlo([historical], selection, { ...nominal, ...edit }).coatingChanged).toBe(true);
    }
});

it('flags the thermal inputs that change a recorded environment and retains its original field data', async () => {
    const film = { id: 'report:film', formulaNum: 102, coefficients: [1.73],
        mechanical: { linearExpansionPerK: 5e-6, poissonsRatio: 0.21, dnDtPerK: 8e-6 } };
    const glass = { id: 'report:glass', formulaNum: 102, coefficients: [1.52],
        mechanical: { linearExpansionPerK: 7e-6, dnDtPerK: 3e-6 } };
    const nominal = { ...design, substrate: { material: glass.id, thickness: 1 },
        backLayers: [{ material: film.id, thickness: 90 }],
        materials: { [film.id]: film, [glass.id]: glass },
        environments: [{ id: 'base' }, { id: 'hot', name: 'Oven', temperatureC: 85 }] };
    const snapshot = monteCarloRequest<SavedDesign>(nominal, {}, { samplesOnly: true, environments: ['base', 'hot'] });
    const hotView = { ...field, environment: { id: 'hot', number: 2, name: 'Oven' } };
    const thermalRun = { ...run, snapshot, viewResults: [hotView] };
    const selection = { mcView: 'field', mcViewKey: hotView.resultId };
    const block = newBlock('monteCarlo', selection);
    const render = async (current: SavedDesign) => {
        const data = await gatherDesignData(current, [block], { monteCarlo: () => [thermalRun] });
        return parse(buildMonteCarlo({ block, data, settings: { ...selection, tableStep: 10 }, tr: en.report }));
    };
    const materialEdit = (material: typeof film | typeof glass, mechanical: Record<string, number>) => ({
        ...nominal, materials: { ...nominal.materials, [material.id]: { ...material, mechanical: { ...material.mechanical, ...mechanical } } },
    });
    const original = await render(nominal);
    expect(original.querySelector('.tf-warn')).toBeNull();
    expect(original.body.textContent).toContain('Oven');
    const recorded = environmentDesign(nominal, 'hot');
    for (const edited of [
        { ...nominal, temperatureC: 25 }, materialEdit(film, { dnDtPerK: 11e-6 }),
        materialEdit(film, { linearExpansionPerK: 9e-6 }), materialEdit(film, { poissonsRatio: 0.29 }),
        materialEdit(glass, { dnDtPerK: 6e-6 }),
    ]) {
        const hot = environmentDesign(edited, 'hot');
        expect([hot.substrate, hot.backLayers]).not.toEqual([recorded.substrate, recorded.backLayers]);
        const page = await render(edited);
        expect(page.querySelector('.tf-warn')?.textContent).toBe(en.report.mcChangedCoating);
        expect(cells(page)).toEqual(cells(original));
    }
    expect((await render({ ...nominal, temperatureC: 20 })).querySelector('.tf-warn')).toBeNull();
    expect((await render(materialEdit(film, { youngsModulusGPa: 75 }))).querySelector('.tf-warn')).toBeNull();
});
