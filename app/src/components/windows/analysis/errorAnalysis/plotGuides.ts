import type { LineSeriesOption } from 'echarts';
import type { CompletedMonteCarloView, FieldMonteCarloView, MonteCarloViewSpread, RunResult } from './monteCarloTypes.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { buildMatColorMap, fieldLayerBands } from '../eFieldEvaluation/profileModel.js';
import { BASE_ENVIRONMENT } from '../../../../utils/environments/environments.js';

function layerBands(bounds: number[], side: FieldMonteCarloView['side'], snapshot: RunResult['snapshot'], environmentId: string) {
    const environment = snapshot.environments?.list.find(entry => entry.id === environmentId);
    if (!environment && environmentId !== BASE_ENVIRONMENT) return undefined;
    const design = (environment && 'design' in environment ? environment.design : snapshot.design) as SavedDesign;
    const layers = (side === 'front' ? design.frontLayers : design.backLayers)
        .filter(layer => (layer.thickness ?? 0) > 0);
    if (side === 'back') layers.reverse();
    if (bounds.length !== layers.length + 1) return undefined;
    const colors = buildMatColorMap(design, layers);
    return fieldLayerBands(bounds, layers.map(layer => colors[layer.material ?? '']));
}

type Curve = Pick<MonteCarloViewSpread, 'x' | 'layerBounds' | 'referenceNm'>;

/** Draw the nominal coating or phase reference and pin the field's depth to its sampled extent. */
export function monteCarloPlotGuides(nominal: LineSeriesOption, { view, environment }: Pick<CompletedMonteCarloView, 'view' | 'environment'>, curve: Curve, lineColor: string, snapshot?: RunResult['snapshot']) {
    const { x, layerBounds: bounds } = curve;
    const first = x[0];
    const last = x.at(-1);
    const reference = view.kind === 'delay' ? (view.quantity === 'phase' ? curve.referenceNm : view.referenceNm) : undefined;
    const min = first ?? Infinity;
    const max = last ?? -Infinity;
    const lines = view.kind === 'field' ? bounds?.slice(1, -1)
        : reference != null && reference >= min && reference <= max ? [reference] : undefined;
    if (lines?.length) nominal.markLine = {
        silent: true, symbol: 'none', label: { show: false },
        lineStyle: { color: lineColor, width: 1, opacity: 0.45, type: 'dotted' },
        data: lines.map(xAxis => ({ xAxis })),
    };
    if (view.kind !== 'field') return undefined;
    if (bounds && snapshot) nominal.markArea = layerBands(bounds, view.side, snapshot, environment.id);
    return { min: first, max: last };
}
