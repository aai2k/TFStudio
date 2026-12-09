import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useDesign } from '../../state/DesignContext.js';
import { ActionButton, ChoiceGroup, ToggleButton } from '../../components/windows/analysis/chrome/controls.js';
import { ControlRow } from '../../components/windows/analysis/chrome/layout.js';
import { TabBtn } from '../../components/ui/tabBtn.js';
import { createWindowSession, useWindowSession } from '../../components/windows/windowSession.js';
import { designMaterialName } from '../../utils/materials/designMaterials.js';
import type { SavedDesign } from '../../utils/io/newDesign.js';
import type { Palette } from '../../constants/colorPalettes.js';
import type en from '../../constants/locales/en.js';
import { type CadModel } from './cad.js';
import { useCoatingSources } from './coatingSourcesHook.js';
import { prepareFaceCoatings, cadFaceOptics, type SourceLookup } from './coatingSourcesFaces.js';
import { useAppearanceOptics } from './opticsHook.js';
import { PLATE_ENGINE_MISMATCH, type AppearanceBody } from './optics.js';
import { defaultAppearanceSettings, type AppearanceScene, type AppearanceSettings } from './renderer.js';
import { useEnvironment } from './useEnvironment.js';
import { geometryIssue } from './geometry.js';
import { AppearanceViewport } from './appearanceViewport.js';
import { defaultAppearanceView } from './camera.js';
import type { OrbitAxis } from './orbit.js';
import { BodyControls, CoatingControls, LightingControls, RenderingControls, SubstrateControls, type Illuminant, type InspectorTab, type Observer } from './appearanceInspector.js';
import { useAppearanceFiles, type BackdropPicture } from './appearanceFiles.js';
import './coatingAppearance.css';

interface Session {
    settings: AppearanceSettings;
    thicknessOverride: number | null;
    body: AppearanceBody;
    materialOverride: string | null;
    observer: Observer;
    illuminant: Illuminant;
    cad: CadModel | null;
    face: string | null;
    assignments: Record<string, string>;
    picture: BackdropPicture | null;
    tab: InspectorTab;
    inspectorOpen: boolean;
    orbitAxis: OrbitAxis;
}
const appearanceSession = createWindowSession<Session>({
    settings: defaultAppearanceSettings, thicknessOverride: null, body: 'transparent', materialOverride: null, observer: '2', illuminant: 'LED-B3',
    cad: null, face: null, assignments: {}, picture: null, tab: 'substrate', inspectorOpen: true, orbitAxis: 'free',
}, { scope: 'design' });
type Props = { c: Palette; t: typeof en };

