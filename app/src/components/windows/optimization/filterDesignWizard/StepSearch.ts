import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { WizardParams, Candidate, Setup } from './model.js';
import type { Curve } from './SpectrumPlot.js';
import type { Dispatch, SetStateAction, RefObject, ReactNode, CSSProperties } from 'react';
declare const React: typeof import('react');
type Words = typeof en.filterDesign;
type Set = (key: string, value: unknown) => void;
type Handle = ReturnType<typeof startFilterSearch>;
type SearchRef = RefObject<Handle | null>;
type Report = { iteration?: number; candidates: Candidate[] };
type SetStatus = Dispatch<SetStateAction<string>>;
type SetRunning = Dispatch<SetStateAction<boolean>>;
type Callbacks = { applyRun: (items: Candidate[]) => Candidate[]; setStatus: SetStatus; setRunning: SetRunning; setIteration: Dispatch<SetStateAction<number>>; searchRef: SearchRef; set: Set; T: Words };
type RunContext = Callbacks & { p: WizardParams; N: number | undefined; stop: () => void; clearHistory: () => void; seedSpacerVal: number; runRef: RefObject<number>; seedKey: string | null };
type Controls = { running: boolean; stop: () => void; start: () => void; status: string; clearHistory: () => void; p: WizardParams; set: Set; c: Palette; T: Words };
type RowContext = { selKey: string | null; set: Set; c: Palette; T: Words; held: number };
type TableContext = RowContext & { candidates: Candidate[]; t: typeof en; working: number };
type Preview = { curve: Curve | null; failed: boolean; targetPoints?: { lambda: number; target: number }[]; iteration: number; p: WizardParams; set: Set; c: Palette; t: typeof en; T: Words };
type Props = { p: WizardParams; set: Set; c: Palette; t: typeof en; setup: (Setup & { cavities: number; targetPoints: { lambda: number; target: number }[] }) | null };
import { deriveSeed, hashSeed } from '../../../../utils/filter/filterDesign/rng.ts';
import {
    candidateKey, filterRequest, heldAoi, mergeCandidates, prototypeCandidate,
    workingAoi, searchSignature,
} from './model.js';
import { useAnalysisEvaluation } from '../../analysis/useAnalysisEvaluation.js';
import { startFilterSearch } from './filterSearchRun.js';
import { useFilterCurve, useFilterRequest } from './useFilterBackend.js';
import { AxisToggle, CheckField, IntField, NumField, StepHeader } from './ui.js';
import { SpectrumPlot } from './SpectrumPlot.js';

const { createElement: h, useState, useMemo, useEffect, useRef, useCallback } = React;

// ── Step 5: Global Integer Search ─────────────────────────────────────────────
// What a running search reports, and what it ends with, as the step shows them.
function hearProgress(progress: Report, ctx: Callbacks) {
    const { applyRun, setStatus, setIteration, T } = ctx;
    setIteration(progress.iteration || 0);
    setStatus(T.step5.found(applyRun(progress.candidates).length));
}

function hearResult(result: Report, ctx: Callbacks) {
    const { applyRun, setStatus, setRunning, setIteration, searchRef, set, T } = ctx;
    setIteration(result.iteration || 0);
    const merged = applyRun(result.candidates);
    setStatus(T.step5.done(merged.length));
    setRunning(false);
    searchRef.current = null;
    if (merged[0]) set('selected', merged[0]);
}

function hearFailure(error: { message: string }, ctx: Callbacks) {
    const { setStatus, setRunning, searchRef, T } = ctx;
    setStatus(T.step5.failed(error.message)); setRunning(false);
    searchRef.current = null;
}

// JS: src/components/windows/optimization/filterDesignWizard/StepSearch.js
// Stop a running search. The running text goes with it, as Needle's and Gradual
// Evolution's do; a finished search's count stays, since it leaves no search to stop.
// What the stopped search reports after this is dropped.
export function stopFilterSearch({ searchRef, setRunning, setStatus }: { searchRef: RefObject<{ stop: () => void } | null>; setRunning: (value: boolean) => void; setStatus: (value: string) => void }) {
    if (searchRef.current) {
        searchRef.current.stop();
        searchRef.current = null;
        setStatus('');
    }
    setRunning(false);
}

