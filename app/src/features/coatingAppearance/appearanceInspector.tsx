import { ActionButton, CheckField, rowButtonStyle, SelectField } from '../../components/windows/analysis/chrome/controls.js';
import type { Palette } from '../../constants/colorPalettes.js';
import { useId, useMemo, type ReactNode } from 'react';
import { NumberField } from '../../components/ui/numberField.js';
import { PickerDropdown } from '../../components/ui/PickerDropdown.js';
import { useMaterialPickerOptions } from '../../components/ui/MaterialPicker.js';
import { SubstrateMaterialPicker, type SubstrateSelection } from './substrateMaterialPicker.js';
import type en from '../../constants/locales/en.js';
import type { AppearanceBackend, AppearanceScene, AppearanceSettings } from './renderer.js';
import type { CadModel } from './cad.js';
import type { useCoatingSources } from '../coatingChooser/coatingSourcesHook.js';
import { CoatingPicker } from './coatingPicker.js';
import { CadFaceList } from './cadFaceList.js';
import type { FaceTarget } from './cadFaceView.js';
import type { FaceSelection, SelectFace } from './cadFaceSelection.js';
import { selectedSetup, type SceneSetup } from './sceneSetup.js';
import type { BackdropPicture, useAppearanceFiles } from './appearanceFiles.js';
import type { PanoramaFile, usePanoramaFile } from './usePanoramaFile.js';
import { panoramaFileTypes } from './panoramaImport.js';
import { appearanceZoomLimits } from './camera.js';
import { baseCurvePower } from './geometry.js';
import { SurfaceControls } from './surfaceControls.js';
import { IlluminantControl, type useIlluminantImport } from './illuminantControl.js';
import type { AppearanceIlluminant } from './illuminants.js';
import type { LampAttachment } from './illuminantImport.js';
import cadNotices from './cadNotices.txt?url';

type Words = typeof en.coatingAppearance;
type Files = ReturnType<typeof useAppearanceFiles>;
export type InspectorTab = 'substrate' | 'coatings' | 'lighting' | 'rendering';
export type Observer = '2' | '10';
type Common = { c: Palette; w: Words; settings: AppearanceSettings; change: (part: Partial<AppearanceSettings>) => void };
type Option = { id: string; label: string };
type NumericKey = { [K in keyof AppearanceSettings]-?: NonNullable<AppearanceSettings[K]> extends number ? K : never }[keyof AppearanceSettings];
type Numeric = { name: NumericKey; label: string; unit?: string; min?: number; max?: number; step?: number; positive?: boolean };

function Field({ label, children }: { label: string; children: ReactNode }) {
    return <label className="appearance-field"><span>{label}</span>{children}</label>;
}
function Select({ c, label, value, options, onChange }: { c: Palette; label: string; value: string; options: Option[]; onChange: (id: string) => void }) {
    return <Field label={label}><SelectField c={c} ariaLabel={label} value={value} options={options} onChange={onChange} width="100%"/></Field>;
}
function NumericField({ c, spec, settings, change }: Pick<Common, 'c'|'settings'|'change'> & { spec: Numeric }) {
    const { name, label, unit, ...bounds } = spec;
    return <Field label={unit ? label + ' (' + unit + ')' : label}>
        <NumberField aria-label={label} value={settings[name] ?? 0} c={c} spin {...bounds} style={{ width: '100%' }}
            onChange={value => { if (value !== null) change({ [name]: value }); }}/>
    </Field>;
}
function FileButton({ c, label, accept, onFile }: { c: Palette; label: string; accept: string; onFile: (file: File) => void }) {
    return <label className="appearance-file" style={rowButtonStyle(c, {})}>
        {label}<input type="file" aria-label={label} accept={accept} onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onFile(file);
        }}/>
    </label>;
}

