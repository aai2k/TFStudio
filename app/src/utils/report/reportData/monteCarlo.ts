import { monteCarloPlotX, monteCarloViewAxis } from '../../../components/windows/analysis/errorAnalysis/viewModel.js';
import { environmentLabel } from '../../../components/windows/design/environments/currentEnvironment.js';
import { designMaterialLookup, embedDesignMaterials } from '../../materials/designMaterials.js';
import { dispersionFingerprint } from '../../materials/catalogStamps.js';
import { environmentDesign, environmentsOf } from '../../environments/environments.js';
import { designTemperature } from '../../environments/environmentTemperature.js';
import type { CompletedMonteCarloView, RunResult } from '../../../components/windows/analysis/errorAnalysis/monteCarloTypes.js';
import type en from '../../../constants/locales/en.js';
import type { SavedDesign, SavedLayer, SavedMaterial } from '../../io/newDesign.js';

export type MonteCarloReportSelection = { mcView?: string; mcSide?: string; mcViewKey?: string };
export type MonteCarloReportRun = Omit<RunResult, 'snapshot'> & Partial<Pick<RunResult, 'snapshot'>>;

function matchingViews(runs: readonly MonteCarloReportRun[], selection: MonteCarloReportSelection) {
    const { mcView = 'spectrum', mcSide = '' } = selection;
    return runs.flatMap(result => (result.viewResults ?? [])
        .filter(entry => entry.view.kind === mcView && (!mcSide || entry.view.side === mcSide))
        .map(view => ({ result, view })))
        .sort((a, b) => b.view.completionOrder - a.view.completionOrder);
}

function selectedResult(matches: ReturnType<typeof matchingViews>, key = '') {
    if (!key) return matches[0];
    // Older templates stored the geometry alone. Only an unambiguous match identifies a result.
    const pinned = matches.filter(({ view }) => view.resultId === key || view.key === key);
    return pinned.length === 1 ? pinned[0] : undefined;
}

export function monteCarloResultOptions(runs: readonly MonteCarloReportRun[], settings: MonteCarloReportSelection, t: typeof en) {
    const matches = matchingViews(runs, settings);
    const options = matches.map(({ result, view }) => ({
        id: view.resultId, label: `${t.report.mcSeed(result.seed)} · ${describeReportMonteCarloView(view, t)}`,
    }));
    const key = settings.mcViewKey ?? '';
    const selected = key && selectedResult(matches, key);
    if (key && !selected) options.push({ id: key, label: t.report.window.mcUnavailableResult });
    return {
        value: selected ? selected.view.resultId : key,
        options: [{ id: '', label: t.report.window.mcLatestResult }, ...options],
    };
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
        design.referenceWavelength, designTemperature(design), stack(design.frontLayers), stack(design.backLayers),
    ]);
}

function materialModel(material: SavedMaterial) {
    return JSON.stringify([dispersionFingerprint(material), material.shiftOf ?? null, material.dn ?? 0, material.dk ?? 0]);
}

function coatingChanged(current: SavedDesign, snapshot: RunResult['snapshot']) {
    if (coatingGeometry(current) !== coatingGeometry(snapshot.design)) return true;
    const currentMaterials = embedDesignMaterials(current).materials ?? {};
    const changedMaterial = Object.entries(snapshot.design.materials ?? {}).some(([id, material]) => {
        const latest = currentMaterials[id];
        return !latest || materialModel(latest) !== materialModel(material);
    });
    if (changedMaterial) return true;
    // At another temperature, material constants determine the effective film indices and thicknesses.
    const resolve = designMaterialLookup(current);
    try {
        return (snapshot.environments?.list ?? []).some(env => 'design' in env
            && coatingGeometry(env.design as SavedDesign) !== coatingGeometry(environmentDesign(current, env.id, resolve)));
    } catch {
        // A material required for a recorded environment can be missing from the current design.
        return true;
    }
}

export function selectReportMonteCarlo(runs: readonly MonteCarloReportRun[], settings: MonteCarloReportSelection, current?: SavedDesign) {
    const selected = selectedResult(matchingViews(runs, settings), settings.mcViewKey);
    const oldSpectrum = !selected && !settings.mcViewKey && (settings.mcView ?? 'spectrum') === 'spectrum'
        ? runs.find(run => run.lambda?.length && (!settings.mcSide || run.snapshot?.options.evalMode === settings.mcSide)) : null;
    const result = selected?.result ?? oldSpectrum ?? (settings.mcViewKey ? null : runs[0] ?? null);
    const view = selected?.view ?? null;
    const captured = result?.snapshot;
    return { result, view, legacy: Boolean(oldSpectrum), coatingChanged: Boolean(current && captured && coatingChanged(current, captured)) };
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
