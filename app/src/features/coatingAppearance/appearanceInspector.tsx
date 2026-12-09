import { ActionButton, rowButtonStyle, SelectField } from '../../components/windows/analysis/chrome/controls.js';
import type { Palette } from '../../constants/colorPalettes.js';
import { useId, type ReactNode } from 'react';
import { NumberField } from '../../components/ui/numberField.js';
import { MaterialPicker } from '../../components/ui/MaterialPicker.js';
import type { AppearanceBody } from './optics.js';
import type en from '../../constants/locales/en.js';
import type { AppearanceSettings } from './renderer.js';
import type { CadModel } from './cad.js';
import type { useCoatingSources } from './coatingSourcesHook.js';
import type { useAppearanceFiles } from './appearanceFiles.js';
import cadNotices from './cadNotices.txt?url';

type Words = typeof en.coatingAppearance;
type Sources = ReturnType<typeof useCoatingSources>['sources'];
type Files = ReturnType<typeof useAppearanceFiles>;
export type InspectorTab = 'substrate' | 'coatings' | 'lighting' | 'rendering';
export type Illuminant = 'D65' | 'A' | 'LED-B3';
export type Observer = '2' | '10';
type Common = { c: Palette; w: Words; settings: AppearanceSettings; change: (part: Partial<AppearanceSettings>) => void };
type Option = { id: string; label: string };
type NumericKey = { [K in keyof AppearanceSettings]-?: NonNullable<AppearanceSettings[K]> extends number ? K : never }[keyof AppearanceSettings];
type Numeric = { name: NumericKey; label: string; unit?: string; min?: number; max?: number; step?: number; positive?: boolean };

