/**
 * Turning the window's settings into a characterization run, and its result
 * into a material.
 *
 * Everything here is pure. The fit runs in the backend (crate tf-nk), which
 * reads the witness's materials itself.
 */

import { measuredCurveData } from '../../../../utils/io/spectrumTable.js';
import { ellipsometryCurves } from '../measuredEllipsometry/model.js';
import { resolveDesignMaterial } from '../../../../utils/materials/designMaterials.js';
import { INDEX_MODELS } from '../../../../utils/materials/characterization/nkFit.js';
import { evaluateDispersionFit } from '../../../../utils/materials/dispersionFits.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';

type Curve = ReturnType<typeof ellipsometryCurves>[number];
type Design = Partial<SavedDesign> & NonNullable<Parameters<typeof ellipsometryCurves>[0]> & { measuredCurves?: Curve[] };
type Settings = { measurementMode?: string; psiId?: string; deltaId?: string; transmittanceId?: string; reflectanceId?: string; deltaConvention?: string; substrateId?: string; substrateThicknessMm?: string | number | null; thicknessNm?: string | number | null; indexModel?: string; fixThickness?: boolean; lambdaStart?: string | number; lambdaEnd?: string | number };
type Fit = { rangeNm: [number, number] } & Record<string, unknown>;
export type FitResult = { fit: Fit; measured: Record<string, unknown>; thicknessNm: number; thicknessStatus: string };

const ENOUGH_POINTS = 8;

/**
 * Curves a characterization can run against, for one kind of measurement.
 *
 * The two kinds live in separate lists on the design because they are imported
 * by separate windows from separate instruments. Photometry never sees a Ψ/Δ
 * pair and ellipsometry never sees a spectrum, so neither mode can be handed
 * the wrong measurement by mistake.
 */
export function characterizableCurves(design: Design | null | undefined, measurementMode = 'photometry') {
    const list = measurementMode === 'ellipsometry'
        ? ellipsometryCurves(design)
        : (design?.measuredCurves || []);
    const wanted = measurementMode === 'ellipsometry' ? ['PSI', 'DEL'] : ['T', 'R'];
    return list
        .filter(curve => wanted.includes(curve.quantity))
        .filter(curve => (curve.x?.length || 0) >= ENOUGH_POINTS);
}

export function curveById(design: Design | null | undefined, id: string | null | undefined, measurementMode = 'photometry') {
    return characterizableCurves(design, measurementMode).find(curve => curve.id === id) || null;
}

/**
 * The curves a fresh window should start with: one transmittance and one
 * reflectance if the design holds both, because that pair is the only
 * combination that solves n and k at a wavelength rather than assuming one.
 */
export function defaultCurveSelection(design: Design | null | undefined) {
    const photometric = characterizableCurves(design, 'photometry');
    const angular = characterizableCurves(design, 'ellipsometry');
    return {
        transmittanceId: photometric.find(curve => curve.quantity === 'T')?.id || '',
        reflectanceId: photometric.find(curve => curve.quantity === 'R')?.id || '',
        psiId: angular.find(curve => curve.quantity === 'PSI')?.id || '',
        deltaId: angular.find(curve => curve.quantity === 'DEL')?.id || '',
    };
}

export function defaultMeasurementMode(design: Design | null | undefined) {
    const defaults = defaultCurveSelection(design);
    return (defaults.transmittanceId || defaults.reflectanceId) ? 'photometry' : 'ellipsometry';
}

function channelOf(curve: Curve, settings: Settings) {
    const { x, y } = measuredCurveData(curve);
    return {
        quantity: curve.quantity,
        lambdas: x,
        values: y,
        aoi: curve.aoi ?? 0,
        pol: curve.pol ?? 'avg',
        deltaConvention: settings.deltaConvention || curve.deltaConvention || 'azzam',
    };
}

/**
 * The approximate film thickness the settings start at.
 *
 * A witness sample is often opened next to a design that already models it, so a
 * design carrying a single film is taken to be that film. With nothing to read,
 * the field falls back to the thickness a new layer gets in the Design Editor,
 * which is also the right order of magnitude for the only case that uses this
 * number: a spectrum with no fringes, which a film has only while it is thinner
 * than about a quarter wave.
 */
export const FALLBACK_THICKNESS_NM = 100;

export function defaultThicknessNm(design: Design | null | undefined) {
    const layers = (design?.frontLayers || []).filter(layer => layer.thickness! > 0);
    return layers.length === 1 ? Math.round(layers[0]!.thickness!) : FALLBACK_THICKNESS_NM;
}

/**
 * The thickness a run uses: what the operator typed, or the default while the
 * field has never been set. An explicit zero is kept, so clearing the field
 * still reaches the errors that say the measurement determines no thickness.
 */
export function thicknessSettingNm(design: Design | null | undefined, settings: Settings) {
    const entered = Number(settings.thicknessNm);
    return settings.thicknessNm !== '' && settings.thicknessNm != null && Number.isFinite(entered)
        ? entered
        : defaultThicknessNm(design);
}

// The materials the witness is computed with: the medium in front of it, its
// glass, and the medium behind it.
function sampleMaterialIds(design: Design | null | undefined, settings: Settings) {
    return {
        incident: design?.incidentMedium || 'Air',
        substrate: settings.substrateId || design?.substrate?.material || 'BK7',
        exit: design?.exitMedium || 'Air',
    };
}

/**
 * The witness materials that resolve nowhere: a glass picked from a catalog
 * deleted since, or a design substrate or medium that is missing. Fitted with
 * Air in their place, the run would return n, k and thickness for a
 * free-standing film, and the window would offer to save that as a material.
 */
