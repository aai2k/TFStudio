/**
 * FWHM / EDGE_LAMBDA: where the channel crosses a level either side of the band's
 * peak. The scan itself runs in Rust (tf-merit band_scan.rs); this file keeps the
 * level the scan uses, which the Specification window shows when it differs from
 * the level typed.
 */

// The crossing level the scan uses: the check's level (0.5 when unset), held
// inside 0.001 to 0.999, since a level of 0 or 1 or beyond has no crossing on
// either side of the peak.
export function crossingLevel(qual: { level?: number | null }) {
    return Math.max(0.001, Math.min(0.999, qual.level ?? 0.5));
}
