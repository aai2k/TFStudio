import { measuredCurveData, type makeMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
import { fractionFromLog, LOG_READING_FLOOR, logOperand, logValue } from '../../../../utils/physics/optimizer/logReadings.js';
import { measuredCurveChannel, isEllipsometricQuantity } from '../../../../utils/physics/optimizer/measuredCurveType.js';
import { targetColor, targetDash, type TargetOperand } from '../../../../utils/physics/spectrumTargets/style.js';
import { orderedFitSamples } from '../fitSamples.js';
import { yScaleReadsQuantity } from './yScale.js';

type Curve = ReturnType<typeof makeMeasuredCurve>;
type Target = TargetOperand & { aoi?: number | null; meritRow?: number };
type Samples = { x: number[]; y: number[] };
type Trace = {
    id: string; key: string; aoi: number; name: string; samples: Samples;
    sourceId?: string; color?: string; target?: { dash: string }; hidden?: boolean;
};

function curveKey(quantity: string, pol?: string | null) {
    return quantity + (pol === 's' || pol === 'p' ? pol : '');
}

// Count IDs before filtering. Legacy files can contain missing or duplicate IDs.
function traceIds(kind: string, rows: { id?: string | number | null; meritRow?: number }[]) {
    const counts = new Map<string | number, number>();
    for (const row of rows) {
        if (row?.id != null) counts.set(row.id, (counts.get(row.id) ?? 0) + 1);
    }
    return rows.map((row, i) => {
        const id = row?.id;
        if (id == null || id === '' || counts.get(id) !== 1) return kind + '-row/' + (row?.meritRow ?? i + 1);
        return kind + (typeof id === 'number' ? '-number/' : '/') + id;
    });
}

function imports(curves: Curve[], linked: Set<string | null | undefined>, yScale?: string): Trace[] {
    const traces: Trace[] = [];
    const ids = traceIds('measured', curves);
    curves.forEach((curve, index) => {
        if (!curve || !yScaleReadsQuantity(yScale, curve.quantity)) return;
        const hidden = curve.visible === false;
        if (hidden && !linked.has(curve.id)) return;
        const samples = measuredCurveData(curve);
        if (!samples.x.length) return;
        traces.push({
            id: ids[index]!, key: curveKey(curve.quantity, curve.pol),
            sourceId: curve.id, name: curve.name, color: curve.color, aoi: curve.aoi ?? 0, samples, hidden,
        });
    });
    return traces;
}

function snapshot(row: Target, yScale?: string) {
    if (row.type !== 'MCURVE' || !row.enabled) return null;
    const quantity = measuredCurveChannel({ quantity: row.quantity });
    if (!quantity || isEllipsometricQuantity(quantity) || !yScaleReadsQuantity(yScale, quantity)) return null;
    const { sampleLambdas, sampleTargets } = row;
    if (!Array.isArray(sampleLambdas) || !Array.isArray(sampleTargets) || !sampleLambdas.length || sampleLambdas.length !== sampleTargets.length) return null;
    const { x, y: values } = orderedFitSamples(sampleLambdas, sampleTargets);
    const log = logOperand(quantity);
    const y = log ? values.map(value => fractionFromLog(log.unit, value)) : values;
    return { key: curveKey(log?.channel ?? quantity, row.pol), aoi: row.aoi ?? 0, samples: { x, y }, values, unit: log?.unit };
}

type Fit = NonNullable<ReturnType<typeof snapshot>>;

// Compare dB readings in their stored unit. The last bits of log10 can
// differ between runtimes. Never match darker readings through the dB floor.
function sameValue(value: number, fit: Fit, i: number) {
    if (value === fit.samples.y[i]) return true;
    if (!fit.unit || value < LOG_READING_FLOOR) return false;
    const stored = fit.values[i]!;
    return Math.abs(logValue(fit.unit, value) - stored) <= 4 * Number.EPSILON * Math.max(1, Math.abs(stored));
}

function sameTrace(item: Trace, fit: Fit) {
    if (item.key !== fit.key || item.aoi !== fit.aoi) return false;
    const { x, y } = item.samples;
    return x.length === fit.samples.x.length && x.every((nm, i) => nm === fit.samples.x[i] && sameValue(y[i]!, fit, i));
}

/** The chart, its tooltip and Measure share the full instrument or fit grid.
 * A trimmed or resampled fit can differ from its still-visible source. */
export function sampledSpectra(curves: Curve[] | null | undefined, targets: Target[] | null | undefined, yScale?: string) {
    const linked = new Set(targets?.filter(row => row.type === 'MCURVE' && row.enabled).map(row => row.curveId));
    const traces = imports(curves ?? [], linked, yScale);
    const ids = traceIds('measured-target', targets ?? []);
    targets?.forEach((row, index) => {
        const trace = snapshot(row, yScale);
        if (!trace) return;
        const tag = 'MCURVE ' + (row.meritRow ?? index + 1);
        const name = row.curveName ? tag + ' · ' + row.curveName : tag;
        const source = row.curveId ? traces.find(item => item.sourceId === row.curveId && sameTrace(item, trace)) : undefined;
        // A single import can stand in for one fit. Copied rows keep their own entries.
        if (source) source.sourceId = undefined;
        if (source && !source.hidden) {
            source.name = row.curveName === source.name ? name : name + ' · ' + source.name;
            return;
        }
        const fit = {
            key: trace.key, aoi: trace.aoi, samples: trace.samples, name,
            color: targetColor(row), target: { dash: targetDash(row) },
        };
        // Keep the selected spectrum when its identical source is checked or unchecked.
        if (source) Object.assign(source, fit, { hidden: false });
        else traces.push({ ...fit, id: ids[index]! });
    });
    return traces.filter(trace => !trace.hidden);
}

export function traceLabel(trace: Trace, labels: Record<string, string>, measured: (channel: string, name: string) => string) {
    const channel = `${labels[trace.key] ?? trace.key} @ ${trace.aoi}°`;
    return trace.target ? channel + ' · ' + trace.name : measured(channel, trace.name);
}
