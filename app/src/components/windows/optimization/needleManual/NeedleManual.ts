/**
 * Needle Manual insertion window.
 *
 * The companion to "Needle Automatic" (the scan→insert→DLS→repeat loop in
 * NeedleVariation.js). Here the designer drives the insertion by hand:
 *
 *   1. Compute the P-function profile ∂MF/∂d_needle along the stack depth z,
 *      one curve per candidate material (Tikhonravov 1996; Sullivan &
 *      Dobrowolski 1996). Curves below zero mark depths where a thin needle of
 *      that material lowers the merit function. The scan runs in the
 *      optimizer worker and can be stopped.
 *   2. Click a point on a curve to pick a position (z) + material; the
 *      needle's starting thickness is searched for in the worker too.
 *   3. Preview the resulting split-layer geometry and the predicted ΔMF, and
 *      tune the inserted thickness d_new with a slider.
 *   4. Apply: a single insertion (optionally followed by one refinement pass
 *      with the default refiner, run in the optimizer worker and stoppable),
 *      recorded as a normal history entry.
 */

import { OptimizeBadge, EvalModeBadge } from '../../../SurfaceModeBar.js';
import { MeritRangeBadge, warnBadgeStyle } from '../synthesisShared/synthesisHelpers.js';
import { LiveUpdateSwitch } from '../../../ui/LiveUpdateSwitch.js';
import { useNeedleManual } from './useNeedleManual.js';
import { PFunctionPlot } from './PFunctionPlot.js';
import { LeftSidebar } from './LeftSidebar.js';
import { PreviewPanel, StopButton } from './PreviewPanel.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { SolidButton } from '../../analysis/chrome/controls.js';
import { useReportWindowProgress } from '../../windowProgress.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { ComponentType, CSSProperties } from 'react';
declare const React: typeof import('react');
type BadgeProps = { design: ReturnType<typeof useNeedleManual>['design']; c: Palette; t: typeof en; style?: CSSProperties; detail?: string };
const OptimizeBadgeView = OptimizeBadge as ComponentType<BadgeProps>;
const EvalModeBadgeView = EvalModeBadge as ComponentType<BadgeProps>;

const { createElement: h } = React;

export function NeedleManual({ c, theme, t }: { c: Palette; theme?: unknown; t: typeof en }) {
    const s = useNeedleManual(t);
    useReportWindowProgress(s.busy ? 'running' : null);
    const tn = s.tn;

    const catalogs = s.catalogs;

    return h('div', {
        style: {
            display: 'flex', flexDirection: 'column', height: '100%',
            background: c.bg, color: c.text,
            fontFamily: 'system-ui, -apple-system, sans-serif', overflow: 'hidden',
        }
    },
        // Top action bar
        h('div', {
            style: {
                display: 'flex', alignItems: 'center', gap: 8, padding: '5px 8px',
                borderBottom: `1px solid ${c.border}`, background: c.panel, flexShrink: 0,
            }
        },
            h(SolidButton, {
                c, color: c.success, label: s.scanning ? tn.scanningBtn : tn.compute, onClick: s.computeProfile, disabled: s.busy,
            }, tablerIcon('player-play', 13)),
            s.scanning && h(StopButton, { onStop: s.stop, c, tn }),
            h(OptimizeBadgeView, { design: s.design, c, t }),
            h(EvalModeBadgeView, { design: s.design, c, t }),
            h(MeritRangeBadge, { design: s.design as Partial<SavedDesign>, c, t }),
            h('div', { style: { flex: 1 } }),
            s.statusMsg && h('span', {
                style: (s.statusMsg === tn.noOperands || s.scanBlocked)
                    ? { ...warnBadgeStyle(c), whiteSpace: 'normal' }
                    : { fontSize: 11, color: s.busy ? (c.accent || '#ffa726') : c.textDim, fontStyle: 'italic' }
            }, s.statusMsg),
            h('span', { style: { marginLeft: 'auto' } },
                h(LiveUpdateSwitch, { c, label: t.liveUpdate.label, title: t.liveUpdate.hint })),
        ),

        h('div', { style: { flex: 1, display: 'flex', overflow: 'hidden', minHeight: 0 } },
            h(LeftSidebar, {
                catalogs, selectedCats: s.selectedCats, onToggleCat: s.handleToggleCat,
                onSelectAllCats: s.handleSelectAllCats, onClearCats: s.handleClearCats,
                excludedMats: s.excludedMats, onToggleMat: s.handleToggleMat, operands: s.design.meritOperands,
                deltaNm: s.deltaNm, dMin: s.dMin, nIntra: s.nIntra, refineAfter: s.refineAfter, dlsIter: s.dlsIter,
                onDeltaNm: s.setDeltaNm, onDMin: s.setDMin, onNIntra: s.setNIntra,
                onRefineAfter: s.setRefineAfter, onDlsIter: s.setDlsIter,
                showSideRadio: s.showSideRadio, requestedSide: s.requestedSide, onRequestedSide: s.setRequestedSide,
                busy: s.busy, c, t,
            }),

            h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' } },
                // P-function plot (upper)
                h('div', {
                    style: { flex: 1, borderBottom: `1px solid ${c.border}`, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }
                },
                    h('div', {
                        style: { padding: '3px 8px', fontSize: 10, fontWeight: 700, color: c.textDim, textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: `1px solid ${c.border}`, flexShrink: 0 }
                    }, tn.profileTitle),
                    h('div', { style: { flex: 1, overflow: 'hidden' } },
                        !s.scan
                            ? h('div', {
                                style: { height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: c.textDim, fontSize: 12, fontStyle: 'italic', textAlign: 'center', padding: 20 }
                              }, tn.noProfile)
                            : h(PFunctionPlot, {
                                materials: s.plotData.materials, boundaries: s.plotData.boundaries,
                                bands: s.plotData.bands, totalZ: s.plotData.totalZ,
                                selected: s.selected, onPick: s.handlePick, design: s.design, c, theme, tn, units: t.units,
                            })
                    )
                ),
                // Preview / apply panel (lower)
                h('div', { style: { flexShrink: 0, maxHeight: 220, overflow: 'auto' } },
                    h('div', {
                        style: { padding: '3px 8px', fontSize: 10, fontWeight: 700, color: c.textDim, textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: `1px solid ${c.border}` }
                    }, tn.previewTitle),
                    h(PreviewPanel, {
                        selected: s.selected, hostInfo: s.hostInfo || {}, dNew: s.dNew, dRange: s.dRange,
                        predictedOMF: s.predictedOMF, omf0: s.omfNow,
                        predictedProvisional: s.predictedProvisional, omf0Provisional: s.omfNowProvisional,
                        evaluationBusy: s.predictedOMFBusy, picking: s.picking,
                        onDNew: s.setDNew, onApply: s.handleApply, onStop: s.stop,
                        busy: s.busy, stoppable: s.refining || s.picking, design: s.design, c, t,
                    })
                )
            )
        )
    );
}
