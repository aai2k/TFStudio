/**
 * Shared visual shell for the synthesis windows (Needle Variation, Gradual
 * Evolution, Structural Optimizer).
 *
 * All three present the same layout: a control bar, a material-pool + settings
 * sidebar, a merit-trend chart (upper 40 %), a history table (lower 60 %), and a
 * Pareto "top designs" panel under the table. Only the metrics readout, the
 * settings rows, and the underlying optimization engine differ between them.
 * This module owns the common frame; each window supplies its own slots
 * (metrics, settings rows, trend/table/top-designs elements) and drives its own
 * engine.
 */

import { OptimizeBadge, EvalModeBadge } from '../../../SurfaceModeBar.js';
import { MaterialPoolPanel, warnBadgeStyle } from './synthesisHelpers.js';
import { MeritRangeBadge } from './MeritRangeBadge.js';
import { synthesisSidebarSession } from './sessionState.js';
import { useWindowSession } from '../../windowSession.js';
import { DebouncedInput } from '../../../ui/DebouncedInput.js';
import { Checkbox } from '../../../ui/Checkbox.js';
import { LiveUpdateSwitch } from '../../../ui/LiveUpdateSwitch.js';
import { parseNumber } from '../../../../utils/misc/numberParsing.ts';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { ActionButton, SolidButton, WashButton } from '../../analysis/chrome/controls.js';
import { RESET_COLOR, BEST_COLOR } from '../resetBestColors.js';

import type { ReactNode, ComponentProps, ComponentType, ChangeEvent, CSSProperties } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
const { createElement: h } = React;
type BadgeProps = { design: SavedDesign; c: Palette; t: typeof en };
const OptimizeBadgeComponent = OptimizeBadge as unknown as ComponentType<BadgeProps>;
const EvalModeBadgeComponent = EvalModeBadge as unknown as ComponentType<BadgeProps>;

// Flex of the phase-message slot in the control bar: 220 px wide, and first to
// give way on a short line (see SynthesisControlBar).
const STATUS_FLEX = '0 100 220px';

// Section header above the trend chart and the history table.
const sectionHeaderStyle = (c: Palette): CSSProperties => ({
    padding: '3px 8px', fontSize: 10, fontWeight: 700, color: c.textDim,
    textTransform: 'uppercase', letterSpacing: '0.05em',
    borderBottom: `1px solid ${c.border}`, flexShrink: 0,
});

