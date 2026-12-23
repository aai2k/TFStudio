import { registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { createWindowSession } from '../../windowSession.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';

type Session = { side: string; refLam: number; target: string; quantity: string; pol: string;
    lamStart: number; lamEnd: number; theta: number; showRef: boolean; showTargets: boolean;
    showMaterialBands: boolean; showTable: boolean; yAuto: boolean; yMin: number | null; yMax: number | null };

/** Side to show when a design is selected: whichever side carries the coating. */
function preferredSide(design: SavedDesign | null | undefined) {
    const frontCount = (design?.frontLayers || [])
        .filter(layer => layer.material && layer.thickness! > 0).length;
    const backCount = (design?.backLayers || [])
        .filter(layer => layer.material && layer.thickness! > 0).length;
    return frontCount === 0 && backCount > 0 ? 'back' : 'front';
}

export const gdGddSession = createWindowSession<Session, SavedDesign | null | undefined>({
    ...sessionDefaults('gdGddEvaluation') as Omit<Session, 'side' | 'refLam' | 'yMin' | 'yMax'>,
    side: 'front',
    refLam: 550,
    // Manual vertical bounds. Auto uses the robust range from
    // viewModel.autoYRange; these are cleared whenever the quantity changes,
    // because a range in fs means nothing once the curve is in fs^3.
    yMin: null,
    yMax: null,
}, {
    id: 'gdGddEvaluation',
    // The side and the reference wavelength describe the design and are reseeded
    // when one is selected, so saving them as defaults would have no effect.
    savable: registryKeys('gdGddEvaluation') as (keyof Session)[],
    onDesignChange: design => ({
        side: preferredSide(design),
        refLam: design?.referenceWavelength || 550,
    }),
});

// Target drawing: which tool is in hand and how a drawing snaps. These
// describe how the user works rather than the coating, so they carry across a
// design change. The level grid is not here: it follows the visible range.
export const gdGddTargetSession = createWindowSession({
    editMode: false,
    editTool: 'draw',
    snapOn: true,
    snapNm: 10,
});
