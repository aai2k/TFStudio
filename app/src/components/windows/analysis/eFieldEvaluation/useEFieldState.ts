import { rangeMaterials } from '../../../../utils/materials/materialRange.js';
import { useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { buildMatColorMap } from './profileModel.js';
import { eFieldSession } from './sessionState.js';
import { offeredSides } from '../availableSide.js';
import { useWindowSession } from '../../windowSession.js';
import { useCurrentEvaluation } from '../useAnalysisEvaluation.js';

import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { FieldProfile } from './profileViewModel.js';
import type { SetStateAction } from 'react';
declare const React: typeof import('react');
type WireProfile = Omit<FieldProfile, 'validLayers'> & { validLayers: (Omit<FieldProfile['validLayers'][number], 'nRef'> & { nRef: number | null })[] };
type View = { design: SavedDesign; number: number; label: string };
type Params = { lambda: number; theta: number; pol: string; side: string; refLambda: number | null };
const { useMemo } = React;

// A layer's index at the reference wavelength travels as null where the material has
// none there; the depth axis reads that as no usable index, which only NaN says.
function withMissingAsNaN(profile: WireProfile | null) {
    return profile
        ? { ...profile, validLayers: profile.validLayers.map(layer => ({ ...layer, nRef: layer.nRef ?? NaN })) }
        : null;
}

// The field of each environment shown, from the design that environment computes, by the
// backend; null for one with no layers on the side and while it computes.
function useProfiles(views: View[], params: Params) {
    const payload = useMemo(
        () => ({ designs: views.map(view => view.design), options: params }),
        [views, params]);
    const { data, pending } = useCurrentEvaluation<(WireProfile | null)[]>(true, 'fieldProfiles', payload);
    const profiles = useMemo(
        () => views.map((_view, k) => withMissingAsNaN(data?.[k] ?? null)),
        [views, data]);
    return { profiles, pending };
}

/**
 * The window's settings and what it draws: `profile`, the field in the
 * environment shown, the first under All, which also sets the layer colours;
 * and under All `sets`, each environment's `{ env, profile }` that has layers
 * to draw, `env` the environment, `{ number, label }`, null otherwise.
 */
export function useEFieldState(design: SavedDesign) {
    const [session, setField] = useWindowSession(eFieldSession, design);
    const {
        lambda, theta, pol, side, showTable, quantity, component, xUnit,
        axisRefFromDesign, axisRefLambda,
    } = session;
    const environment = useEnvironmentChoice(design, { overlay: true });
    const { views, every } = environment;
    // The λ₀ the depth axis is measured at. Following the design means reading
    // its reference wavelength on every render, not a copy taken when the
    // design was selected, so editing λ₀ in the Design Editor moves the axis
    // and the box together. Null leaves the choice to the backend, which is
    // where the fallbacks for a design carrying no λ₀ live.
    const designRef = design?.referenceWavelength! > 0 ? design.referenceWavelength! : null;
    const refLambda = axisRefFromDesign ? designRef : axisRefLambda;

    const params = useMemo(
        () => ({ lambda, theta, pol, side, refLambda }),
        [lambda, theta, pol, side, refLambda]);
    const { profiles, pending } = useProfiles(views, params);
    const [profile] = profiles;
    const sets = useMemo(() => (every
        ? views.map((view, k) => ({ env: { number: view.number, label: view.label }, profile: profiles[k] }))
            .filter(set => set.profile)
        : null), [every, views, profiles]);
    const matColorMap = useMemo(
        () => (profile?.validLayers ? buildMatColorMap(views[0]!.design, profile.validLayers) : {}),
        [profile, views],
    );
    const materials = useMemo(() => views.flatMap(view => rangeMaterials(view.design, side)), [views, side]);

    return {
        lambda, theta, pol, side, showTable, profile, sets, matColorMap, sideOffered: offeredSides(design),
        environment, materials, pending,
        // The box shows the λ₀ in force, so it never contradicts the axis title
        // next to it; it falls back to its own stored value only while the
        // design carries no λ₀ to read.
        axisRefFromDesign, axisRefLambda: refLambda ?? axisRefLambda,
        // What the two axes read and which component of the field they read,
        // travelling together since every curve, cell and axis title needs
        // all three.
        display: { quantity, component, xUnit },
        setLambda: (value: number | null) => setField('lambda', value!),
        setTheta: (value: number | null) => setField('theta', value!),
        setPol: (value: string) => setField('pol', value),
        setSide: (value: string) => setField('side', value),
        setShowTable: (value: SetStateAction<boolean>) => setField('showTable', value),
        setQuantity: (value: string) => setField('quantity', value),
        setComponent: (value: string) => setField('component', value),
        setXUnit: (value: string) => setField('xUnit', value),
        setAxisRefFromDesign: (value: boolean) => setField('axisRefFromDesign', value),
        setAxisRefLambda: (value: number | null) => setField('axisRefLambda', value!),
    };
}