// ── Control bar ─────────────────────────────────────────────────────────────
// Run/Stop/Reset/Best buttons + optimize/eval badges + a metrics readout + an
// optional status message. `metrics` is an array of readout children built by
// the window; `onResetSide` (when provided, in both_independent mode) adds the
// per-side ↺ Front / ↺ Back buttons; `onClearHistory` (with `hasHistory`) adds
// the Clear history button.
export function SynthesisControlBar({
    running, canReset, onRun, onStop, onReset, onBest, onResetSide,
    onClearHistory, hasHistory,
    design, labels, metrics, statusMsg, statusColor,
    noOperandsLabel, c, t,
}: { running: boolean; canReset: boolean; onRun: () => void; onStop: () => void; onReset: () => void; onBest: () => void; onResetSide?: (side: string) => void; onClearHistory?: () => void; hasHistory?: boolean; design: SavedDesign; labels: { run: string; stop: string; reset: string; best: string; clearHistory: string }; metrics: ReactNode[]; statusMsg: string; statusColor: string; noOperandsLabel: string; c: Palette; t: typeof en }) {
    const btn = (label: string, onClick: () => void, disabled = false) => h(ActionButton, { c, label, onClick, disabled });
    const isBothInd = (design?.surfaceMode || 'front_only') === 'both_independent';

    return h('div', {
        style: {
            display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6,
            padding: '5px 8px', borderBottom: `1px solid ${c.border}`,
            background: c.panel, flexShrink: 0,
        }
    },
        running
            ? h(SolidButton, { c, color: c.error, label: labels.stop, onClick: onStop, tour: 'run' }, tablerIcon('player-stop', 13))
            : h(SolidButton, { c, color: c.success, label: labels.run, onClick: onRun, tour: 'run' }, tablerIcon('player-play', 13)),
        h(WashButton, { c, color: RESET_COLOR, label: labels.reset, onClick: onReset, disabled: !canReset }),
        // Per-side resets in both_independent (Needle / GE): restore one side
        // from the saved snapshot, keep the other side's timeline untouched.
        onResetSide && isBothInd && btn(t.synthesisShell.resetFront, () => onResetSide('front'), !canReset),
        onResetSide && isBothInd && btn(t.synthesisShell.resetBack,  () => onResetSide('back'),  !canReset),
        h(WashButton, { c, color: BEST_COLOR, label: labels.best, onClick: onBest, disabled: !canReset }),
        // Keep the design the run produced and start a clean history. Reset
        // undoes one run; this forgets all of them and touches nothing.
        onClearHistory && btn(labels.clearHistory, onClearHistory, !hasHistory),
        // What's being optimized + what's evaluated (matches Refinement), and
        // whether the targets reach past a material's data.
        h('span', { style: { marginLeft: 6, display: 'inline-flex', alignItems: 'center', gap: 4 } },
            h(OptimizeBadgeComponent, { design, c, t }),
            h(EvalModeBadgeComponent, { design, c, t }),
            h(MeritRangeBadge, { design, c, t }),
        ),
        // Treat the changing readout, phase message and Live update switch as
        // one wrapping unit. If the dock is narrow the whole unit moves to the
        // next toolbar line and fills it; its children never wrap independently,
        // so phase transitions cannot move the switch between columns.
        h('div', {
            'data-synthesis-readout': true,
            style: {
                display: 'flex', alignItems: 'center', flexWrap: 'nowrap',
                flex: '1 1 720px', maxWidth: '100%', minWidth: 0,
            },
        },
            // The numbers read from the left: after the badges, or from the
            // edge of the bar once the unit has wrapped onto its own line.
            h('span', {
                style: {
                    flex: '0 1 auto', minWidth: 0, fontSize: 11, color: c.textDim,
                    whiteSpace: 'nowrap', overflow: 'hidden',
                },
            }, ...metrics),
            // The phase message keeps a fixed slot, also while empty, so its
            // coming and going never moves the switch. On a short line the slot
            // gives up its width before the numbers do: its shrink factor is
            // large next to theirs, so it takes nearly all of the shortfall
            // until it is gone.
            h('span', {
                'data-synthesis-status': true,
                title: statusMsg || undefined,
                style: statusMsg === noOperandsLabel
                    ? {
                        ...warnBadgeStyle(c), marginLeft: 10, width: 220, flex: STATUS_FLEX, minWidth: 0,
                        boxSizing: 'border-box', whiteSpace: 'nowrap', overflow: 'hidden',
                        textOverflow: 'ellipsis', visibility: statusMsg ? 'visible' : 'hidden',
                    }
                    : {
                        fontSize: 11, marginLeft: 10, width: 220, flex: STATUS_FLEX, minWidth: 0,
                        boxSizing: 'border-box', color: statusColor, fontStyle: 'italic',
                        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                        visibility: statusMsg ? 'visible' : 'hidden',
                    }
            }, statusMsg || '\u00a0'),
            h('span', {
                'data-synthesis-live-update': true,
                style: { marginLeft: 'auto', paddingLeft: 10, flexShrink: 0 },
            },
                h(LiveUpdateSwitch, { c, label: t.liveUpdate.label, title: t.liveUpdate.hint })),
        ),
    );
}

// ── Sidebar frame ───────────────────────────────────────────────────────────
// Material-pool panel + a settings block with a collapsible Advanced section.
// `everyday` and `advanced` are arrays of already-built setting rows; with no
// advanced rows the Advanced toggle is not shown.
export function SynthesisSidebarFrame({ sessionKey, poolProps, settingsLabel, advancedLabel, everyday, advanced, c }: { sessionKey: string; poolProps: Omit<ComponentProps<typeof MaterialPoolPanel>, 'sessionKey'>; settingsLabel: string; advancedLabel: string; everyday: ReactNode[]; advanced: ReactNode[]; c: Palette }) {
    const [session, setField] = useWindowSession(synthesisSidebarSession, null);
    const advOpen = !!session.advOpen[sessionKey];
    const setAdvOpen = (value: boolean | ((current: boolean) => boolean)) => setField('advOpen', current => ({
        ...current,
        [sessionKey]: typeof value === 'function' ? value(!!current[sessionKey]) : value,
    }));
    return h('div', {
        style: {
            width: 200, flexShrink: 0, borderRight: `1px solid ${c.border}`,
            display: 'flex', flexDirection: 'column', background: c.panel, overflow: 'hidden'
        }
    },
        h(MaterialPoolPanel, { sessionKey, ...poolProps }),
        h('div', { style: { padding: '6px 8px', flexShrink: 0, overflow: 'auto' } },
            h('div', {
                style: { fontSize: 10, fontWeight: 700, color: c.textDim, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }
            }, settingsLabel),
            ...everyday,
            advanced.length > 0 && h('button', {
                onClick: () => setAdvOpen(o => !o),
                style: {
                    marginTop: 8, width: '100%', textAlign: 'left',
                    background: 'transparent', border: 'none', cursor: 'pointer',
                    fontSize: 10, fontWeight: 700, color: c.textDim,
                    textTransform: 'uppercase', letterSpacing: '0.05em', padding: 0,
                }
            }, `${advOpen ? '▾' : '▸'} ${advancedLabel}`),
            advOpen && h('div', { style: { marginTop: 6 } }, ...advanced)
        )
    );
}

