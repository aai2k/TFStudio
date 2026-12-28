/**
 * Shared helpers for the synthesis windows (Needle Variation, Gradual Evolution,
 * Structural, Needle Manual) and the Refinement window. Grouped by concern into sibling
 * modules and re-exported here so every window imports from one place. A window that
 * needs another of the JavaScript app's helpers has its export added here with its file;
 * what evaluates the merit (runGrid.js) is the backend's.
 */

export { materialLookup, matDisplayName, matFriendlyName } from './materialNames.js';
export { MAT_COLORS, matColor, matColorAlpha } from './materialColors.js';
export { settingNoteStyle, warnBadgeStyle } from './noticeStyles.js';
export {
    POOL_WARN_COUNT, POOL_MAX_SYNC, countPoolMaterials, getPoolMaterials,
    poolCatalogs, poolMatEntries,
} from './catalogPool.js';
export { loadSavedCatSelection, saveCatSelection, useCatSelection } from './catSelection.js';
export {
    sideKeyFor, activeSide, optimizedLayerCount, withoutPPEF, minOmfOf, computePareto, buildARSeedCandidates,
} from './synthesisMath.js';
export { MaterialPoolPanel } from './MaterialPoolPanel.js';
export { MeritRangeBadge } from './MeritRangeBadge.js';
export { PpefNote } from './PpefNote.js';
export { TopDesignsPanel } from './TopDesignsPanel.js';
export { ChartSurface } from './ChartSurface.js';
export { SynthesisHistoryTable } from './SynthesisHistoryTable.js';
