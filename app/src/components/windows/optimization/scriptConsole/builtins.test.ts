import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, expect, it } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { builtins } from './builtins.js';

const folder = fs.mkdtempSync(path.join(tmpdir(), 'tfstudio-scripts-'));
afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

const ar = builtins.find(script => script.id === 'ar_limit')!;
const examples = builtins.filter(script => script !== ar);

it('ships each example once in both languages', () => {
    const ids = new Set(builtins.map(script => script.id));
    expect(ids.size).toBe(builtins.length);
    expect(ids).toEqual(new Set(Object.keys(en.scriptConsole.library.examples)));
    for (const script of builtins) {
        expect(script.python.trim()).not.toBe('');
        expect(script.javascript.trim()).not.toBe('');
        expect(script.python).not.toContain('\r');
        expect(script.javascript).not.toContain('\r');
    }
});

function runJs(source: string, tf?: unknown) {
    const lines: string[] = [];
    const modules: Record<string, unknown> = { fs, path, os: { tmpdir: () => folder } };
    const run = new Function('tf', 'console', 'require', '"use strict";\n' + source);
    run(tf, { log: (...args: unknown[]) => lines.push(args.join(' ')) }, (name: string) => modules[name]);
    return lines;
}

// Thin Film Center, Antireflection Limit, Fig. 3, p. 5. The stars flag
// clusters outside Willey's fitted range at 400-1200 nm.
function checkReport(lines: string[]) {
    expect(lines[0]).toBe('R∞ = 0.5095%');
    expect(lines.slice(2, -2).map(row => row.trim().replace(/\s+/g, ' '))).toEqual([
        '1 691.3349 1.5286 1.1762*',
        '2 1382.6698 0.8825 0.9488',
        '3 2074.0047 0.7349 0.8367',
        '4 2765.3396 0.6706 0.7653',
        '5 3456.6744 0.6347 0.7142',
        '6 4148.0093 0.6119 0.6749',
        '7 4839.3442 0.5961 0.6435',
        '8 5530.6791 0.5845 0.6174',
        '9 6222.0140 0.5757 0.5952',
        '10 6913.3489 0.5687 0.5761*',
    ]);
    const svg = fs.readFileSync(lines.at(-1)!, 'utf8');
    const chart = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(chart.querySelectorAll('polyline')).toHaveLength(2);
    expect(chart.querySelectorAll('circle')).toHaveLength(2);
    expect(chart.querySelector('[stroke-dasharray]')).not.toBeNull();
}

it('plots the ten reference rows in JavaScript without TFStudio', () => {
    checkReport(runJs(ar.javascript));
});

it('handles a missing design in every JavaScript design example', () => {
    for (const script of examples) {
        expect(runJs(script.javascript, { design: null }), script.id).toEqual(['Open a design first.']);
    }
});

// Python is optional. Disable site packages to exercise SVG output even
// on machines with an interactive Matplotlib installation.
const python = ['python3', 'python'].find(command =>
    spawnSync(command, ['-I', '-S', '-c', 'import sys; sys.exit(sys.version_info < (3, 8))']).status === 0);
function runPython(source: string) {
    return execFileSync(python!, ['-I', '-S', '-X', 'utf8', '-'], {
        input: source, encoding: 'utf8', env: { ...process.env, TMPDIR: folder },
    }).trim().split(/\r?\n/);
}

it.skipIf(!python)('plots the ten reference rows in Python without TFStudio or Matplotlib', () => {
    checkReport(runPython(ar.python));
});

it.skipIf(!python)('handles a missing design in every Python design example', () => {
    const sources = examples.map(script => script.python);
    const lines = runPython(`from types import SimpleNamespace
for source in ${JSON.stringify(sources)}:
    exec(source, {"tf": SimpleNamespace(design=None)})`);
    expect(lines).toEqual(examples.map(() => 'Open a design first.'));
});

const material = examples.find(script => script.id === 'material_nk')!;
const thickness = examples.find(script => script.id === 'coating_thickness')!;
const thicken = examples.find(script => script.id === 'thicken_copy')!;
const sides = { front: 'front', back: 'back', both: 'total', symmetric: 'front' };
const films = ['SiO2 n = 1.4700 k = 0.01', 'MgF2 n = 1.3800 k = 0'];
const unavailable = ['Reference 550 nm', 'Physical 120.00 nm', 'Optical thickness unavailable. Check the layer materials.'];
const compared = ['Original R 0.235%', 'Copy R 0.246%'];

it('reads the design profile at 550 nm and lists only film materials, once each', () => {
    const embedded = { material: 'SiO2', n: 1.47, k: 0.01 };
    const back = { material: 'MgF2', n: 1.38, k: 0 };
    for (const [mode, side] of Object.entries(sides)) {
        const layers = side === 'total' ? [embedded, back, embedded] : [embedded];
        const design = {
            sides: mode, totalThickness: () => 120,
            indexProfile(options: unknown) {
                expect(options).toEqual({ wavelength: 550, side });
                return { layers, substrate: { material: 'BK7', n: 1.52, k: 0 } };
            },
        };
        expect(runJs(material.javascript, { design })).toEqual(side === 'total' ? films : films.slice(0, 1));
    }
});

it('reports physical thickness even when the optical thickness is missing', () => {
    const design = { reference: 550, totalThickness: () => 120, opticalThickness: () => null };
    expect(runJs(thickness.javascript, { design })).toEqual(unavailable);
});

it('scales only the copy using the default editable side of a back-only design', () => {
    const spectrum = (value: number) => () => ({ R: { mean: () => value } });
    const trial = {
        scaleThicknesses(...args: unknown[]) {
            expect(args).toEqual([1.02]);
            this.spectrum = spectrum(0.00246);
        },
        spectrum: spectrum(0.00235),
    };
    const design = { sides: 'back', copy: () => trial, spectrum: spectrum(0.00235) };
    expect(runJs(thicken.javascript, { design })).toEqual(compared);
});

it.skipIf(!python)('reads embedded films, handles missing optical thickness and scales a back-only copy in Python', () => {
    const lines = runPython(`from types import SimpleNamespace as Record
embedded = Record(material="SiO2", n=1.47, k=0.01)
back = Record(material="MgF2", n=1.38, k=0)

def profile(wavelength, side):
    assert wavelength == 550 and side == expected
    layers = [embedded, back, embedded] if side == "total" else [embedded]
    return Record(layers=layers, substrate=Record(material="BK7", n=1.52, k=0))

tf = Record(design=Record(reference=550, index_profile=profile,
                          total_thickness=lambda: 120, optical_thickness=lambda: None))
for mode, expected in ${JSON.stringify(sides)}.items():
    tf.design.sides = mode
    exec(${JSON.stringify(material.python)})
exec(${JSON.stringify(thickness.python)})

def spectrum(mean):
    return lambda start, end: Record(R=Record(mean=lambda: mean))

def scale(factor):
    assert factor == 1.02
    trial.spectrum = spectrum(0.00246)

trial = Record(scale_thicknesses=scale, spectrum=spectrum(0.00235))
tf.design = Record(sides="back", copy=lambda: trial, spectrum=spectrum(0.00235))
exec(${JSON.stringify(thicken.python)})`);
    expect(lines).toEqual([films[0], films[0], ...films, films[0], ...unavailable, ...compared]);
});
