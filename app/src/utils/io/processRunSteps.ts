import type { buildDepositionModel } from '../../components/windows/dataExchange/processSimulator/model.js';
type ModelDesign = NonNullable<Parameters<typeof buildDepositionModel>[0]>;
type Design = ModelDesign & { name?: string; referenceWavelength?: number };
type Chips = NonNullable<Parameters<typeof buildDepositionModel>[2]>;
export type ProcessOptions = { activeSide: string; secondSurface: string; quantity: string; aoi: number; polarization: string; lambdaStart: number; lambdaEnd: number; lambdaStep: number; outputDir?: string; appVersion?: string; projectLabel?: string; chips?: Chips | null };
type Spectra = { lambda: number[]; baseline: number[]; steps: number[][] };
/**
 * The deposition steps of a Process Exporter save and the spectrum at each.
 *
 * A step is the state after layers 1..k of the active coating are deposited at full thickness,
 * with the opposite surface fixed (bare or fully coated) for the whole run. The piece is read in
 * the chamber, in air. On witness chips each chip is its own short run on bare chip glass. The
 * spectra are the backend's (`processSteps`): one call for the whole run.
 *
 * Layer-numbering convention (chamber deposition order):
 *   Layer 1 = first deposited = layer touching substrate.
 *   Layer N = last deposited  = outermost layer.
 *
 * TFStudio array convention:
 *   frontLayers: [topmost, ..., layer touching substrate]   (last = substrate-side)
 *   backLayers:  [layer touching substrate, ..., outermost] (first = substrate-side)
 */

import { evaluateOnAnalysisWorker } from '../../components/windows/analysis/useAnalysisEvaluation.js';
import { designMaterialLookup } from '../materials/designMaterials.js';
import { CHAMBER_MEDIUM_ID } from '../monitoring/chamberMedium.js';
import { chipsInRunOrder } from '../monitoring/monoSim.ts';

/**
 * The steps of one save in run order, as `{ cfg, run, index, total }`: `cfg` is what the step's
 * file is built from, its spectrum included; `run` is the part or the chip the step belongs to,
 * with its size, folder and, on a chip, the design layer of each of its steps.
 *
 * opts: activeSide, secondSurface ('bare' | 'coated'), quantity, aoi (degrees), polarization,
 * lambdaStart, lambdaEnd, lambdaStep (nm), outputDir, appVersion, projectLabel, and chips
 * ({ chipByStep, chipMaterial, witnessRatio } for a run read on witness chips, null for the part).
 */
export async function* runSteps(design: Design, opts: ProcessOptions) {
    const setup = runSetup(design, opts);
    if (!setup) return;
    const spectra = await evaluateOnAnalysisWorker('processSteps', {
        design,
        setup: {
            activeSide: opts.activeSide, secondSurface: opts.secondSurface, quantity: opts.quantity,
            aoi: opts.aoi, polarization: opts.polarization, lambdaStart: opts.lambdaStart,
            lambdaEnd: opts.lambdaEnd, lambdaStep: opts.lambdaStep, chips: opts.chips || null,
        },
    }) as Spectra;
    yield* (opts.chips ? chipSteps(setup, opts, spectra) : partSteps(setup, opts, spectra));
}

