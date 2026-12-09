import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { useAppearanceFiles } from './appearanceFiles.js';
import { SubstrateControls } from './appearanceInspector.js';
import type { GeometrySettings } from './geometry.js';
import { defaultAppearanceSettings } from './renderer.js';

const w = en.coatingAppearance;
const initial: GeometrySettings = {
    shape: 'custom', diameterMm: 50, thicknessMm: 2, frontRadiusMm: 137.93, backRadiusMm: -150,
};

function mount(shape: GeometrySettings['shape'], baseCurveD?: number) {
    const changes = vi.fn<(patch: Partial<GeometrySettings>) => void>();
    function Editor() {
        const [settings, setSettings] = useState({ ...defaultAppearanceSettings, ...initial, shape, baseCurveD });
        const files = useAppearanceFiles(() => {}, () => {});
        return <SubstrateControls c={getPalette()} w={w} units={en.units} settings={settings} cad={null} exterior="Air"
            files={files} children={null} change={patch => {
            changes(patch);
            setSettings(previous => ({ ...previous, ...patch }));
        }}/>;
    }
    return { ...render(<Editor/>), changes };
}

const face = (name: string) => within(screen.getByRole('group', { name }));
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
function selectMode(name: string, mode: string) {
    fireEvent.change(face(name).getByLabelText(w.surfaceInput), { target: { value: mode } });
}
function enter(field: HTMLElement, value: string) {
    fireEvent.change(field, { target: { value } });
    fireEvent.keyDown(field, { key: 'Enter' });
}

describe('lens surface controls', () => {
    afterEach(cleanup);

    it('switches each face independently without quantizing the stored radius', () => {
        const { changes } = mount('custom');
        selectMode(w.frontFace, 'curvature');
        expect(value(w.frontCurvature)).toBe(String(1 / initial.frontRadiusMm));
        expect(value(w.backRadius)).toBe(String(initial.backRadiusMm));
        selectMode(w.frontFace, 'radius');
        expect(value(w.frontRadius)).toBe(String(initial.frontRadiusMm));
        expect(changes).not.toHaveBeenCalled();
    });

    it('commits signed decimal curvature and preserves zero as a plane', () => {
        const { changes } = mount('custom');
        selectMode(w.rearFace, 'curvature');
        const field = screen.getByLabelText(w.backCurvature);
        enter(field, '-1,25e-2');
        expect(changes).toHaveBeenLastCalledWith({ backRadiusMm: -80 });
        enter(field, '1e-310');
        enter(field, '-');
        enter(field, '');
        expect(changes).toHaveBeenCalledTimes(1);
        expect(value(w.backCurvature)).toBe('-0.0125');
        enter(field, '-0');
        expect(changes).toHaveBeenLastCalledWith({ backRadiusMm: 0 });
        selectMode(w.rearFace, 'radius');
        expect(value(w.backRadius)).toBe('0');
    });

    it('accepts fractional lens-clock diopters without changing center thickness', () => {
        const { changes } = mount('base');
        expect(value(w.baseCurve)).toBe('6');
        enter(screen.getByLabelText(w.baseCurve), '7,375');
        expect(changes).toHaveBeenLastCalledWith({ shape: 'base', baseCurveD: 7.375 });
    });

    it.each([['b6', 6], ['b8', 8]] as const)('shows legacy %s as the single ophthalmic base curve', (shape, power) => {
        const { changes } = mount(shape, 7);
        const picker = screen.getByLabelText<HTMLSelectElement>(w.shape);
        expect(picker.value).toBe('base');
        expect([...picker.options].map(option => option.value)).toEqual(['flat', 'base', 'custom', 'asphere']);
        expect(value(w.baseCurve)).toBe(String(power));
        expect(changes).not.toHaveBeenCalled();
        enter(screen.getByLabelText(w.baseCurve), '7.125');
        expect(changes).toHaveBeenLastCalledWith({ shape: 'base', baseCurveD: 7.125 });
        fireEvent.click(screen.getByRole('button', { name: '+6 D' }));
        expect(value(w.baseCurve)).toBe('6');
        fireEvent.click(screen.getByRole('button', { name: '+8 D' }));
        expect(value(w.baseCurve)).toBe('8');
        expect(value(w.thickness)).toBe(String(initial.thicknessMm));
    });

    it('keeps the legacy power after switching to another shape and back', () => {
        mount('b8', 7);
        const picker = screen.getByLabelText(w.shape);
        fireEvent.change(picker, { target: { value: 'custom' } });
        fireEvent.change(picker, { target: { value: 'base' } });
        expect(value(w.baseCurve)).toBe('8');
    });

    it('edits asphere coefficients on their own faces in scientific notation', () => {
        const { changes } = mount('asphere');
        const front = face(w.frontFace);
        const rear = face(w.rearFace);
        enter(front.getByLabelText(w.conic), '-1');
        enter(rear.getByLabelText('A₄'), '-2.1e-6');
        enter(front.getByLabelText('A₆'), '3e-10');
        expect(changes.mock.calls).toEqual([[{ frontConic: -1 }], [{ backA4Mm3: -2.1e-6 }], [{ frontA6Mm5: 3e-10 }]]);
    });
});
