// Top control bar of the Refinement window: Run/Stop/Reset/Best buttons, method
// selector, iteration budget, multi-start params, the seed of the stochastic
// methods, and the live MF/iter readout.
//
// The bar is composed from module-scope button/control/readout builders so the
// ControlBar component itself stays a flat assembly with no branching logic.

import { OptimizeBadge, EvalModeBadge, evalModeWord } from '../../../SurfaceModeBar.js';
import { environmentMedia, environmentsInAll, hasEnvironments } from '../../../../utils/environments/environments.js';
import { environmentLabel } from '../../design/environments/currentEnvironment.js';
import { warnBadgeStyle } from '../synthesisShared/synthesisHelpers.js';
import { LiveUpdateSwitch } from '../../../ui/LiveUpdateSwitch.js';
import { NumberField } from '../../../ui/numberField.js';
import { getThreadCount, setThreadCount, threadSelectOptions, watchThreadCount } from '../../../../utils/synthesis/synthesisConfig/threads.js';
import { REFINE_METHODS, ALL_ORDER, STOCHASTIC_METHODS, cyclePresets, type CycleChoice } from '../../../../utils/refinement/methods.js';
import { normalizeSeed } from '../../../../utils/physics/errorAnalysis/mcConfig.js';
import { provisionalMark } from '../provisionalMark.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { SolidButton, WashButton } from '../../analysis/chrome/controls.js';
import { RESET_COLOR, BEST_COLOR } from '../resetBestColors.js';
import type { ChangeEvent, ComponentType, CSSProperties } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Props = { c: Palette; t: typeof en; running: boolean; otherWriter: boolean; canReset: boolean; onRun: () => void; onStop: () => void; onReset: () => void; onBest: () => void; surfaceMode: string; mfEvalMode: string; evalDetail: string[] | null; method: string; nRestarts: number; perturbPct: number; cycles: CycleChoice; seed: number | null; onMethod: (value: string) => void; onNRestarts: (value: number) => void; onPerturbPct: (value: number) => void; onCycles: (value: CycleChoice) => void; onSeed: (value: number | null) => void; iter: number; mf: number | null; mfBest: number | null; mfInitial: number | null; mfProvisional: boolean; evaluating: boolean; restartIdx: number; stopReason: string | null };
type BadgeProps = { design: { surfaceMode: string; mfEvalMode: string }; c: Palette; t: typeof en; style?: CSSProperties; detail?: string[] | null };
const Optimize = OptimizeBadge as ComponentType<BadgeProps>;
const EvalMode = EvalModeBadge as ComponentType<BadgeProps>;

const { createElement: h } = React;   // React is a window global

const numInputStyle = (c: Palette, running: boolean): CSSProperties => ({
    width: 52, padding: '1px 4px', fontSize: 11, textAlign: 'right',
    background: c.bg, color: c.text,
    border: `1px solid ${c.border}`, borderRadius: 2,
    opacity: running ? 0.5 : 1,
});

// stopReason → the locale key of its label. Anything else reads as stalled.
const REASON_KEYS: Record<string, string> = {
    noOperands: 'noOperands', target: 'targetReached', maxiter: 'maxIterReached',
    workerFailed: 'workerFailed', presampleFailed: 'presampleFailed',
};

// Reasons that stopped a run before it changed the design: the amber warning
// badge rather than the pill.
const WARN_REASONS = new Set(['noOperands', 'workerFailed', 'presampleFailed']);
const isWarnReason = (stopReason: string | null) => (stopReason != null && WARN_REASONS.has(stopReason)) || !!stopReason?.startsWith('invalidOperand:');

// stopReason → display label + whether it reads as a "good" (green) outcome.
// 'best: X' (try-all winner) is passed through verbatim.
function stopReasonView(stopReason: string | null, tr: typeof en.refinement) {
    if (!stopReason) return { label: null, good: false };
    if (stopReason.startsWith('best:')) {
        const id = stopReason.slice('best:'.length);
        return { label: `${tr.bestLabel} ${(tr.methods as Record<string, string>)[id] || id}`, good: true };
    }
    if (stopReason.startsWith('invalidOperand:')) {
        return { label: stopReason.slice('invalidOperand:'.length), good: false };
    }
    return { label: (tr as unknown as Record<string, string>)[REASON_KEYS[stopReason] || 'stalled'], good: stopReason === 'target' };
}

/**
 * What the Eval badge reads of `design`: `mfEvalMode`, its own, or on a design
 * with environments that of the first environment a run scores, and
 * `evalDetail`, then a line per environment a run scores with its own, for the
 * badge's hover; each environment is scored on its own back side.
 */
export function refinementEvalBadge(design: SavedDesign | null | undefined, t: typeof en) {
    if (!design || !hasEnvironments(design)) return { mfEvalMode: design?.mfEvalMode || 'side', evalDetail: null };
    const scored = environmentsInAll(design).map(({ env, number }) => ({ label: environmentLabel(env, number), seen: environmentMedia(design, env.id) }));
    return {
        mfEvalMode: scored[0]!.seen.mfEvalMode || 'side',
        evalDetail: scored.map(({ label, seen }) => `${label}: ${evalModeWord(seen, t)}`),
    };
}

