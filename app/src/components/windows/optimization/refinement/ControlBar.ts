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
import { SelectField, SolidButton, WashButton } from '../../analysis/chrome/controls.js';
import { RESET_COLOR, BEST_COLOR } from '../resetBestColors.js';
import { IterationHelp } from './IterationHelp.js';
import { useRetainedResult } from '../../analysis/useRetainedResult.js';
import { useProgressDelay } from '../../windowProgress.js';
import type { ChangeEvent, ComponentType, CSSProperties } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { RunPosition } from '../../../../utils/refinement/runRefinement.js';
import type en from '../../../../constants/locales/en.js';
import './refinementHeader.css';
declare const React: typeof import('react');
type Props = {
    c: Palette;
    t: typeof en;
    running: boolean;
    readoutKey: object;
    otherWriter: boolean;
    canReset: boolean;
    onRun: () => void;
    onStop: () => void;
    onReset: () => void;
    onBest: () => void;
    surfaceMode: string;
    mfEvalMode: string;
    evalDetail: string[] | null;
    method: string;
    nRestarts: number;
    perturbPct: number;
    cycles: CycleChoice;
    seed: number | null;
    onMethod: (value: string) => void;
    onNRestarts: (value: number) => void;
    onPerturbPct: (value: number) => void;
    onCycles: (value: CycleChoice) => void;
    onSeed: (value: number | null) => void;
    iter: number;
    mf: number | null;
    omf: number | null;
    mfBest: number | null;
    mfInitial: number | null;
    mfProvisional: boolean;
    position: RunPosition | null;
    stopReason: string | null;
};
type BadgeProps = { design: { surfaceMode: string; mfEvalMode: string }; c: Palette; t: typeof en; style?: CSSProperties; detail?: string[] | null };
const Optimize = OptimizeBadge as ComponentType<BadgeProps>;
const EvalMode = EvalModeBadge as ComponentType<BadgeProps>;

const { createElement: h } = React;   // React is a window global

const withoutColon = (label: string) => label.replace(/[:：]$/u, '');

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

function runActions({ running, otherWriter, canReset, onRun, onStop, onReset, onBest, surfaceMode, mfEvalMode, evalDetail, t, c }: Props) {
    const tr = t.refinement;
    const label = h('span', { className: 'refinement-run-label' },
        h('span', { 'aria-hidden': running }, tr.run),
        h('span', { 'aria-hidden': !running }, tr.stop),
    );
    return h('div', { className: 'refinement-actions' },
        h('div', { className: 'refinement-run-buttons' },
            h(SolidButton, {
                c, color: running ? c.error : c.success, label, onClick: running ? onStop : onRun,
                disabled: !running && otherWriter, title: !running && otherWriter ? tr.otherWriter : undefined, tour: 'run',
            }, tablerIcon(running ? 'player-stop' : 'player-play', 13)),
            h(WashButton, { c, color: RESET_COLOR, label: tr.reset, onClick: onReset, disabled: !canReset }),
            h(WashButton, { c, color: BEST_COLOR, label: tr.best, onClick: onBest, disabled: !canReset }),
        ),
        h('div', { className: 'refinement-scope' },
            h(Optimize, { design: { surfaceMode, mfEvalMode }, c, t }),
            h(EvalMode, { design: { surfaceMode, mfEvalMode }, detail: evalDetail, c, t }),
        ),
    );
}

// Seed of the stochastic methods: empty draws a fresh one, and a run leaves the
// seed it drew in the field, so pressing Run again replays it. An entry that is
// not a seed, such as 0, empties the field like an emptied one, rather than
// being moved onto a seed nobody chose.
function seedControl({ running, seed, onSeed, t, c }: Props) {
    const tr = t.refinement;
    return h('label', { className: 'refinement-field refinement-seed', title: tr.seedTip },
        withoutColon(tr.seed),
        h(NumberField, { spin: true, c, nullable: true, emptyStep: 1, value: seed, disabled: running,
            placeholder: tr.seedRandom, onChange: v => onSeed(normalizeSeed(v)) }),
    );
}