function Field({ label, children }: { label: string; children: ReactNode }) {
    return <label className="appearance-field"><span>{label}</span>{children}</label>;
}
function Select({ c, label, value, options, onChange }: { c: Palette; label: string; value: string; options: Option[]; onChange: (id: string) => void }) {
    return <Field label={label}><SelectField c={c} value={value} options={options} onChange={onChange} width="100%"/></Field>;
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

export function BodyControls({ c, t, body, setBody, material, override, setMaterial }: {
    c: Palette; t: typeof en; body: AppearanceBody; setBody: (body: AppearanceBody) => void;
    material: string; override: string | null; setMaterial: (id: string | null) => void;
}) {
    const w = t.coatingAppearance;
    return <>
        <Select c={c} label={w.body} value={body} onChange={value => setBody(value as AppearanceBody)}
            options={(['transparent', 'opaque', 'black'] as const).map(id => ({ id, label: w[id] }))}/>
        {body !== 'black' && <div className="appearance-material"><span>{w.bodyMaterial}</span>
            <MaterialPicker c={c} t={t} value={override ?? material} onChange={setMaterial}/></div>}
        {override && body !== 'black' && <ActionButton c={c} label={w.useDesignMaterial} onClick={() => setMaterial(null)}/>}
        {body === 'black' && <small>{w.blackHint}</small>}
    </>;
}

export function SubstrateControls({ c, w, settings, change, cad, files, mm, children, exterior }: Common & {
    cad: CadModel | null; files: Files; mm: string; children: ReactNode; exterior: string;
}) {
    const shapeOptions = [{ id: 'flat', label: w.flat }, { id: 'b6', label: 'B6' },
        { id: 'b8', label: 'B8' }, { id: 'custom', label: w.custom }];
    if (cad) shapeOptions.push({ id: 'cad', label: cad.name });
    const dimensions: Numeric[] = [{ name: 'diameterMm', label: w.diameter, unit: mm, positive: true, step: 1 },
        { name: 'thicknessMm', label: w.thickness, unit: mm, positive: true, step: .1 }];
    if (settings.shape === 'custom') dimensions.push({ name: 'frontRadiusMm', label: w.frontRadius, unit: mm, step: 1 },
        { name: 'backRadiusMm', label: w.backRadius, unit: mm, step: 1 });
    const camera: Numeric[] = [{ name: 'sampleTiltDeg', label: w.sampleTilt, unit: '°', min: -180, max: 180, step: 1 },
        { name: 'yawDeg', label: w.viewYaw, unit: '°', min: -180, max: 180, step: 1 },
        { name: 'pitchDeg', label: w.viewPitch, unit: '°', min: -89, max: 89, step: 1 },
        { name: 'rollDeg', label: w.cameraRoll, unit: '°', min: -180, max: 180, step: 1 },
        { name: 'zoom', label: w.zoom, min: .35, max: 3, step: .1 }];
    return <>
        {children}
        {settings.shape === 'cad' && <div className="appearance-material"><span>{w.exterior}</span><strong>{exterior}</strong></div>}
        <Select c={c} label={w.shape} value={settings.shape} options={shapeOptions} onChange={shape => change({ shape: shape as AppearanceSettings['shape'] })}/>
        <FileButton c={c} label={w.importStep} accept=".step,.stp" onFile={files.loadStep}/>
        {cad && <a className="appearance-credits" href={cadNotices} target="_blank" rel="noopener noreferrer">Open CASCADE · LGPL 2.1</a>}
        {files.loadingStep && <small role="status">{w.loadingStep}</small>}
        {files.stepError && <small role="alert">{w[files.stepError]}</small>}
        {settings.shape === 'cad' && cad
            ? <div className="appearance-material"><span>{w.dimensions}</span>
                <span>{cad.bounds.max.map((v, i) => Number((v - cad.bounds.min[i]!).toPrecision(4))).join(' × ')} {mm}</span></div>
            : dimensions.map(spec => <NumericField c={c} key={spec.name} spec={spec} settings={settings} change={change}/>)}
        {settings.shape === 'custom' && <small>{w.radiusHint}</small>}
        {(settings.shape === 'b6' || settings.shape === 'b8') && <small>{w.baseCurveHint}</small>}
        <hr/>
        {camera.map(spec => <NumericField c={c} key={spec.name} spec={spec} settings={settings} change={change}/>)}
    </>;
}

type SourcesProps = { w: Words; sources: Sources; assignments: Record<string, string>; assign: (face: string, coating: string) => void };
function StackSelect({ w, sources, assignments, assign, label, face, fallback }: SourcesProps & { label: string; face: string; fallback: string }) {
    const value = assignments[face] ?? fallback;
    const kinds = { current: w.activeDesign, library: w.library, file: w.imported };
    const groups: Record<keyof typeof kinds, Option[]> = { current: [], library: [], file: [] };
    for (const source of sources) {
        const { kind, id } = source;
        if (kind === 'front' || kind === 'back' || kind === 'bare') {
            groups.current.push({ id, label: { front: w.frontStack, back: w.backStack, bare: w.bare }[kind] });
        } else if (kind === 'file') {
            groups.file.push({ id, label: source.name + ' · ' + (source.side === 'back' ? w.rearFace : w.frontFace) });
        } else {
            groups.library.push({ id, label: source.name });
        }
    }
    return <Field label={label}><select aria-label={label} value={value}
        onChange={event => assign(face, event.target.value)}>
        {!sources.some(s => s.id === value) && <option value={value} disabled>{w.unavailable}</option>}
        {Object.entries(groups).filter(([,opts]) => opts.length).map(([group, opts]) =>
            <optgroup key={group} label={kinds[group as keyof typeof kinds]}>
                {opts.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
            </optgroup>)}
    </select></Field>;
}
export function CoatingControls(props: SourcesProps & { c: Palette; cad: CadModel | null; face: string | null;
    onFace: (id: string) => void; load: () => void; error: string | null }) {
    const { c, w, cad, face, onFace, load, error } = props;
    return <>
        {cad ? <>
            <small>{w.chooseFace}</small>
            <Select c={c} label={w.cadFace} options={cad.faces.map((f, index) => ({ id: f.id,
                label: w.face + ' ' + (index + 1) + (f.partName ? ' · ' + f.partName : '') }))}
                value={face ?? ''} onChange={onFace}/>
            {face && <StackSelect {...props} label={w.coating} face={face} fallback="bare"/>}
        </> : <>
            <StackSelect {...props} label={w.frontFace} face="front" fallback="front"/>
            <StackSelect {...props} label={w.rearFace} face="back" fallback="back"/>
        </>}
        <ActionButton c={c} onClick={load} label={w.importTfs}/>
        {error && <small role="alert">{error}</small>}
    </>;
}

export function LightingControls({ c, w, settings, change, observer, illuminant, onObserver, onIlluminant, files, picture, sourceWords }: Common & {
    observer: Observer; illuminant: Illuminant; onObserver: (value: Observer) => void; onIlluminant: (value: Illuminant) => void;
    files: Files; picture?: string; sourceWords: typeof en.illuminants;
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
        <Select c={c} label={w.surround} value={settings.surround}
            options={(['room', 'studio', 'dark'] as const).map(id => ({ id, label: w[id] }))}
            onChange={surround => change({ surround: surround as AppearanceSettings['surround'] })}/>
        <ActionButton c={c} label={w.overheadLamp} title={w.overheadTip} onClick={() => change({
            sampleTiltDeg: 60, yawDeg: 0, pitchDeg: 40, rollDeg: 0, lampAzimuthDeg: 0, lampElevationDeg: 80, surround: 'room',
        })}/>
        <Select c={c} label={w.source} value={illuminant}
            options={[{ id: 'LED-B3', label: 'CIE LED-B3 (' + w.neutralLed + ')' },
                { id: 'D65', label: 'CIE D65 (' + sourceWords.d65 + ')' },
                { id: 'A', label: 'CIE A (' + sourceWords.incandescent + ')' }]}
            onChange={v => onIlluminant(v as Illuminant)}/>
        <Select c={c} label={w.observer} value={observer}
            options={[{ id: '2', label: 'CIE 1931 · 2°' }, { id: '10', label: 'CIE 1964 · 10°' }]}
            onChange={v => onObserver(v as Observer)}/>
        {fields.map(spec => <NumericField c={c} key={spec.name} spec={spec} settings={settings} change={change}/>)}
        <hr/>
        <div className="appearance-picture" role="group" aria-labelledby={localId}>
            <strong id={localId}>{w.background}</strong>
            {picture && <small>{picture}</small>}
            <FileButton c={c} label={w.chooseImage} accept="image/png,image/jpeg,image/webp,image/avif" onFile={files.loadPicture}/>
            {picture && <ActionButton c={c} onClick={files.clearPicture} label={w.clearImage}/>}
            {files.pictureError && <small role="alert">{w.imageError}</small>}
        </div>
    </>;
}

export function RenderingControls({ c, w, settings, change, active }: Common & { active: 'webgl2' | 'cpu' | null }) {
    return <>
        <Select c={c} label={w.quality} value={settings.quality}
            options={(['draft','balanced','high'] as const).map(id => ({ id, label: w[id] }))}
            onChange={quality => change({ quality: quality as AppearanceSettings['quality'] })}/>
        <Select c={c} label={w.engine} value={settings.engine}
            options={[{ id: 'auto', label: w.auto }, { id: 'cpu', label: w.cpu }]}
            onChange={engine => change({ engine: engine as AppearanceSettings['engine'] })}/>
        <div className="appearance-material"><span>{w.activeEngine}</span><strong>{active === 'webgl2' ? 'WebGL 2' : active === 'cpu' ? 'CPU' : '…'}</strong></div>
        <small>{w.rayNotice}</small>
    </>;
}
