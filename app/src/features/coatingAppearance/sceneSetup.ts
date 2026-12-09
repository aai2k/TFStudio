import { defaultAppearanceSettings, type AppearanceSettings } from './renderer.js';

const studio = defaultAppearanceSettings;
const poses = {
    studio: { surround: 'studio', sampleTiltDeg: studio.sampleTiltDeg, yawDeg: studio.yawDeg, pitchDeg: studio.pitchDeg,
        rollDeg: studio.rollDeg, lampAzimuthDeg: studio.lampAzimuthDeg, lampElevationDeg: studio.lampElevationDeg },
    overhead: { surround: 'room', sampleTiltDeg: 60, yawDeg: 0, pitchDeg: 40, rollDeg: 0, lampAzimuthDeg: 0, lampElevationDeg: 80 },
} as const;
export type SceneSetup = keyof typeof poses;

export function selectedSetup(settings: AppearanceSettings) {
    return (Object.keys(poses) as SceneSetup[]).find(id => {
        const pose = poses[id];
        return (Object.keys(pose) as (keyof typeof pose)[]).every(key => settings[key] === pose[key]);
    }) ?? 'custom';
}

export function setupView(id: SceneSetup) {
    return { ...poses[id], panX: 0, panY: 0, zoom: studio.zoom };
}