// Run / Stop / Reset / Best + the surface-mode badges.
function runButtons({ running, otherWriter, canReset, onRun, onStop, onReset, onBest, surfaceMode, mfEvalMode, evalDetail, t, c }: Props) {
    const tr = t.refinement;
    return [
        running
            ? h(SolidButton, { c, color: c.error, label: tr.stop, onClick: onStop, tour: 'run' }, tablerIcon('player-stop', 13))
            : h(SolidButton, { c, color: c.success, label: tr.run, onClick: onRun, disabled: otherWriter, title: otherWriter ? tr.otherWriter : undefined, tour: 'run' }, tablerIcon('player-play', 13)),
        h(WashButton, { c, color: RESET_COLOR, label: tr.reset, onClick: onReset, disabled: !canReset }),
        h(WashButton, { c, color: BEST_COLOR, label: tr.best, onClick: onBest, disabled: !canReset }),
        h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
            h(Optimize, { design: { surfaceMode, mfEvalMode }, c, t }),
            h(EvalMode, { design: { surfaceMode, mfEvalMode }, detail: evalDetail, c, t }),
        ),
    ];
}

// Seed of the stochastic methods: empty draws a fresh one, and a run leaves the
// seed it drew in the field, so pressing Run again replays it. An entry that is
// not a seed, such as 0, empties the field like an emptied one, rather than
// being moved onto a seed nobody chose.
function seedControl({ running, method, seed, onSeed, t, c }: Props) {
    const tr = t.refinement;
    if (!(STOCHASTIC_METHODS.has(method) || method === 'all')) return null;
    return h('label', { style: { display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: c.textDim },
        title: tr.seedTip },
        tr.seed,
        h(NumberField, { spin: true, c, nullable: true, emptyStep: 1, value: seed, disabled: running,
            placeholder: tr.seedRandom,
            onChange: v => onSeed(normalizeSeed(v)),
            style: { ...numInputStyle(c, running), width: 96 } }),
    );
}

function ThreadControl({ c, t, running }: Pick<Props, 'c' | 't' | 'running'>) {
    const value = React.useSyncExternalStore(watchThreadCount, getThreadCount, getThreadCount);
    const choices = threadSelectOptions(t);
    return h('label', { style: { display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: c.textDim } },
        t.settings.threads,
        h('select', {
            disabled: running || choices.length < 2, value: String(value), title: t.refinement.threadsTip,
            style: { background: c.bg, color: c.text, border: '1px solid ' + c.border, fontSize: 11 },
            onChange: (event: ChangeEvent<HTMLSelectElement>) => {
                const count = Number(event.target.value);
                setThreadCount(count);
            },
        }, choices.map(([id, label]) => h('option', { key: id, value: id }, label))),
    );
}

function CycleControl({ cycles, onCycles, running, t, c }: Pick<Props, 'cycles' | 'onCycles' | 'running' | 't' | 'c'>) {
    const tr = t.refinement;
    return h('span', { title: tr.cyclesTip, style: { display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: c.textDim } },
        h('label', null, tr.cycles, ' ', h('select', {
            value: String(cycles.mode), disabled: running,
            style: { background: c.bg, color: c.text, border: '1px solid ' + c.border, fontSize: 11 },
            onChange: (event: ChangeEvent<HTMLSelectElement>) => {
                const value = event.target.value;
                const mode = value === 'automatic' || value === 'custom' ? value : Number(value);
                onCycles({ ...cycles, mode });
            },
        }, h('option', { value: 'automatic' }, tr.automaticCycles),
        cyclePresets.map(n => h('option', { key: n, value: n }, n)),
        h('option', { value: 'custom' }, tr.customCycles))),
        cycles.mode === 'custom' && h(NumberField, {
            'aria-label': tr.cycles, spin: true, c, min: 1, max: 0xffffffff, step: 1, integer: true,
            value: cycles.custom, disabled: running, style: numInputStyle(c, running),
            onChange: value => { if (value !== null) onCycles({ ...cycles, custom: value }); },
        }),
    );
}

