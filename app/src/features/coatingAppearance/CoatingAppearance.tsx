import { useCallback, useEffect, useId, useMemo, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { useDesign } from '../../state/DesignContext.js';
import { ActionButton, ChoiceGroup, ToggleButton } from '../../components/windows/analysis/chrome/controls.js';
import { ControlRow } from '../../components/windows/analysis/chrome/layout.js';
import { GEAR } from '../../components/windows/analysis/chrome/popover.js';
import { useRetainedResult } from '../../components/windows/analysis/useRetainedResult.js';
import { TabBtn } from '../../components/ui/tabBtn.js';
import { createWindowSession, useWindowSession } from '../../components/windows/windowSession.js';
import type { SavedDesign } from '../../utils/io/newDesign.js';
import type { Palette } from '../../constants/colorPalettes.js';
import type en from '../../constants/locales/en.js';
import { type CadModel } from './cad.js';
import { emptyFaceSelection, selectCadFaces, type FaceGesture, type FacePick, type FaceSelection, type SelectFace } from './cadFaceSelection.js';
import { normalToFace, type FaceTarget } from './cadFaceView.js';
import { useCoatingSources } from '../coatingChooser/coatingSourcesHook.js';
import { analyticFaceIds, prepareFaceCoatings, assignedFaceOptics, defaultExteriorMedium, hasGroundPlateFace,
    sampleInMedium, type SourceLookup } from './coatingSourcesFaces.js';
import { useAppearanceOptics } from './opticsHook.js';
import { INVALID_ILLUMINANT_WHITE, NoVisibleDataError, PLATE_ENGINE_MISMATCH } from './optics.js';
import { IlluminantEditor, useIlluminantImport } from './illuminantControl.js';
import type { AppearanceIlluminant } from './illuminants.js';
import type { LampAttachment } from './illuminantImport.js';
import type { SubstrateSelection } from './substrateMaterialPicker.js';
import { defaultAppearanceSettings, type AppearanceBackend, type AppearanceScene, type AppearanceSettings } from './renderer.js';
import { useEnvironment } from './useEnvironment.js';
import { usePanoramaFile, type PanoramaFile } from './usePanoramaFile.js';
import { geometryIssue } from './geometry.js';
import { AppearanceViewport } from './appearanceViewport.js';
import { alignedView, defaultAppearanceView, softboxView } from './camera.js';
import { switchSetup, type ScenePose, type SceneSetup } from './sceneSetup.js';
import type { OrbitAxis } from './orbit.js';
import { BodyControls, CoatingControls, LightingControls, RenderingControls, SubstrateControls, type InspectorTab, type Observer } from './appearanceInspector.js';
import { useAppearanceFiles, type BackdropPicture } from './appearanceFiles.js';
import './coatingAppearance.css';

const inspectorTabs = ['substrate', 'coatings', 'lighting', 'rendering'] as const;
const stepViewSides = { front: '+Z', rear: '−Z', edge: '+X' };

function viewLabel(w: typeof en.coatingAppearance, side: keyof typeof stepViewSides, cad: boolean) {
    if (!cad) return { label: w[`${side}View`] };
    const axis = stepViewSides[side];
    return { label: axis, title: w.stepViewFrom(axis) };
}

function navigateTabs(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]'));
    const current = buttons.indexOf(event.target as HTMLButtonElement);
    if (current < 0) return;
    const positions: Record<string, number> = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: buttons.length - 1 };
    const next = positions[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const button = buttons[(next + buttons.length) % buttons.length]!;
    button.focus();
    button.click();
}

interface Session {
    settings: AppearanceSettings;
    customPose: ScenePose | null;
    thicknessOverride: number | null;
    substrateSelection: SubstrateSelection;
    exteriorMedium: string;
    observer: Observer;
    illuminant: AppearanceIlluminant;
    attachedIlluminant: LampAttachment | null;
    cad: CadModel | null;
    selection: FaceSelection;
    highlightFace: boolean;
    assignments: Record<string, string>;
    picture: BackdropPicture | null;
    panorama: PanoramaFile | null;
    tab: InspectorTab;
    inspectorOpen: boolean;
    orbitAxis: OrbitAxis;
}
const appearanceSession = createWindowSession<Session>({
    settings: defaultAppearanceSettings, customPose: null, thicknessOverride: null, substrateSelection: null, observer: '2', illuminant: 'LED-B3',
    attachedIlluminant: null, exteriorMedium: defaultExteriorMedium,
    cad: null, selection: emptyFaceSelection, highlightFace: true, assignments: {}, picture: null, panorama: null, tab: 'substrate', inspectorOpen: true, orbitAxis: 'free',
}, { scope: 'design' });
type Props = { c: Palette; t: typeof en };

