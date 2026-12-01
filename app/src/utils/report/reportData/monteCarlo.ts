import { monteCarloPlotX, monteCarloViewAxis } from '../../../components/windows/analysis/errorAnalysis/viewModel.js';
import { environmentLabel } from '../../../components/windows/design/environments/currentEnvironment.js';
import { embedDesignMaterials } from '../../materials/designMaterials.js';
import { dispersionFingerprint } from '../../materials/catalogStamps.js';
import { environmentsOf } from '../../environments/environments.js';
import type { CompletedMonteCarloView, RunResult } from '../../../components/windows/analysis/errorAnalysis/monteCarloTypes.js';
import type en from '../../../constants/locales/en.js';
import type { SavedDesign, SavedLayer, SavedMaterial } from '../../io/newDesign.js';

export type MonteCarloReportSelection = { mcView?: string; mcSide?: string; mcViewKey?: string };
export type MonteCarloReportRun = Omit<RunResult, 'snapshot'> & Partial<Pick<RunResult, 'snapshot'>>;

export function reportMonteCarloViews(views: readonly CompletedMonteCarloView[], selection: MonteCarloReportSelection) {
    const { mcView = 'spectrum', mcSide = '' } = selection;
    return views.filter(entry => entry.view.kind === mcView && (!mcSide || entry.view.side === mcSide));
}

// Compare the coating as a calculation input independently of notes, names,
// layer IDs, and other editor state. Dispersion fingerprints ignore catalog
// display metadata, which also does not change the calculation.
function coatingGeometry(design: SavedDesign) {
    const stack = (layers: SavedLayer[]) => layers.map(layer => [layer.material, layer.thickness ?? 0, layer.locked === true]);
    const environments = environmentsOf(design).map(({ name: _name, ...inputs }) => inputs);
    return JSON.stringify([
        design.incidentMedium, design.exitMedium, design.substrate?.material, design.substrate?.thickness,
        design.surfaceMode, design.mfEvalMode, design.cone ?? null, environments, design.qualifiers ?? [],
        design.referenceWavelength, stack(design.frontLayers), stack(design.backLayers),
    ]);
}

function materialModel(material: SavedMaterial) {
    return JSON.stringify([dispersionFingerprint(material), material.shiftOf ?? null, material.dn ?? 0, material.dk ?? 0]);
}

function coatingChanged(current: SavedDesign, captured: SavedDesign) {
    if (coatingGeometry(current) !== coatingGeometry(captured)) return true;
    const currentMaterials = embedDesignMaterials(current).materials ?? {};
    return Object.entries(captured.materials ?? {}).some(([id, material]) => {
        const latest = currentMaterials[id];
        return !latest || materialModel(latest) !== materialModel(material);
    });
}

export function selectReportMonteCarlo(result: MonteCarloReportRun | null, settings: MonteCarloReportSelection, current?: SavedDesign) {
    const matches = reportMonteCarloViews(result?.viewResults ?? [], settings);
    const view = (settings.mcViewKey ? matches.find(entry => entry.key === settings.mcViewKey) : matches.at(-1)) ?? null;
    const legacy = Boolean(
        result?.lambda?.length && (settings.mcView ?? 'spectrum') === 'spectrum' && !settings.mcViewKey
        && (!settings.mcSide || result.snapshot?.options.evalMode === settings.mcSide),
    );
    const captured = result?.snapshot?.design;
    return { result, view, legacy, coatingChanged: Boolean(current && captured && coatingChanged(current, captured)) };
}

/** Match the plot and its yield, seed and error settings to the same recorded run. */
export function reportRunFor(runs: readonly MonteCarloReportRun[], settings: MonteCarloReportSelection) {
    return runs.find(run => {
        const { view, legacy } = selectReportMonteCarlo(run, settings);
        return view !== null || legacy;
    }) ?? runs[0] ?? null;
}

export function monteCarloReportViewName(kind: string, words: typeof en.report.window) {
    const names: Record<string, string> = {
        spectrum: words.blockNames.spectrum,
        field: words.blockNames.efield,
        delay: words.sourceWindows.gdGdd,
    };
    return names[kind] ?? names.spectrum!;
}

export function monteCarloReportSide(side: string, { sides, mcTotalSide }: typeof en.report.window) {
    return side === 'total' ? mcTotalSide : sides[side as keyof typeof sides];
}

/** Identifies the recorded view and its geometry in the picker and in the document. */
export function describeReportMonteCarloView(entry: CompletedMonteCarloView, t: typeof en) {
    const { view, environment, spread } = entry;
    const axis = monteCarloViewAxis(view, t, spread);
    const lambda = (nm: number) => `${nm} ${t.units.nm}`;
    const coords = monteCarloPlotX(view, spread.x.length ? [spread.x[0]!, spread.x[spread.x.length - 1]!] : []);
    const coordinateRange = `${coords.map(x => Number(x.toPrecision(6))).join('–')} ${axis.xUnit}`;
    const setup = view.kind === 'field'
        ? [lambda(view.wavelengthNm), axis.yLabel, axis.xLabel]
        : [coordinateRange];
    if (view.kind === 'spectrum') {
        setup.push(view.evenIn === 'wavenumber'
            ? `Δ ${view.wavenumberStep} ${t.units.cm1}` : `Δ ${lambda(view.lambdaStep)}`);
    }
    const phaseReference = spread.referenceNm;
    if (view.kind === 'delay' && view.quantity === 'phase' && phaseReference != null) setup.push(`λ₀ ${lambda(phaseReference)}`);
    return [
        view.kind === 'delay' ? `${axis.yLabel} · ${view.response}` : view.kind === 'spectrum' ? view.char : null,
        monteCarloReportSide(view.side, t.report.window),
        `${t.report.mcEnvironment} ${environmentLabel(environment, environment.number)}`, ...setup,
        `${t.report.aoi} ${view.theta}°`, view.polarization === 'avg' ? t.report.polAvg : view.polarization,
    ].filter(Boolean).join(' · ');
}