function useScene(design: SavedDesign, state: Session, settings: AppearanceSettings, getSource: SourceLookup) {
    const cad = settings.shape === 'cad' ? state.cad : null;
    const selected = useMemo(() => prepareFaceCoatings(design, getSource, state.assignments, cad),
        [design, getSource, state.assignments, cad]);
    const result = useAppearanceOptics(selected.design, state.illuminant, state.observer, selected.extras,
        { plateThicknessMm: settings.shape === 'flat' ? settings.thicknessMm : undefined, body: state.body });
    const room = useEnvironment(settings.surround, settings.quality);
    const faceOptics = useMemo(() => result.optics ? cadFaceOptics(selected, result.optics) : undefined,
        [result.optics, selected]);
    const issue = geometryIssue(settings);
    const selectedFaceId = cad && state.inspectorOpen && state.tab === 'coatings' ? state.face : null;
    const scene = useMemo<AppearanceScene | null>(() => {
        if (!result.optics || issue || selected.missing) return null;
        return { optics: result.optics, faceOptics, settings, cad, background: state.picture?.pixels, environment: room.image, selectedFaceId };
    }, [result.optics, faceOptics, issue, selected.missing, settings, cad, state.picture, room.image, selectedFaceId]);
    return { scene, issue, busy: result.busy, error: result.error, roomUnavailable: room.error && !room.image,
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
    const sample = useMemo(() => state.materialOverride ? {
        ...design, substrate: { material: state.materialOverride, thickness: settings.thicknessMm },
    } : design, [design, state.materialOverride, settings.thicknessMm]);
    return { sample, settings };
}

function sceneError(w: typeof en.coatingAppearance, view: ReturnType<typeof useScene>) {
    if (view.issue) return w[view.issue];
    if (view.missing) return w.unavailable;
    if (view.roomUnavailable) return w.environmentError;
    return view.error === PLATE_ENGINE_MISMATCH ? w.plateEngineMismatch : view.error;
}

function AppearanceEditor({ design, c, t }: Props & { design: SavedDesign }) {
    const w = t.coatingAppearance;
    const [state, setField, patch] = useWindowSession(appearanceSession, design);
    const [activeBackend, setActiveBackend] = useState<'webgl2' | 'cpu' | null>(null);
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
    const renderError = sceneError(w, view);
    const files = useAppearanceFiles(model => {
        // Face identifiers belong to one tessellation. Keep the two analytic face choices.
        patch(previous => ({ cad: model, face: model.faces[0]!.id, tab: 'coatings',
            assignments: Object.fromEntries(Object.entries(previous.assignments)
                .filter(([id]) => id === 'front' || id === 'back')),
            settings: { ...previous.settings, shape: 'cad', zoom: defaultAppearanceView.zoom, panX: 0, panY: 0 } }));
    }, picture => setField('picture', picture));
    const selectFace = (id: string) => patch({ face: id, tab: 'coatings', inspectorOpen: true });
    const assign = (id: string, coating: string) => setField('assignments', previous => ({ ...previous, [id]: coating }));
    const resetView = () => change(defaultAppearanceView);
    const shared = { c, w, settings, change };
    return <section className="coating-appearance" style={paletteStyle(c)}>
        <ControlRow c={c} trailing={<>
            <ActionButton c={c} label={w.resetView} onClick={resetView}/>
            <ToggleButton c={c} label={w.settings} active={state.inspectorOpen}
                onClick={() => setField('inspectorOpen', !state.inspectorOpen)}/>
        </>}>
            <ChoiceGroup c={c} ariaLabel={w.preview} activeId={settings.reflectionOnly ? 'reflection' : 'scene'}
                items={[{ id: 'scene', label: w.scene }, { id: 'reflection', label: w.reflectionOnly }]}
                onSelect={id => change({ reflectionOnly: id === 'reflection' })}/>
            <ChoiceGroup c={c} label={w.rotationAxis} activeId={state.orbitAxis}
                items={(['free','x','y','z'] as const).map(id => ({ id, label: id === 'free' ? w.free : id.toUpperCase() }))}
                onSelect={axis => setField('orbitAxis', axis as OrbitAxis)}/>
        </ControlRow>
        <div className="appearance-body">
            <AppearanceViewport scene={view.scene} view={settings} setView={change} onFace={selectFace} axis={state.orbitAxis} onBackend={setActiveBackend}
                label={w.preview} help={w.orbitHelp} error={!!renderError}
                message={renderError || (view.lowerResolution && w.environmentReduced) || (view.busy ? t.analysisEvaluation.computing : null)}/>
            {state.inspectorOpen && <aside className="appearance-inspector" aria-label={w.settings}>
                <div className="appearance-tabs" role="group" aria-label={w.settings}>
                    {(['substrate', 'coatings', 'lighting', 'rendering'] as const).map(id => <TabBtn key={id} c={c}
                        compact active={state.tab === id} onClick={() => setField('tab', id)}>{w[id]}</TabBtn>)}
                </div>
                <div className="appearance-controls" key={state.tab}>
                    {state.tab === 'substrate' && <SubstrateControls {...shared} cad={state.cad} files={files} units={t.units}
                        exterior={String(designMaterialName(design, design.incidentMedium || 'Air'))}>
                        <BodyControls c={c} t={t} body={state.body} setBody={value => setField('body', value)}
                            material={design.substrate?.material ?? 'BK7'} override={state.materialOverride}
                            setMaterial={value => setField('materialOverride', value)}/>
                    </SubstrateControls>}
                    {state.tab === 'coatings' && <CoatingControls c={c} t={t} cad={settings.shape === 'cad' ? state.cad : null}
                        face={state.face} onFace={selectFace} catalog={catalog} assignments={state.assignments} assign={assign}/>}
                    {state.tab === 'rendering' && <RenderingControls {...shared} active={view.scene && !renderError ? activeBackend : null}/>}
                    {state.tab === 'lighting' && <LightingControls {...shared} files={files} picture={state.picture?.name}
                        observer={state.observer} illuminant={state.illuminant} sourceWords={t.illuminants}
                        onObserver={value => setField('observer', value)} onIlluminant={value => setField('illuminant', value)}/>}
                </div>
            </aside>}
        </div>
    </section>;
}

export function CoatingAppearance({ c, t }: Props) {
    const { hasActiveDesign, design } = useDesign();
    if (!hasActiveDesign) return <div className="appearance-empty" style={paletteStyle(c)}>{t.plotEngine.noDesign}</div>;
    return <AppearanceEditor key={design.id} c={c} t={t} design={design}/>;
}
export default CoatingAppearance;
