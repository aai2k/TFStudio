/**
 * The colorimetric side of the Color Evaluation window.
 *
 * The colour is computed by the backend (Macleod §12.2 Eqs. 12.1–12.5 + CIE
 * 15:2004 standard data) from the spectrum of the same validated TMM as Optical
 * Evaluation, on the 380–780 nm band at the window's Δλ, the colorimetric
 * integral running over every point of that grid. What is here is how the
 * window words and picks among what the backend sends back.
 */
import type { ColorReport } from '../../../../utils/physics/colorimetry/report.js';

export type Report = Omit<ColorReport, 'dom' | 'cct'> & {
    dom: { dom: number | null; comp: number | null; purity: number };
    cct: { cct: number | null; duv: number | null; locusT: number | null };
    rgbFit: string;
};
export type ReportEntry = { theta: number; report: Report; env?: { number: number; label: string } | null };

export const formatValue = (value: number | null | undefined, digits = 4) =>
    (value == null || !isFinite(value) ? '—' : value.toFixed(digits));

/**
 * The colour shown on screen for `report` at the window's exposure: 'fit' for
 * the hue at full brightness, '1' for the report's own sRGB, scaled against a
 * perfect white reflector. Exposure changes what is shown only; the
 * colorimetric values are unchanged.
 */
export function exposedRgb(report: Report, exposure: string) {
    return exposure === 'fit' ? report.rgbFit : report.rgb;
}

/**
 * What the window shows of `sets`, the reports of each environment in `views`:
 * that environment's, or under All (`every`) each environment's in turn, each
 * report naming its environment, `{ number, label }`, in `env`.
 */
export function shownReports(sets: ReportEntry[][] | null | undefined, every: boolean, views: { number: number; label: string }[]) {
    if (!sets) return null;
    if (!every) return sets[0];
    return sets.flatMap((reports, k) => reports.map(entry => ({
        ...entry, env: { number: views[k]!.number, label: views[k]!.label },
    })));
}
