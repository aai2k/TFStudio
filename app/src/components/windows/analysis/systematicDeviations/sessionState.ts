import { registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { createWindowSession } from '../../windowSession.js';
import type { SweepResult } from './tableModel.js';
import type { Channel } from './tableModel.js';

export type Deviation = { globalDeltaN: number; globalDeltaK: number; globalThicknessScale: number; globalThicknessOffset: number; globalThicknessOffsetUnit: string; perMaterial: Record<string, { dn: number; dk: number; dScale: number; dOffset: number; dOffsetUnit: string }> };

export type Session = { lambdaStart: number; lambdaEnd: number; lambdaStep: number; aoi: number;
    mode: string; channel: Channel | 'all'; sweepChannel: Channel | 'all'; pol: string; showBaseline: boolean; showEditor: boolean; showTable: boolean;
    dev: Deviation | null; sweep: { param: string; from: number; to: number; steps: number; offsetUnit: string };
    sweepResult: SweepResult | null; pendingSweep: symbol | null; sweepError: unknown };

// Deviations are applied to one coating and a sweep can take a while to run, so
// every slot is per design. `dev` starts null and the hook substitutes an empty
// deviation, which keeps each design's slot holding its own nested objects.
//
// The mode, channel, range, step, angle and polarization come from the analysis
// registry, so Settings edits the same values the window opens with.
export const systematicDeviationsSession = createWindowSession<Session>({
    ...sessionDefaults('systematicDeviations') as Omit<Session, 'dev' | 'sweep' | 'sweepResult' | 'pendingSweep' | 'sweepError'>,
    dev: null,
    // The swept parameter is chosen from the design's own materials, so its
    // options are not something the registry can declare.
    sweep: { param: 'globalThicknessScale', from: 0.95, to: 1.05, steps: 21, offsetUnit: 'nm' },
    sweepResult: null,
    pendingSweep: null,
    sweepError: null,
}, {
    scope: 'design',
    id: 'systematicDeviations',
    // The deviations themselves belong to the coating, and the swept result is
    // a computation, so neither is saved as a default.
    savable: registryKeys('systematicDeviations') as (keyof Session)[],
});
