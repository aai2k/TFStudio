# AR limit for a lossless coating at normal incidence.
from math import asin, exp, expm1, isfinite, log, pi, sqrt

# Wavelengths and optical thickness in nm, reflectance in percent.
start_nm, end_nm = 400, 1200
n0, ns = 1.0, 1.52             # Incident medium and substrate
nL, nH = 1.45, 2.35            # Low and high film indices
b, clusters = 3, 10            # Calibration and cluster count


def ar_limit(band_nm, indices, b, clusters):
    start, end = band_nm
    n0, ns, nL, nH = indices
    values = (start, end, n0, ns, nL, nH, b)
    if not all(isfinite(x) and x > 0 for x in values):
        raise ValueError("Use finite, positive wavelengths, indices and b.")
    if not nH > nL > n0 or b < 1:
        raise ValueError("Use nH > nL > n0 and b >= 1.")
    if type(clusters) is not int or not 1 <= clusters <= 100_000:
        raise ValueError("Use 1 to 100000 whole clusters.")
    band = end / start
    if band < 1.4:
        raise ValueError("Willey's model needs end / start >= 1.4.")

    # Amotchkina (2008), Numerical Methods and Programming 9,
    # p. 91, Eq. (1). https://www.mathnet.ru/eng/vmp422
    low, sub = nL / n0, ns / nL
    den = (low + sub) * (1 + low * sub)
    f1 = (sub * (1 - low * low) / den) ** 2
    f1 += (low * (1 - sub * sub) / den) ** 2
    ratio = nL / nH
    exponent = (1 - ratio ** 2) / sqrt(low - 1)
    log_base = log(pi / 4) + log(pi / 120) / (band - 1)
    floor = 100 * f1 * exp(exponent * log_base)

    # Thin Film Center, Antireflection Limit, p. 2, Eqs. (1)-(5).
    contrast = (1 - ratio) / (1 + ratio)
    cluster_nm = end * (0.5 + asin(contrast) / pi)
    center_nm = sqrt(start) * sqrt(end)

    # Willey, Practical Design and Production of Optical Thin
    # Films, 2nd ed., pp. 93-94, Eq. (2.1). Normalization as
    # in Thin Film Center, Antireflection Limit, p. 3.
    delta = (nH - nL) / n0
    factor = 4.378 / delta * expm1(band - 1.4) * (low - 1) ** 3.5
    fitted = (n0 == 1 and band <= 5 and 1.1 <= low <= 2.2
              and 0.4 <= delta <= 2.8)
    rows = []
    for m in range(1, clusters + 1):
        thickness = m * cluster_nm
        waves = thickness / center_nm
        amotchkina = floor * b ** (1 / m)
        willey = factor / waves ** 0.31
        if not (isfinite(thickness) and 0 <= amotchkina <= 100
                and 0 <= willey <= 100):
            raise ValueError("Estimate outside the physical range.")
        extrapolated = not (fitted and 1 <= waves <= 9)
        rows.append((m, thickness, amotchkina, willey, extrapolated))
    return floor, rows


def show_plot(floor, rows):
    try:
        import matplotlib.pyplot as plt
        fig, ax = plt.subplots(figsize=(9, 5), constrained_layout=True)
    except ImportError:
        save_plot(floor, rows)
        return
    if not fig.canvas.required_interactive_framework:
        plt.close(fig)
        save_plot(floor, rows)
        return

    _, x, amotchkina, willey, _ = zip(*rows)
    marker = "o" if len(rows) == 1 else None
    ax.plot(x, amotchkina, color="#1e88e5", label="Amotchkina", marker=marker)
    ax.plot(x, willey, color="#fb8c00", label="Willey", marker=marker)
    outside = [(nm, w) for _, nm, _, w, flag in rows if flag]
    if outside:
        ax.scatter(*zip(*outside), facecolors="white", edgecolors="#fb8c00",
                   label="Extrapolated", zorder=3)
    ax.axhline(floor, color="#1e88e5", ls=":", label="R∞")
    ax.set(xlabel="Optical thickness (nm)", ylabel="Mean reflectance (%)",
           title=f"AR limit, {start_nm:g}-{end_nm:g} nm")
    ax.set_xlim(left=0)
    ax.legend()
    ax.grid(alpha=0.25)
    plt.show()


def save_plot(floor, rows):
    import math
    import tempfile

    def axis_end(peak):
        unit = 10 ** (math.floor(math.log10(peak)) - 1)
        return math.ceil(peak / (5 * unit)) * 5 * unit

    xmax = axis_end(max(r[1] for r in rows))
    ymax = axis_end(max(floor, max(max(r[2:4]) for r in rows)) or 1)
    blue, orange = "#1e88e5", "#fb8c00"
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 860 440" font-family="sans-serif" font-size="14" fill="#24354a">',
           '<rect width="860" height="440" fill="white"/>']

    def label(x, y, text, anchor="start"):
        svg.append(f'<text x="{x}" y="{y}" text-anchor="{anchor}">{text}</text>')

    label(80, 36, "Mean reflectance (%)")
    label(450, 422, "Optical thickness (nm)", "middle")
    for i in range(6):
        x, y = 80 + 148 * i, 362 - 60 * i
        svg.append(f'<path d="M{x} 62V362 M80 {y}H820" stroke="#dce3eb"/>')
        label(x, 386, f"{xmax * i / 5:.5g}", "middle")
        label(68, y + 5, f"{ymax * i / 5:.4g}", "end")
    svg.append('<path d="M80 62V362H820" fill="none" stroke="#728294"/>')
    y = 362 - 300 * floor / ymax
    svg.append(f'<path d="M80 {y}H820 M641 31h30" stroke="{blue}" stroke-width="2" stroke-dasharray="2 4"/>')
    label(678, 36, f"R∞ = {floor:.4g}%")
    for col, color, name, left in [(2, blue, "Amotchkina", 262), (3, orange, "Willey", 407)]:
        label(left + 38, 36, name)
        svg.append(f'<path d="M{left} 31h30" stroke="{color}" stroke-width="3"/>')
        points = []
        for r in rows:
            x, y = 80 + 740 * r[1] / xmax, 362 - 300 * r[col] / ymax
            points.append(f"{x:.2f},{y:.2f}")
        svg.append(f'<polyline points="{" ".join(points)}" fill="none" stroke="{color}" stroke-width="2.5"/>')
        for r, point in zip(rows, points):
            if len(rows) == 1 or (col == 3 and r[4]):
                fill = "white" if col == 3 and r[4] else color
                svg.append(f'<circle transform="translate({point})" r="4" fill="{fill}" stroke="{color}" stroke-width="2"/>')
    if any(r[4] for r in rows):
        label(502, 36, "○ extrapolated")
    with tempfile.NamedTemporaryFile("w", prefix="ar-limit-", suffix=".svg", encoding="utf-8", delete=False) as file:
        file.write("\n".join(svg + ["</svg>"]))
    print(file.name)


if __name__ == "__main__":
    floor, rows = ar_limit((start_nm, end_nm), (n0, ns, nL, nH), b, clusters)
    print(f"R∞ = {floor:.4f}%")
    print("Cluster  Optical thickness (nm)    Amotchkina (%)    Willey (%)")
    for m, nm, a, w, outside in rows:
        star = "*" if outside else ""
        print(f"{m:7} {nm:23.4f} {a:17.4f} {w:13.4f}{star}")
    if any(row[-1] for row in rows):
        print("* Outside Willey's fitted range.")
    show_plot(floor, rows)