// Start the Global Integer Search on the backend and wire its reports.
function startSearch(ctx: RunContext) {
    const { p, N, set, T, stop, clearHistory, setStatus, setRunning, searchRef, seedSpacerVal, runRef, seedKey } = ctx;
    if (seedKey == null) return;
    stop();
    if (p.clearHistoryOnStart) clearHistory();
    setStatus(T.step5.running); setRunning(true);
    const run = (runRef.current += 1);
    set('searchRun', run);
    // A fresh run drops a stale pick back to the step-4 prototype, which is
    // always buildable, rather than to nothing.
    prototypeCandidate(p, N as number, p.seedMirror || 8, seedSpacerVal).then(candidate => set('selected', candidate), () => {});
    const live = () => searchRef.current === handle;
    const handle = startFilterSearch(filterRequest(p), {
        cavities: N,
        // seeded from the coupled-cavity prototype (Thelen Eq. 10 inner mirrors)
        // of the seed mirror: a good flat-top start, not a uniform stack.
        seedMirror: p.seedMirror || 8, seedSpacer: seedSpacerVal,
        symMirrors: p.symMirrors, symCavities: p.symCavities, restarts: p.restarts,
        // Seeded from the specification and the run number, so the same
        // design always gives the same answer and a second Start still
        // looks somewhere new.
        rngSeed: deriveSeed(hashSeed(seedKey), run),
    }, progress => { if (live()) hearProgress(progress as Report, ctx); });
    searchRef.current = handle;
    handle.done.then(
        result => { if (live()) hearResult(result as Report, ctx); },
        error => { if (live()) hearFailure(error as { message: string }, ctx); },
    );
}

