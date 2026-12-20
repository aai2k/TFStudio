import { createElement as h, useEffect } from 'react';
import { EditorView } from '@codemirror/view';
import { acceptCompletion, currentCompletions } from '@codemirror/autocomplete';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import en from '../../../../constants/locales/en.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import { useDesignStore } from '../../../../hooks/useDesignStore.js';
import { DesignProvider, useDesign } from '../../../../state/DesignContext.js';
import { answerLiveRequest, type Desktop } from '../../../live/liveAnswers.js';
import { WindowCopyProvider } from '../../windowSession.js';
import { ScriptConsole } from './ScriptConsole.js';
import { loadLastScript } from './sessionState.js';
import type { ScriptAnswer, ScriptOutput } from '../../../../backend/scriptConsole.js';
import type { LiveAnswer } from '../../../../backend/liveLink.js';

const z = en.scriptConsole;
const original = { id: 'coating', name: 'AR', frontLayers: [{ id: 'first', thickness: 100 }], backLayers: [] };
const returned = { ...original, id: 'new', name: 'Replaced', frontLayers: [{ id: 'first', thickness: 120 }] };
const draftKey = 'tfstudio-script-console-v1';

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
        saveScriptFile: vi.fn(async () => ({ success: true, filePath: 'C:/work/example.js' })),
        findPython: vi.fn(async () => ({ found: { version: '3.12', path: 'C:/Python/python.exe' } })),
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

beforeEach(() => {
    // jsdom has no text layout for CodeMirror to measure.
    vi.stubGlobal('Range', window.Range);
    Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
});

afterEach(() => {
    cleanup();
    Reflect.deleteProperty(Range.prototype, 'getClientRects');
    vi.unstubAllGlobals();
    delete (window as Window & { electronAPI?: unknown }).electronAPI;
    localStorage.clear();
});

describe('Script Console', () => {
    it('inserts a method without running, then shows and dismisses parameter help', async () => {
        const host = mockHost();
        localStorage.setItem(draftKey, JSON.stringify({ text: '', fileName: 'example.js' }));
        mount('script-method');
        expect(screen.getByRole('button', { name: 'JavaScript' })).toHaveAttribute('aria-pressed', 'true');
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
        mount('script-suggestions');
        const languages = screen.getAllByRole('button', { name: /^(Python|JavaScript)$/ });
        expect(languages.map(button => button.textContent)).toEqual(['Python', 'JavaScript']);
        expect(languages[0]).toHaveAttribute('aria-pressed', 'true');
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
        fireEvent.click(screen.getByRole('button', { name: 'JavaScript' }));
        act(() => view.focus());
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

    it('opens without executing, picks a language, and explicitly saves the script source', async () => {
        localStorage.setItem(draftKey, JSON.stringify({ text: 'console.log(1)', language: 'javascript' }));
        const host = mockHost();
        const { setInputDialog } = mount('script-files');
        expect(screen.getByRole('button', { name: 'JavaScript' })).toHaveAttribute('aria-pressed', 'true');
        fireEvent.click(screen.getByRole('button', { name: z.openBtn }));
        expect(host.openScriptFile).not.toHaveBeenCalled();
        await act(async () => {
            const dialog = setInputDialog.mock.lastCall![0] as { onConfirm: () => void };
            dialog.onConfirm();
        });
        await screen.findByText('Opened example.py');
        expect(screen.getByRole('button', { name: 'Python' })).toHaveAttribute('aria-pressed', 'true');
        expect(host.runScript).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'JavaScript' }));
        fireEvent.click(screen.getByRole('button', { name: z.saveBtn }));
        await waitFor(() => expect(host.saveScriptFile).toHaveBeenCalledWith('print(1)', 'C:/work/example.js', 'javascript'));
        await waitFor(() => expect(loadLastScript()).toMatchObject({ language: 'javascript', fileName: 'example.js' }));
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
