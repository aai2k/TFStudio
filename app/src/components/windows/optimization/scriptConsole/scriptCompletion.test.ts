import { describe, expect, it } from 'vitest';
import { CompletionContext, type CompletionSource } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { showTooltip } from '@codemirror/view';
import { javascript, python } from 'virtual:script-api';
import { completionPlacement } from './codeEditor.js';
import { scriptMode } from './scriptCompletion.js';
import type { ScriptLanguage } from '../../../../backend/scriptConsole.js';

function editor(language: ScriptLanguage, source: string) {
    const pos = source.includes('|') ? source.indexOf('|') : source.length;
    const start = EditorState.create({ doc: source.replace('|', ''), extensions: scriptMode(language) });
    return start.update({ selection: { anchor: pos } }).state;
}

async function completions(language: ScriptLanguage, source: string) {
    const state = editor(language, source);
    const pos = state.selection.main.head;
    const sources = state.languageDataAt<CompletionSource>('autocomplete', pos);
    const answers = await Promise.all(sources.map(complete => complete(new CompletionContext(state, pos, true))));
    return answers.flatMap(answer => answer?.options ?? []);
}

function tip(language: ScriptLanguage, source: string) {
    const state = editor(language, source);
    const tooltip = state.facet(showTooltip).find(Boolean);
    return tooltip?.create(null!).dom.textContent;
}

describe('bundled console clients', () => {
    it('uses the public API including console additions and excludes live-only operations', () => {
        expect(Object.keys(python.TFStudio!)).toContain('tilted_admittances');
        expect(python.Design!.render_appearance?.args).toBeDefined();
        expect(javascript.Design!.renderAppearance?.args).toBeDefined();
        expect(javascript.TFStudio!.tiltedAdmittances?.args).toBeDefined();
        expect(python.TFStudio!.app).toBeUndefined();
        expect(python.Design!.push).toBeUndefined();
        expect(javascript.Design!.synthesize).toMatchObject({ async: true, result: 'RunResult' });
        for (const name of ['characterizeFilm', 'fitBatchMeasurements']) {
            expect(javascript.Design![name]?.args?.map(arg => arg.name)).toEqual(['options', 'hooks']);
        }
        for (const api of [javascript, python]) {
            for (const members of Object.values(api)) {
                expect(Object.keys(members).some(key => key.startsWith('_'))).toBe(false);
                for (const { result } of Object.values(members)) if (result) expect(api[result]).toBeDefined();
            }
        }
    });
});

it('keeps method help outside the whole list even when the editor is narrow', () => {
    const list = { left: 140, top: 90, right: 500, bottom: 210 };
    const info = { left: 0, top: 0, right: 400, bottom: 110 };
    const space = { left: 0, top: 0, right: 840, bottom: 500 };
    const place = (bounds: typeof space) => {
        const pane = document.createElement('div');
        pane.style.cssText = completionPlacement(list, info, bounds, 1).style;
        return pane.style;
    };
    expect(place(space).top).toBe('100%');
    expect(place({ ...space, bottom: 250 }).bottom).toBe('100%');
    expect(place({ ...space, right: 920 }).left).toBe('100%');
    expect(place({ ...space, left: -300 }).right).toBe('100%');
});

for (const language of ['python', 'javascript'] as const) {
    const py = language === 'python';
    const declaration = py ? 'd = tf.design' : 'let d = tf.design;';
    const names = async (code: string) => (await completions(language, code)).map(c => c.label);

    describe(language + ' script suggestions', () => {
        it('offers language names, local variables and tf', async () => {
            expect(await names(declaration + '\n')).toEqual(expect.arrayContaining(
                ['d', 'tf', 'return', py ? 'print' : 'Math']));
            if (!py) {
                expect(await names('console.')).toContain('log');
                expect(await names('Math.')).toContain('max');
            }
        });

        it('follows simple assignments, calls and indexed layers', async () => {
            const factory = py ? 'tf.new_design()' : 'tf.newDesign()';
            expect(await names(factory + '.')).toContain('stack');
            expect(await names(declaration + '\nd.')).toContain(py ? 'back_layers' : 'backLayers');
            expect(await names(declaration + '\nd.layers[1].')).toContain('thickness');
            expect(await names(declaration + '\nd.copy().spectrum(400, 700).')).toContain('R');
            expect(await names(declaration + '\nd.spectrum(400, 700).R.')).toContain('mean');
            const result = await completions(language, 'tf.design.spe');
            expect(result.find(c => c.label === 'spectrum')?.detail).toContain(py ? 'angles=[0]' : 'angles: [0]');
        });

        it('ignores comments, strings, unrelated objects and overridden aliases', async () => {
            expect(await names((py ? '# ' : '// ') + 'tf.design.')).toEqual([]);
            expect(await names('"tf.design.|"')).toEqual([]);
            expect(await names('other.tf.design.')).toEqual([]);
            expect(await names(declaration + '\nd = 1\nd.')).toEqual([]);
            expect(await names(declaration + '\nd.|\nd = 1')).toContain('spectrum');
            const shadow = py ? 'def f(d):\n    d.' : 'function f(d) { d.| }';
            expect(await names(declaration + '\n' + shadow)).toEqual([]);
        });

        it('shows defaults and the current argument across lines and nested calls', () => {
            const start = declaration + '\nd.spectrum(';
            expect(tip(language, start)).toContain('The first wavelength, nm.');
            expect(tip(language, start)).toContain(py ? 'step=1' : 'step: 1');
            expect(tip(language, start + 'max(400, 450),\n  |)')).toContain('The last wavelength');
            expect(tip(language, start + '400, 700)')).toBeUndefined();
            expect(tip(language, start + (py ? '400, 700, step=' : '400, 700, {step: '))).toContain('The wavelength step');
        });

        it('completes option names and skips options already given', async () => {
            const prefix = 'tf.design.spectrum(400, 700, ';
            const choices = await completions(language, prefix + (py ? 'angles=[0], st|)' : '{angles: [0], st|})'));
            expect(choices.find(item => item.label === 'step')?.apply).toBe(py ? 'step=' : 'step: ');
            expect(choices.find(item => item.label === 'angles')).toBeUndefined();
        });
    });
}
