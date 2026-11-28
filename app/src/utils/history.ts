export function appendDistinctSnapshot<T>(past: T[], snapshot: T, limit: number) {
    if (past[past.length - 1] === snapshot) return past;
    return [...past.slice(-(limit - 1)), snapshot];
}
