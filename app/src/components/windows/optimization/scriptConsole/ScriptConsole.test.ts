import { createElement as h, useEffect } from 'react';
import { EditorView } from '@codemirror/view';
import { redoDepth, undo, undoDepth } from '@codemirror/commands';
import { acceptCompletion, currentCompletions } from '@codemirror/autocomplete';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import en from '../../../../constants/locales/en.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import { useDesignStore } from '../../../../hooks/useDesignStore.js';
import { DesignProvider, useDesign } from '../../../../state/DesignContext.js';
import { DATA_FOLDER_CHANGED } from '../../../../state/dataFolder.js';
import { answerLiveRequest, type Desktop } from '../../../live/liveAnswers.js';
import * as resize from '../../../ui/observeResize.js';
import { WindowCopyProvider } from '../../windowSession.js';
import { ScriptConsole } from './ScriptConsole.js';
import { builtins } from './builtins.js';
import { loadLastScript } from './sessionState.js';
import type { LibraryScript, ScriptAnswer, ScriptOutput } from '../../../../backend/scriptConsole.js';
import type { LiveAnswer } from '../../../../backend/liveLink.js';

const z = en.scriptConsole;
const original = { id: 'coating', name: 'AR', frontLayers: [{ id: 'first', thickness: 100 }], backLayers: [] };
const returned = { ...original, id: 'new', name: 'Replaced', frontLayers: [{ id: 'first', thickness: 120 }] };
const draftKey = 'tfstudio-script-console-v1';
const folder = 'C:/Documents/TFStudio/Scripts';
const libraryFile = (fileName: string, text: string) => ({ fileName, filePath: folder + '/' + fileName, text });

function deferredFile() {
    let resolve!: (file: LibraryScript) => void;
    let reject!: (reason: string) => void;
    const promise = new Promise<LibraryScript>((ok, fail) => { resolve = ok; reject = fail; });
    return { promise, resolve, reject };
}

function mockHost() {
    let sendOutput!: (output: ScriptOutput) => void;
    let answer!: (answer: ScriptAnswer) => void;
    const unsubscribe = vi.fn();
    const bridge = {
        onScriptOutput: vi.fn(async (callback: typeof sendOutput) => {
            sendOutput = callback;
            return unsubscribe;
        }),
        runScript: vi.fn<typeof import('../../../../backend/scriptConsole.js').scriptConsoleApi.runScript>(
            () => new Promise<ScriptAnswer>(resolve => { answer = resolve; }),
        ),
        stopScript: vi.fn(async () => answer({ state: 'stopped' })),
        openScriptFile: vi.fn(async () => ({ success: true, text: 'print(1)', fileName: 'example.py', filePath: 'C:/work/example.py' })),
        saveScriptFile: vi.fn(async () => ({ success: true, filePath: 'C:/work/example.py' })),
        updateScriptFile: vi.fn<typeof import('../../../../backend/scriptConsole.js').scriptConsoleApi.updateScriptFile>(
            async () => ({ success: true, filePath: 'C:/work/example.py' })),
        listScripts: vi.fn(async () => ({ folder, files: ['check.py', 'angles.js'] })),
        readScript: vi.fn(async (name: string) => libraryFile(name, 'print(1)')),
        writeScript: vi.fn(async (name: string, text: string, _expected?: string) => libraryFile(name, text)),
        renameScript: vi.fn(async (_name: string, to: string, text: string) => libraryFile(to, text)),
        deleteScript: vi.fn(async (_name: string, _expected: string) => {}),
        revealScriptsFolder: vi.fn(async () => {}),
        revealScript: vi.fn(async (_name: string) => {}),
    };
    Object.assign(window, { electronAPI: bridge });
    return { ...bridge, unsubscribe, send: (output: ScriptOutput) => sendOutput(output), finish: (result: ScriptAnswer) => answer(result) };
}

function mount(copyId: string, setInputDialog = vi.fn()) {
    let store!: ReturnType<typeof useDesignStore>;
    let design!: ReturnType<typeof useDesign>;
    function Console() {
        design = useDesign();
        return h(ScriptConsole, { c: getPalette(), t: en, setInputDialog });
    }
    function Harness() {
        store = useDesignStore();
        const { setDesigns, setActiveDesignId } = store;
        useEffect(() => {
            setDesigns({ [original.id]: original });
            setActiveDesignId(original.id);
        }, [setDesigns, setActiveDesignId]);
        return h(DesignProvider, {
            designs: store.designs, activeDesignId: store.activeDesignId, onDesignChange: store.handleDesignChange,
            getDesignState: store.getDesignState, onCheckpoint: store.pushCheckpoint,
        }, h(WindowCopyProvider, { copyId }, h(Console)));
    }
    const view = render(h(Harness));
    return { ...view, store: () => store, design: () => design, setInputDialog };
}

// jsdom resolves explicit CSS widths but has no layout engine for the dock.
const dockStyle = document.createElement('style');
function dockWidth(width: number) {
    dockStyle.textContent = `.script-console-body { width: ${width}px; }`;
}

function deferDockResize() {
    const observe = resize.observeResize;
    let report!: (width: number) => void;
    vi.spyOn(resize, 'observeResize').mockImplementation((element, callback) => {
        if (!element?.classList.contains('script-console-body')) return observe(element, callback);
        const observer = { observe() {}, disconnect() {}, unobserve() {} };
        report = width => callback([{ contentRect: { width } } as ResizeObserverEntry], observer);
        return observer;
    });
    return (width: number) => act(() => report(width));
}

beforeEach(() => {
    dockWidth(900);
    document.head.append(dockStyle);
    // jsdom has no text layout for CodeMirror to measure.
    vi.stubGlobal('Range', window.Range);
    Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
});

afterEach(() => {
    cleanup();
    dockStyle.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
    Reflect.deleteProperty(Range.prototype, 'getClientRects');
    vi.unstubAllGlobals();
    delete (window as Window & { electronAPI?: unknown }).electronAPI;
    localStorage.clear();
});

