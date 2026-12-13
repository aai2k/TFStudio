import { emptyTable } from '../../../components/windows/dataExchange/curveEditor/curveTable.js';
import { appearanceZoomLimits } from '../camera.js';
import { defaultExteriorMedium } from '../coatingSourcesFaces.js';
import { geometryIssue } from '../geometry.js';
import { illuminantFromTable } from '../illuminantImport.js';
import type { AppearanceIlluminant, StandardIlluminant } from '../illuminants.js';
import { defaultAppearanceSettings, type AppearanceSettings } from '../renderer.js';

type Input = Record<string, unknown>;
export function isRecord(value: unknown): value is Input {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const standard: StandardIlluminant[] = ['D50', 'D65', 'A', 'E', 'FL2', 'FL7', 'FL11', 'LED-B1', 'LED-B3', 'LED-B5'];
const numeric = [
    'diameterMm', 'thicknessMm', 'frontRadiusMm', 'backRadiusMm', 'baseCurveD',
    'frontConic', 'backConic', 'frontA4Mm3', 'backA4Mm3', 'frontA6Mm5', 'backA6Mm5',
    'yawDeg', 'pitchDeg', 'rollDeg', 'sampleTiltDeg', 'panX', 'panY', 'zoom',
    'lampAzimuthDeg', 'lampElevationDeg', 'lampSizeDeg', 'lampIntensity', 'exposureEv',
] as const;
const higher = ['frontHigherTerms', 'backHigherTerms'] as const;
const supported = new Set<string>([
    ...numeric, ...higher, 'width', 'height', 'quality', 'shape', 'stepPath', 'assignments', 'surround',
    'body', 'exteriorMedium', 'reflectionOnly', 'illuminant', 'observer', 'path', 'overwrite',
]);

function choice<const T extends string>(value: unknown, key: string, values: readonly T[], fallback: T): T {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !values.includes(value as T)) {
        throw new Error(`${key} must be one of ${values.join(', ')}.`);
    }
    return value as T;
}

function source(value: unknown): AppearanceIlluminant {
    if (!isRecord(value)) return choice(value, 'illuminant', standard, 'LED-B3');
    const { name = 'Custom', power } = value;
    if (typeof name !== 'string' || !name.trim() || !Array.isArray(power)
        || !power.every(row => Array.isArray(row) && row.length === 2 && row.every(Number.isFinite))) {
        throw new Error('Supply an illuminant name and power as [wavelength in nm, relative power] pairs.');
    }
    try {
        return illuminantFromTable({ ...emptyTable('weight'), source: name, rows: power });
    } catch {
        throw new Error('Use distinct positive wavelengths covering 380–780 nm, with nonnegative power and some visible light.');
    }
}

function dimension(value: unknown, key: string, fallback: number) {
    if (value === undefined) return fallback;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 16 || value > 2048) {
        throw new Error(`${key} must be an integer from 16 to 2048 pixels.`);
    }
    return value;
}

function configureNumbers(settings: AppearanceSettings, raw: Input) {
    for (const key of numeric) {
        const value = raw[key];
        if (value === undefined) continue;
        if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${key} must be a finite number.`);
        settings[key] = value;
    }
    for (const key of higher) {
        const value = raw[key];
        if (value === undefined) continue;
        if (!Array.isArray(value) || value.length > 7 || !value.every(Number.isFinite)) {
            throw new Error(`${key} must contain at most seven coefficients, A8 through A20.`);
        }
        settings[key] = value;
    }
}

function validate(settings: AppearanceSettings) {
    const { zoom, lampSizeDeg, lampIntensity, lampElevationDeg, exposureEv } = settings;
    if (zoom < appearanceZoomLimits.min || zoom > appearanceZoomLimits.max) throw new Error('zoom must be between 0.1 and 50.');
    if (lampSizeDeg <= 0 || lampSizeDeg > 179) throw new Error('lampSizeDeg must be positive and at most 179.');
    if (lampIntensity < 0 || Math.abs(lampElevationDeg) > 90) throw new Error('Invalid lamp intensity or elevation.');
    if (!Number.isFinite(2 ** exposureEv)) throw new Error('exposureEv is too large.');
    const issue = geometryIssue(settings);
    if (issue) throw new Error(`Invalid Appearance geometry (${issue}). Check the diameter, thickness and radii in mm.`);
}

function stepFile(path: unknown, shape: string) {
    if (shape === 'cad') {
        if (typeof path !== 'string' || !/\.(stp|step)$/i.test(path)) throw new Error('Supply stepPath to a .step or .stp file.');
        return path;
    }
    if (path !== undefined) throw new Error('stepPath requires shape cad.');
}

export function renderOptions(raw: Input, thicknessMm?: number) {
    for (const key of Object.keys(raw)) {
        if (!supported.has(key)) throw new Error(`Unknown Appearance option '${key}'.`);
    }
    const { reflectionOnly = false, exteriorMedium = defaultExteriorMedium } = raw;
    if (typeof exteriorMedium !== 'string' || !exteriorMedium.trim()) throw new Error('exteriorMedium must be a material ID.');
    if (typeof reflectionOnly !== 'boolean') throw new Error('reflectionOnly must be a boolean.');
    const settings: AppearanceSettings = {
        ...defaultAppearanceSettings, engine: 'cpu', reflectionOnly,
        thicknessMm: thicknessMm ?? defaultAppearanceSettings.thicknessMm,
        quality: choice(raw.quality, 'quality', ['draft', 'balanced', 'high'], 'balanced'),
        surround: choice(raw.surround, 'surround', ['softbox', 'studio', 'room', 'dark'], 'softbox'),
        shape: choice(raw.shape, 'shape', ['flat', 'b6', 'b8', 'base', 'custom', 'asphere', 'cad'],
            raw.stepPath === undefined ? 'flat' : 'cad'),
    };
    configureNumbers(settings, raw);
    validate(settings);
    return {
        settings, exteriorMedium, stepPath: stepFile(raw.stepPath, settings.shape),
        width: dimension(raw.width, 'width', 320), height: dimension(raw.height, 'height', 240),
        observer: choice(raw.observer, 'observer', ['2', '10'], '2'),
        body: choice(raw.body, 'body', ['transparent', 'black'], 'transparent'),
        illuminant: source(raw.illuminant),
    };
}
