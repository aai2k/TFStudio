import { fmtMF, ERR, LIVE } from './model.js';
import type { Palette } from '../../../../constants/colorPalettes.ts';

export type Job = { id: string; caseId: string; optimizer: string; group: string; setting: string; mnt?: number | null; kind: string };
export type CaseRow = { job: Job; err?: string | null; mf?: number | null; layers?: number | null; ms?: number | null;
    minThk?: number | null; live?: { mf?: number | null; layers?: number | null } | null; design?: object | null };

// Cell status drives the row's text/color; 'pend' vs 'idle' only matters
// while no run has produced any result for this cell yet.
export function rowStatus(r: CaseRow, running: boolean) {
    return r.err ? 'err' : (r.mf != null ? 'done' : (r.live ? 'live' : (running ? 'pend' : 'idle')));
}

export function rowMfText(r: CaseRow, running: boolean) {
    const liveMf = r.live && r.live.mf;
    return r.err ? 'ERR' : (r.mf != null ? fmtMF(r.mf) : (liveMf != null ? fmtMF(liveMf) + '…' : (running ? '…' : '')));
}

export function rowLayers(r: CaseRow) {
    return r.err ? '' : (r.layers != null ? r.layers : (r.live ? r.live.layers : ''));
}

export function rowColor(status: string, c: Pick<Palette, 'text' | 'textDim'>) {
    return status === 'err' ? ERR : status === 'live' ? LIVE : status === 'done' ? c.text : c.textDim;
}

// True when a min-thickness (MNT) constraint was active for the cell and the
// realized thinnest layer came in below it.
export function rowViolated(j: Job, r: CaseRow) {
    return !!(j.mnt && r.minThk != null && r.minThk < j.mnt - 0.5);
}

export function rowMinText(r: CaseRow) {
    return r.minThk != null ? `${Math.round(r.minThk)}` : '';
}
