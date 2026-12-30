// Normal incidence, constant real indices. Wavelengths and optical thickness in nm.
const bandNm = [400, 1200];
const indices = [1, 1.52, 1.45, 2.35];  // n0, ns, nL, nH
const b = 3, clusters = 10;

function arLimit(bandNm, indices, b, clusters) {
    const [from, to] = bandNm;
    const [n0, ns, nL, nH] = indices;
    const band = to / from;
    if (![from, to, n0, ns, nL, nH, b].every(x => Number.isFinite(x) && x > 0))
        throw new Error("Wavelengths, indices and b must be finite and positive.");
    if (band < 1.4 || nH <= nL || nL <= n0 || b < 1)
        throw new Error("Require to/from ≥ 1.4, nH > nL > n0 and b ≥ 1.");
    if (!Number.isInteger(clusters) || clusters < 1 || clusters > 100000)
        throw new Error("Choose 1 to 100000 whole clusters.");

    // Amotchkina (2008), Numerical Methods and Programming 9,
    // p. 91, Eq. (1). https://www.mathnet.ru/eng/vmp422
    const low = nL / n0;
    const sub = ns / nL;
    const ratio = nL / nH;
    const den = (low + sub) * (1 + low * sub);
    const f1 = (sub * (1 - low ** 2) / den) ** 2
             + (low * (1 - sub ** 2) / den) ** 2;
    const power = (1 - ratio ** 2) / Math.sqrt(low - 1);
    const logBase = Math.log(Math.PI / 4) + Math.log(Math.PI / 120) / (band - 1);
    const floor = 100 * f1 * Math.exp(power * logBase);

    // Thin Film Center, Antireflection Limit, p. 2, Eqs. (1)-(5).
    const contrast = (1 - ratio) / (1 + ratio);
    const clusterNm = to * (0.5 + Math.asin(contrast) / Math.PI);

    // Willey, Practical Design and Production of Optical Thin Films,
    // 2nd ed., pp. 93-94, Eq. (2.1). Indices relative to n0 (TFC, p. 3).
    const delta = (nH - nL) / n0;
    const centerNm = Math.sqrt(from) * Math.sqrt(to);
    const factor = 4.378 / delta * Math.expm1(band - 1.4) * (low - 1) ** 3.5;
    const inRange = (x, min, max) => x >= min && x <= max;
    const outside = n0 !== 1 || band > 5
        || !inRange(low, 1.1, 2.2) || !inRange(delta, 0.4, 2.8);

    const rows = [];
    for (let m = 1; m <= clusters; m++) {
        const nm = m * clusterNm;
        const waves = nm / centerNm;
        const amotchkina = floor * b ** (1 / m);
        const willey = factor / waves ** 0.31;
        if (!Number.isFinite(nm) || ![amotchkina, willey].every(r => r >= 0 && r <= 100))
            throw new Error("Estimates outside the physical range.");
        rows.push([m, nm, amotchkina, willey, outside || waves < 1 || waves > 9]);
    }
    return { floor, rows };
}

function savePlot(floor, rows) {
    const fs = require('fs');
    const path = require('path');
    function axisEnd(peak) {
        const unit = 10 ** (Math.floor(Math.log10(peak)) - 1);
        return Math.ceil(peak / (5 * unit)) * 5 * unit;
    }
    const xmax = axisEnd(rows[rows.length - 1][1]);
    const ymax = axisEnd(rows.reduce((max, r) => Math.max(max, r[2], r[3]), floor) || 1);
    const blue = "#1e88e5", orange = "#fb8c00";
    const svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 860 440" font-family="sans-serif" font-size="14" fill="#24354a">',
                 '<rect width="860" height="440" fill="white"/>'];
    function label(x, y, text, anchor = "start") {
        svg.push(`<text x="${x}" y="${y}" text-anchor="${anchor}">${text}</text>`);
    }
    label(80, 36, "Mean reflectance (%)");
    label(450, 422, "Optical thickness (nm)", "middle");
    for (let i = 0; i <= 5; i++) {
        const x = 80 + 148 * i, y = 362 - 60 * i;
        svg.push(`<path d="M${x} 62V362 M80 ${y}H820" stroke="#dce3eb"/>`);
        label(x, 386, Number((xmax * i / 5).toPrecision(5)), "middle");
        label(68, y + 5, Number((ymax * i / 5).toPrecision(4)), "end");
    }
    svg.push('<path d="M80 62V362H820" fill="none" stroke="#728294"/>');
    const y = 362 - 300 * floor / ymax;
    svg.push(`<path d="M80 ${y}H820 M641 31h30" stroke="${blue}" stroke-width="2" stroke-dasharray="2 4"/>`);
    label(678, 36, `R∞ = ${Number(floor.toPrecision(4))}%`);
    for (const [col, color, name, left] of [[2, blue, "Amotchkina", 262], [3, orange, "Willey", 407]]) {
        label(left + 38, 36, name);
        svg.push(`<path d="M${left} 31h30" stroke="${color}" stroke-width="3"/>`);
        const points = rows.map(r => {
            const x = 80 + 740 * r[1] / xmax, y = 362 - 300 * r[col] / ymax;
            return `${x.toFixed(2)},${y.toFixed(2)}`;
        });
        svg.push(`<polyline points="${points.join(" ")}" fill="none" stroke="${color}" stroke-width="2.5"/>`);
        rows.forEach((r, i) => {
            if (rows.length > 1 && !(col === 3 && r[4])) return;
            const fill = col === 3 && r[4] ? "white" : color;
            svg.push(`<circle transform="translate(${points[i]})" r="4" fill="${fill}" stroke="${color}" stroke-width="2"/>`);
        });
    }
    if (rows.some(r => r[4])) label(502, 36, "○ extrapolated");
    const tmp = require('os').tmpdir();
    const file = path.join(fs.mkdtempSync(path.join(tmp, "ar-limit-")), "plot.svg");
    fs.writeFileSync(file, svg.join("\n") + "\n</svg>", { flag: "wx" });
    console.log(file);
}

const result = arLimit(bandNm, indices, b, clusters);
console.log("R∞ =", result.floor.toFixed(4) + "%");
console.log("Cluster  Optical thickness (nm)    Amotchkina (%)    Willey (%)");
for (const [m, nm, a, w, outside] of result.rows) {
    const star = outside ? "*" : "";
    console.log(String(m).padStart(7), nm.toFixed(4).padStart(23),
                a.toFixed(4).padStart(17), w.toFixed(4).padStart(13) + star);
}
if (result.rows.some(row => row[4])) console.log("* Outside Willey's fitted range.");
savePlot(result.floor, result.rows);
