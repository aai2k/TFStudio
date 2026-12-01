import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { makeDefaultDesign, type SavedDesign } from '../../../../utils/io/newDesign.js';
import { monteCarloRequest } from '../../../../utils/physics/errorAnalysis/monteCarloRequest.js';
import { evaluateOnAnalysisWorker } from '../useAnalysisEvaluation.js';
import { TrialsModal } from './TrialsModal.js';
import type { RunResult } from './monteCarloTypes.js';

vi.mock('./TrialPlot.js', () => ({ TrialPlot: () => null }));
vi.mock('../useAnalysisEvaluation.js', () => ({ evaluateOnAnalysisWorker: vi.fn() }));
afterEach(() => {
    cleanup();
    vi.resetAllMocks();
});

it('saves the original trial through the project create action even after the active design changes', async () => {
    const nominal = {
        ...makeDefaultDesign('Mirror', 'mirror'),
        frontLayers: [{ id: 'front', material: 'builtin:SiO2', thickness: 100 }],
    };
    const edited = { ...nominal, frontLayers: [{ ...nominal.frontLayers[0]!, thickness: 120 }] };
    const snapshot = monteCarloRequest<SavedDesign>(nominal, {}, { char: 'T', evalMode: 'front', samplesOnly: true });
    const trial = { i: 1, dThkF: [0.2], dThkB: [], dnF: [0.004], dnB: [], dkF: [0], dkB: [], spec: null };
    const result: RunResult = {
        snapshot, trials: [trial], seed: 33, nTrials: 1, char: 'T', spec: null, environments: null,
        settings: {
            corridorSigma: 1, rmsAbsNm: 0.1, rmsRelPct: 0, rmsReN: 0.01,
            rmsImN: 0, distribution: 'gaussian', theta: 0, polarization: 'avg',
        },
        lambda: [], theory: [], mean: [], stdev: [], lower: [], upper: [], envLower: [], envUpper: [],
    };
    const copy = makeDefaultDesign('Mirror (Trial 1)', 'copy');
    let prepare: (design: typeof copy) => void = () => {};
    vi.mocked(evaluateOnAnalysisWorker).mockReturnValue(new Promise(resolve => { prepare = resolve; }));
    const onCreateDesign = vi.fn().mockResolvedValue('copy');
    const onClose = vi.fn();
    const updateDesign = vi.fn();

    render(h(TrialsModal, {
        result, currentDesign: edited, c: getPalette('Charcoal'), t: en, corridorSigma: 1, environment: 'base',
        updateDesign, onCreateDesign, onClose,
    }));
    fireEvent.click(screen.getByText('Trials (1)'));
    const save = screen.getByRole('button', { name: en.errorAnalysis.saveTrial });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(evaluateOnAnalysisWorker).toHaveBeenCalledTimes(1);
    expect(evaluateOnAnalysisWorker).toHaveBeenCalledWith('monteCarloTrialDesign', {
        design: snapshot.design, useEmbeddedMaterials: true, record: trial,
        name: 'Mirror (Trial 1)', offsetLabel: en.errorAnalysis.trialMaterialOffset,
    });
    prepare(copy);
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onCreateDesign).toHaveBeenCalledWith(copy);
    expect(updateDesign).not.toHaveBeenCalled();
});