function ThreadControl({ c, t, running }: Pick<Props, 'c' | 't' | 'running'>) {
    const value = React.useSyncExternalStore(watchThreadCount, getThreadCount, getThreadCount);
    const options = threadSelectOptions(t).map(([id, label]) => ({ id, label }));
    return h('label', { className: 'refinement-field refinement-threads' },
        t.settings.threads,
        h(SelectField, {
            c, value, options, width: '100%', disabled: running || options.length < 2, title: t.refinement.threadsTip,
            onChange: id => setThreadCount(Number(id)),
        }),
    );
}

function CycleControl({ method, cycles, onCycles, running, t, c }: Pick<Props, 'method' | 'cycles' | 'onCycles' | 'running' | 't' | 'c'>) {
    const tr = t.refinement;
    const comparison = method === 'all';
    const id = React.useId();
    const selected = !comparison && cycles.mode === 'automatic' ? 'default' : cycles.mode;
    return h('div', { className: 'refinement-field refinement-iterations' },
        h('div', { className: 'refinement-iteration-caption' },
            h('label', { htmlFor: id }, tr.maxIterations), h(IterationHelp, { method, methodLabel: withoutColon(tr.method), tr })),
        h('div', { className: 'refinement-iteration-fields', 'data-custom': cycles.mode === 'custom' },
            h('select', {
                id, value: selected, disabled: running,
                onChange: (event: ChangeEvent<HTMLSelectElement>) => {
                    const value = event.target.value;
                    const mode = value === 'default' || value === 'automatic' || value === 'custom' ? value : Number(value);
                    onCycles({ ...cycles, mode });
                },
            },
                h('option', { value: 'default' }, comparison ? tr.methodCycles : tr.automaticCycles),
                comparison && h('option', { value: 'automatic' }, tr.automaticCycles),
                cyclePresets.map(value => h('option', { key: value, value }, value)),
                h('option', { value: 'custom' }, tr.customCycles),
            ),
            cycles.mode === 'custom' && h(NumberField, {
                'aria-label': tr.maxIterations, spin: true, c, min: 1, max: 0xffffffff, step: 1, integer: true,
                value: cycles.custom, disabled: running,
                onChange: value => { if (value !== null) onCycles({ ...cycles, custom: value }); },
            }),
        ),
    );
}

function multiStartControls({ running, nRestarts, perturbPct, onNRestarts, onPerturbPct, t, c }: Props) {
    const tr = t.refinement;
    return h('div', { role: 'group', 'aria-label': tr.methods['dls-multi'], className: 'refinement-restarts', title: tr.multiStartTip },
        h('span', { className: 'refinement-restarts-name', 'aria-hidden': true }, tr.methods['dls-multi']),
        h('label', { className: 'refinement-field' }, tr.nRestarts,
            h(NumberField, { spin: true, c, min: 1, step: 1, integer: true, value: nRestarts, disabled: running,
                onChange: value => onNRestarts(value!) })),
        h('label', { className: 'refinement-field' }, tr.perturbPct,
            h(NumberField, { spin: true, c, min: 0, step: 5, value: perturbPct, disabled: running,
                onChange: value => onPerturbPct(value!) })),
    );
}

function runControls(props: Props) {
    const { running, method, onMethod, t, c } = props;
    const tr = t.refinement;
    const comparison = method === 'all';
    const showMulti = comparison || method === 'dls-multi';
    const stochastic = comparison || STOCHASTIC_METHODS.has(method);
    return h('div', { className: 'refinement-settings' },
        h('div', { className: 'refinement-settings-main' },
            h('label', { className: 'refinement-field refinement-method' }, withoutColon(tr.method),
                h('select', {
                    value: method, disabled: running, title: (tr.methodNotes as Record<string, string>)[method],
                    onChange: (e: ChangeEvent<HTMLSelectElement>) => onMethod(e.target.value),
                }, REFINE_METHODS.map(m => h('option', { key: m, value: m, title: (tr.methodNotes as Record<string, string>)[m] }, (tr.methods as Record<string, string>)[m]))),
            ),
            h(CycleControl, props),
            h(ThreadControl, { c, t, running }),
        ),
        stochastic && h('div', { className: 'refinement-method-options' },
            showMulti && multiStartControls(props),
            seedControl(props),
        ),
    );
}