describe('Script library', () => {
    const words = z.library;
    const editor = () => EditorView.findFromDOM(screen.getByLabelText(z.editorLabel))!;
    const button = (name: string) => screen.getByRole('button', { name });
    const click = (name: string) => fireEvent.click(button(name));
    const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });
    const enterName = (input: HTMLElement, value: string) => act(async () => {
        fireEvent.change(input, { target: { value } });
        fireEvent.keyDown(input, { key: 'Enter' });
    });
    const shortcut = (key: string, shiftKey = false) => fireEvent.keyDown(screen.getByLabelText(z.editorLabel), { key, ctrlKey: true, shiftKey });
    const dots = () => screen.queryAllByRole('img', { name: en.explorer.unsavedChanges });
    const type = (text: string) => act(() => {
        const view = editor();
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    });

    it('zooms only the editor, keeps zoom across scripts and resets it with Ctrl+0', async () => {
        mockHost();
        mount('library-zoom');
        const view = editor();
        type('print(1)');
        const wheel = (deltaY: number, keys: Partial<WheelEvent> = { ctrlKey: true }) =>
            fireEvent.wheel(view.contentDOM, { deltaY, ...keys });
        expect(wheel(-100, {})).toBe(true);
        expect(wheel(-100, { altKey: true })).toBe(true);
        const fontSize = () => getComputedStyle(view.dom).fontSize;
        const theme = view.themeClasses;
        expect(fontSize()).toBe('12px');
        expect(wheel(-100)).toBe(false);
        // A theme update invalidates CodeMirror's line and gutter height cache.
        const zoomed = view.themeClasses;
        expect(zoomed).not.toBe(theme);
        expect(fontSize()).toBe('13px');
        expect(undoDepth(view.state)).toBe(1);
        expect(view.state.doc.toString()).toBe('print(1)');
        click(words.examples.rt_550);
        expect(view.state.readOnly).toBe(true);
        expect(view.themeClasses).toBe(zoomed);
        expect(fontSize()).toBe('13px');
        expect(wheel(3, { metaKey: true, deltaMode: 1 })).toBe(false);
        expect(view.themeClasses).toBe(theme);
        expect(fontSize()).toBe('12px');
        wheel(5000);
        expect(fontSize()).toBe('8px');
        wheel(-5000);
        expect(fontSize()).toBe('32px');
        expect(shortcut('0')).toBe(false);
        expect(fontSize()).toBe('12px');
    });

    it('runs the displayed source on request and clears old output when switching versions', async () => {
        const host = mockHost();
        mount('library-run');
        const example = builtins.find(item => item.id === 'rt_550')!;
        expect(screen.queryByRole('button', { name: 'Python', pressed: true })).toBeNull();
        expect(button('Python')).toHaveAttribute('aria-expanded', 'true');
        expect(button('JavaScript')).toHaveAttribute('aria-expanded', 'false');
        fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'R/T' } });
        expect(screen.queryByText(words.examples.front_layers)).toBeNull();
        const row = (language: string) => within(screen.getByRole('region', { name: language }))
            .getByRole('button', { name: words.examples.rt_550 });
        fireEvent.click(row('Python'));
        expect(editor().state.doc.toString()).toBe(example.python);
        expect(editor().state.readOnly).toBe(true);
        expect(host.runScript).not.toHaveBeenCalled();
        fireEvent.keyDown(screen.getByLabelText(z.editorLabel), { key: 'Enter', ctrlKey: true });
        await waitFor(() => expect(host.runScript).toHaveBeenCalledOnce());
        const [runId, request] = host.runScript.mock.calls[0]!;
        expect(request).toMatchObject({ text: example.python, fileName: 'rt_550.py', language: 'python', design: original });
        expect(row('JavaScript')).toBeDisabled();
        act(() => host.send({ runId, lines: ['R = 4%'], dropped: 0 }));
        await act(async () => host.finish({ state: 'done' }));
        expect(screen.getByLabelText(z.outputLabel)).toHaveValue('R = 4%');
        fireEvent.click(row('JavaScript'));
        expect(screen.getByLabelText(z.outputLabel)).toHaveValue('');
        expect(editor().state.doc.toString()).toBe(example.javascript);
        expect(host.runScript).toHaveBeenCalledOnce();
        expect(JSON.parse(localStorage.getItem(draftKey)!)).toEqual({ origin: 'rt_550', language: 'javascript' });
        expect(loadLastScript()?.text).toBe(example.javascript);
    });

    it('copies a built-in, preserves edits across rename and saves with the previous disk text', async () => {
        const host = mockHost();
        const { setInputDialog } = mount('library-copy');
        host.listScripts.mockResolvedValueOnce({ folder, files: [] });
        click(words.examples.transmission_400_800);
        const source = editor().state.doc.toString();
        click(words.copy);
        const name = field(words.saveAs);
        expect(name).toHaveFocus();
        expect(name).toHaveValue('transmission_400_800.py');
        expect(setInputDialog).not.toHaveBeenCalled();
        await enterName(name, '../other.py');
        expect(screen.getByRole('alert')).toHaveTextContent(words.invalidName);
        await enterName(name, 'other.js');
        expect(screen.getByRole('alert')).toHaveTextContent(words.invalidName);
        expect(host.writeScript).not.toHaveBeenCalled();
        await enterName(name, 'check');
        expect(host.writeScript).toHaveBeenCalledWith('check.py', source);
        expect(button(words.mine)).toHaveAttribute('aria-pressed', 'true');
        expect(editor().state.readOnly).toBe(false);
        type('print(2)');
        fireEvent.keyDown(button('check.py'), { key: 'F2' });
        await enterName(screen.getByDisplayValue('check.py'), 'new.py');
        expect(host.renameScript).toHaveBeenCalledWith('check.py', 'new.py', source);
        expect(editor().state.doc.toString()).toBe('print(2)');
        expect(editor().contentDOM).toHaveFocus();
        await act(async () => { fireEvent.keyDown(document.activeElement!, { key: 's', ctrlKey: true }); });
        expect(host.writeScript).toHaveBeenLastCalledWith('new.py', 'print(2)', source);
        expect(button(words.save)).toBeDisabled();
        expect(loadLastScript()).toMatchObject({ origin: 'mine', fileName: 'new.py', fileText: 'print(2)' });
        act(() => { undo(editor()); });
        expect(editor().state.doc.toString()).toBe(source);
    });

    async function saveDuringRename(copyId: string) {
        const host = mockHost();
        const rename = deferredFile();
        host.renameScript.mockReturnValueOnce(rename.promise);
        mount(copyId);
        await act(async () => { click(words.mine); });
        await act(async () => { click('check.py'); });
        type('print(2)');
        fireEvent.keyDown(button('check.py'), { key: 'F2' });
        await enterName(screen.getByDisplayValue('check.py'), 'new.py');
        expect(host.renameScript).toHaveBeenCalledWith('check.py', 'new.py', 'print(1)');
        fireEvent.keyDown(document.activeElement!, { key: 's', ctrlKey: true });
        expect(host.writeScript).not.toHaveBeenCalled();
        return { host, rename };
    }

    it('saves once under the new name when Ctrl+S arrives before rename finishes', async () => {
        const { host, rename } = await saveDuringRename('library-rename-save');
        await act(async () => rename.resolve(libraryFile('new.py', 'print(1)')));
        expect(host.writeScript).toHaveBeenCalledExactlyOnceWith('new.py', 'print(2)', 'print(1)');
        expect(dots()).toHaveLength(0);
    });

    it('keeps edits under the old name without writing when rename fails after Ctrl+S', async () => {
        const { host, rename } = await saveDuringRename('library-rename-failed');
        await act(async () => rename.reject('exists'));
        expect(screen.getByRole('alert')).toHaveTextContent(words.exists);
        expect(host.writeScript).not.toHaveBeenCalled();
        expect(loadLastScript()).toMatchObject({ fileName: 'check.py', text: 'print(2)' });
        expect(dots()).toHaveLength(2);
    });

    it('defaults New to Python even from a JS example and cancels inline without writing', async () => {
        const host = mockHost();
        const { setInputDialog } = mount('library-sections');
        click('JavaScript');
        expect(screen.getAllByText(words.examples.rt_550)).toHaveLength(2);
        click('Python');
        click(words.examples.rt_550);
        expect(loadLastScript()?.fileName).toBe('rt_550.js');
        await act(async () => { click(words.newTitle); });
        const input = field(words.newTitle);
        expect(input).toHaveFocus();
        expect(input).toHaveValue('script.py');
        expect(input.selectionStart).toBe(0);
        expect(input.selectionEnd).toBe(input.value.length);
        fireEvent.keyDown(input, { key: 'Escape' });
        expect(input).not.toBeInTheDocument();
        expect(editor().contentDOM).toHaveFocus();
        expect(loadLastScript()?.fileName).toBe('rt_550.js');
        expect(setInputDialog).not.toHaveBeenCalled();
        expect(host.writeScript).not.toHaveBeenCalled();
        expect(host.runScript).not.toHaveBeenCalled();
    });

    it('keeps the library closed on a narrow first paint before any resize callback', () => {
        dockWidth(599.75);
        const report = deferDockResize();
        mount('library-narrow-first-paint');
        expect(screen.queryByRole('searchbox')).toBeNull();
        expect(button(words.title)).toHaveAttribute('aria-pressed', 'false');
        report(599.75);
        expect(screen.queryByRole('searchbox')).toBeNull();
        report(600);
        expect(screen.getByRole('searchbox')).toBeVisible();
        report(0);
        expect(screen.getByRole('searchbox')).toBeVisible();
        report(480);
        expect(screen.queryByRole('searchbox')).toBeNull();
    });

    it('opens at 600 px before the observer runs and honors both manual choices on resize', () => {
        dockWidth(600);
        const report = deferDockResize();
        mount('library-wide-first-paint');
        expect(screen.getByRole('searchbox')).toBeVisible();
        click(words.title);
        report(600);
        report(480);
        report(900);
        expect(screen.queryByRole('searchbox')).toBeNull();
        click(words.title);
        report(480);
        expect(screen.getByRole('searchbox')).toBeVisible();
    });

    it('waits for the first usable width in a zero-sized dock', () => {
        dockWidth(0);
        const report = deferDockResize();
        mount('library-hidden-first-paint');
        expect(screen.queryByRole('searchbox')).toBeNull();
        report(900);
        expect(screen.getByRole('searchbox')).toBeVisible();
    });

    it('returns keyboard shortcuts to the editor after naming or canceling in a compact dock', async () => {
        dockWidth(480);
        const host = mockHost();
        mount('library-compact-focus');
        expect(screen.queryByRole('searchbox')).toBeNull();
        await act(async () => { shortcut('n'); });
        await enterName(field(words.newTitle), 'draft.py');
        expect(screen.getByRole('searchbox')).toBeVisible();
        expect(editor().contentDOM).toHaveFocus();
        await act(async () => {
            fireEvent.keyDown(document.activeElement!, { key: 's', ctrlKey: true, shiftKey: true });
        });
        expect(field(words.saveAs)).toHaveFocus();
        fireEvent.keyDown(field(words.saveAs), { key: 'Escape' });
        expect(screen.getByRole('searchbox')).toBeVisible();
        expect(editor().contentDOM).toHaveFocus();
        await act(async () => { fireEvent.keyDown(document.activeElement!, { key: 'o', ctrlKey: true }); });
        expect(host.openScriptFile).toHaveBeenCalledOnce();
    });

    it('leaves focus with the control that ended inline naming on blur', async () => {
        mockHost();
        mount('library-naming-blur');
        await act(async () => { click(words.newTitle); });
        const input = field(words.newTitle);
        expect(input).toHaveFocus();
        const search = screen.getByRole('searchbox');
        act(() => search.focus());
        expect(input).not.toBeInTheDocument();
        expect(search).toHaveFocus();
    });

    it('retains undo on Save as and clears undo and redo when opening identical text', async () => {
        mockHost();
        mount('library-identical-text');
        type('print(1)');
        await act(async () => { shortcut('s', true); });
        await enterName(field(words.saveAs), 'first.py');
        expect(editor().contentDOM).toHaveFocus();
        expect(undoDepth(editor().state)).toBe(1);
        await act(async () => { click('check.py'); });
        expect(loadLastScript()?.fileName).toBe('check.py');
        expect(editor().state.doc.toString()).toBe('print(1)');
        expect(undoDepth(editor().state)).toBe(0);
        type('print(2)');
        act(() => { undo(editor()); });
        expect(redoDepth(editor().state)).toBe(1);
        await act(async () => { shortcut('o'); });
        expect(loadLastScript()?.fileName).toBe('example.py');
        expect(editor().state.doc.toString()).toBe('print(1)');
        expect(redoDepth(editor().state)).toBe(0);
    });

    it('distinguishes Python and JavaScript files and updates the icon while naming a new script', async () => {
        mockHost();
        mount('library-language-icons');
        expect(within(button(words.examples.rt_550)).getByTitle('Python')).toBeInTheDocument();
        click('JavaScript');
        const js = within(screen.getByRole('region', { name: 'JavaScript' }));
        expect(within(js.getByRole('button', { name: words.examples.rt_550 })).getByTitle('JavaScript')).toBeInTheDocument();
        await act(async () => { click(words.mine); });
        const list = within(screen.getByRole('complementary', { name: words.title }));
        expect(list.getByTitle('Python')).toBeInTheDocument();
        expect(list.getByTitle('JavaScript')).toBeInTheDocument();
        click(words.newTitle);
        const input = field(words.newTitle);
        const icon = () => input.parentElement?.querySelector('svg title')?.textContent;
        expect(icon()).toBe('Python');
        fireEvent.change(input, { target: { value: 'sample.JS' } });
        expect(icon()).toBe('JavaScript');
        await enterName(input, 'sample.js');
        expect(document.querySelector('.script-file-title svg title')?.textContent).toBe('JavaScript');
    });

    it('saves a draft inline, shows both unsaved dots and consumes Save before design shortcuts', async () => {
        const host = mockHost();
        host.listScripts.mockResolvedValueOnce({ folder, files: [] });
        const { setInputDialog } = mount('library-keys');
        click(words.title);
        type('print(1)');
        expect(dots()).toHaveLength(1);
        const globalKey = vi.fn();
        document.addEventListener('keydown', globalKey);
        try {
            await act(async () => { shortcut('s'); });
            expect(field(words.saveAs)).toHaveFocus();
            await enterName(field(words.saveAs), 'check');
            expect(host.writeScript).toHaveBeenCalledWith('check.py', 'print(1)');
            expect(dots()).toHaveLength(0);
            type('print(2)');
            expect(dots()).toHaveLength(2);
            type('print(1)');
            expect(dots()).toHaveLength(0);
            type('print(3)');
            await act(async () => {
                fireEvent.keyDown(screen.getByLabelText(z.editorLabel), { key: 'ы', code: 'KeyS', ctrlKey: true });
            });
            expect(host.writeScript).toHaveBeenLastCalledWith('check.py', 'print(3)', 'print(1)');
            expect(dots()).toHaveLength(0);
            shortcut('s');
            expect(host.writeScript).toHaveBeenCalledTimes(2);
            expect(globalKey).not.toHaveBeenCalled();
            expect(setInputDialog).not.toHaveBeenCalled();
        } finally {
            document.removeEventListener('keydown', globalKey);
        }
    });

    it('saves edited code under a new name, protects existing files and retains run output', async () => {
        const host = mockHost();
        const { setInputDialog } = mount('library-save-as');
        await act(async () => { click(words.mine); });
        await act(async () => { click('check.py'); });
        type('print(42)');
        await act(async () => { click(z.run); });
        act(() => host.send({ runId: host.runScript.mock.calls[0]![0], lines: ['42'], dropped: 0 }));
        await act(async () => host.finish({ state: 'done' }));
        fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'absent' } });
        shortcut('s', true);
        expect(screen.getByRole('searchbox')).toHaveValue('');
        const name = field(words.saveAs);
        expect(name).toHaveFocus();
        await enterName(name, 'check');
        expect(screen.getByRole('alert')).toHaveTextContent(words.exists);
        expect(host.writeScript).not.toHaveBeenCalled();
        host.writeScript.mockRejectedValueOnce('exists');
        await enterName(name, 'other');
        expect(name).toHaveFocus();
        expect(loadLastScript()?.fileName).toBe('check.py');
        await enterName(name, 'example');
        expect(host.writeScript).toHaveBeenLastCalledWith('example.py', 'print(42)');
        expect(loadLastScript()).toMatchObject({ fileName: 'example.py', fileText: 'print(42)' });
        expect(screen.getByLabelText(z.outputLabel)).toHaveValue('42');
        expect(dots()).toHaveLength(0);
        expect(setInputDialog).not.toHaveBeenCalled();
        expect(host.saveScriptFile).not.toHaveBeenCalled();
    });

    it('creates a file from Ctrl+N without discarding an active draft', async () => {
        const host = mockHost();
        const { setInputDialog } = mount('library-new-dirty');
        type('print(7)');
        await act(async () => { shortcut('n'); });
        await enterName(field(words.newTitle), 'empty');
        expect(host.writeScript).toHaveBeenCalledWith('empty.py', '');
        expect(editor().state.doc.toString()).toBe('');
        expect(dots()).toHaveLength(1);
        click('Untitled.py');
        expect(editor().state.doc.toString()).toBe('print(7)');
        expect(setInputDialog).not.toHaveBeenCalled();
        click(words.saveAs);
        expect(field(words.saveAs)).toHaveFocus();
    });

    it('retains edits and undo per file through other scripts and saves only the active one', async () => {
        const host = mockHost();
        const { setInputDialog, unmount } = mount('library-multiple');
        await act(async () => { click(words.mine); });
        await act(async () => { click('check.py'); });
        type('print(17)');
        await act(async () => { click('angles.js'); });
        type('console.log(42)');
        expect(dots()).toHaveLength(3);
        click(words.builtin);
        click(words.examples.rt_550);
        await act(async () => { click(words.mine); });
        expect(dots()).toHaveLength(2);
        click('check.py');
        click('check.py');
        expect(editor().state.doc.toString()).toBe('print(17)');
        expect(undoDepth(editor().state)).toBe(1);
        await act(async () => { shortcut('s'); });
        expect(host.writeScript).toHaveBeenCalledExactlyOnceWith('check.py', 'print(17)', 'print(1)');
        expect(dots()).toHaveLength(1);
        click('angles.js');
        expect(editor().state.doc.toString()).toBe('console.log(42)');
        act(() => { undo(editor()); });
        expect(editor().state.doc.toString()).toBe('print(1)');
        expect(dots()).toHaveLength(0);
        type('console.log(99)');
        await act(async () => { click('check.py'); });
        type('print(3)');
        expect(setInputDialog).not.toHaveBeenCalled();
        unmount();
        mount('library-reopened');
        await screen.findByRole('button', { name: 'angles.js' });
        expect(editor().state.doc.toString()).toBe('print(3)');
        click('angles.js');
        expect(editor().state.doc.toString()).toBe('console.log(99)');
        expect(dots()).toHaveLength(3);
    });

    it('keeps controls and the editor usable during a read and preserves newer edits', async () => {
        const host = mockHost();
        mount('library-read-edit');
        await act(async () => { click(words.mine); });
        await act(async () => { click('check.py'); });
        type('print(2)');
        const read = deferredFile();
        host.readScript.mockReturnValueOnce(read.promise);
        click('angles.js');
        expect(host.readScript).toHaveBeenLastCalledWith('angles.js');
        for (const name of [z.openBtn, words.folder, words.save, words.saveAs, z.run, words.newTitle, 'check.py']) {
            expect(button(name)).toBeEnabled();
        }
        expect(editor().state.readOnly).toBe(false);
        type('print(3)');
        await act(async () => read.resolve(libraryFile('angles.js', 'console.log(4)')));
        expect(editor().state.doc.toString()).toBe('print(3)');
        await act(async () => { shortcut('s'); });
        expect(host.writeScript).toHaveBeenCalledExactlyOnceWith('check.py', 'print(3)', 'print(1)');
    });

    it('saves the visible draft and ignores a pending read even if it later fails', async () => {
        const host = mockHost();
        mount('library-save-during-read');
        await act(async () => { click(words.mine); });
        await act(async () => { click('check.py'); });
        type('print(2)');
        const read = deferredFile();
        host.readScript.mockReturnValueOnce(read.promise);
        click('angles.js');
        await act(async () => { fireEvent.keyDown(document.activeElement!, { key: 's', ctrlKey: true }); });
        await act(async () => read.reject('missing'));
        expect(host.writeScript).toHaveBeenCalledExactlyOnceWith('check.py', 'print(2)', 'print(1)');
        expect(screen.queryByRole('alert')).toBeNull();
        expect(dots()).toHaveLength(0);
    });

    it('keeps the most recent selection when reads finish out of order', async () => {
        const host = mockHost();
        const read = deferredFile();
        host.readScript.mockReturnValueOnce(read.promise);
        mount('library-read-order');
        await act(async () => { click(words.mine); });
        click('angles.js');
        await act(async () => { click('check.py'); });
        expect(editor().state.doc.toString()).toBe('print(1)');
        await act(async () => read.resolve(libraryFile('angles.js', 'console.log(4)')));
        expect(editor().state.doc.toString()).toBe('print(1)');
        expect(button('check.py')).toHaveAttribute('aria-pressed', 'true');
    });

    it('keeps the side panel open and returns shortcuts to the editor in a narrow dock', async () => {
        dockWidth(470);
        const host = mockHost();
        mount('library-row-focus');
        click(words.title);
        await act(async () => { click(words.mine); });
        await act(async () => { click('check.py'); });
        expect(editor().contentDOM).toHaveFocus();
        type('print(9)');
        await act(async () => { click('angles.js'); });
        act(() => button('check.py').focus());
        click('check.py');
        expect(screen.getByRole('searchbox')).toBeVisible();
        expect(editor().contentDOM).toHaveFocus();
        await act(async () => { fireEvent.keyDown(document.activeElement!, { key: 's', ctrlKey: true }); });
        expect(host.writeScript).toHaveBeenCalledWith('check.py', 'print(9)', 'print(1)');
        fireEvent.keyDown(document.activeElement!, { key: 'n', ctrlKey: true });
        expect(field(words.newTitle)).toHaveFocus();
    });

    it('keeps unsaved external code and warns when Ctrl+O finds newer text on disk', async () => {
        const host = mockHost();
        const { setInputDialog } = mount('library-open-conflict');
        await act(async () => { shortcut('o'); });
        type('print(2)');
        await act(async () => { click(words.mine); });
        await act(async () => { click('angles.js'); });
        expect(button('example.py')).toBeEnabled();
        host.openScriptFile.mockResolvedValueOnce({
            success: true, fileName: 'example.py', filePath: 'C:/work/example.py', text: 'print(3)',
        });
        await act(async () => { shortcut('o'); });
        expect(screen.getByText(words.changed)).toBeInTheDocument();
        expect(screen.queryByText(z.opened('example.py'))).toBeNull();
        expect(editor().state.doc.toString()).toBe('print(2)');
        expect(loadLastScript()?.fileText).toBe('print(1)');
        expect(setInputDialog).not.toHaveBeenCalled();
    });

    it('saves a picked file in place, keeps edits on conflict and restores access after relaunch', async () => {
        const host = mockHost();
        mount('library-picked');
        await act(async () => { shortcut('o'); });
        expect(host.openScriptFile).toHaveBeenCalledOnce();
        type('print(2)');
        const path = 'C:/work/example.py';
        host.updateScriptFile.mockResolvedValueOnce({ success: false, error: 'changed' });
        await act(async () => { shortcut('s'); });
        expect(screen.getByText(words.changed)).toBeInTheDocument();
        expect(dots()).toHaveLength(1);
        expect(host.saveScriptFile).not.toHaveBeenCalled();
        await act(async () => { click(words.save); });
        expect(host.updateScriptFile).toHaveBeenCalledWith('print(2)', path, 'python', 'print(1)', 'library-picked');
        expect(dots()).toHaveLength(0);
        type('print(3)');
        expect(loadLastScript()).toMatchObject({ filePath: path, text: 'print(3)', fileText: 'print(2)' });
        expect(dots()).toHaveLength(1);
        host.updateScriptFile.mockResolvedValueOnce({ success: false, error: 'unavailable' });
        await act(async () => { shortcut('s'); });
        expect(host.saveScriptFile).toHaveBeenCalledOnce();
        expect(host.saveScriptFile).toHaveBeenLastCalledWith('print(3)', path, 'python', 'library-picked');
        expect(dots()).toHaveLength(0);
    });

    it('attaches Ctrl+O to the matching library row for duplicate, rename and save', async () => {
        const host = mockHost();
        host.openScriptFile.mockResolvedValueOnce({
            success: true, fileName: 'CHECK.PY', filePath: 'C:\\Documents\\TFStudio\\Scripts\\CHECK.PY', text: 'print(1)',
        });
        mount('library-open-by-path');
        await act(async () => { shortcut('o'); });
        expect(host.openScriptFile).toHaveBeenCalledWith('library-open-by-path');
        expect(button('check.py')).toHaveAttribute('aria-pressed', 'true');
        type('print(2)');
        expect(dots()).toHaveLength(2);
        fireEvent.contextMenu(button('check.py'));
        const duplicate = within(screen.getByRole('menu')).getByText(en.explorer.duplicate);
        await act(async () => { fireEvent.click(duplicate); });
        expect(host.writeScript).toHaveBeenCalledWith('check (copy).py', 'print(2)');
        expect(host.readScript).not.toHaveBeenCalled();
        fireEvent.keyDown(button('check.py'), { key: 'F2' });
        await enterName(screen.getByDisplayValue('check.py'), 'new.py');
        expect(loadLastScript()?.filePath).toBe(folder + '/new.py');
        await act(async () => { shortcut('s'); });
        expect(host.writeScript).toHaveBeenLastCalledWith('new.py', 'print(2)', 'print(1)');
        expect(host.updateScriptFile).not.toHaveBeenCalled();
    });

    it('uses the new working directory after a data move with the sidebar hidden', async () => {
        const host = mockHost();
        mount('library-move');
        await act(async () => { click(words.mine); });
        await act(async () => { click('check.py'); });
        type('print(42)');
        click(words.title);
        host.listScripts.mockResolvedValue({ folder: '/mnt/work/Scripts', files: ['check.py'] });
        await act(async () => { window.dispatchEvent(new Event(DATA_FOLDER_CHANGED)); });
        const filePath = '/mnt/work/Scripts/check.py';
        expect(loadLastScript()).toMatchObject({ filePath, text: 'print(42)', fileText: 'print(1)' });
        expect(dots()).toHaveLength(1);
        expect(host.readScript).toHaveBeenCalledOnce();
        await act(async () => { click(z.run); });
        expect(host.runScript).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ filePath, text: 'print(42)' }));
        await act(async () => host.finish({ state: 'done' }));
    });

    it('rebinds a restored library draft to the current folder without reading over edits', async () => {
        const host = mockHost();
        localStorage.setItem(draftKey, JSON.stringify({
            origin: 'mine', fileName: 'check.py', filePath: '/old/Scripts/check.py',
            language: 'python', text: 'print(42)', fileText: 'print(1)',
        }));
        mount('library-restore-moved');
        await waitFor(() => expect(loadLastScript()?.filePath).toBe(folder + '/check.py'));
        expect(editor().state.doc.toString()).toBe('print(42)');
        expect(dots()).toHaveLength(2);
        expect(host.readScript).not.toHaveBeenCalled();
        await act(async () => { shortcut('s'); });
        expect(host.writeScript).toHaveBeenLastCalledWith('check.py', 'print(42)', 'print(1)');
    });

    it('opens the Scripts folder with the sidebar closed and uses the design explorer reveal menu', async () => {
        dockWidth(470);
        const host = mockHost();
        Object.assign(window, { electronAPI: { ...host, platform: 'win32' } });
        mount('library-toolbar');
        expect(screen.queryByRole('searchbox')).toBeNull();
        expect(screen.queryByRole('button', { name: /Export/ })).toBeNull();
        expect(button(words.folder).nextElementSibling).toBe(button(z.openBtn));
        await act(async () => { click(words.folder); });
        expect(host.revealScriptsFolder).toHaveBeenCalledOnce();
        expect(host.revealScript).not.toHaveBeenCalled();
        click(words.title);
        await act(async () => { click(words.mine); });
        fireEvent.contextMenu(button('angles.js'));
        const reveal = within(screen.getByRole('menu')).getByText(en.explorer.openInExplorer);
        await act(async () => { fireEvent.click(reveal); });
        expect(host.revealScript).toHaveBeenCalledWith('angles.js');
        expect(host.readScript).not.toHaveBeenCalled();
    });

    it('keeps unsaved code across a conflict and a switch and asks before deleting', async () => {
        const host = mockHost();
        const { setInputDialog } = mount('library-conflict');
        click(words.mine);
        fireEvent.click(await screen.findByRole('button', { name: 'check.py' }));
        await waitFor(() => expect(editor().state.doc.toString()).toBe('print(1)'));
        type('print(3)');
        host.writeScript.mockRejectedValueOnce('changed');
        click(words.save);
        expect(await screen.findByText(words.changed)).toBeInTheDocument();
        await act(async () => { click('angles.js'); });
        expect(editor().state.doc.toString()).toBe('print(1)');
        click('check.py');
        expect(setInputDialog).not.toHaveBeenCalled();
        expect(editor().state.doc.toString()).toBe('print(3)');
        expect(host.readScript).toHaveBeenCalledTimes(2);
        fireEvent.keyDown(button('check.py'), { key: 'Delete' });
        expect(host.deleteScript).not.toHaveBeenCalled();
        await act(async () => setInputDialog.mock.lastCall![0].onConfirm());
        expect(host.deleteScript).toHaveBeenCalledWith('check.py', 'print(1)');
        expect(editor().state.doc.toString()).toBe('');
        expect(loadLastScript()).toBeNull();
    });

    it('duplicates, renames and deletes an edited inactive file independently', async () => {
        const host = mockHost();
        const { setInputDialog } = mount('library-background-file');
        await act(async () => { click(words.mine); });
        await act(async () => { click('check.py'); });
        type('print(9)');
        await act(async () => { click('angles.js'); });
        type('console.log(3)');
        fireEvent.contextMenu(button('check.py'));
        const duplicate = within(screen.getByRole('menu')).getByText(en.explorer.duplicate);
        await act(async () => { fireEvent.click(duplicate); });
        expect(host.writeScript).toHaveBeenCalledWith('check (copy).py', 'print(9)');
        host.listScripts.mockResolvedValue({ folder, files: ['renamed.py', 'angles.js'] });
        fireEvent.keyDown(button('check.py'), { key: 'F2' });
        await enterName(screen.getByDisplayValue('check.py'), 'renamed');
        expect(host.renameScript).toHaveBeenCalledWith('check.py', 'renamed.py', 'print(1)');
        expect(loadLastScript()?.drafts[0]).toMatchObject({ fileName: 'renamed.py', text: 'print(9)' });
        fireEvent.keyDown(button('renamed.py'), { key: 'Delete' });
        await act(async () => setInputDialog.mock.lastCall![0].onConfirm());
        expect(host.deleteScript).toHaveBeenCalledWith('renamed.py', 'print(1)');
        expect(editor().state.doc.toString()).toBe('console.log(3)');
        expect(loadLastScript()?.drafts).toEqual([]);
        expect(dots()).toHaveLength(2);
    });

    it('duplicates, reveals and renames a different row without replacing an unsaved draft', async () => {
        const host = mockHost();
        host.listScripts.mockResolvedValue({ folder, files: ['check.py', 'check (copy).py', 'angles.js'] });
        mount('library-actions');
        type('print("unsaved")');
        click(words.mine);
        await screen.findByText('check.py');
        const menuAction = async (label: string) => {
            fireEvent.contextMenu(button('check.py'));
            const item = within(screen.getByRole('menu')).getByText(label);
            await act(async () => { fireEvent.click(item); });
        };
        await menuAction(en.explorer.duplicate);
        expect(host.writeScript).toHaveBeenCalledWith('check (copy) 2.py', 'print(1)');
        await menuAction(en.explorer.openInFileManager);
        expect(host.revealScript).toHaveBeenCalledWith('check.py');
        await menuAction(en.explorer.renameF2);
        const input = screen.getByDisplayValue('check.py');
        fireEvent.change(input, { target: { value: 'renamed' } });
        await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
        expect(host.renameScript).toHaveBeenCalledWith('check.py', 'renamed.py', 'print(1)');
        expect(editor().state.doc.toString()).toBe('print("unsaved")');
        expect(host.runScript).not.toHaveBeenCalled();
    });

    it('follows changes made outside TFStudio while the list is visible, without reloading the draft', async () => {
        const host = mockHost();
        mount('library-external');
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        await act(async () => { click(words.mine); });
        await act(async () => { click('check.py'); });
        type('print("unsaved")');
        host.listScripts.mockResolvedValue({ folder, files: ['check.py', 'outside.py', 'renamed.js'] });
        await act(async () => vi.advanceTimersByTimeAsync(1000));
        expect(button('outside.py')).toBeEnabled();
        expect(button('renamed.js')).toBeEnabled();
        expect(screen.queryByText('angles.js')).toBeNull();
        expect(editor().state.doc.toString()).toBe('print("unsaved")');
        expect(host.readScript).toHaveBeenCalledOnce();
        expect(host.runScript).not.toHaveBeenCalled();

        click(words.title);
        host.listScripts.mockClear();
        await act(async () => vi.advanceTimersByTimeAsync(5000));
        expect(host.listScripts).not.toHaveBeenCalled();
        host.listScripts.mockResolvedValue({ folder, files: ['while-hidden.js'] });
        await act(async () => { click(words.title); });
        expect(button('while-hidden.js')).toBeEnabled();
        expect(editor().state.doc.toString()).toBe('print("unsaved")');
    });

    it('creates an empty script, refreshes the folder and keeps the editor when hiding the library', async () => {
        const host = mockHost();
        const { setInputDialog } = mount('library-new');
        await act(async () => { click(words.newTitle); });
        expect(setInputDialog).not.toHaveBeenCalled();
        await enterName(field(words.newTitle), 'draft.js');
        expect(host.writeScript).toHaveBeenCalledWith('draft.js', '');
        expect(loadLastScript()).toMatchObject({ fileName: 'draft.js', language: 'javascript', text: '' });
        await act(async () => { click(words.folder); });
        expect(host.revealScriptsFolder).toHaveBeenCalledOnce();
        host.listScripts.mockResolvedValueOnce({ folder, files: ['fresh.js'] });
        fireEvent.click(screen.getByTitle(words.refresh));
        expect(await screen.findByText('fresh.js')).toBeInTheDocument();
        const view = editor();
        type('console.log(4)');
        click(words.title);
        expect(screen.queryByRole('searchbox')).toBeNull();
        expect(editor()).toBe(view);
        expect(editor().state.doc.toString()).toBe('console.log(4)');
    });
});