// JS: src/components/windows/optimization/filterDesignWizard/StepSearch.js
// Step-5 left column: run/stop, status, history controls, search options.
function renderSearchControls(ctx: Controls) {
    const { running, stop, start, status, clearHistory, p, set, c, T } = ctx;
    const flatButton: CSSProperties = { padding: '5px 10px', fontSize: 12, backgroundColor: c.bg, color: c.text, border: `1px solid ${c.border}`, borderRadius: 4, cursor: 'pointer' };
    return h('div', { style: { width: 210, display: 'flex', flexDirection: 'column', gap: 10 } },
        h('button', { onClick: running ? stop : start,
            style: { padding: '10px', fontSize: 14, fontWeight: 600, backgroundColor: running ? (c.warning || '#ef6c00') : c.accent, color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer' } },
            running ? T.step5.stop : T.step5.start),
        h('div', { style: { fontSize: 11, color: c.textDim, minHeight: 16 } }, status),
        h(CheckField, { label: T.step5.clearOnStart, value: p.clearHistoryOnStart, c, onChange: (v) => set('clearHistoryOnStart', v) }),
        h('button', { onClick: clearHistory, style: flatButton }, T.step5.clearHistory),
        h(CheckField, { label: T.step5.symMirrors, value: p.symMirrors, c, onChange: (v) => set('symMirrors', v) }),
        h(CheckField, { label: T.step5.symCavities, value: p.symCavities, c, onChange: (v) => set('symCavities', v) }),
        h(IntField, { label: T.step5.restarts, value: p.restarts, min: 1, max: 60, c, onChange: (v) => set('restarts', v) }),
        h(NumField, { label: T.step5.holdPassband, value: p.holdPassbandDeg, min: 0, max: 80, step: 1, suffix: '°', width: 70, c,
            hint: T.step5.holdPassbandHint, onChange: (v) => set('holdPassbandDeg', Math.max(0, v as number)) }));
}

// JS: src/components/windows/optimization/filterDesignWizard/StepSearch.js
// One row of the candidate table. With the passband held over an extra angle the
// merit is shown as its two parts, at the working angle and at the held one; the
// list stays sorted on the pooled figure the search minimised.
function renderCandidateRow(cd: Candidate & { isSeed?: boolean; mf0?: number | null; mfTilt?: number | null }, i: number, { selKey, set, c, T, held }: RowContext) {
    const cell = (text: ReactNode, dim?: boolean) => h('td', { style: { padding: '3px 8px', color: dim ? c.textDim : undefined } }, text);
    const seedTag = cd.isSeed && h('span', { style: { marginLeft: 5, fontSize: 9.5, color: c.accent, fontWeight: 600 } }, T.step5.seedTag || 'seed');
    const mf = held
        ? [h('td', { style: { padding: '3px 8px' } }, (cd.mf0 ?? cd.mf).toFixed(5), seedTag), cell(cd.mfTilt != null ? cd.mfTilt.toFixed(5) : '')]
        : [h('td', { style: { padding: '3px 8px' } }, cd.mf.toFixed(5), seedTag)];
    const sel = candidateKey(cd) === selKey;
    return h('tr', { key: i, onClick: () => set('selected', cd), style: { cursor: 'pointer', backgroundColor: sel ? c.accent + '33' : 'transparent' } },
        ...mf, cell(cd.layers, true), cell((cd.thicknessNm as number).toFixed(0), true));
}

// JS: src/components/windows/optimization/filterDesignWizard/StepSearch.js
// Step-5 candidate history: click-to-select MF / N / TT table + empty hint.
// The merit columns are labelled with the angles in the incident medium, the
// angles the user typed, not the substrate angles the engine scores at.
function renderCandidateTable(ctx: TableContext) {
    const { candidates, c, t, T, held, working } = ctx;
    const tt = `TT, ${t.units.nm}`;
    const cols = held ? [`MF ${working}°`, `MF ${held}°`, 'N', tt] : ['MF', 'N', tt];
    return h('div', { style: { width: held ? 310 : 250 } },
        h('div', { style: { maxHeight: 300, overflowY: 'auto', border: `1px solid ${c.border}`, borderRadius: 4 } },
            h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 11.5, color: c.text } },
                h('thead', {}, h('tr', { style: { backgroundColor: c.hover, position: 'sticky', top: 0 } },
                    cols.map((col, i) => h('th', { key: i, style: { textAlign: 'left', padding: '5px 8px', borderBottom: `1px solid ${c.border}`, fontWeight: 600 } }, col)))),
                h('tbody', {}, candidates.map((cd, i) => renderCandidateRow(cd, i, ctx))))),
        !candidates.length && h('div', { style: { fontSize: 11, color: c.textDim, marginTop: 6 } }, T.step5.empty));
}

// JS: src/components/windows/optimization/filterDesignWizard/StepSearch.js
// Step-5 embedded-response preview for the selected design.
function renderSearchPreview(ctx: Preview) {
    const { curve, failed, targetPoints, iteration, p, set, c, t, T } = ctx;
    return h('div', { style: { flex: 1 } },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
            h('div', { style: { fontSize: 11, color: c.textDim } }, `${T.step5.iteration}: ${iteration}`),
            h(AxisToggle, { value: p.logAxis, onChange: (v) => set('logAxis', v), c, t })),
        h(SpectrumPlot, { curve, failed, p, c, height: 260, logAxis: p.logAxis, targetPoints, targetName: T.targetSeries }),
        p.selected && h('div', { style: { fontSize: 11.5, color: c.textDim, marginTop: 4 } },
            `[${p.selected.mirrors.join(' ')}] / [${p.selected.spacers.join(' ')}]` +
            (p.selected.mf != null ? `  MF=${p.selected.mf.toFixed(5)}` : '') +
            `  N=${p.selected.layers}`));
}

