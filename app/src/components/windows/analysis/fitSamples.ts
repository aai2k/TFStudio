/** Imported merit rows can be out of order. Both tooltip lookup and band
 * measurements need ascending wavelengths. Leave the saved row untouched. */
export function orderedFitSamples(x: number[], y: number[]) {
    if (x.every((nm, i) => i === 0 || nm >= x[i - 1]!)) return { x, y };
    const order = x.map((_, i) => i).sort((a, b) => x[a]! - x[b]!);
    return { x: order.map(i => x[i]!), y: order.map(i => y[i]!) };
}
