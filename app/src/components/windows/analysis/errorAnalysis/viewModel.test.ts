import { expect, it } from 'vitest';
import type { CompletedMonteCarloView } from './monteCarloTypes.js';
import { monteCarloCorridor, monteCarloDelayRange } from './viewModel.js';

it('keeps a single valid trial visible where the nominal delay is undefined', () => {
    const result: CompletedMonteCarloView = {
        resultId: 'captured-delay', completionOrder: 1, key: 'delay', environment: { id: 'base', number: 1, name: null },
        view: {
            kind: 'delay', side: 'front', theta: 0, polarization: 's',
            lambdaStart: 550, lambdaEnd: 551, response: 'R', quantity: 'gd',
        },
        spread: {
            x: [550, 551], theory: [0, null], mean: [0, 40], stdev: [1, null],
            envLower: [-1, 40], envUpper: [1, 40], validCounts: [2, 1],
        },
        corridorSigma: 1, showEnvelope: false,
    };
    const { lower, upper } = monteCarloCorridor(result.spread, result.view, 1);
    expect(lower).toEqual([-1, null]);
    expect(upper).toEqual([1, null]);
    expect(monteCarloDelayRange(result, 1, false)?.range[1]).toBeGreaterThanOrEqual(40);
});
