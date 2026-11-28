/**
 * The Filter Design wizard's finished design. The layers of the filter and its coat come from the
 * backend (`filterBuild`); this module writes the request and assembles the design file around the
 * answer: the layers as the project stores them, the continuous range-target operands that make the
 * design consistent with the Merit Function Editor, and the notes.
 */

import { evaluateOnAnalysisWorker } from '../../components/windows/analysis/useAnalysisEvaluation.js';
import {
    DEFAULT_CONSTRAINT_LAST_LAYER, makeOperand, makeDmfsOperand, makeConstraintOperand,
} from '../physics/optimizer.js';

type Carrier = { matH: string; matL: string; substrateMaterial: string; incidentMedium: string };
type OperandSettings = { lambda0_nm: number; halfPass: number; halfStop: number; aoi?: number; pol?: string; stopSpan?: number | null; minThicknessNm?: number; maxThicknessNm?: number; label?: string; passLevel?: number; stopLevel?: number };
type BuildSettings = Carrier & OperandSettings & { name?: string; substrateThicknessMm?: number; exitMedium?: string; candidate: { mirrors: number[]; spacers: number[] }; arMode?: 'none' | '1layer' | 'vcoat' };
type BuiltFilter = { referenceNm: number; layers: { tag: string; d: number }[] };