function useScene(design: SavedDesign, state: Session, settings: AppearanceSettings, getSource: SourceLookup) {
    const cad = settings.shape === 'cad' ? state.cad : null;
    const selected = useMemo(() => prepareFaceCoatings(design, getSource, state.assignments, cad),
        [design, getSource, state.assignments, cad]);
    const result = useAppearanceOptics(selected.design, state.illuminant, state.observer, selected.extras,
        { plateThicknessMm: settings.shape === 'flat' && !hasGroundPlateFace(selected.groundFaces) ? settings.thicknessMm : undefined,
            body: state.substrateSelection === 'black' ? 'black' : 'transparent' });
    const room = useEnvironment(settings.surround, settings.quality);
    const environment = settings.surround === 'panorama' ? state.panorama?.map : room.image;
    const faceOptics = useMemo(() => result.optics ? assignedFaceOptics(selected, result.optics) : undefined,
        [result.optics, selected]);
    const issue = geometryIssue(settings);
    const scene = useMemo<AppearanceScene | null>(() => {
        if (!result.optics || issue || selected.missing) return null;
        return { optics: result.optics, faceOptics, groundFaces: selected.groundFaces, blackenedFaces: selected.blackenedFaces, settings, cad,
            background: state.picture?.pixels, environment, environmentPending: room.pending };
    }, [result.optics, faceOptics, issue, selected, settings, cad, state.picture, environment, room.pending]);
    const displayed = useRetainedResult(cad ?? settings.shape, scene, result.busy && !issue && !selected.missing);
    return { scene: displayed, issue, busy: result.busy && !displayed, error: result.error, roomUnavailable: room.error && !room.image,
        lowerResolution: room.error && !!room.image, missing: selected.missing };
}

function paletteStyle(c: Palette): CSSProperties {
    return { '--ap-bg': c.bg, '--ap-panel': c.panel, '--ap-field': c.field, '--ap-text': c.text,
        '--ap-dim': c.textDim, '--ap-edge': c.border, '--ap-accent': c.accent, '--ap-error': c.error } as CSSProperties;
}

function useSample(design: SavedDesign, state: Session) {
    const settings = useMemo(() => ({ ...state.settings,
        thicknessMm: state.thicknessOverride ?? design.substrate?.thickness ?? state.settings.thicknessMm }),
        [state.settings, state.thicknessOverride, design.substrate?.thickness]);
    const { substrateSelection: selection, exteriorMedium } = state;
    const sample = useMemo(() => {
        const part = sampleInMedium(design, exteriorMedium);
        if (selection && selection !== 'black') {
            part.substrate = { material: selection.id, thickness: settings.thicknessMm };
        }
        return part;
    }, [design, selection, settings.thicknessMm, exteriorMedium]);
    return { sample, settings };
}

function opticalError(w: typeof en.coatingAppearance, error: ReturnType<typeof useScene>['error']) {
    if (error instanceof NoVisibleDataError) return w.noVisibleData(error.materials);
    if (error === INVALID_ILLUMINANT_WHITE) return w.illuminantWhiteError;
    return error === PLATE_ENGINE_MISMATCH ? w.plateEngineMismatch : error;
}

function sceneError(w: typeof en.coatingAppearance, view: ReturnType<typeof useScene>) {
    if (view.issue) return w[view.issue];
    if (view.missing) return w.unavailable;
    if (view.roomUnavailable) return w.environmentError;
    return opticalError(w, view.error);
}

function viewportStatus(t: typeof en, view: ReturnType<typeof useScene>, state: Session) {
    const w = t.coatingAppearance;
    const error = sceneError(w, view);
    if (!error && state.settings.surround === 'panorama' && !state.panorama) {
        return { scene: null, error: false, message: w.panoramaPrompt };
    }
    const notice = view.lowerResolution ? w.environmentReduced : view.busy ? t.analysisEvaluation.computing : null;
    return { scene: view.scene, error: !!error, message: error || notice };
}

