import { registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { createWindowSession } from '../../windowSession.js';

type View = { showWhole: boolean; showTable: boolean };

// Only which strips are open. The temperatures, the substrate thickness and
// its diameter are design data, not view state: the same file has to print the
// same table on any machine, so they are saved with the design and edited
// through the design context.
export const stressViewSession = createWindowSession<View>({
    ...sessionDefaults('stressAnalysis') as View,
}, {
    id: 'stressAnalysis',
    savable: registryKeys('stressAnalysis') as (keyof View)[],
});
