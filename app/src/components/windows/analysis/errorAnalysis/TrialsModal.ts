import { TrialDetailsPanel } from './TrialDetailsPanel.js';
import { TrialStatisticsPanel } from './TrialStatisticsPanel.js';
import {
    buildLayerStatistics,
    buildSpectralSpread,
    buildTrialDetailRows,
} from './trialModel.js';
import { trialThicknessPatch } from './trialReplay.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { trialCurveRequest } from '../../../../utils/physics/errorAnalysis/monteCarloRequest.js';
import { evaluateOnAnalysisWorker } from '../useAnalysisEvaluation.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { Dispatch, SetStateAction } from 'react';
import type { CompletedMonteCarloView, MonteCarloTrial, RunResult } from './monteCarloTypes.js';
declare const React: typeof import('react');
type Props = {
    result: RunResult; currentDesign: SavedDesign; c: Palette & { inputBg?: string }; t: typeof en;
    corridorSigma: number; updateDesign: (patch: Partial<SavedDesign>) => void; onClose: () => void;
    environment: string; selectedView?: CompletedMonteCarloView;
    onCreateDesign?: (design: SavedDesign) => Promise<string | null> | undefined;
};

const { createElement: h, useCallback, useMemo, useRef, useState } = React;

function useTrialSave(
    snapshot: RunResult['snapshot'], trial: MonteCarloTrial | null, ea: typeof en.errorAnalysis,
    onCreateDesign: Props['onCreateDesign'], onClose: Props['onClose'],
) {
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState(false);
    const savingRef = useRef(false);
    const saveTrial = async () => {
        if (!onCreateDesign || !trial || savingRef.current) return;
        savingRef.current = true;
        setSaving(true);
        setSaveError(false);
        try {
            const copy = await evaluateOnAnalysisWorker('monteCarloTrialDesign', {
                design: snapshot.design, useEmbeddedMaterials: snapshot.useEmbeddedMaterials, record: trial,
                name: ea.trialDesignName(snapshot.design.name || '', trial.i),
                offsetLabel: ea.trialMaterialOffset,
            }) as SavedDesign;
            if (await onCreateDesign(copy)) onClose();
            else setSaveError(true);
        } catch {
            setSaveError(true);
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    };
    return { saveTrial, saving, canSave: !!onCreateDesign, saveError };
}

function TabButton({ id, label, tab, setTab, c }: { id: string; label: string; tab: string; setTab: Dispatch<SetStateAction<string>>; c: Palette }) {
    return h('button', {
        onClick: () => setTab(id),
        style: {
            padding: '5px 16px', fontSize: 12, cursor: 'pointer', border: 'none', outline: 'none',
            borderBottom: `2px solid ${tab === id ? c.accent : 'transparent'}`,
            background: 'transparent', color: tab === id ? c.accent : c.textDim,
            fontWeight: tab === id ? 600 : 400, fontFamily: 'inherit',
        }
    }, label);
}

export function TrialsModal({ result, currentDesign, c, t, corridorSigma, updateDesign, onClose, environment, selectedView, onCreateDesign }: Props) {
    const ea = t.errorAnalysis || {};
    const trials = result.trials || [];
    const [selected, setSelected] = useState(0);
    const [tab, setTab] = useState('stats');
    const [loaded, setLoaded] = useState<number | null>(null);
    const [split, setSplit] = useState([45, 55]);
    const { snapshot } = result;
    const { design } = snapshot;
    const trial = trials[selected] || null;
    const save = useTrialSave(snapshot, trial, ea, onCreateDesign, onClose);
    const plotInputs = useMemo(() => trial && snapshot.options.samplesOnly !== true
        ? trialCurveRequest(snapshot, trial, environment) : null,
        [snapshot, trial, environment]);
    const front = design.frontLayers;
    const back = design.backLayers;
    const hasFront = trials[0]?.dThkF != null;
    const hasBack = trials[0]?.dThkB != null;

    const patch = trial && trialThicknessPatch(currentDesign, design, trial);
    const loadThicknesses = useCallback(() => {
        if (!trial || !patch) return;
        if (Object.keys(patch).length) updateDesign(patch);
        setLoaded(trial.i);
    }, [patch, trial, updateDesign]);

    const stats = useMemo(() => buildLayerStatistics({ trials, design, front, back, hasFront, hasBack }),
        [result, design]); // eslint-disable-line react-hooks/exhaustive-deps
    const spread = useMemo(() => buildSpectralSpread(result, corridorSigma), [result, corridorSigma]);
    const rows = buildTrialDetailRows({ design, front, back, trial, hasFront, hasBack });
    const panel = tab === 'stats'
        ? h(TrialStatisticsPanel, { result, stats, spread, corridorSigma, c, t, ea, units: t.units, selectedView })
        : h(TrialDetailsPanel, {
            trials, selected, setSelected, trial, loaded, loadThicknesses, canLoad: !!patch, rows, c, t, ea, plotInputs, split, setSplit,
            snapshot, selectedView, ...save,
        });

    return h('div', {
        style: {
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1000,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            WebkitAppRegion: 'no-drag',
        }
    },
        h('div', {
            style: {
                width: 'min(860px, 94vw)', height: 'min(600px, 88vh)',
                background: c.bg, color: c.text,
                border: `1px solid ${c.border}`, borderRadius: 6, overflow: 'hidden',
                display: 'flex', flexDirection: 'column', boxShadow: '0 8px 40px rgba(0,0,0,0.5)',
                fontFamily: 'system-ui, -apple-system, sans-serif',
            }
        },
            h('div', { style: { display: 'flex', alignItems: 'center', padding: '6px 12px', borderBottom: `1px solid ${c.border}`, background: c.panel, flexShrink: 0 } },
                h('span', { style: { fontWeight: 600, fontSize: 13 } }, ea.trialInspector || 'Trial inspector'),
                h('span', { style: { marginLeft: 10, color: c.textDim, fontSize: 11 } },
                    `${trials.length} ${ea.trialsDone || 'trials'}${result.spec ? ` · ${ea.specYield || 'yield'} ${result.spec.yield == null ? '—' : (result.spec.yield * 100).toFixed(0) + '%'}` : ''}`),
                h('div', { style: { flex: 1 } }),
                h('button', { onClick: onClose, title: ea.close || 'Close', style: { padding: '2px 10px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', border: `1px solid ${c.border}`, borderRadius: 3, background: c.inputBg || c.hover, color: c.text } }, tablerIcon('x', 16)),
            ),
            h('div', { style: { display: 'flex', alignItems: 'center', borderBottom: `1px solid ${c.border}`, background: c.panel, flexShrink: 0 } },
                h(TabButton, { id: 'stats', label: ea.tabStatistics || 'Statistics', tab, setTab, c }),
                h(TabButton, { id: 'trials', label: `${ea.tabTrials || 'Trials'} (${trials.length})`, tab, setTab, c }),
            ),
            panel,
        ),
    );
}
