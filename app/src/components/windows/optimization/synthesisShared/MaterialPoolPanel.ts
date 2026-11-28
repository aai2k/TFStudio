import { DesignContext } from '../../../../state/DesignContext.js';
import { Checkbox } from '../../../ui/Checkbox.js';
import { matColor } from './materialColors.js';
import { warnBadgeStyle } from './noticeStyles.js';
import { POOL_WARN_COUNT, poolMatEntries as matEntries } from './catalogPool.js';
import { synthesisSidebarSession } from './sessionState.js';
import { useWindowSession } from '../../windowSession.js';
import { catalogLabel } from '../../../materials/catalogLabel.js';

import type { Palette } from '../../../../constants/colorPalettes.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
declare const React: typeof import('react');
type Catalog = { id: string; name: string; materials?: Record<string, unknown> };
type Material = { key: string; fullId: string; name: string };
type PoolProps = { sessionKey: string; catalogs: Catalog[]; selectedCats: Set<string>; onToggleCat: (id: string, materials: string[]) => void; onSelectAllCats?: () => void; onClearCats?: () => void; excludedMats?: Set<string>; onToggleMat?: (id: string, material: string, materials: string[]) => void; running: boolean; c: Palette; labels: { materialPool: string; poolAll: string; poolClear: string }; warnLabel?: (count: number) => string };
const EMPTY_EXPANDED = new Set<string>();

const { createElement: h, useContext } = React;   // React is a window global (never imported)

function MiniBtn({ label, onClick, running, c }: { label: string; onClick: () => void; running: boolean; c: Palette }) {
    return h('button', {
        onClick, disabled: running,
        style: {
            padding: '1px 8px', fontSize: 10, borderRadius: 2,
            background: 'transparent', color: running ? c.textDim : c.text,
            border: `1px solid ${c.border}`, cursor: running ? 'default' : 'pointer',
            fontFamily: 'inherit', opacity: running ? 0.5 : 1,
        }
    }, label);
}

// One material checkbox row inside an expanded catalog, with the same color
// swatch the Material Editor shows for it.
function PoolMaterialRow({ m, matOn, running, design, c, onToggle }: { m: Material; matOn: boolean; running: boolean; design: SavedDesign | null; c: Palette; onToggle: () => void }) {
    return h('label', {
        style: {
            display: 'flex', alignItems: 'center', gap: 6, padding: '1px 0', minWidth: 0,
            cursor: running ? 'default' : 'pointer', fontSize: 11, userSelect: 'none',
        }
    },
        h(Checkbox, { c, checked: matOn, disabled: running, onChange: () => !running && onToggle() }),
        h('span', { style: {
            width: 9, height: 9, borderRadius: '50%', flexShrink: 0,
            background: matColor(m.fullId, design), opacity: matOn ? 1 : 0.4,
        } }),
        h('span', {
            style: { color: matOn ? c.text : c.textDim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            title: m.name,
        }, m.name)
    );
}

// One catalog row: expand toggle (when per-material picking is wired), the
// catalog checkbox (indeterminate when only some materials are active) and, when
// open, the per-material sub-list.
function CatalogRow({ cat, selectedCats, excluded, isOpen, canPickMat, running, design, c, onToggleCat, onToggleMat, onToggleExpand }: { cat: Catalog; selectedCats: Set<string>; excluded: Set<string>; isOpen: boolean; canPickMat: boolean; running: boolean; design: SavedDesign | null; c: Palette; onToggleCat: PoolProps["onToggleCat"]; onToggleMat: PoolProps["onToggleMat"]; onToggleExpand: (id: string) => void }) {
    const mats      = matEntries(cat);
    const total     = mats.length;
    const exclCount = mats.reduce((n, m) => n + (excluded.has(m.fullId) ? 1 : 0), 0);
    const checked   = selectedCats.has(cat.id);
    const indeterminate = checked && exclCount > 0 && exclCount < total;
    const count = (checked && exclCount > 0) ? `(${total - exclCount}/${total})` : `(${total})`;

    return h('div', null,
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 4, padding: '2px 0' } },
            (canPickMat && total > 0)
                ? h('button', {
                    onClick: () => onToggleExpand(cat.id),
                    style: {
                        background: 'transparent', border: 'none', cursor: 'pointer',
                        color: c.textDim, fontSize: 10, width: 12, padding: 0, lineHeight: 1,
                        fontFamily: 'inherit',
                    }
                  }, isOpen ? '▾' : '▸')
                : h('span', { style: { width: 12, display: 'inline-block', flexShrink: 0 } }),
            h('label', {
                style: {
                    display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 0,
                    cursor: running ? 'default' : 'pointer', fontSize: 12, userSelect: 'none',
                }
            },
                h(Checkbox, {
                    c, checked, disabled: running, indeterminate,
                    onChange: () => !running && onToggleCat(cat.id, mats.map(m => m.fullId)),
                }),
                h('span', {
                    style: { color: checked ? c.text : c.textDim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                    title: catalogLabel(cat),
                },
                    catalogLabel(cat), ' ',
                    h('span', { style: { color: c.textDim, fontSize: 10 } }, count)
                )
            )
        ),
        isOpen && h('div', { style: { paddingLeft: 18 } },
            total
                ? mats.map(m => h(PoolMaterialRow, {
                    key: m.fullId, m, running, design, c,
                    matOn: checked && !excluded.has(m.fullId),
                    onToggle: () => onToggleMat!(cat.id, m.fullId, mats.map(x => x.fullId)),
                  }))
                : h('div', { style: { fontSize: 10, color: c.textDim, fontStyle: 'italic', padding: '1px 0' } }, '—')
        )
    );
}

