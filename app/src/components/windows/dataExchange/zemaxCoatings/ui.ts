// A header is shown as written: uppercasing it would turn λ range (µm) into
// Λ RANGE (ΜM).
import type { CSSProperties } from 'react';
export const th = (c: { textDim: string; border: string; panel: string }): CSSProperties => ({ textAlign: 'left', padding: '4px 8px', fontSize: 10, color: c.textDim, borderBottom: `1px solid ${c.border}`, position: 'sticky', top: 0, background: c.panel });
export const td = (c: { text: string; border: string }): CSSProperties => ({ padding: '3px 8px', fontSize: 11.5, color: c.text, borderBottom: `1px solid ${c.border}22` });