export function StepSearch({ p, set, c, t, setup }: Props) {
    const T = t.filterDesign;
    const N = setup?.cavities;
    const [running, setRunning] = useState(false);
    const [status, setStatus] = useState('');
    const [iteration, setIteration] = useState(0);
    const searchRef = useRef<Handle | null>(null);
    // The history and the run counter are kept in the wizard state so they
    // survive leaving step 5; the refs mirror them so a report of the search
    // can merge into the list without reading a stale closure.
    const candidates = p.candidateHistory || [];
    const historyRef = useRef(candidates);
    const runRef = useRef(p.searchRun || 0);

    const stop = useCallback(() => stopFilterSearch({ searchRef, setRunning, setStatus }), []);
    useEffect(() => () => stop(), [stop]); // cleanup on unmount

    const clearHistory = useCallback(() => {
        historyRef.current = []; set('candidateHistory', []); setIteration(0);
    }, [set]);
    const applyRun = useCallback((incoming: Candidate[]) => {
        historyRef.current = mergeCandidates(historyRef.current, incoming);
        set('candidateHistory', historyRef.current);
        return historyRef.current;
    }, [set]);

    const seedSpacerVal = p.seedSpacer || 1;
    // The coupled seed prototype (the step-4 design) is also the search seed.
    // It is the backend's, so the signature waits for it.
    const request = useFilterRequest(p);
    const seedRequest = useMemo(
        () => ({ ...request, cavities: N, mirror: p.seedMirror || 8, spacer: seedSpacerVal }),
        [request, N, p.seedMirror, seedSpacerVal]);
    const seedMirrorsVec = useAnalysisEvaluation<{ mirrors: number[] }>(N != null, 'filterPrototype', seedRequest).data?.mirrors;
    // When the signature changes the history is for a DIFFERENT filter, so it
    // goes whatever the checkbox says.
    const seedKey = seedMirrorsVec ? searchSignature(p, N as number, seedMirrorsVec, seedSpacerVal) : null;
    // The history records which filter it is for, so only an actual CHANGE
    // resets. Stepping away and back remounts this component, and a reset on
    // mount would throw away the candidate the user picked here and leave
    // Finish quietly building the step-4 prototype. The key lives beside the
    // history rather than in a ref because the change can happen on another
    // step, while this one is unmounted. Without the seed prototype of the
    // backend there is no filter to be for yet.
    useEffect(() => {
        if (seedKey == null || p.historyKey === seedKey) return;
        stop(); clearHistory(); setStatus('');
        runRef.current = 0; set('searchRun', 0); set('historyKey', seedKey);
        prototypeCandidate(p, N as number, p.seedMirror || 8, seedSpacerVal).then(candidate => set('selected', candidate), () => {});
    }, [seedKey]); // eslint-disable-line

    const start = useCallback(() => startSearch({
        p, N, set, T, stop, clearHistory, applyRun, setStatus, setRunning, setIteration,
        searchRef, seedSpacerVal, runRef, seedKey,
    }), [p, N, stop, set, T, clearHistory, applyRun, seedKey]); // eslint-disable-line

    const selKey = p.selected ? candidateKey(p.selected) : null;
    // Preview the selected candidate, which is the step-4 prototype before any
    // search: never a stale plot from a previous filter.
    const view = useMemo(
        () => (p.selected ? { kind: 'selected', mirrors: p.selected.mirrors, spacers: p.selected.spacers } : null),
        [p.selected]);
    const evaluated = useFilterCurve(p, view, { aoi: workingAoi(p), pol: p.pol, withTarget: true });
    const curve = evaluated.curve as Curve | null;
    const { failed } = evaluated;

    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        h(StepHeader, { step: 5, title: T.step5.title, c, T }),
        h('div', { style: { display: 'flex', gap: 16 } },
            renderSearchControls({ running, stop, start, status, clearHistory, p, set, c, T }),
            renderCandidateTable({
                candidates, selKey, set, c, t, T,
                working: workingAoi(p), held: heldAoi(p) > workingAoi(p) ? heldAoi(p) : 0,
            }),
            renderSearchPreview({ curve, failed, targetPoints: setup?.targetPoints, iteration, p, set, c, t, T })));
}
