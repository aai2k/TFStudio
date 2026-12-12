import { defaultAppearanceSettings, type AppearanceSettings } from './renderer.js';
import { defaultAppearanceView, softboxView } from './camera.js';

const { sampleTiltDeg, lampAzimuthDeg, lampElevationDeg, lampIntensity, exposureEv } = defaultAppearanceSettings;
const poses = {
    softbox: { ...softboxView, surround: 'softbox', sampleTiltDeg,
        lampAzimuthDeg, lampElevationDeg, lampIntensity, exposureEv },
    studio: { ...defaultAppearanceView, surround: 'studio', sampleTiltDeg: 18,
        lampAzimuthDeg: 16, lampElevationDeg: 29, lampIntensity: 4.2, exposureEv: 0 },
    overhead: { ...defaultAppearanceView, surround: 'room', sampleTiltDeg: 60, yawDeg: 0, pitchDeg: 40,
        lampAzimuthDeg: 0, lampElevationDeg: 80, lampIntensity: 4.2, exposureEv: 0 },
} as const;
type Preset = keyof typeof poses;
export type SceneSetup = Preset | 'custom';
type PoseKey = keyof typeof poses.studio;
export type ScenePose = Pick<AppearanceSettings, PoseKey>;
const poseKeys = Object.keys(poses.studio) as PoseKey[];

export function selectedSetup(settings: AppearanceSettings): SceneSetup {
    return (Object.keys(poses) as Preset[]).find(id => poseKeys.every(key => settings[key] === poses[id][key])) ?? 'custom';
}

export function switchSetup(id: SceneSetup, settings: AppearanceSettings, customPose: ScenePose | null) {
    if (id === 'custom') return { settings: { ...settings, ...(customPose ?? { surround: 'customRoom' as const }) }, customPose };
    const departing = selectedSetup(settings) === 'custom'
        ? Object.fromEntries(poseKeys.map(key => [key, settings[key]])) as ScenePose : customPose;
    return { settings: { ...settings, ...poses[id] }, customPose: departing };
}