export function BodyControls({ c, t, material, selection, setMaterial, exterior, setExterior }: {
    c: Palette; t: typeof en; material: string; selection: SubstrateSelection; setMaterial: (value: SubstrateSelection) => void;
    exterior: string; setExterior: (id: string) => void;
}) {
    const w = t.coatingAppearance;
    const options = useMaterialPickerOptions(exterior, t);
    return <>
        <div className="appearance-material"><span>{w.bodyMaterial}</span>
            <SubstrateMaterialPicker c={c} t={t} substrate={material} selection={selection} onChange={setMaterial}/></div>
        {selection && <ActionButton c={c} label={w.useDesignMaterial} onClick={() => setMaterial(null)}/>}
        {selection === 'black' && <small>{w.blackHint}</small>}
        <div className="appearance-material"><span>{w.exterior}</span>
            <PickerDropdown {...options} c={c} buttonLabel={w.exterior} onChange={setExterior}/></div>
        <small>{w.exteriorHint}</small>
    </>;
}

export function SubstrateControls({ c, w, settings, change, cad, files, units, children }: Common & {
    cad: CadModel | null; files: Files; units: typeof en.units; children: ReactNode;
}) {
    const { mm } = units;
    const power = baseCurvePower(settings);
    const selectedShape = power === undefined ? settings.shape : 'base';
    const shapeOptions = [{ id: 'flat', label: w.flat }, { id: 'base', label: w.ophthalmicBase },
        { id: 'custom', label: w.custom }, { id: 'asphere', label: w.asphere }];
    if (cad) shapeOptions.push({ id: 'cad', label: cad.name });
    const dimensions: Numeric[] = [{ name: 'diameterMm', label: w.diameter, unit: mm, positive: true, step: 1 },
        { name: 'thicknessMm', label: w.thickness, unit: mm, positive: true, step: .1 }];
    return <>
        {children}
        <Select c={c} label={w.shape} value={selectedShape} options={shapeOptions} onChange={value => {
            const shape = value as AppearanceSettings['shape'];
            change(selectedShape === settings.shape ? { shape } : { shape, baseCurveD: power });
        }}/>
        <FileButton c={c} label={w.importStep} accept=".step,.stp" onFile={files.loadStep}/>
        {cad && <a className="appearance-credits" href={cadNotices} target="_blank" rel="noopener noreferrer">Open CASCADE · LGPL 2.1</a>}
        {files.loadingStep && <small role="status">{w.loadingStep}</small>}
        {files.stepError && <small role="alert">{w[files.stepError]}</small>}
        {settings.shape === 'cad' && cad
            ? <div className="appearance-material"><span>{w.dimensions}</span>
                <span>{cad.bounds.max.map((v, i) => Number((v - cad.bounds.min[i]!).toPrecision(4))).join(' × ')} {mm}</span></div>
            : dimensions.map(spec => <NumericField c={c} key={spec.name} spec={spec} settings={settings} change={change}/>)}
        <SurfaceControls c={c} w={w} units={units} settings={settings} change={change}/>
        <hr/>
        <NumericField c={c} spec={{ name: 'sampleTiltDeg', label: w.sampleTilt, unit: '°', min: -180, max: 180, step: 1 }} settings={settings} change={change}/>
    </>;
}

type CadCoatings = { model: CadModel; selection: FaceSelection; onFace: SelectFace; onNormal: (target: FaceTarget) => void; pickCount: number;
    highlighted: boolean; setHighlighted: (value: boolean) => void };

function cadCoatingTarget(model: CadModel | undefined, ids: FaceSelection['ids'] | undefined, assignments: Record<string, string>, w: typeof en.coatingAppearance) {
    if (!ids?.size || !model) return null;
    const first = ids.values().next().value!;
    const value = assignments[first] ?? 'bare';
    const label = ids.size === 1 ? w.faceCoating(model.faces.findIndex(f => f.id === first) + 1) : w.facesCoating(ids.size);
    for (const id of ids) if ((assignments[id] ?? 'bare') !== value) return { label, value: null };
    return { label, value };
}