describe('Script Console', () => {
    it('inserts a method without running, then shows and dismisses parameter help', async () => {
        const host = mockHost();
        localStorage.setItem(draftKey, JSON.stringify({ text: '', fileName: 'example.js' }));
        mount('script-method');
        expect(loadLastScript()?.language).toBe('javascript');
        const editor = screen.getByLabelText(z.editorLabel);
        const view = EditorView.findFromDOM(editor)!;
        const type = (text: string) => act(() => {
            const from = view.state.selection.main.head;
            view.dispatch({ changes: { from, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.type' });
        });
        act(() => view.focus());
        type('tf.design.spectr');
        await waitFor(() => {
            let accepted = false;
            act(() => { accepted = acceptCompletion(view); });
            expect(accepted).toBe(true);
        });
        expect(view.state.doc.toString()).toBe('tf.design.spectrum');
        type('(');
        expect(await screen.findByText(/The first wavelength, nm\./)).toBeInTheDocument();
        fireEvent.keyDown(editor, { key: 'Escape' });
        expect(screen.queryByText(/The first wavelength, nm\./)).toBeNull();
        expect(host.runScript).not.toHaveBeenCalled();
    });

    it('opens suggestions while typing, switches API names and keeps Ctrl+Enter for Run', async () => {
        const host = mockHost();
        localStorage.setItem(draftKey, JSON.stringify({ text: '', language: 'javascript' }));
        const { setInputDialog } = mount('script-suggestions');
        const editor = screen.getByLabelText(z.editorLabel);
        const view = EditorView.findFromDOM(editor)!;
        const names = () => currentCompletions(view.state).map(item => item.label);
        act(() => {
            view.focus();
            view.dispatch({ changes: { from: 0, insert: 'tf.' }, selection: { anchor: 3 }, userEvent: 'input.type' });
        });
        await waitFor(() => expect(names()).toContain('new_design'));
        expect(names()).not.toContain('newDesign');
        expect(names()).not.toContain('print');
        fireEvent.keyDown(editor, { key: 'Escape' });
        expect(names()).toEqual([]);
        host.openScriptFile.mockResolvedValueOnce({ success: true, fileName: 'example.js', filePath: 'C:/example.js', text: 'tf.' });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: z.openBtn })); });
        expect(setInputDialog).not.toHaveBeenCalled();
        // Opening a different file resets the cursor even when its text matches.
        expect(view.state.selection.main.head).toBe(0);
        act(() => {
            view.focus();
            view.dispatch({ selection: { anchor: view.state.doc.length } });
        });
        fireEvent.keyDown(editor, { key: ' ', code: 'Space', ctrlKey: true });
        await waitFor(() => expect(names()).toContain('newDesign'));
        expect(names()).not.toContain('new_design');
        expect(host.runScript).not.toHaveBeenCalled();
        fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true });
        await waitFor(() => expect(host.runScript).toHaveBeenCalledWith(expect.any(String),
            expect.objectContaining({ text: 'tf.', language: 'javascript' })));
        await act(async () => host.finish({ state: 'done' }));
    });

    it('explains that scripts are desktop-only when the browser host has no script bridge', async () => {
        localStorage.setItem(draftKey, JSON.stringify({ text: 'console.log(1)' }));
        Object.assign(window, { electronAPI: { loadSettings: vi.fn() } });
        mount('script-browser');
        fireEvent.click(screen.getByRole('button', { name: z.run }));
        await waitFor(() => expect(screen.getByLabelText(z.outputLabel)).toHaveValue(z.desktopOnly));
    });

    it('opens without executing, detects the language and saves edits to the selected file', async () => {
        localStorage.setItem(draftKey, JSON.stringify({ text: 'console.log(1)', language: 'javascript' }));
        const host = mockHost();
        const { setInputDialog } = mount('script-files');
        expect(loadLastScript()?.language).toBe('javascript');
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: z.openBtn })); });
        expect(setInputDialog).not.toHaveBeenCalled();
        await screen.findByText('Opened example.py');
        expect(loadLastScript()?.language).toBe('python');
        expect(host.runScript).not.toHaveBeenCalled();
        const view = EditorView.findFromDOM(screen.getByLabelText(z.editorLabel))!;
        act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'print(5)' } }));
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: z.library.save })); });
        expect(host.updateScriptFile).toHaveBeenCalledWith('print(5)', 'C:/work/example.py', 'python', 'print(1)', 'script-files');
        await waitFor(() => expect(loadLastScript()).toMatchObject({ language: 'python', fileName: 'example.py' }));
    });

    it('streams only its own output and applies a result in one undo step', async () => {
        localStorage.setItem(draftKey, JSON.stringify({ text: 'print(1)', language: 'python' }));
        const host = mockHost();
        const { store } = mount('script-apply');
        fireEvent.keyDown(screen.getByLabelText(z.editorLabel), { key: 'Enter', ctrlKey: true });
        await waitFor(() => expect(host.runScript).toHaveBeenCalledWith(expect.any(String), {
            text: 'print(1)', fileName: 'script.py', filePath: null, design: original, language: 'python',
        }));
        const [runId] = host.runScript.mock.calls[0]!;
        act(() => {
            host.send({ runId: 'other', lines: ['ignore'], dropped: 0 });
            host.send({ runId, lines: ['shown'], dropped: 0 });
        });
        expect(screen.getByLabelText(z.outputLabel)).toHaveValue('shown');
        await act(async () => host.finish({ state: 'done', design: returned }));
        expect(screen.getByLabelText(z.outputLabel)).toHaveValue(`shown\n${z.applied}`);
        expect(store().historyView.currentIndex).toBe(1);
        expect(store().designs.coating).toMatchObject({ id: 'coating', name: 'AR', frontLayers: returned.frontLayers });
        act(() => store().undo());
        expect(store().designs.coating).toMatchObject(original);
        expect(store().historyView.currentIndex).toBe(0);
    });

    it('discards a successful reply delivered after Stop without creating an undo entry', async () => {
        localStorage.setItem(draftKey, JSON.stringify({ text: 'console.log(1)' }));
        const host = mockHost();
        host.stopScript.mockResolvedValueOnce(undefined);
        const { store } = mount('script-stop-late-reply');
        fireEvent.click(screen.getByRole('button', { name: z.run }));
        await waitFor(() => expect(host.runScript).toHaveBeenCalledTimes(1));
        const [runId] = host.runScript.mock.calls[0]!;
        fireEvent.click(screen.getByRole('button', { name: z.stop }));
        expect(host.stopScript).toHaveBeenCalledWith(runId);
        await act(async () => host.finish({ state: 'done', design: returned }));
        expect(screen.getByLabelText(z.outputLabel)).toHaveValue(z.stoppedNote);
        expect(store().designs.coating).toEqual(original);
        expect(store().historyView.currentIndex).toBe(0);
    });

    it('accepts only the first live or console write from the same design in one batch', async () => {
        localStorage.setItem(draftKey, JSON.stringify({ text: 'console.log(1)' }));
        const host = mockHost();
        const { store, design } = mount('script-live-race');
        fireEvent.click(screen.getByRole('button', { name: z.run }));
        await waitFor(() => expect(host.runScript).toHaveBeenCalledTimes(1));

        const app: Desktop = { ...design(), folders: [], selectedFolder: null, dirtyDesigns: {},
            select: vi.fn(), add: vi.fn(), remove: vi.fn(), rendered: vi.fn(), notify: vi.fn() };
        const request = { id: 1, session: 1, deadline: Date.now() + 5000 };
        const read = await answerLiveRequest({ ...request, method: 'read', params: {} }, app);
        if (!('result' in read)) throw new Error(read.error.code);
        const { revision } = read.result as { revision: string };
        const apply = (id: number, notes: string) => answerLiveRequest({ ...request, id, method: 'apply', params: {
            appDesignId: original.id, revision, design: { ...returned, notes },
        } }, app);
        const replies: LiveAnswer[] = [];
        await act(async () => {
            const first = apply(2, 'First live edit');
            const second = apply(3, 'Stale live edit');
            expect(store().designs.coating).toBe(original);
            host.finish({ state: 'done', design: returned });
            replies.push(...await Promise.all([first, second]));
        });

        expect(replies[0]).toMatchObject({ result: { revision: expect.any(String), active: true, appRunning: false,
            design: { id: original.id, name: original.name, notes: 'First live edit' } } });
        expect(replies[1]).toEqual({ error: { code: 'edited' } });
        expect(app.notify).toHaveBeenCalledExactlyOnceWith('agentChanged', original.name);
        expect(screen.getByLabelText(z.outputLabel)).toHaveValue(z.notApplied.edited);
        expect(store().designs.coating?.notes).toBe('First live edit');
        expect(store().historyView.currentIndex).toBe(1);
        act(() => store().undo());
        expect(store().designs.coating).toMatchObject(original);
        expect(store().historyView.currentIndex).toBe(0);
    });

    it('protects an edited design and stops a run when the tab closes', async () => {
        localStorage.setItem(draftKey, JSON.stringify({ text: 'console.log(1)' }));
        const host = mockHost();
        const { store, unmount } = mount('script-race');
        fireEvent.click(screen.getByRole('button', { name: z.run }));
        await waitFor(() => expect(host.runScript).toHaveBeenCalledTimes(1));
        act(() => store().handleDesignChange('coating', { ...original, notes: 'Edited while running' }));
        await act(async () => host.finish({ state: 'done', design: returned }));
        expect(screen.getByLabelText(z.outputLabel)).toHaveValue(z.notApplied.edited);
        expect(store().designs.coating?.notes).toBe('Edited while running');
        fireEvent.click(screen.getByRole('button', { name: z.run }));
        await waitFor(() => expect(host.runScript).toHaveBeenCalledTimes(2));
        fireEvent.click(screen.getByRole('button', { name: z.stop }));
        await waitFor(() => expect(screen.getByLabelText(z.outputLabel)).toHaveValue(z.stoppedNote));
        fireEvent.click(screen.getByRole('button', { name: z.run }));
        await waitFor(() => expect(host.runScript).toHaveBeenCalledTimes(3));
        unmount();
        expect(host.stopScript).toHaveBeenCalledTimes(2);
        expect(host.unsubscribe).toHaveBeenCalledTimes(3);
    });
});
