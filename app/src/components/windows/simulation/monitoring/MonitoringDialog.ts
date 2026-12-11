import type { CSSProperties, ReactNode } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import { getCurrentLocale } from '../../../../constants/locales/index.js';
import { useDesign } from '../../../../state/DesignContext.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { EvalModeBadge } from '../../../SurfaceModeBar.js';
import { DialogFrame } from '../../analysis/chrome/dialog.js';
import { DialogButton } from '../../analysis/chrome/dialogControls.js';
import { evaluateOnAnalysisWorker } from '../../analysis/useAnalysisEvaluation.js';
import { Deviations, RateSettings } from './ProcessSettings.js';
import { NoiseSettings, OpticalSetup, WavelengthPlan } from './OpticalSettings.js';
import { Deposition, Results } from './SimulationResults.js';
import { simulationRequest, settingsFor, storedLayers } from './model.js';
import type { Locale, PlanRow, Simulator, SpectrumScale, Words } from './model.js';
import { useSimulation } from './useSimulation.js';
import './monitoring.css';

declare const React: typeof import('react');
const { createElement: h, useEffect, useRef, useState } = React;
type Props = { c: Palette; t: Locale; simulator: Simulator; onClose: () => void };
type WizardProps = Props & { design: SavedDesign; words: Words };

export function MonitoringDialog(props: Props) {
    const { c, t, simulator, onClose } = props;
    const { design, hasActiveDesign } = useDesign();
    const words = simulator === 'monochromatic' ? t.monoSim : t.bbmSim;
    useEffect(() => {
        const close = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !event.defaultPrevented && !event.repeat) onClose();
        };
        document.addEventListener('keydown', close);
        return () => document.removeEventListener('keydown', close);
    }, [onClose]);
    if (hasActiveDesign && storedLayers(design).length) return h(Wizard, { key: design.id, ...props, design, words });
    return h(DialogFrame, { c, title: words.title, onClose, closeTitle: words.cancel, layout: 'wizard',
        width: 880, height: 640, footer: h(DialogButton, { c, label: words.cancel, onClick: onClose }) },
        h('div', { style: { flex: 1, display: 'grid', placeItems: 'center', color: c.text } },
            hasActiveDesign ? words.noLayers : words.noDesign));
}

function Wizard({ c, t, simulator, design, words: w, onClose }: WizardProps) {
    const [settings, setSettings] = useState(() => settingsFor(design, simulator));
    const [page, setPage] = useState(0);
    const [rateNonce, setRateNonce] = useState(0);
    const [previewLayer, setPreviewLayer] = useState(1);
    const [yScale, setYScale] = useState<SpectrumScale>('fixed');
    const job = useSimulation();
    const lastPlayedRun = useRef<number | null>(null);
    const mono = simulator === 'monochromatic';
    const patch = (changes: Partial<typeof settings>) => {
        setSettings(current => ({ ...current, ...changes }));
        job.clear();
    };
    const plan = usePlan({ design, simulator, settings, setSettings, mono });
    const params = { c, t, words: w, design, settings, simulator, set: patch };
    const layerCount = storedLayers(design).length;
    const preview = {
        count: layerCount,
        index: Math.max(0, layerCount - previewLayer),
        select: (index: number) => setPreviewLayer(layerCount - index),
    };
    const scale = { yScale, setYScale };
    const headings = [
        [w.p1Title, w.p1Sub], [w.p2Title, w.p2Sub], [w.p3Title, w.p3Sub],
        ...(mono ? [[t.monoSim.p4Title, t.monoSim.p4Sub]] : []),
        ...(mono ? [[t.monoSim.p5Title, t.monoSim.p5Sub], [t.monoSim.p6Title, t.monoSim.p6Sub], [t.monoSim.p7Title, t.monoSim.p7Sub]]
            : [[t.bbmSim.p4Title, t.bbmSim.p4Sub], [t.bbmSim.p5Title, t.bbmSim.p5Sub], [t.bbmSim.p6Title, t.bbmSim.p6Sub]]),
    ];
    const pages: ReactNode[] = [
        h(RateSettings, { ...params, nonce: rateNonce, randomize: () => setRateNonce(n => n + 1) }),
        h(Deviations, params), h(OpticalSetup, { ...params, preview }),
        ...(mono ? [h(WavelengthPlan, { ...params, preview, plan })] : []),
        h(NoiseSettings, { ...params, ...scale, preview }),
        h(Deposition, { c, words: w, t, ...scale, run: job, lastPlayedRun, start: () => void job.start(design, simulator, settings) }),
        h(Results, { c, t, words: w, ...scale, result: job.result }),
    ];
    const help = mono ? 'simulation/mono-simulator' : 'simulation/bbm-simulator';
    const vars = { '--sim-panel': c.panel, '--sim-muted': c.textDim, '--sim-border': c.border,
        '--sim-field': c.bg, '--sim-accent': c.accent } as CSSProperties;
    return h(DialogFrame, { c, title: w.title, onClose, closeTitle: w.cancel, layout: 'wizard', width: 880, height: 640,
        headerDetail: h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 10, marginLeft: 5 } },
            w.pageLabel(page + 1), h(EvalModeBadge, { c, t, design })),
        footer: h(WizardFooter, { c, words: w, pages: pages.length, page, setPage, help, onClose, disabled: Boolean(job.progress),
            pending: mono && page === 3 && plan.pending }),
    }, h('div', { className: 'monitor-sim monitor-sim-page', style: vars },
        h('div', { className: 'monitor-sim-heading' },
            h('h3', null, headings[page]![0]), h('p', null, headings[page]![1])),
        pages[page]));
}