export function CoatingControls({ c, t, catalog, cad, assignments, assign, exterior, blackBacking }: {
    c: Palette; t: typeof en; catalog: ReturnType<typeof useCoatingSources>; cad: CadCoatings | null;
    assignments: Record<string, string>; assign: (faces: Iterable<string>, id: string) => void;
    exterior: string; blackBacking: boolean;
}) {
    const w = t.coatingAppearance;
    const model = cad?.model, ids = cad?.selection.ids;
    const target = useMemo(() => cadCoatingTarget(model, ids, assignments, w), [ids, model, assignments, w]);
    if (!cad) {
        const faces = [
            { id: 'front', label: w.frontFace },
            { id: 'back', label: w.rearFace },
            { id: 'rim', label: w.rim },
        ];
        return <>{faces.map(({ id, label }) => <CoatingPicker key={id} c={c} t={t} catalog={catalog}
            label={label} value={assignments[id] ?? (id === 'rim' ? 'bare' : id)} assign={source => assign([id], source)}
            destination={{ exterior, blackBacking }}/>)}</>;
    }
    return <>
        <CadFaceList c={c} w={w} model={cad.model} selection={cad.selection} onSelect={cad.onFace} onNormal={cad.onNormal} pickCount={cad.pickCount}
            assignments={assignments} getSource={catalog.getSource}/>
        <CheckField c={c} label={w.highlightFace} checked={cad.highlighted} onChange={event => cad.setHighlighted(event.target.checked)}/>
        {target && <div className="appearance-face-assignment"><CoatingPicker c={c} t={t} catalog={catalog} {...target}
            assign={source => assign(cad.selection.ids, source)} destination={{ exterior, blackBacking }}/></div>}
    </>;
}

export function LightingControls({ c, w, settings, change, chooseSetup, observer, illuminant, onObserver, onIlluminant, files, picture, sourceWords,
    attachedIlluminant, illuminantImport, panorama, panoramaFile }: Common & {
    observer: Observer; illuminant: AppearanceIlluminant; onObserver: (value: Observer) => void;
    onIlluminant: (value: AppearanceIlluminant) => void; attachedIlluminant: LampAttachment | null;
    illuminantImport: ReturnType<typeof useIlluminantImport>;
    files: Files; picture: BackdropPicture | null; sourceWords: typeof en.illuminants;
    panorama: ReturnType<typeof usePanoramaFile>; panoramaFile: PanoramaFile | null;
    chooseSetup: (id: SceneSetup) => void;
}) {
    const fields: Numeric[] = [
        { name: 'lampAzimuthDeg', label: w.lampAzimuth, unit: '°', min: -180, max: 180, step: 1 },
        { name: 'lampElevationDeg', label: w.lampElevation, unit: '°', min: -90, max: 90, step: 1 },
        { name: 'lampSizeDeg', label: w.lampSize, unit: '°', positive: true, max: 179, step: 1 },
        { name: 'lampIntensity', label: w.lampIntensity, min: 0, step: .25 },
        { name: 'exposureEv', label: w.exposure, unit: 'EV', step: .25 },
    ];
    const localId = useId();
    return <>
        <Field label={w.sceneSetup}><select aria-label={w.sceneSetup} value={selectedSetup(settings)} onChange={event => chooseSetup(event.target.value as SceneSetup)}>
            <option value="softbox">{w.softbox}</option><option value="studio">{w.studio}</option>
            <option value="overhead" title={w.overheadTip}>{w.overheadLamp}</option>
            <option value="custom">{w.customSetup}</option>
        </select></Field>
        <Select c={c} label={w.surround} value={settings.surround}
            options={(['softbox', 'studio', 'room', 'dark', 'customRoom', 'panorama'] as const).map(id => ({ id, label: w[id] }))}
            onChange={surround => change({ surround: surround as AppearanceSettings['surround'] })}/>
        {settings.surround === 'customRoom' && (['walls', 'floor', 'ceiling'] as const).map(surface =>
            <Field key={surface} label={w[surface]}><input type="color" value={settings.roomColors[surface]}
                onChange={event => change({ roomColors: { ...settings.roomColors, [surface]: event.target.value } })}/></Field>)}
        {settings.surround === 'panorama' && <>
            <FileButton c={c} label={w.choosePanorama} accept={panoramaFileTypes} onFile={panorama.load}/>
            {panoramaFile && <small>{panoramaFile.name}</small>}
            {(panoramaFile || panorama.loading) && <ActionButton c={c} label={w.clearPanorama} onClick={panorama.clear}/>}
            {panorama.loading && <small role="status">{w.loadingPanorama}</small>}
            {panorama.error && <small role="alert">{w[panorama.error]}</small>}
            <small>{w.panoramaHint}</small>
        </>}
        <small>{w.surroundLightHint}</small>
        <hr/>
        <section className="appearance-group" aria-label={w.lampAndObserver}>
            <h3>{w.lampAndObserver}</h3>
            <IlluminantControl c={c} w={w} sourceWords={sourceWords} selected={illuminant} attached={attachedIlluminant}
                onSelect={onIlluminant} editor={illuminantImport}/>
            <Select c={c} label={w.observer} value={observer}
                options={[{ id: '2', label: 'CIE 1931 · 2°' }, { id: '10', label: 'CIE 1964 · 10°' }]}
                onChange={v => onObserver(v as Observer)}/>
            {fields.map(spec => <NumericField c={c} key={spec.name} spec={spec} settings={settings} change={change}/>)}
        </section>
        <hr/>
        <div className="appearance-picture" role="group" aria-labelledby={localId}>
            <strong id={localId}>{w.background}</strong>
            {picture && <small>{picture.name}</small>}
            <FileButton c={c} label={w.chooseImage} accept="image/png,image/jpeg,image/webp,image/avif" onFile={files.loadPicture}/>
            {picture && <ActionButton c={c} onClick={files.clearPicture} label={w.clearImage}/>}
            {files.pictureError && <small role="alert">{w.imageError}</small>}
        </div>
    </>;
}

