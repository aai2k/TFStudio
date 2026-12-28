import { selectGdGddTargets } from './gdTargets.js';
import { gdGddSession } from './sessionState.js';
import { useWindowSession } from '../../windowSession.js';
import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { offeredSides } from '../availableSide.js';
import { rowsShown, useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { rangeMaterials } from '../../../../utils/materials/materialRange.js';
import { useCurrentEvaluation } from '../useAnalysisEvaluation.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { SetStateAction } from 'react';
import type { Spectrum } from './viewModel.js';
import type { joinModelNotes } from '../../../../utils/physics/phaseDispersion/modelNotes.js';

declare const React: typeof import('react');
export type RawSpectrum = Spectrum & NonNullable<Parameters<typeof joinModelNotes>[0]> & { adaptivePointCount?: number };
type Views = ReturnType<typeof useEnvironmentChoice>['views'];
type Options = { side: string; target: string; polarization: string; thetaDeg: number; preview: boolean; lambdaStart: number; lambdaEnd: number };

const { useMemo } = React;

// How many layers of the side take part: a design with none has nothing to compute.
function sideLayerCount(liveDesign: SavedDesign | null | undefined, side: string) {
    const layers = side === 'back' ? liveDesign?.backLayers : liveDesign?.frontLayers;
    return (layers || []).filter(layer => layer.material && layer.thickness! > 0).length;
}

// The spectrum of each environment shown, `{ env, raw }` with `env` its
// `{ number, label }`, each from the design that environment computes, by the
// backend; null while it computes, when the side has no layers or when the
// computation failed.
function useSpectra(liveDesign: SavedDesign | null | undefined, views: Views, options: Options) {
    const active = sideLayerCount(liveDesign, options.side) > 0;
    const payload = useMemo(
        () => ({ designs: views.map(view => view.design), options }),
        [views, options]);
    const { data, pending } = useCurrentEvaluation<RawSpectrum[]>(active, 'gdGddSpectra', payload);
    const spectra = useMemo(() => (data && data.length === views.length
        ? views.map((view, index) => ({
            env: { number: view.number, label: view.label },
            raw: data[index]!,
        }))
        : null), [data, views]);
    return { spectra, pending };
}

export function useGDGDDState(design: SavedDesign | null | undefined) {
    // Following the sampled design keeps a run from driving one full recompute
    // per optimizer progress message; `preview` drops to the coarse grid for
    // the duration, since the curve is being watched rather than read.
    const { design: liveDesign, preview } = useLiveDesign();
    // The environments the Environment droplist names, each seen in the
    // sampled design; environment 1's design is the sampled design itself.
    const environment = useEnvironmentChoice(liveDesign, { overlay: true });
    const { views, every } = environment;
    const [session, setField, patch] = useWindowSession(gdGddSession, design);
    const {
        side, target, quantity, pol, lamStart, lamEnd, theta, refLam, showRef, showTargets,
        showTable, yAuto, yMin, yMax,
    } = session;

    // Computed in the same render as the views they belong to, so the curves,
    // the legend and the table never name different environments.
    const options = useMemo(() => ({
        side, target, polarization: pol, thetaDeg: theta, preview: !!preview,
        lambdaStart: Math.min(lamStart, lamEnd), lambdaEnd: Math.max(lamStart, lamEnd),
    }), [side, target, pol, theta, preview, lamStart, lamEnd]);
    const { spectra, pending } = useSpectra(liveDesign, views, options);
    // The materials the range notice and the shaded bands read: those of the
    // side computed, in every environment shown.
    const materials = useMemo(() => views.flatMap(view => rangeMaterials(view.design, side)), [views, side]);

    // Rebuilt only when the operands or the curve selection change: this array
    // is a chart input, and a fresh one on every render re-plots the whole
    // trace set. The rows are those scored in the environment shown, every row
    // under All.
    const shownRows = useMemo(() => rowsShown(liveDesign, every, views), [liveDesign, every, views]);
    const targets = useMemo(() => selectGdGddTargets(shownRows, {
        side, target, quantity, polarization: pol, thetaDeg: theta,
        surfaceMode: liveDesign?.surfaceMode,
    }), [shownRows, liveDesign?.surfaceMode,
        side, target, quantity, pol, theta]);

    return {
        liveDesign, environment, materials, pending,
        side, setSide: (value: string) => setField('side', value), sideOffered: offeredSides(liveDesign || design),
        target, setTarget: (value: string) => setField('target', value),
        quantity,
        // Changing quantity changes the unit, so any manual bounds are dropped
        // rather than carried from fs into fs^3.
        setQuantity: (value: string) => patch({ quantity: value, yMin: null, yMax: null }),
        pol, setPol: (value: string) => setField('pol', value),
        lamStart, setLamStart: (value: number | null) => setField('lamStart', value as number),
        lamEnd, setLamEnd: (value: number | null) => setField('lamEnd', value as number),
        theta, setTheta: (value: number | null) => setField('theta', value as number),
        refLam, setRefLam: (value: number | null) => setField('refLam', value as number),
        showRef, setShowRef: (value: SetStateAction<boolean>) => setField('showRef', value),
        targets, showTargets, setShowTargets: (value: SetStateAction<boolean>) => setField('showTargets', value),
        showMaterialBands: session.showMaterialBands, setShowMaterialBands: (value: boolean) => setField('showMaterialBands', value),
        // The first environment's spectrum, and under All every environment's.
        raw: spectra ? spectra[0]!.raw : null,
        sets: every ? spectra : null,
        showTable, setShowTable: (value: SetStateAction<boolean>) => setField('showTable', value),
        yAuto, setYAuto: (value: SetStateAction<boolean>) => setField('yAuto', value),
        yMin, setYMin: (value: number | null) => setField('yMin', value),
        yMax, setYMax: (value: number | null) => setField('yMax', value),
    };
}