function changeFaceSelection(state: Session, id: string | null, gesture: FaceGesture, pick?: FacePick): Partial<Session> {
    if (!state.cad) return {};
    const opening = !state.inspectorOpen || state.tab !== 'coatings';
    const selection = selectCadFaces(state.cad.faces, state.selection, id, opening && gesture === 'pick' ? 'only' : gesture, pick);
    return id ? { selection, tab: 'coatings', inspectorOpen: true } : { selection };
}

function highlightedFaces(state: Session) {
    return state.highlightFace && state.inspectorOpen && state.tab === 'coatings' ? state.selection.ids : emptyFaceSelection.ids;
}

function AppearanceEditor({ design, c, t }: Props & { design: SavedDesign }) {
    const w = t.coatingAppearance;
    const inspectorId = useId();
    const [state, setField, patch] = useWindowSession(appearanceSession, design);
    const [activeBackend, setActiveBackend] = useState<AppearanceBackend | null>(null);
    const [facePickCount, setFacePickCount] = useState(0);
    const { sample, settings } = useSample(design, state);
    const change = (changes: Partial<AppearanceSettings>) => patch(previous => ({
        settings: { ...previous.settings, ...changes },
        thicknessOverride: changes.thicknessMm ?? previous.thicknessOverride,
    }));
    const catalog = useCoatingSources(sample, t.designImport.unknownError, useDesign());
    const { loadLibrary } = catalog;
    useEffect(() => {
        if (Object.values(state.assignments).some(id => id.startsWith('user/'))) loadLibrary();
    }, [state.assignments, loadLibrary]);
    const view = useScene(sample, state, settings, catalog.getSource);
    const illuminantImport = useIlluminantImport(w, source => patch(() => ({
        illuminant: source, attachedIlluminant: source,
    })));
    const viewport = viewportStatus(t, view, state);
    const selectIlluminant = (source: AppearanceIlluminant) => {
        illuminantImport.clear();
        setField('illuminant', source);
    };
    const files = useAppearanceFiles(model => {
        // STEP face identifiers belong to one tessellation. Keep the plate and lens choices.
        patch(previous => ({ cad: model, selection: selectCadFaces(model.faces, emptyFaceSelection, model.faces[0]!.id, 'only'), tab: 'coatings',
            assignments: Object.fromEntries(Object.entries(previous.assignments)
                .filter(([id]) => analyticFaceIds.includes(id))),
            customPose: previous.customPose && { ...previous.customPose, cadPivotMm: null },
            settings: { ...previous.settings, shape: 'cad', zoom: defaultAppearanceView.zoom, panX: 0, panY: 0, cadPivotMm: null } }));
    }, picture => setField('picture', picture));
    const panorama = usePanoramaFile(file => setField('panorama', file));
    const selectFace: SelectFace = useCallback((id, gesture, pick) => patch(state => changeFaceSelection(state, id, gesture, pick)), [patch]);
    const alignFace = useCallback((target: FaceTarget) => patch(({ settings }) => ({
        settings: { ...settings, ...normalToFace(target, settings.sampleTiltDeg) },
    })), [patch]);
    const pickFace: SelectFace = (id, gesture, pick) => {
        selectFace(id, gesture, pick);
        setFacePickCount(count => count + 1);
    };
    const assign = (faces: Iterable<string>, coating: string) => setField('assignments', previous => {
        const next = { ...previous };
        for (const id of faces) next[id] = coating;
        return next;
    });
    const resetView = () => change(settings.surround === 'softbox' ? softboxView : defaultAppearanceView);
    const chooseSetup = (id: SceneSetup) => patch(previous => switchSetup(id, previous.settings, previous.customPose));
    const shared = { c, w, settings, change };
    return <section className="coating-appearance" style={paletteStyle(c)}>
        <ControlRow c={c} trailing={<>
            <ActionButton c={c} label={w.resetView} onClick={resetView}/>
            <ToggleButton c={c} label={w.settings} active={state.inspectorOpen}
                onClick={() => setField('inspectorOpen', !state.inspectorOpen)}>{GEAR}</ToggleButton>
        </>}>
            <ChoiceGroup c={c} ariaLabel={w.preview} activeId={settings.reflectionOnly ? 'reflection' : 'scene'}
                items={[{ id: 'scene', label: w.scene }, { id: 'reflection', label: w.reflectionOnly }]}
                onSelect={id => change({ reflectionOnly: id === 'reflection' })}/>
            <ChoiceGroup c={c} label={w.rotationAxis} activeId={state.orbitAxis}
                items={(['free','x','y','z'] as const).map(id => ({ id, label: id === 'free' ? w.free : id.toUpperCase() }))}
                onSelect={axis => setField('orbitAxis', axis as OrbitAxis)}/>
            <div className="appearance-views" role="group" aria-label={w.camera}>
                {(['front', 'rear', 'edge'] as const).map(side =>
                    <ActionButton key={side} c={c} {...viewLabel(w, side, settings.shape === 'cad')}
                        onClick={() => change(alignedView(side, settings.sampleTiltDeg))}/>)}
            </div>
        </ControlRow>
        <div className="appearance-body">
            <AppearanceViewport {...viewport} view={settings} setView={change} onFace={pickFace} highlights={highlightedFaces(state)} axis={state.orbitAxis} onBackend={setActiveBackend}
                label={w.preview} help={w.orbitHelp} words={w}/>
            {state.inspectorOpen && <aside className="appearance-inspector" aria-label={w.settings}>
                <div className="appearance-tabs" role="tablist" aria-label={w.settings} onKeyDown={navigateTabs}>
                    {inspectorTabs.map(id => <TabBtn key={id} c={c} compact active={state.tab === id} role="tab"
                        id={inspectorId + id} aria-controls={inspectorId} aria-selected={state.tab === id} tabIndex={state.tab === id ? 0 : -1}
                        onClick={() => setField('tab', id)}>{w[id]}</TabBtn>)}
                </div>
                <div className="appearance-controls" id={inspectorId} role="tabpanel" aria-labelledby={inspectorId + state.tab} key={state.tab}>
                    {state.tab === 'substrate' && <SubstrateControls {...shared} cad={state.cad} files={files} units={t.units}>
                        <BodyControls c={c} t={t} material={design.substrate?.material ?? 'BK7'} selection={state.substrateSelection}
                            exterior={state.exteriorMedium} setExterior={value => setField('exteriorMedium', value)}
                            setMaterial={value => setField('substrateSelection', value)}/>
                    </SubstrateControls>}
                    {state.tab === 'coatings' && <CoatingControls c={c} t={t} cad={settings.shape === 'cad' && state.cad ? {
                        model: state.cad, selection: state.selection, onFace: selectFace, onNormal: alignFace, pickCount: facePickCount, highlighted: state.highlightFace,
                        setHighlighted: value => setField('highlightFace', value),
                    } : null} catalog={catalog} assignments={state.assignments} assign={assign}
                        exterior={state.exteriorMedium} blackBacking={state.substrateSelection === 'black'}/>}
                    {state.tab === 'rendering' && <RenderingControls {...shared} viewport={viewport} backend={activeBackend}/>}
                    {state.tab === 'lighting' && <LightingControls {...shared} chooseSetup={chooseSetup} files={files}
                        picture={state.picture} panorama={panorama} panoramaFile={state.panorama}
                        observer={state.observer} illuminant={state.illuminant} sourceWords={t.illuminants}
                        attachedIlluminant={state.attachedIlluminant} illuminantImport={illuminantImport}
                        onObserver={value => setField('observer', value)} onIlluminant={selectIlluminant}/>}
                </div>
            </aside>}
        </div>
        <IlluminantEditor c={c} t={t} editor={illuminantImport}/>
    </section>;
}

export function CoatingAppearance({ c, t }: Props) {
    const { hasActiveDesign, design } = useDesign();
    if (!hasActiveDesign) return <div className="appearance-empty" style={paletteStyle(c)}>{t.plotEngine.noDesign}</div>;
    return <AppearanceEditor key={design.id} c={c} t={t} design={design}/>;
}
export default CoatingAppearance;
