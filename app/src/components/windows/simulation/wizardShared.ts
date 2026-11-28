// The naming helpers the deposition windows share.

// Medium can be a bare id string or { material }.
export function medId(m: string | { material?: string | null } | null | undefined): string {
    return typeof m === 'string' ? m : (m?.material ?? 'Air');
}

// Long material names blow up the narrow tables / dropdowns: cull to `max`
// chars with an ellipsis (full name stays available as a title tooltip).
export function cullName(name: string | null | undefined, max = 22): string {
    if (!name) return '';
    return name.length > max ? name.slice(0, max - 1) + '…' : name;
}

export function matName(
    resolveMaterial: (id: string) => { name?: string | null } | null | undefined,
    id: string,
): string {
    return resolveMaterial(id)?.name || id;
}