function WizardFooter({ c, words: w, pages, page, setPage, help, onClose, disabled, pending }: {
    c: Palette; words: Words; pages: number; page: number; setPage: (page: number) => void;
    help: string; onClose: () => void; disabled: boolean; pending: boolean;
}) {
    const last = page === pages - 1;
    const openHelp = () => {
        const host = window as Window & { electronAPI?: { openHelp?: (request: { anchor: string; locale: string }) => void } };
        host.electronAPI?.openHelp?.({ anchor: help, locale: getCurrentLocale() });
    };
    return h(React.Fragment, null,
        h(DialogButton, { c, label: w.help, onClick: openHelp }),
        h('div', { style: { display: 'flex', gap: 6 }, 'aria-hidden': true }, Array.from({ length: pages }, (_, i) => h('span', {
            key: i, style: { width: 8, height: 8, borderRadius: '50%',
                background: i === page ? c.accent : i < page ? `${c.accent}88` : c.border },
        }))),
        h('div', { style: { display: 'flex', gap: 8 } },
            h(DialogButton, { c, label: w.back, disabled: page === 0 || disabled, onClick: () => setPage(page - 1) }),
            h(DialogButton, { c, primary: true, label: last ? w.finish : w.next, disabled: disabled || pending,
                onClick: last ? onClose : () => setPage(page + 1) }),
            h(DialogButton, { c, label: w.cancel, onClick: onClose })));
}

function usePlan({ design, simulator, settings, setSettings, mono }: {
    design: SavedDesign; simulator: Simulator; settings: ReturnType<typeof settingsFor>;
    setSettings: React.Dispatch<React.SetStateAction<ReturnType<typeof settingsFor>>>; mono: boolean;
}) {
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const request = useRef(0);
    const manual = useRef(false);
    const load = (fullSearch: boolean) => {
        const version = ++request.current;
        setPending(true);
        setError('');
        void evaluateOnAnalysisWorker('monitoringPlan', { ...simulationRequest(design, simulator, settings), fullSearch })
            .then(data => {
                if (request.current !== version) return;
                if (fullSearch) manual.current = true;
                setSettings(current => ({ ...current, monTable: data as PlanRow[] }));
            }, failure => { if (request.current === version) setError(String(failure)); })
            .finally(() => { if (request.current === version) setPending(false); });
    };
    const mon = settings.mon;
    useEffect(() => {
        if (mono && !manual.current) load(false);
        else { setPending(false); setError(''); }
        return () => { request.current++; };
    }, [design, mono, mon]);
    return { load, pending, error };
}