// Method, cycles and multi-start controls.
function runControls({ running, method, nRestarts, perturbPct, cycles, onMethod, onNRestarts, onPerturbPct, onCycles, t, c }: Props) {
    const tr = t.refinement;
    const numStyle = numInputStyle(c, running);
    const showMulti = method === 'dls-multi' || method === 'all';
    return [
        // Method selector (persisted globally)
        h('label', { style: { display: 'flex', alignItems: 'center', gap: 4, marginLeft: 10, fontSize: 11, color: c.textDim } },
            tr.method || 'Method:',
            h('select', {
                value: method, disabled: running, title: (tr.methodNotes as Record<string, string>)[method] || '',
                onChange: (e: ChangeEvent<HTMLSelectElement>) => onMethod(e.target.value),
                style: { background: c.bg, color: c.text, border: `1px solid ${c.border}`, borderRadius: 2, fontSize: 11, padding: '2px 4px', cursor: running ? 'default' : 'pointer' },
            }, REFINE_METHODS.map(m => h('option', { key: m, value: m, title: (tr.methodNotes as Record<string, string>)[m] || '' }, (tr.methods as Record<string, string>)[m])))
        ),

        method !== 'all' && h(CycleControl, { key: 'cycles', cycles, onCycles, running, t, c }),

        h(ThreadControl, { key: 'threads', c, t, running }),

        // Multi-start params (shown for dls-multi and all)
        showMulti && h('span', { style: { fontSize: 11, color: c.textDim, display: 'flex', alignItems: 'center', gap: 3 } },
            tr.nRestarts,
            h(NumberField, { spin: true, c, min: 1, step: 1, integer: true, value: nRestarts, disabled: running,
                onChange: value => onNRestarts(value!), style: numStyle }),
        ),
        showMulti && h('span', { style: { fontSize: 11, color: c.textDim, display: 'flex', alignItems: 'center', gap: 3 } },
            tr.perturbPct,
            h(NumberField, { spin: true, c, min: 0, step: 5, value: perturbPct, disabled: running,
                onChange: value => onPerturbPct(value!), style: numStyle }),
        ),
    ];
}

// Live readout: restart/method progress, MF/best/init, iter count, and the
// end-of-run reason pill. Rendered inside one unit with the Live update switch.
// An MF read with some rows at their default steps is marked until the value
// at the rows' own Steps comes (provisionalMark.js).
function runReadout({ running, iter, mf, mfBest, mfInitial, mfProvisional, evaluating, restartIdx, method, nRestarts, stopReason, t, c }: Props) {
    const tr = t.refinement;
    const te = t.meritFunctionEditor;
    const mark = provisionalMark(mfProvisional, te.provisionalTip);
    const reason = stopReasonView(stopReason, tr);
    const reasonPillStyle: CSSProperties = isWarnReason(stopReason)
        ? { ...warnBadgeStyle(c), marginLeft: 8, cursor: 'help' }
        : { fontSize: 10, marginLeft: 8, padding: '1px 7px', borderRadius: 9, cursor: 'help',
            background: reason.good ? (c.success + '33') : (c.textDim + '26'), color: reason.good ? c.success : c.text,
            border: `1px solid ${reason.good ? (c.success + '66') : (c.textDim + '66')}` };
    return [
        restartIdx > 0 && h('span', { style: { fontSize: 11, color: c.accent || '#ffa726', fontStyle: 'italic', marginRight: 8 } },
            method === 'all'
                ? `${tr.tryingMethod || 'method'} ${restartIdx}/${ALL_ORDER.length}`
                : `${tr.restartLabel(restartIdx)} / ${nRestarts}`),
        evaluating && h('span', { style: { fontSize: 11, color: c.textDim, fontStyle: 'italic', marginRight: 8 } }, te.evaluating),
        mf != null && h('span', { style: { fontSize: 11, color: c.textDim } },
            `${tr.mfLabel} `,
            h('span', { title: mark.title, style: { color: c.text, fontWeight: 600, opacity: mark.opacity } },
                mark.prefix + mf.toFixed(6)),
            mfBest != null && mfBest < mf - 1e-9
                ? h('span', { style: { color: c.success, marginLeft: 8 } }, ` ${tr.bestLabel} ${mfBest.toFixed(6)}`)
                : null,
            mfInitial != null
                ? h('span', { style: { color: c.textDim, marginLeft: 8 } }, `${tr.initLabel} ${mfInitial.toFixed(6)}`)
                : null
        ),
        h('span', { style: { fontSize: 11, color: c.textDim, marginLeft: 12 } },
            `${tr.iterLabel} `, h('span', { style: { color: c.text } }, iter)),
        (!running && reason.label) && h('span', {
            title: stopReason === 'stalled' ? tr.stalledTip : '',
            // A run that ended before it changed the design → the shared amber warning
            // badge (identical in every optimizer window). Other end-states keep the pill, in the
            // theme's own text colour so it reads on a light theme and a dark one.
            style: reasonPillStyle }, reason.label),
    ];
}

export function ControlBar(props: Props) {
    const { c, t } = props;
    return h('div', {
        style: {
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '5px 8px', borderBottom: `1px solid ${c.border}`,
            background: c.panel, flexShrink: 0, flexWrap: 'wrap',
        }
    },
        ...runButtons(props),
        ...runControls(props),
        seedControl(props),
        // The readout and the Live update switch are one unit anchored to the
        // right, so the numbers stay beside the switch and the group moves to
        // the next toolbar line together when the bar is narrow, instead of
        // its pieces wrapping one at a time as the window is resized.
        h('div', {
            'data-refinement-readout': true,
            style: { marginLeft: 'auto', display: 'flex', alignItems: 'center', flexWrap: 'nowrap' },
        },
            ...runReadout(props),
            h('span', { style: { marginLeft: 12 } },
                h(LiveUpdateSwitch, { c, label: t.liveUpdate.label, title: t.liveUpdate.hint })),
        ),
    );
}
