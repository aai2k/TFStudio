// ── Kind metadata: which fields are relevant for each qualifier kind ─────────
// Drives the row-editor — only show the fields that apply, hide the rest.

export type KindMeta = { channelFixed?: string; channelPick?: boolean; single?: boolean; direction?: boolean; integral?: boolean; level?: boolean; edgeSide?: boolean; geomOnly?: boolean; side?: boolean; curve?: boolean; fmt?: string };
export const KIND_META: Record<string, KindMeta> = {
    T_AT:             { channelFixed: 'T', single: true,                                fmt: 'pct' },
    R_AT:             { channelFixed: 'R', single: true,                                fmt: 'pct' },
    A_AT:             { channelFixed: 'A', single: true,                                fmt: 'pct' },
    T_AVG:            { channelFixed: 'T',                                               fmt: 'pct' },
    R_AVG:            { channelFixed: 'R',                                               fmt: 'pct' },
    A_AVG:            { channelFixed: 'A',                                               fmt: 'pct' },
    MIN_MAX:          { channelPick: true, direction: true,                              fmt: 'pct' },
    INTEGRAL:         {                      integral: true,                              fmt: 'pct' },
    CENTRAL_LAMBDA:   { channelPick: true, direction: true,                              fmt: 'nm' },
    FWHM:             { channelPick: true, direction: true, level: true,                 fmt: 'nm' },
    EDGE_LAMBDA:      { channelPick: true,                  level: true, edgeSide: true, fmt: 'nm' },
    THICKNESS_BUDGET: { geomOnly: true, side: true,                                      fmt: 'nm' },
    LAYER_COUNT:      { geomOnly: true, side: true,                                      fmt: 'int' },
    // Read at the measured curve's own points, angle and polarization.
    PPEF:             { curve: true,                                                     fmt: 'dB' },
};

// Kinds that read the spectrum on a wavelength, angle and polarization of
// their own, as opposed to a layer count, a thickness or a measured curve.
export function hasOpticalConditions(meta: KindMeta) {
    return !meta.geomOnly && !meta.curve;
}

export function isPct(meta?: KindMeta | null) { return meta?.fmt === 'pct'; }
