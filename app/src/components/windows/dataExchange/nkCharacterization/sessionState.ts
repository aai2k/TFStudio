import { createWindowSession } from '../../windowSession.js';
import type { CharacterizationEvent } from '../../../../backend/types/CharacterizationEvent.js';

type Finished = Extract<CharacterizationEvent, { kind: 'finished' }>;

/**
 * Which curves are being characterized, and on what sample.
 *
 * Kept per design, because the curves belong to the design and a substrate
 * override describes the witness the film was deposited on rather than a
 * preference. The wavelength range starts empty and is filled from the curves
 * the first time a design is opened, so it follows the measurement instead of
 * a global default that would clip it.
 */
export const nkCharacterizationSession = createWindowSession({
    transmittanceId: '',
    reflectanceId: '',
    psiId: '',
    deltaId: '',
    measurementMode: '',
    deltaConvention: 'azzam',
    indexModel: 'cauchy',
    substrateId: '',
    substrateThicknessMm: '',
    thicknessNm: '',
    fixThickness: false,
    lambdaStart: '',
    lambdaEnd: '',
}, { scope: 'design' });

/** What the window is showing, which carries across designs. */
export const nkCharacterizationViewSession = createWindowSession({
    view: 'constants',
    showResults: true,
    showPointwise: true,
}, { scope: 'shared' });

/**
 * The last explicit extraction for each design.
 *
 * The result and its stale marker survive a dock move and are discarded when
 * the design closes.
 */
export const nkCharacterizationResultSession = createWindowSession<{ result: Finished['result'] | null; ranWith: string }>({
    result: null,
    ranWith: '',
}, { scope: 'design' });
