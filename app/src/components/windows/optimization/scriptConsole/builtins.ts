const sources = import.meta.glob<string>('./examples/*.{py,js}', {
    eager: true, query: '?raw', import: 'default',
});

const entries = [
    ['rt_550', 'design'],
    ['design_summary', 'design'],
    ['substrate_and_media', 'design'],
    ['coating_thickness', 'design'],
    ['ar_limit', 'spectra'],
    ['transmission_400_800', 'spectra'],
    ['mean_peak_r', 'spectra'],
    ['minimum_r', 'spectra'],
    ['r_by_angle', 'spectra'],
    ['polarization_45', 'spectra'],
    ['front_layers', 'layers'],
    ['material_nk', 'layers'],
    ['thicken_copy', 'layers'],
] as const;

export const builtins = entries.map(([id, group]) => ({
    id, group,
    python: sources[`./examples/${id}.py`]!,
    javascript: sources[`./examples/${id}.js`]!,
}));

export type BuiltinScript = (typeof builtins)[number];
