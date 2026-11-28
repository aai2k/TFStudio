import { FILTER_CATEGORIES, defaultFilterParams } from '../../../../utils/physics/optimizer.js';
import { createWindowSession } from '../../windowSession.js';

// The selected operand row belongs to one design's merit function, so it is kept
// per design and does not follow the user to another design's table.
export const meritOperandSession = createWindowSession({
    selectedId: null as string | number | null,
}, { scope: 'design' });

// Preset-bar choices are about how to apply a preset, not about the design.
export const meritPresetSession = createWindowSession({
    diskSel: '',
    applyMode: 'replace',
});

const firstType = FILTER_CATEGORIES[0]!.types[0]!;

// Everything the wizard form holds. Kept across a remount so switching tabs or
// moving the window does not send the form back to its shipped values. The
// start row is not here: it follows the table's length.
export const meritWizardSession = createWindowSession({
    open: true,
    catId: FILTER_CATEGORIES[0]!.id,
    typeId: firstType,
    params: defaultFilterParams(firstType),
    aoi: 0,
    aoiEnd: 0,
    aoiSteps: 3,
    pol: 'avg',
    targetMode: 'continuous',
    stepNm: 0.5,
    minEnabled: true,
    maxEnabled: true,
    minThick: 40,
    maxThick: 1000,
    totalEnabled: false,
    maxTotal: 3000,
    // The Color preset: the illuminant and observer its rows read under, and
    // the colour targets its editor holds (colorTargetModel.js).
    colorIlluminant: 'D65',
    colorObserver: 2,
    colorTargets: [] as object[],
});

// The environment the wizard's rows are scored in, by id, or null for every
// environment. An environment id names an environment of one design only, so
// each design keeps its own and a design the field was never set for opens at
// every environment.
export const meritWizardEnvironmentSession = createWindowSession({
    env: null as string | null,
}, { scope: 'design' });