// Setting-row helpers shared by the sidebars. `numWidth` is the numeric input
// width (unified at 58). A string 4th arg to numRow sets the row's tooltip.
export function makeRowHelpers({ c, running, numWidth = 58 }: { c: Palette; running: boolean; numWidth?: number }) {
    const numRow = (label: string, value: number, onChange: (value: number) => void, title?: string | number) =>
        h('div', {
            title: typeof title === 'string' ? title : undefined,
            style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }
        },
            h('span', { style: { fontSize: 11, color: c.textDim } }, label),
            h(DebouncedInput, {
                value, disabled: running,
                // Commit on blur/Enter; free editing (incl. empty) meanwhile.
                onChange: (str: string | number) => onChange(parseNumber(str)),
                style: {
                    width: numWidth, padding: '1px 4px', fontSize: 11, textAlign: 'right',
                    background: c.bg, color: c.text,
                    border: `1px solid ${c.border}`, borderRadius: 2,
                    opacity: running ? 0.5 : 1,
                }
            })
        );

    // Stacked select row (label above, full-width select). Uncontrolled
    // (defaultValue): reads the persisted value on mount, writes on change.
    // A string 5th arg sets the row's tooltip.
    const selRow = (label: string, getVal: () => string, setVal: (value: string) => void, options: string[][], title?: string) =>
        h('div', { title: typeof title === 'string' ? title : undefined, style: { marginBottom: 6 } },
            h('div', { style: { fontSize: 11, color: c.textDim, marginBottom: 2 } }, label),
            h('select', {
                defaultValue: getVal(), disabled: running,
                onChange: (e: ChangeEvent<HTMLSelectElement>) => setVal(e.target.value),
                style: {
                    width: '100%', padding: '2px 4px', fontSize: 11,
                    background: c.bg, color: c.text,
                    border: `1px solid ${c.border}`, borderRadius: 2, opacity: running ? 0.5 : 1,
                }
            }, options.map(([v, lbl]) => h('option', { key: v, value: v }, lbl)))
        );

    // Remount the uncontrolled input when the setting becomes available again
    // to restore the saved choice. A running job only locks the current value.
    const chkRow = (label: string, getVal: () => boolean, setVal: (value: boolean) => void, title?: string, unavailable = false) =>
        h('label', {
            title,
            style: {
                display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4,
                cursor: running || unavailable ? 'default' : 'pointer', fontSize: 11, color: c.text, userSelect: 'none',
                opacity: unavailable ? 0.5 : 1,
            }
        },
            h(Checkbox, {
                key: unavailable ? 'unavailable' : 'available',
                c, defaultChecked: !unavailable && getVal(), disabled: running || unavailable,
                onChange: e => setVal(e.target.checked),
            }),
            h('span', null, label));

    return { numRow, selRow, chkRow };
}

// ── Window layout ───────────────────────────────────────────────────────────
// Control bar on top, then [sidebar | trend (40 %) + table (60 %) + Pareto
// top-designs panel]. The Pareto panel stays in the right-hand column, so the
// sidebar keeps the window's full height for the material pool and settings.
export function SynthesisShell({ c, controlBar, sidebar, trend, table, topDesigns, trendLabel, tableLabel }: { c: Palette; controlBar: ReactNode; sidebar: ReactNode; trend: ReactNode; table: ReactNode; topDesigns: ReactNode; trendLabel: string; tableLabel: string }) {
    return h('div', {
        style: {
            display: 'flex', flexDirection: 'column', height: '100%',
            background: c.bg, color: c.text,
            fontFamily: 'system-ui, -apple-system, sans-serif', overflow: 'hidden',
        }
    },
        controlBar,
        h('div', { style: { flex: 1, display: 'flex', overflow: 'hidden', minHeight: 0 } },
            sidebar,
            h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' } },
                // Merit-trend chart (upper 40%)
                h('div', {
                    style: {
                        flex: '0 0 40%', borderBottom: `1px solid ${c.border}`,
                        display: 'flex', flexDirection: 'column', overflow: 'hidden',
                    }
                },
                    h('div', { style: sectionHeaderStyle(c) }, trendLabel),
                    h('div', { style: { flex: 1, overflow: 'hidden', position: 'relative' } }, trend)
                ),
                // History table (lower 60%)
                h('div', {
                    style: { flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 'min(30%, 60px)' }
                },
                    h('div', { style: sectionHeaderStyle(c) }, tableLabel),
                    table
                ),
                topDesigns
            )
        )
    );
}