// ── Shared material-pool panel ──────────────────────────────────────────────────
// Catalog-checkbox list + All/Clear header, shared by the synthesis windows.
// The three header labels come from the caller via `labels` so each window can
// use its own locale namespace.
export function MaterialPoolPanel({ sessionKey, catalogs, selectedCats, onToggleCat,
                                    onSelectAllCats, onClearCats,
                                    excludedMats, onToggleMat, running, c, labels, warnLabel }: PoolProps) {
    const [session, setField] = useWindowSession(synthesisSidebarSession, null);
    // Swatches are coloured as the open design resolves its materials. Read
    // directly rather than through useDesign(), which throws outside a design
    // provider.
    const design = useContext(DesignContext)?.design || null;
    const expanded = session.poolExpanded[sessionKey] || EMPTY_EXPANDED;
    const excluded   = excludedMats || new Set();
    const canPickMat = typeof onToggleMat === 'function';   // gracefully no-op if a window hasn't wired it

    const toggleExpand = (id: string) => setField('poolExpanded', current => {
        const next = new Set(current[sessionKey] || EMPTY_EXPANDED);
        if (next.has(id)) next.delete(id); else next.add(id);
        return { ...current, [sessionKey]: next };
    });

    const selectedCount = catalogs.reduce((sum, cat) =>
        selectedCats.has(cat.id)
            ? sum + matEntries(cat).reduce((n, m) => n + (excluded.has(m.fullId) ? 0 : 1), 0)
            : sum, 0);

    return h('div', {
        style: {
            padding: '6px 8px', borderBottom: `1px solid ${c.border}`,
            flex: 1, overflow: 'auto', display: 'flex', flexDirection: 'column'
        }
    },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 } },
            h('div', {
                style: { fontSize: 10, fontWeight: 700, color: c.textDim, textTransform: 'uppercase', letterSpacing: '0.05em' }
            }, labels.materialPool),
            h('div', { style: { display: 'flex', gap: 4 } },
                h(MiniBtn, { label: labels.poolAll,   onClick: () => !running && onSelectAllCats && onSelectAllCats(), running, c }),
                h(MiniBtn, { label: labels.poolClear, onClick: () => !running && onClearCats && onClearCats(), running, c }),
            )
        ),
        (warnLabel && selectedCount > POOL_WARN_COUNT) && h('div', {
            style: { ...warnBadgeStyle(c), display: 'block', whiteSpace: 'normal', marginBottom: 5, lineHeight: 1.3 },
        }, warnLabel(selectedCount)),
        catalogs.map(cat => h(CatalogRow, {
            key: cat.id, cat, selectedCats, excluded, canPickMat, running, design, c,
            isOpen: canPickMat && expanded.has(cat.id),
            onToggleCat, onToggleMat, onToggleExpand: toggleExpand,
        }))
    );
}
