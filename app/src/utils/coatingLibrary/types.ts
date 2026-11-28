/** Normalized coating entry stored in a .tfsc file. */
export type CoatingEntry = {
    id: string; name: string; type: string; tags: string[]; use: string; limitations: string; source: string;
    incidentMedium: string; substrate: string; referenceWavelength: number; bands: number[][]; band: number[];
    aoi: number; polarization: string; preview: number[] | null; layers: { material: string; thickness: number }[];
    materials: Record<string, unknown> | null; spec: unknown[]; created: string | null;
};
