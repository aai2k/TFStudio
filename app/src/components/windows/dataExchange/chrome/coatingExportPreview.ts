export type PreviewInputs = readonly unknown[];

export function matchesPreview(saved: PreviewInputs | null, current: PreviewInputs) {
    return saved?.length === current.length && current.every((value, i) => Object.is(value, saved[i]));
}