export function RenderingControls({ c, w, settings, change, viewport, backend }: Common & {
    viewport: { scene: AppearanceScene | null; error: boolean }; backend: AppearanceBackend | null;
}) {
    const active = viewport.scene && !viewport.error ? backend : null;
    const camera: Numeric[] = [
        { name: 'yawDeg', label: w.viewYaw, unit: '°', min: -180, max: 180, step: 1 },
        { name: 'pitchDeg', label: w.viewPitch, unit: '°', min: -90, max: 90, step: 1 },
        { name: 'rollDeg', label: w.cameraRoll, unit: '°', min: -180, max: 180, step: 1 },
        { name: 'zoom', label: w.zoom, ...appearanceZoomLimits, step: .1 }];
    return <>
        <Select c={c} label={w.quality} value={settings.quality}
            options={(['draft','balanced','high'] as const).map(id => ({ id, label: w[id] }))}
            onChange={quality => change({ quality: quality as AppearanceSettings['quality'] })}/>
        <Select c={c} label={w.engine} value={settings.engine}
            options={[{ id: 'auto', label: w.auto }, { id: 'cpu', label: w.cpu }]}
            onChange={engine => change({ engine: engine as AppearanceSettings['engine'] })}/>
        <div className="appearance-material"><span>{w.activeEngine}</span><strong>{active === 'webgl2' ? 'WebGL 2' : active === 'cpu' ? 'CPU' : '…'}</strong></div>
        <small>{w.rayNotice}</small>
        <hr/>
        <section className="appearance-group" aria-label={w.camera}>
            <h3>{w.camera}</h3>
            {camera.map(spec => <NumericField c={c} key={spec.name} spec={spec} settings={settings} change={change}/>)}
        </section>
    </>;
}
