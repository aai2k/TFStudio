import { paletteColors } from '../../../../constants/analysisDefaults.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import { rangeMaterials } from '../../../../utils/materials/materialRange.js';
import { useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { buildMatColorMap, sideHasLayers, sideStackLayers } from './model.js';
import { buildAdmittanceTableRows, buildMaterialNames } from './tableModel.js';
import { offeredSides, resolveAvailableSide } from '../availableSide.js';
import { admittanceSession } from './sessionState.js';
import { useWindowSession } from '../../windowSession.js';
import { useCurrentEvaluation } from '../useAnalysisEvaluation.js';

import type { SetStateAction } from 'react';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { TableLocus } from './tableModel.js';
declare const React: typeof import('react');
type Locus = TableLocus & { view: string; N: number; arcs: (TableLocus['arcs'][number] & { re: number[]; im: number[] })[];
    marks: { Y0: [number, number]; eta0: [number, number]; etaS: [number, number] } };
type Env = { number: number; label: string };
type View = Env & { design: SavedDesign };
type Set = { env: Env | null; design: SavedDesign; series: Locus[] | null };
const { useEffect, useMemo } = React;

/**
 * The loci of each environment the window shows, `{ env, design, series }`:
 * `env` the environment, `{ number, label }`, under All and null otherwise,
 * `design` the design it computes and `series` its loci, as the backend computed
 * them (`answers`, one for each environment, null for one with no layers on the side).
 */
function environmentLoci(views: View[], every: boolean, answers: (Locus[] | null)[]): Set[] {
    return views.map((view, k) => ({
        env: every ? { number: view.number, label: view.label } : null,
        design: view.design,
        series: answers[k]!,
    }));
}

// The loci the chart draws: one environment's, or under All every
// environment's in turn, each naming its environment in `env`.
function drawnSeries(sets: Set[] | null) {
    if (!sets) return null;
    return sets.flatMap(set => (set.env ? (set.series || []).map(item => ({ ...item, env: set.env })) : set.series || []));
}

// The table: one environment's rows, or under All each environment's in turn,
// naming it in the Environment column.
function environmentRows(sets: Set[] | null, matName: Record<string, string>) {
    return (sets || []).flatMap(set => {
        const rows = buildAdmittanceTableRows(set.series, matName, set.design);
        return set.env ? rows.map(row => ({ env: set.env!.label, ...row })) : rows;
    });
}

export function useAdmittanceDiagram(design: SavedDesign) {
    const [session, setField] = useWindowSession(admittanceSession, design);
    const { lambda, theta, pol, side, view } = session;
    const setLambda = (value: number | null) => setField('lambda', value!);
    const setSide = (value: string) => setField('side', value);
    const environment = useEnvironmentChoice(design, { overlay: true });
    const { views, every } = environment;

    const hasFront = !!(design?.frontLayers?.length);
    const hasBack = !!(design?.backLayers?.length);
    const availableSide = resolveAvailableSide(side, hasFront, hasBack);

    useEffect(() => {
        if (availableSide !== side) setSide(availableSide);
    }, [availableSide, side]);

    const hasData = sideHasLayers(design, side);

    const configured = useAnalysisColors('admittanceDiagram');
    const palette = useMemo(() => paletteColors(configured, 'mat'), [configured]);
    // An environment can make a layer of another material, so the colours and
    // names follow the layers of the designs the window computes.
    const shown = views[0]!.design;
    const colorLayers = useMemo(() => sideStackLayers(shown, side), [shown, side]);
    const matColorMap = useMemo(
        () => buildMatColorMap(colorLayers, palette),
        [colorLayers.map(l => l.material).join(','), palette],
    );
    const matName = useMemo(() => Object.assign({}, ...views.map(one => buildMaterialNames(
        one.design, sideStackLayers(one.design, side).filter(l => l.thickness! > 0)))), [views, side]);
    const materials = useMemo(() => views.flatMap(one => rangeMaterials(one.design, side)), [views, side]);
    const conditions = useMemo(
        () => ({ lambda_nm: lambda, theta_deg: theta, pol, side, view }),
        [lambda, theta, pol, side, view]);
    const payload = useMemo(() => ({ designs: views.map(one => one.design), conditions }), [views, conditions]);
    const { data: answers, pending, error } = useCurrentEvaluation<(Locus[] | null)[]>(hasData, 'admittanceLoci', payload);
    const sets = useMemo(() => (hasData && answers ? environmentLoci(views, every, answers) : null),
        [hasData, answers, views, every]);

    // While the backend computes the loci the diagram has none to draw.
    const series = useMemo(() => drawnSeries(sets) ?? (hasData ? [] : null), [sets, hasData]);
    const tableRows = useMemo(() => environmentRows(sets, matName), [sets, matName]);

    return {
        lambda, setLambda, theta, setTheta: (value: number | null) => setField('theta', value!),
        pol, setPol: (value: string) => setField('pol', value), side, setSide, sideOffered: offeredSides(design),
        view, setView: (value: string) => setField('view', value),
        showTable: session.showTable, setShowTable: (value: SetStateAction<boolean>) => setField('showTable', value),
        environment, materials,
        hasData, series, pending, error: hasData ? error : null, matColorMap, matName, tableRows,
    };
}
