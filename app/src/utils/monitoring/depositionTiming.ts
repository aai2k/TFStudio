export function buildCumulativeTimes(layerTimes: number[]) {
    const cumulative = [0];
    for (const time of layerTimes) cumulative.push(cumulative[cumulative.length - 1]! + time);
    return cumulative;
}
