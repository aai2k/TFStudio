export function smoothRamp(low: number, high: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

/** Signed distance in panel-plane coordinates. Negative values lie inside the fabric. */
export function panelDistance(x: number, y: number, halfWidth: number, halfHeight: number, corner: number) {
  const px = Math.abs(x) - halfWidth + corner, py = Math.abs(y) - halfHeight + corner;
  return Math.hypot(Math.max(px, 0), Math.max(py, 0)) + Math.min(Math.max(px, py), 0) - corner;
}
