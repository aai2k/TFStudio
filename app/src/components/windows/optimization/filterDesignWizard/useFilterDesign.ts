import { buildFilterDesignObject } from '../../../../utils/filter/filterDesignBuild.js';
import { DEFAULTS, materialWithoutIndex, rememberSetting, rememberedSettings, workingAoi } from './model.js';
import { useFilterSetup } from './useFilterBackend.js';

import type { WizardParams } from './model.js';
declare const React: typeof import('react');
const { useState, useCallback, useEffect } = React;

// JS: src/components/windows/optimization/filterDesignWizard/useFilterDesign.js
function buildDesign(p: WizardParams) {
    return buildFilterDesignObject({
        name: p.name, matH: p.matH, matL: p.matL, substrateMaterial: p.substrateMaterial,
        substrateThicknessMm: p.substrateThicknessMm, incidentMedium: p.incidentMedium, exitMedium: p.exitMedium,
        lambda0_nm: p.lambda0_nm, candidate: p.selected!, arMode: p.arMode as Parameters<typeof buildFilterDesignObject>[0]['arMode'],
        halfPass: p.passHalf_nm, halfStop: p.stopHalf_nm, aoi: workingAoi(p), pol: p.pol,
        passLevel: p.passLevel, stopLevel: p.stopLevel,
    });
}

// Wizard state: the params object `p`, step navigation, and the finish/generate
// action. The first five steps design in the EMBEDDED case (incident index =
// substrate index); step 6 introduces the real incident medium via `p.arMode`.
// `setup` is what the backend says of the specification for the first four
// steps; null until it has answered.
export function useFilterDesign({ onClose, onGenerate, folderName, t }: { onClose: () => void; onGenerate: (design: object) => void; folderName?: string | null; t: { filterDesign: { generateError: (message: string) => string } } }) {
    const T = t.filterDesign;
    const [p, setParams] = useState<WizardParams>(() => ({ ...DEFAULTS, ...rememberedSettings() }));
    const [step, setStep] = useState(1);
    const set = useCallback((key: string, value: unknown) => {
        rememberSetting(key, value);
        setParams(prev => ({ ...prev, [key]: value }));
    }, []);
    const setup = useFilterSetup(p);

    useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; document.addEventListener('keydown', onKey); return () => document.removeEventListener('keydown', onKey); }, [onClose]);

    const canFinish = !!folderName && p.selected != null;
    // The first two steps are held until the backend has said whether the
    // materials are usable.
    const nextDisabled = (step === 1 && !(setup && setup.lossless)) || (step === 2 && (!setup || materialWithoutIndex(p, setup) !== null));

    const finish = useCallback(async () => {
        if (!canFinish) return;
        try {
            onGenerate(await buildDesign(p)); onClose();
        } catch (err) { alert(T.generateError((err as { message: string }).message)); } // eslint-disable-line no-alert
    }, [p, canFinish, onGenerate, onClose, T]);

    const back = useCallback(() => setStep(s => Math.max(1, s - 1)), []);
    const next = useCallback(() => setStep(s => Math.min(6, s + 1)), []);

    return { p, set, setup, step, canFinish, nextDisabled, finish, back, next };
}