export function unresolvedSampleMaterials(design: Design | null | undefined, settings: Settings) {
    const ids = new Set(Object.values(sampleMaterialIds(design, settings)));
    return [...ids].filter(id => resolveDesignMaterial(design, id).status === 'missing');
}

export function sampleFor(design: Design | null | undefined, settings: Settings) {
    const resolve = (id: string) => resolveDesignMaterial(design, id).material;
    const ids = sampleMaterialIds(design, settings);
    const substrateId = ids.substrate;
    return {
        incident: resolve(ids.incident),
        substrate: resolve(substrateId),
        exit: resolve(ids.exit),
        substrateThicknessMm: Number(settings.substrateThicknessMm) > 0
            ? Number(settings.substrateThicknessMm)
            : (design?.substrate?.thickness ?? 1.0),
        // Photometry is fitted through the whole witness, both faces of it.
        // That is the sample this window models: one film on a substrate
        // polished on both sides. Never taken from the design's evaluation
        // mode, which is a way of looking at a design rather than a witness.
        // Ellipsometry assumes rear-face light is excluded or negligible.
        geometry: settings.measurementMode === 'ellipsometry' ? 'coating' : 'slab',
        substrateId,
    };
}

/**
 * The model to fit with, from settings that may name one no longer offered.
 *
 * Drude was withdrawn once Drude-Lorentz proved able to settle on no
 * oscillators by itself, which is the same four-parameter fit. A design whose
 * saved settings still say Drude would otherwise leave the picker showing an
 * empty box while the run went on using it.
 */
export function selectedIndexModel(settings: Settings) {
    const model = settings.indexModel;
    return INDEX_MODELS.includes(model!) ? model : 'drude-lorentz';
}

/**
 * The extraction the window's current settings ask for, as data: the curves,
 * and the witness by the ids of its materials, which the backend reads at every
 * measured wavelength.
 *
 * @returns `{ request, measurementMode }`, or `{ error }` naming what stopped it.
 */
export function characterizationRequest(design: Design | null | undefined, settings: Settings) {
    const measurementMode = settings.measurementMode || defaultMeasurementMode(design);
    const ids = measurementMode === 'ellipsometry'
        ? [settings.psiId, settings.deltaId]
        : [settings.transmittanceId, settings.reflectanceId];
    const chosen = ids.map(id => curveById(design, id, measurementMode)).filter((curve): curve is Curve => Boolean(curve));
    if (chosen.length === 0) return { error: 'noCurves' };
    if (measurementMode === 'ellipsometry' && chosen.length < 2) {
        return { error: 'ellipsometryPair' };
    }
    if (chosen.some(curve => curve.quantity === 'DEL' && curve.cosDelta)) return { error: 'cosDelta' };
    const materialIds = unresolvedSampleMaterials(design, settings);
    if (materialIds.length > 0) return { error: 'materialMissing', materialIds };

    const range: [number, number] = [Number(settings.lambdaStart), Number(settings.lambdaEnd)];
    const channels = chosen.map(curve => channelOf(curve, settings));
    const sample = sampleFor(design, { ...settings, measurementMode });
    return {
        measurementMode,
        request: {
            channels,
            sample: {
                ...sampleMaterialIds(design, settings),
                substrateThicknessMm: sample.substrateThicknessMm,
                geometry: sample.geometry,
            },
            indexModel: selectedIndexModel(settings),
            thicknessNm: thicknessSettingNm(design, settings),
            fixThickness: !!settings.fixThickness,
            rangeNm: range.every(Number.isFinite) && range[1] > range[0] ? range : null,
        },
    };
}

/**
 * Sample the fitted model onto a table, so the material carries usable values
 * outside the wavelengths it was fitted over as well as inside them.
 */
function fitTable(fit: Fit, points = 200) {
    const [low, high] = fit.rangeNm;
    const rows = [];
    for (let index = 0; index <= points; index++) {
        const lambda = low + ((high - low) * index) / points;
        const [n, k] = evaluateDispersionFit(fit, lambda);
        rows.push([
            Number(lambda.toFixed(3)),
            Number(n.toFixed(6)),
            Number(Math.max(0, k).toFixed(9)),
        ]);
    }
    return rows;
}

/**
 * The result as a user-catalog material.
 *
 * It is stored the way a fitted tabular material is stored: the model on
 * `dispersionFit`, and a sampled table behind it. Nothing downstream then needs
 * to know the material came from a measurement rather than from a data sheet.
 * The thickness is not part of it, because that belongs to the run rather than
 * to the material, so it is written into the comment where a reader will find it.
 */
export function characterizedMaterial(result: FitResult, { id, name, color }: { id: string; name?: string; color?: string }) {
    const rows = fitTable(result.fit);
    return {
        id,
        name: name || id,
        formulaNum: -1,
        tabData: rows,
        lambdaMin: result.fit.rangeNm[0] / 1000,
        lambdaMax: result.fit.rangeNm[1] / 1000,
        coefficients: [],
        kTable: [],
        dispersionFit: { ...result.fit, active: true },
        color: color || 'auto',
        group: 'User',
        comment: `Characterized from measured ${Object.keys(result.measured).join(' and ')}`
            + `, film thickness ${result.thicknessNm.toFixed(1)} nm`
            + (result.thicknessStatus === 'unresolved' ? ' (assumed; thickness not determined)' : ''),
        nd: null, vd: null, density: null,
    };
}