function _uid() { return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`; }

/**
 * A design that holds the four materials of the wizard, so that the backend gets their definitions
 * with the request: the substrate, the incident medium, and one layer of each coating material.
 */
export function filterDesignCarrier({ matH, matL, substrateMaterial, incidentMedium }: Carrier) {
    return {
        name: 'Filter Design',
        incidentMedium,
        exitMedium: incidentMedium,
        substrate: { material: substrateMaterial, thickness: 1 },
        frontLayers: [
            { id: 'h', material: matH, thickness: 100 },
            { id: 'l', material: matL, thickness: 100 },
        ],
        backLayers: [],
    };
}

// JS: src/utils/filter/filterDesignBuild.js
/**
 * Build continuous-target merit operands for a band-pass filter.
 *   - DMFS comment header, naming the pass and stop levels (% transmission) the
 *     bands were designed to
 *   - TGT  target 1.0 over the passband  [λ₀ ± halfPass]
 *   - TGT  target 0.0 over each stopband [halfStop … halfStop+stopSpan]
 *   - MNT / MXT thickness constraints, over a layer range that also covers the
 *     layers synthesis adds later
 */
export function buildFilterOperands({
    lambda0_nm, halfPass, halfStop, aoi = 0, pol = 'avg',
    stopSpan = null, minThicknessNm = 7, maxThicknessNm = 9999, label = 'Filter',
    passLevel = 89.13, stopLevel = 0.1,
}: OperandSettings) {
    const span = stopSpan || Math.max(halfStop * 2.5, halfStop + 5 * halfPass);
    const ops = [];
    ops.push(makeDmfsOperand(
        `${label}  λ₀=${lambda0_nm.toFixed(1)} nm  passband ±${halfPass} nm (T≥${+passLevel.toFixed(2)}%)  ` +
        `reject ±${halfStop} nm (T≤${+stopLevel.toFixed(2)}%)  AOI=${aoi}°  pol=${pol}`));
    // Passband: continuous T target = 1
    ops.push(makeOperand({
        type: 'TGT', target: 1.0, targetEnd: 1.0,
        lambdaStart: lambda0_nm - halfPass, lambdaEnd: lambda0_nm + halfPass,
        aoi, pol, weight: 1.0,
    }));
    // Low stopband: continuous T target = 0
    ops.push(makeOperand({
        type: 'TGT', target: 0.0, targetEnd: 0.0,
        lambdaStart: lambda0_nm - halfStop - span, lambdaEnd: lambda0_nm - halfStop,
        aoi, pol, weight: 1.0,
    }));
    // High stopband: continuous T target = 0
    ops.push(makeOperand({
        type: 'TGT', target: 0.0, targetEnd: 0.0,
        lambdaStart: lambda0_nm + halfStop, lambdaEnd: lambda0_nm + halfStop + span,
        aoi, pol, weight: 1.0,
    }));
    // Thickness constraints: one-sided quadratic penalties over every layer.
    const lastLayer = DEFAULT_CONSTRAINT_LAST_LAYER;
    ops.push(makeConstraintOperand({ type: 'MNT', lambdaStart: 1, lambdaEnd: lastLayer, target: minThicknessNm }));
    ops.push(makeConstraintOperand({ type: 'MXT', lambdaStart: 1, lambdaEnd: lastLayer, target: maxThicknessNm }));
    return ops;
}

// JS: src/utils/filter/filterDesignBuild.js
/**
 * The design of a chosen integer-search candidate: the filter laid at the reference the backend
 * solves (a filter used off normal has its band at a shorter wavelength than the one its quarter
 * waves were laid at, so the reference is stretched until the band lands on λ₀ at the working
 * angle), the coat of `arMode`, and the operands.
 *
 * @param {object} p
 * @param {string} [p.name='Filter Design']
 * @param {string} p.matH @param {string} p.matL  catalog material ids
 * @param {string} p.substrateMaterial @param {number} [p.substrateThicknessMm=1]
 * @param {string} p.incidentMedium @param {string} [p.exitMedium]
 * @param {number} p.lambda0_nm
 * @param {{mirrors:number[], spacers:number[]}} p.candidate  both vectors indexed from the substrate
 * @param {'none'|'1layer'|'vcoat'} [p.arMode='vcoat']
 * @param {number} p.halfPass @param {number} p.halfStop
 * @param {number} [p.aoi=0] @param {string} [p.pol='avg']
 * @param {number} [p.passLevel] @param {number} [p.stopLevel]
 */
export async function buildFilterDesignObject(p: BuildSettings) {
    const {
        name = 'Filter Design',
        matH, matL, substrateMaterial,
        substrateThicknessMm = 1.0,
        incidentMedium, exitMedium = incidentMedium,
        lambda0_nm, candidate, arMode = 'vcoat',
        halfPass, halfStop, aoi = 0, pol = 'avg', passLevel, stopLevel,
    } = p;

    const built = await evaluateOnAnalysisWorker('filterBuild', {
        design: filterDesignCarrier({ matH, matL, substrateMaterial, incidentMedium }),
        params: {
            matH, matL, substrateMaterial, incidentMedium, lambda0_nm,
            passHalf_nm: halfPass, stopHalf_nm: halfStop, aoi, heldAoi: aoi, pol,
        },
        mirrors: candidate.mirrors, spacers: candidate.spacers, arMode,
    }) as BuiltFilter;
    const reference_nm = built.referenceNm;

    const seed = _uid();
    const frontLayers = built.layers.map((layer, i) => ({
        id: `l-${seed}-${i}`,
        material: layer.tag === 'H' ? matH : matL,
        thickness: layer.d,
        locked: false,
    }));

    const operands = buildFilterOperands({
        lambda0_nm, halfPass, halfStop, aoi, pol, passLevel, stopLevel,
        label: `Filter ${candidate.mirrors.length - 1}-cavity`,
    });

    const totalNm = frontLayers.reduce((s, l) => s + l.thickness, 0);
    return {
        id: `design-${seed}`,
        name,
        incidentMedium,
        substrate: { material: substrateMaterial, thickness: substrateThicknessMm },
        exitMedium,
        surfaceMode: 'front_only',
        frontLayers,
        // The layers are quarter waves at the build reference, not at λ₀, so this
        // is the wavelength their QWOT values come out whole at.
        referenceWavelength: reference_nm,
        meritOperands: operands,
        notes:
            `Generated by Filter Design wizard\n` +
            `λ₀ = ${lambda0_nm} nm,  H = ${matH},  L = ${matL},  substrate = ${substrateMaterial}\n` +
            `${candidate.mirrors.length - 1}-cavity, mirrors=[${candidate.mirrors.join(' ')}] ` +
            `spacers=[${candidate.spacers.join(' ')}] (substrate first)\n` +
            (aoi > 0
                ? `Working angle ${aoi}° (${pol}), quarter waves laid at ${reference_nm.toFixed(2)} nm so the band sits at λ₀ there\n`
                : '') +
            `AR: ${arMode}.  ${frontLayers.length} layers, Th ≈ ${totalNm.toFixed(1)} nm`,
        filterRecipe: {
            lambda0_nm, halfPass, halfStop, arMode, aoi, pol, reference_nm,
            matH, matL, substrateMaterial, incidentMedium, exitMedium,
            mirrors: candidate.mirrors, spacers: candidate.spacers,
        },
    };
}