// Live readout: restart/method progress, MF/best/init, iter count, and the
// end-of-run reason pill. Rendered inside one unit with the Live update switch.
// An MF read with some rows at their default steps is marked until the value
// at the rows' own Steps comes (provisionalMark.js).
function runStatus({ running, position, method, nRestarts, stopReason, t, c }: Props) {
    const tr = t.refinement;
    const reason = stopReasonView(running ? null : stopReason, tr);
    const warning = isWarnReason(stopReason);
    const reasonStyle: CSSProperties = warning
        ? warnBadgeStyle(c)
        : { padding: '1px 7px', borderRadius: 9,
            background: reason.good ? (c.success + '33') : (c.textDim + '26'), color: reason.good ? c.success : c.text,
            border: `1px solid ${reason.good ? (c.success + '66') : (c.textDim + '66')}` };
    const methodLabel = position && method === 'all'
        ? `${tr.tryingMethod} ${position.methodIndex + 1}/${ALL_ORDER.length}` : null;
    const restartLabel = position?.restartsDone
        ? `${tr.restartLabel(position.restartsDone)} / ${nRestarts}` : null;
    return h('div', { className: 'refinement-status', role: 'status' },
        reason.label ? h('span', {
            className: warning ? undefined : 'refinement-outcome',
            title: stopReason === 'stalled' ? tr.stalledTip : reason.label,
            style: reasonStyle,
        }, reason.label) : h(React.Fragment, null,
            methodLabel && h('span', { title: methodLabel }, methodLabel),
            methodLabel && restartLabel && ' ',
            restartLabel && h('span', { title: restartLabel }, restartLabel),
        ));
}

function meritMetric(key: string, label: string, value: number | null, mark?: ReturnType<typeof provisionalMark>) {
    const text = value === null ? '–' : (mark?.prefix ?? '') + value.toFixed(6);
    return h('div', { className: `refinement-metric-${key}`, title: mark?.title },
        h('dt', null, withoutColon(label)), h('dd', { title: value === null ? undefined : [text, mark?.title].filter(Boolean).join('\n'), style: { opacity: mark?.opacity } }, text),
    );
}

function runReadout(props: Props) {
    const { iter, mf, omf, mfBest, mfInitial, mfProvisional, t, c } = props;
    const tr = t.refinement;
    const tip = t.meritFunctionEditor.provisionalTip;
    return h('div', { className: 'refinement-readout', 'data-refinement-readout': true },
        h('dl', { className: 'refinement-metrics' },
            meritMetric('mf', tr.mfLabel, mf, provisionalMark(mfProvisional, tip)),
            meritMetric('omf', tr.omfLabel, omf, provisionalMark(mfProvisional, tip, tr.omfTip)),
            meritMetric('best', tr.bestMf, mfBest),
            meritMetric('initial', tr.initialMf, mfInitial),
            h('div', { className: 'refinement-metric-iter' }, h('dt', null, withoutColon(tr.iterLabel)), h('dd', null, iter)),
        ),
        runStatus(props),
        h('div', { className: 'refinement-auto-update' }, h(LiveUpdateSwitch, { c, label: t.liveUpdate.label, title: t.liveUpdate.hint })),
    );
}

export function ControlBar(props: Props) {
    const { c } = props;
    // Lock settings and expose Stop immediately. For short runs, replace the
    // previous readout directly with the result, skipping the empty start frame.
    const starting = useProgressDelay(props.running);
    const previous = useRetainedResult(props.readoutKey, props, starting);
    const shown = previous.mf == null ? props : previous;
    const style = {
        '--refinement-border': c.border, '--refinement-panel': c.panel, '--refinement-field': c.field,
        '--refinement-bg': c.bg, '--refinement-text': c.text, '--refinement-dim': c.textDim, '--refinement-accent': c.accent,
    } as CSSProperties;
    return h('div', { className: 'refinement-header', style, 'data-starting': starting },
        runActions(props), runControls(props), runReadout(shown));
}
