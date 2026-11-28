export function sanitizeId(name: string | null | undefined) {
    return (name || 'material')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'material';
}
