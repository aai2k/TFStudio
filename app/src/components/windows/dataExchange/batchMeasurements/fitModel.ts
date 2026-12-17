import { measuredCurveData } from '../../../../utils/io/spectrumTable.js';
import { savedMaterialRecord } from '../../../../utils/materials/designMaterials.js';
import type { CharacterizationResult } from '../nkCharacterization/resultsModel.js';
import { evaluateDispersionFit } from '../../../../utils/materials/dispersionFits.js';
import { characterizationRequest } from '../nkCharacterization/model.js';
import type { CharacterizationRequest } from '../../../../backend/types/CharacterizationRequest.js';
import { families, slots, type Curve, type Design, type Family, type FitSettings, type Quantity, type Row } from './model.js';

export type FitRecord = {
    rowId: string;
    family: Family;
    signature: string;
    status: 'queued' | 'running' | 'fitted' | 'unresolved' | 'skipped' | 'failed' | 'cancelled' | 'notRun';
    thickness?: number;
    fit?: CharacterizationResult['fit'];
    rms?: Partial<Record<Quantity, number>>;
    reason?: string;
    detail?: string;
};
export type FitJob = Pick<FitRecord, 'rowId' | 'family' | 'signature'> & { prepare: () => Preparation };
type Preparation = { request: Omit<CharacterizationRequest, 'design'> } | { reason: string; detail?: string };
export const jobKey = ({ rowId, family }: Pick<FitRecord, 'rowId' | 'family'>) => rowId + '/' + family;

function ellipsometryIssue(curves: Curve[]) {
    if (curves.length !== 2) return 'ellipsometryPair';
    if (curves.some(curve => curve.quantity === 'DEL' && curve.cosDelta)) return 'cosDelta';
    return (curves[0]!.aoi ?? 0) !== (curves[1]!.aoi ?? 0) ? 'differentAngles' : null;
}

function selectionIssue(curves: Curve[], family: Family) {
    if (!curves.length) return 'noCurves';
    const issue = family === 'ellipsometry' ? ellipsometryIssue(curves) : null;
    if (issue) return issue;
    if (curves.some(curve => (curve.side || 'front') !== 'front')) return 'coatedFaceOnly';
    return curves.some(curve => measuredCurveData(curve).x.length < 8) ? 'tooFewPoints' : null;
}

function prepare(design: Design, row: Row, settings: FitSettings, family: Family): Preparation {
    const issue = selectionIssue(slots(row, family), family);
    if (issue) return { reason: issue };
    const ids = row.curves;
    const answer = characterizationRequest(design, { ...settings, measurementMode: family,
        transmittanceId: ids.T?.id, reflectanceId: ids.R?.id, psiId: ids.PSI?.id, deltaId: ids.DEL?.id });
    if (!answer.request) return { reason: answer.error ?? 'failed', detail: answer.materialIds?.join(', ') };
    return { request: answer.request as Omit<CharacterizationRequest, 'design'> };
}

function jobFamilies(row: Row): Family[] {
    const assigned = families.filter(family => slots(row, family).length > 0);
    return assigned.length ? assigned : ['photometry'];
}
export function fitJobs(design: Design, rows: Row[], settings: FitSettings): FitJob[] {
    const mediaIds = [design.incidentMedium || 'Air', settings.substrateId, design.exitMedium || 'Air'];
    const media = mediaIds.map(id => [id, savedMaterialRecord(design, id)]);
    return rows.flatMap(row => jobFamilies(row).map(family => {
        const data = slots(row, family).map(curve =>
            [curve.id, curve.quantity, curve.aoi, curve.pol, curve.side, curve.deltaConvention, curve.cosDelta, measuredCurveData(curve)]);
        return {
            rowId: row.id, family, signature: JSON.stringify([settings, media, data]),
            prepare: () => prepare(design, row, settings, family),
        };
    }));
}

type SolverResult = {
    error?: string;
    message?: string;
    thicknessStatus?: string;
    thicknessNm?: number;
    fit?: FitRecord['fit'];
    residuals?: Partial<Record<Quantity, { rms: number }>>;
};
export function solverRecord(job: FitJob, answer: unknown): FitRecord {
    const result = answer as SolverResult | null;
    const base = { rowId: job.rowId, family: job.family, signature: job.signature };
    if (!result || result.error) return { ...base, status: 'failed', reason: result?.error || 'failed', detail: result?.message };
    const rms: FitRecord['rms'] = {};
    for (const [q, value] of Object.entries(result.residuals ?? {})) {
        rms[q as Quantity] = value.rms * (job.family === 'photometry' ? 100 : 1);
    }
    if (result.thicknessStatus !== 'fitted' || !Number.isFinite(result.thicknessNm)) {
        return { ...base, status: 'unresolved', rms, fit: result.fit };
    }
    return { ...base, status: 'fitted', thickness: result.thicknessNm, rms, fit: result.fit };
}

/** The fitted model covers only the common wavelength range of this measurement. */
export function constantsAt(fit: FitRecord['fit'], nm: number) {
    if (!fit || !(nm >= fit.rangeNm[0] && nm <= fit.rangeNm[1])) return null;
    const [n, k] = evaluateDispersionFit(fit, nm);
    return Number.isFinite(n) && Number.isFinite(k) ? { n, k } : null;
}