function runSetup(design: Design, opts: ProcessOptions) {
    const {
        activeSide, quantity, aoi, polarization,
        lambdaStart, lambdaEnd, lambdaStep,
        appVersion = '',
        projectLabel = '',
        chips = null,
    } = opts;

    const resolveMaterial = designMaterialLookup(design);
    const controlLambda = design.referenceWavelength || 550;

    // Deposition order, substrate side first, over every layer of the side so a chip plan indexed
    // by step still applies once the empty layers are dropped. frontLayers storage is
    // substrate-side last, backLayers storage substrate-side first.
    const frontStored = design.frontLayers || [];
    const backStored = design.backLayers || [];
    const activeAll = activeSide === 'front' ? [...frontStored].reverse() : backStored.slice();
    const otherDep = (activeSide === 'front' ? backStored.slice() : [...frontStored].reverse())
        .filter(l => l && l.thickness! > 0);

    const ratio = chips ? (chips.witnessRatio || 1) : 1;
    const allLayers = activeAll
        .map((l, step) => ({ l, chip: chips ? (chips.chipByStep?.[step] ?? 1) : null }))
        .filter(({ l }) => l && l.thickness! > 0)
        .map(({ l, chip }) => ({
            materialId: l.material,
            thickness: l.thickness! * ratio,
            matObj: resolveMaterial(l.material),
            chip,
        }));

    const N = allLayers.length;
    if (N === 0) return null;

    const substrateMat = resolveMaterial((chips && chips.chipMaterial) || design.substrate?.material);
    const substrateThk = design.substrate?.thickness || 1.0;
    // The part or the chip sits in the chamber: air on both sides of it, whatever media the design
    // is embedded in. The header's match medium of 1.0 tells the monitoring software the same.
    const air = resolveMaterial(CHAMBER_MEDIUM_ID);
    const common = {
        designName: design.name, controlLambda, aoi, polarization, quantity,
        lambdaStart, lambdaEnd, lambdaStep, substrateMat, substrateThk,
        incidentMat: air, exitMat: air, appVersion, projectLabel, runSize: N,
    };
    return { allLayers, otherDep, resolveMaterial, common };
}

// A spectrum of one step as the files read it: the wavelengths and the one quantity.
const spectrumOf = (spectra: Spectra, index: number, quantity: string) => ({
    lambda: spectra.lambda, [quantity === 'R' ? 'R' : 'T']: spectra.steps[index],
});

// Each chip is its own short run from bare glass, grown like a front coating whichever side of
// the part the run deposits, back face bare. Its files go in a folder of their own, numbered from
// 01 on the chip, and each one names the design layer it belongs to.
function* chipSteps(setup: NonNullable<ReturnType<typeof runSetup>>, opts: ProcessOptions, spectra: Spectra) {
    const { allLayers, common } = setup;
    const outputDir = opts.outputDir || '';
    const N = allLayers.length;
    let index = 0;
    for (const { chip, steps } of chipsInRunOrder(allLayers.map(l => l.chip!))) {
        const subdir = `chip-${chip}`;
        const chipLayers = steps.map(i => allLayers[i]!);
        const run = { chip, subdir, size: chipLayers.length, designLayers: steps.map(i => i + 1) };
        for (let k = 1; k <= chipLayers.length; k++) {
            const cfg = {
                ...common, allLayers: chipLayers, stepK: k, spectrum: spectrumOf(spectra, steps[k - 1]!, opts.quantity),
                otherSideLayers: [], activeSide: 'front',
                outputDir: outputDir ? `${outputDir.replace(/[\\/]+$/, '')}\\${subdir}` : subdir,
                comment: `Witness chip ${chip}, layer ${k} of ${chipLayers.length} on the chip: `
                    + `design layer ${steps[k - 1]! + 1} of ${N}`,
            };
            index += 1;
            yield { cfg, run, index, total: N };
        }
    }
}

function* partSteps(setup: NonNullable<ReturnType<typeof runSetup>>, opts: ProcessOptions, spectra: Spectra) {
    const { allLayers, otherDep, resolveMaterial, common } = setup;
    const { activeSide, secondSurface, outputDir = '' } = opts;
    const N = allLayers.length;
    const otherSideLayers = (secondSurface === 'coated')
        ? otherDep.map(l => ({
            materialId: l.material,
            thickness: l.thickness,
            matObj: resolveMaterial(l.material),
        }))
        : [];
    const run = { chip: null, subdir: null, size: N };
    for (let k = 1; k <= N; k++) {
        const cfg = { ...common, allLayers, stepK: k, otherSideLayers, activeSide, outputDir, spectrum: spectrumOf(spectra, k - 1, opts.quantity) };
        yield { cfg, run, index: k, total: N };
    }
}
