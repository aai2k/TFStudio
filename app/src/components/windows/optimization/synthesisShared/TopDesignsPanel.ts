import type { Palette } from '../../../../constants/colorPalettes.js';
import { HistoryPane } from '../HistoryPane.js';
declare const React: typeof import('react');
const { createElement: h } = React;   // React is a window global (never imported)
type Generation = { id: string | number; runNum?: number | null; genNum: number; layerCount: number; mf: number };

// ── Shared Top-Designs (Pareto front) panel ─────────────────────────────────────
// Lists the Pareto-optimal generations (best MF at each layer count). `genPrefix`
// labels the generation number ("Gen N" for needle/GE, "#N" for structural), and
// `labels.layers(n)` the layer count. Every row has the same cells, so the
// Restore buttons line up; the material a step inserted is in the history table.
export function TopDesignsPanel<T extends Generation>({ topDesigns, bestMF, onRestore, c, labels, genPrefix }: { topDesigns: T[]; bestMF: number; onRestore: (generation: T) => void; c: Palette; labels: { runSeparator?: (run: number) => string; topDesigns: string; layers: (count: number) => string; restore: string }; genPrefix: string }) {
    if (!topDesigns.length) return null;
    // Generations are numbered within their run, so the number alone stops being
    // unique once a second run has produced Pareto entries. Qualify it with the
    // run only when the list actually spans more than one.
    const runs = new Set(topDesigns.map(gen => gen.runNum).filter(n => n != null));
    const genLabel = (gen: T) => (runs.size > 1 && gen.runNum != null && labels.runSeparator)
        ? `${labels.runSeparator(gen.runNum)} · ${genPrefix}${gen.genNum}`
        : `${genPrefix}${gen.genNum}`;
    return h(HistoryPane, { c, title: labels.topDesigns, initialHeight: 140 },
        h('table', { style: { borderCollapse: 'collapse', width: '100%' } },
            h('tbody', null,
                topDesigns.map(gen => {
                    const isBest = Math.abs(gen.mf - bestMF) < 1e-12;
                    return h('tr', { key: gen.id },
                        h('td', { style: { padding: '2px 8px', fontSize: 11, color: c.textDim, width: 56 } },
                            genLabel(gen)),
                        h('td', { style: { padding: '2px 8px', fontSize: 11, color: c.text, width: 60 } },
                            labels.layers(gen.layerCount)),
                        h('td', { style: { padding: '2px 8px', fontSize: 11, fontWeight: isBest ? 700 : 400, color: isBest ? c.success : c.text } },
                            gen.mf.toFixed(6)),
                        h('td', { style: { padding: '2px 8px' } },
                            h('button', {
                                onClick: () => onRestore(gen),
                                style: {
                                    padding: '1px 7px', fontSize: 10, cursor: 'pointer',
                                    background: c.panel, color: c.text,
                                    border: `1px solid ${c.border}`, borderRadius: 2,
                                }
                            }, labels.restore))
                    );
                })
            )
        )
    );
}
