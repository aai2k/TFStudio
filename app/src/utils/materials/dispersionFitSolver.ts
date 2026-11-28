/** Golden-section search used for the one-term Sellmeier pole. */
export function goldenSectionMinimum(left: number, right: number, objective: (value: number) => number): number {
    const ratio = (Math.sqrt(5) - 1) / 2;
    let c = right - ratio * (right - left);
    let d = left + ratio * (right - left);
    let fc = objective(c);
    let fd = objective(d);
    for (let iteration = 0; iteration < 100; iteration++) {
        if (fc < fd) {
            right = d;
            d = c;
            fd = fc;
            c = right - ratio * (right - left);
            fc = objective(c);
        } else {
            left = c;
            c = d;
            fc = fd;
            d = left + ratio * (right - left);
            fd = objective(d);
        }
    }
    return (left + right) / 2;
}
