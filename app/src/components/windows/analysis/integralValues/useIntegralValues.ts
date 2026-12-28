import {
    buildIntegralDefinitions,
    customDefinitionFrom,
    customDraft,
    draftName,
    highestCustomCounter,
    makeCustomDefinition,
    newCustomDraft,
} from './integralModel.js';
import { buildMfePresetList } from '../../../../utils/physics/integralValues.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import { useRetainedResult } from '../useRetainedResult.js';
import { environmentViewKey, useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { rangeMaterials } from '../../../../utils/materials/materialRange.js';
import { integralValuesSession } from './sessionState.js';
import { useWindowSession } from '../../windowSession.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { Builder, CustomIntegral, Draft } from './integralModel.js';
import type { Session } from './sessionState.js';
import type { IntegralAnswer, IntegralResult, Spectrum } from './transportTypes.js';
declare const React: typeof import('react');
type Parts = Parameters<typeof draftName>[1];
type Editor = { open: boolean; target: string | null };
type Context = { draft: Draft; customDefs: CustomIntegral[]; counterRef: MutableRefObject<number>; setDefinitions: Dispatch<SetStateAction<CustomIntegral[]>>; setSelectedKey: (key: string) => void; setBuilder: (value: Builder) => void; setDraft: (value: SetStateAction<Draft | null>) => void; selectedKey: string };
type EditorContext = { editor: Editor; setDraft: (value: SetStateAction<Draft | null>) => void; setEditor: Dispatch<SetStateAction<Editor>> };
type PresetWindow = Window & { electronAPI?: { loadIntegralPresets?: () => Promise<{ success?: boolean; presets?: unknown }>; saveIntegralPreset?: (preset: CustomIntegral) => Promise<unknown>; deleteIntegralPreset?: (key: string) => Promise<unknown> } };

const { useState, useMemo, useEffect, useRef } = React;

function loadIntegralPresets(setDefinitions: Dispatch<SetStateAction<CustomIntegral[]>>, setLoaded: Dispatch<SetStateAction<boolean>>, counterRef: MutableRefObject<number>) {
    let mounted = true;
    if ((window as PresetWindow)?.electronAPI?.loadIntegralPresets) {
        (window as PresetWindow).electronAPI!.loadIntegralPresets!().then(result => {
            if (!mounted) return;
            if (result?.success && Array.isArray(result.presets)) {
                setDefinitions(result.presets as CustomIntegral[]);
                counterRef.current = highestCustomCounter(result.presets);
            }
            setLoaded(true);
        }).catch(() => { if (mounted) setLoaded(true); });
    } else {
        setLoaded(true);
    }
    return () => { mounted = false; };
}

function persistPreset(preset: CustomIntegral) {
    if (!(window as PresetWindow)?.electronAPI?.saveIntegralPreset) return;
    (window as PresetWindow).electronAPI!.saveIntegralPreset!(preset).catch(() => {});
}

function dropPreset(key: string) {
    if (!(window as PresetWindow)?.electronAPI?.deleteIntegralPreset) return;
    (window as PresetWindow).electronAPI!.deleteIntegralPreset!(key).catch(() => {});
}

// A new integral is added, selected, and its channel, source, detector and
// band are what the next new one starts from.
function addCustomDefinition(context: Context, parts: Parts) {
    const { draft, customDefs, counterRef, setDefinitions, setSelectedKey, setBuilder } = context;
    const definition = makeCustomDefinition(draft, ++counterRef.current, parts, customDefs);
    setDefinitions(definitions => [...definitions, definition]);
    setSelectedKey(definition.key);
    const { char, source, detector, bandMin, bandMax } = draft;
    setBuilder({ char, source, detector, bandMin, bandMax });
    persistPreset(definition);
}

// A changed integral keeps its key and its place in the table.
function changeCustomDefinition(context: Context, parts: Parts) {
    const { draft, customDefs, setDefinitions } = context;
    const current = customDefs.find(definition => definition.key === draft.key);
    const next = { ...current, ...customDefinitionFrom(draft, draft.key!, parts, customDefs) };
    setDefinitions(definitions => definitions.map(definition => (definition.key === draft.key ? next : definition)));
    persistPreset(next);
}

/**
 * The dialog's OK or Add: the draft becomes a new custom integral, or the one
 * it was opened on, and the dialog closes. A draft with no name does nothing.
 * `parts` is t.integralValues.customParts, so a suggested name is in the UI
 * language.
 */
export function commitCustomDraft(context: Context, parts: Parts) {
    const { draft, customDefs, setDraft } = context;
    if (!draftName(draft, parts, customDefs)) return;
    if (draft.key == null) addCustomDefinition(context, parts);
    else changeCustomDefinition(context, parts);
    setDraft(null);
}

function removeCustomDefinition(context: Context, key: string) {
    const { selectedKey, setDefinitions, setSelectedKey } = context;
    setDefinitions(definitions => definitions.filter(definition => definition.key !== key));
    if (selectedKey === key) setSelectedKey('Tvis');
    dropPreset(key);
}

// A table typed in the curve editor goes to the source or detector of the
// integral the dialog holds.
function applyEditorTable(context: EditorContext, table: number[][]) {
    const { editor, setDraft, setEditor } = context;
    if (editor.target === 'source' || editor.target === 'detector') {
        const slot = editor.target;
        setDraft(draft => ({ ...draft!, [slot]: { ...draft![slot], table } }));
    }
    setEditor({ open: false, target: null });
}

// What the backend answers for a spectrum, as the window reads it: a value that is not
// available is NaN there, and null in the answer.
const nan = (value: number | null) => (value == null ? NaN : value);
const fromBackend = (results: Record<string, IntegralAnswer>): Record<string, IntegralResult> => Object.fromEntries(Object.entries(results).map(([key, result]) => [key, {
    ...result,
    value: nan(result.value), min: nan(result.min), max: nan(result.max),
    lamAtMin: nan(result.lamAtMin), lamAtMax: nan(result.lamAtMax),
    spectrumSpan: result.spectrumSpan.map(nan),
}]));

// The spectrum the backend answers with for one design: every series at the angle asked for.
const spectrumOf = (answer: Spectrum) => ({ lambda: answer.lambda, ...answer.series[0] });

// The spectrum and the integrals in each environment the Environment droplist
// names (chrome/environmentChoice.js), each from the design that environment
// computes in that environment's evaluation mode, from the backend: `tables`,
// one per environment shown, the integral table of its spectrum; `spectrum`,
// the first one's; under All `sets`, each environment, `{ number, label }`,
// with its spectrum and results; and `materials`, those the range notice
// reads, of the sides computed in every environment shown.
function useEnvironmentIntegrals(design: SavedDesign | null | undefined, params: Pick<Session, 'lambdaStart' | 'lambdaEnd' | 'lambdaStep' | 'theta'>, customDefs: CustomIntegral[]) {
    const environment = useEnvironmentChoice(design as SavedDesign, { overlay: true });
    const { views, every } = environment;
    const coneActive = views.some(view => view.coned);
    const designs = useMemo(() => views.map(view => view.design), [views]);
    const evalModes = useMemo(() => views.map(view => view.mode), [views]);
    const materials = useMemo(
        () => views.flatMap(view => rangeMaterials(view.design, view.mode)), [views]);
    const { lambdaStart, lambdaEnd, lambdaStep, theta } = params;
    const grid = useMemo(() => ({ lambdaStart, lambdaEnd, lambdaStep, thetas: [theta ?? 0] }),
        [lambdaStart, lambdaEnd, lambdaStep, theta]);
    const viewKey = environmentViewKey(every, views);
    const spectrumPayload = useMemo(() => ({ designs, evalModes, params: grid, viewKey }),
        [designs, evalModes, grid, viewKey]);
    const spectrumResult = useAnalysisEvaluation<Spectrum[], typeof spectrumPayload>(true, 'opticalSpectra', spectrumPayload);
    const spectrumCurrent = spectrumResult.payload === spectrumPayload;
    const spectrumData = spectrumCurrent && spectrumResult.data?.length === views.length ? spectrumResult.data : null;
    const spectra = useMemo(
        () => spectrumData?.map(spectrumOf) ?? null, [spectrumData]);
    const definitions = useMemo(() => buildIntegralDefinitions(customDefs), [customDefs]);
    const integralPayload = useMemo(() => (spectra ? {
        spectra,
        definitions: buildMfePresetList(customDefs).map(({ key, char, sourceSpec, detectorSpec, band }) => (
            { key, char, sourceSpec, detectorSpec, band })),
    } : null), [spectra, customDefs]);
    const integralResult = useAnalysisEvaluation<Record<string, IntegralAnswer>[], typeof integralPayload>(
        !!integralPayload, 'integralValues', integralPayload);
    const integralData = integralResult.payload === integralPayload ? integralResult.data : null;
    const resultsOf = useMemo(() => integralData?.map(fromBackend) ?? null, [integralData]);
    const tables = useMemo(
        () => (spectra || [null]).map((_, k) => ({ definitions, results: resultsOf?.[k] ?? null })),
        [spectra, definitions, resultsOf],
    );
    const sets = useMemo(() => (every && spectra ? views.map((view, k) => ({
        env: { number: view.number, label: view.label }, spectrum: spectra[k]!, results: tables[k]!.results,
    })) : null), [every, spectra, views, tables]);
    const frameKey = useMemo(() => ({ viewKey, definitions }), [viewKey, definitions]);
    const current = spectrumCurrent && !!integralPayload && integralResult.payload === integralPayload;
    const pending = !spectrumCurrent || (!!integralPayload && !current);
    const displayed = useRetainedResult(frameKey, { sets, tables, spectrum: spectra?.[0] ?? null }, pending);
    return { environment, coneActive, materials, ...displayed, current, pending,
        evaluationError: spectrumResult.error || (current ? integralResult.error : null) };
}
export function useIntegralValues(design: SavedDesign | null | undefined) {
    const [session, setField, patchSession] = useWindowSession(integralValuesSession, design);
    const { builder, draft, selKey, showTable } = session;
    // The evaluation grid is held as flat keys so Settings can edit each of them,
    // and gathered back into the shape the spectrum functions take.
    const { lambdaStart, lambdaEnd, lambdaStep, theta, polarization } = session;
    const params = useMemo(
        () => ({ lambdaStart, lambdaEnd, lambdaStep, theta, polarization }),
        [lambdaStart, lambdaEnd, lambdaStep, theta, polarization],
    );
    const setParams = (value: Partial<Session> | ((current: Session) => Partial<Session>)) => patchSession(current => (
        typeof value === 'function' ? value(current) : value));
    const setBuilder = (value: Builder) => setField('builder', value);
    const setDraft = (value: SetStateAction<Draft | null>) => setField('draft', value);
    const setSelKey = (value: string) => setField('selKey', value);
    const setShowTable = (value: SetStateAction<boolean>) => setField('showTable', value);
    const [customDefs, setCustomDefs] = useState<CustomIntegral[]>([]);
    const [, setPresetsLoaded] = useState(false);
    const [editor, setEditor] = useState<Editor>({ open: false, target: null });
    const customCounterRef = useRef(0);

    useEffect(
        () => loadIntegralPresets(setCustomDefs, setPresetsLoaded, customCounterRef),
        [],
    );

    const evaluation = useEnvironmentIntegrals(design, params, customDefs);
    const { environment, coneActive, sets, spectrum, materials } = evaluation;
    const { definitions: integrals, results } = evaluation.tables[0]!;
    const selected = integrals.find(integral => integral.key === selKey) || integrals[0];
    // Under All the table gives each environment's lowest and highest values,
    // so the plot marks none.
    const selectedResult = results && selected && !sets ? results[selected.key] : null;
    const actionContext = {
        draft: draft as Draft,
        customDefs,
        counterRef: customCounterRef,
        setDefinitions: setCustomDefs,
        setBuilder,
        setDraft,
        selectedKey: selKey,
        setSelectedKey: setSelKey,
    };
    const editorContext = { editor, setDraft, setEditor };

    return {
        params,
        setParams,
        customDefs,
        draft,
        setDraft,
        editor,
        setEditor,
        selKey,
        setSelKey,
        showTable,
        setShowTable,
        spectrum,
        environment,
        sets,
        materials,
        coneActive,
        evaluationError: evaluation.evaluationError, current: evaluation.current, pending: evaluation.pending,
        integrals,
        results,
        selected,
        selectedResult,
        openNewCustom: () => setDraft(newCustomDraft(builder)),
        openCustom: (key: string, parts: Parts) => setDraft(customDraft(
            customDefs.find(definition => definition.key === key)!, parts, customDefs)),
        closeCustom: () => setDraft(null),
        commitCustom: (parts: Parts) => commitCustomDraft(actionContext, parts),
        onRemoveCustom: (key: string) => removeCustomDefinition(actionContext, key),
        openEditor: (target: string) => setEditor({ open: true, target }),
        applyTable: (table: number[][]) => applyEditorTable(editorContext, table),
    };
}
