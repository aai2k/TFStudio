import { useDesign } from '../../../../state/DesignContext.js';
import { useWindowCopy, useWindowSession } from '../../windowSession.js';
import { useActionStatus } from '../../dataExchange/chrome/actionStatus.js';
import { ScriptConsoleLayout } from './ScriptConsoleLayout.js';
import { builtins } from './builtins.js';
import { keepNewest } from './output.js';
import { withExtension } from './scriptLanguage.js';
import { loadLastScript, saveLastScript, scriptConsoleSession } from './sessionState.js';
import { useScriptFiles } from './useScriptFiles.js';
import { useScriptRun } from './useScriptRun.js';
import { useReportWindowProgress, windowProgressOf } from '../../windowProgress.js';
import type { ScriptApi } from './useScriptRun.js';
import type { ScriptSession } from './sessionState.js';
import type { OutputLine, ScriptFile } from '../../../../backend/scriptConsole.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
const { createElement: h, useCallback, useLayoutEffect, useRef } = React;

type Props = { c: Palette; t: typeof en; setInputDialog: (dialog: object | null) => void };

function desktopApi() {
    const bridge = (window as Window & { electronAPI?: Partial<ScriptApi> }).electronAPI;
    return bridge?.runScript && bridge.onScriptOutput ? bridge as ScriptApi : undefined;
}

function useScriptSession() {
    const [session, setField, patch] = useWindowSession(scriptConsoleSession, null);
    const opened = useRef(false);
    useLayoutEffect(() => {
        if (opened.current) return;
        opened.current = true;
        const last = session.text || session.fileName ? null : loadLastScript();
        if (last) patch({ ...last, libraryTab: last.origin === 'mine' ? 'mine' : 'builtin' });
    }, [session.text, session.fileName, patch]);

    const patchDraft = useCallback((changes: Partial<ScriptSession>) => patch(current => {
        saveLastScript({ ...current, ...changes });
        return changes;
    }), [patch]);

    const append = useCallback((lines: OutputLine[], dropped = 0) => {
        if (!lines.length && !dropped) return;
        patch(current => {
            const kept = keepNewest([...current.output, ...lines]);
            return { output: kept.lines, outputHidden: current.outputHidden + dropped + kept.dropped };
        });
    }, [patch]);
    return { session, setField, patch, patchDraft, append };
}

export function ScriptConsole({ c, t, setInputDialog }: Props) {
    const z = t.scriptConsole;
    const api = desktopApi();
    const context = useDesign();
    const copyId = useWindowCopy();
    const captureRef = useRef<(() => unknown) | null>(null);
    const report = useActionStatus();
    const { session, setField, patch, patchDraft, append } = useScriptSession();
    const script: ScriptFile = {
        text: session.text, language: session.language,
        fileName: withExtension(session.fileName, session.language), filePath: session.filePath || null,
    };
    const run = useScriptRun({
        z, api, context, append,
        clearOutput: () => patch({ output: [], outputHidden: 0, errorLine: 0 }),
        markError: errorLine => patch(current => ({
            errorLine: current.text === script.text && current.language === script.language ? errorLine : 0,
        })),
    });

    const files = useScriptFiles({
        copyId: String(copyId ?? 'default'), captureRef,
        z, api, script, session, patch: patchDraft, setInputDialog, clearStatus: run.clearStatus, report,
    });
    const example = builtins.find(item => item.id === session.origin);
    useReportWindowProgress(windowProgressOf(run.running));
    return h(ScriptConsoleLayout, {
        c, t, z, session, example, status: report.status, files, api,
        onTextChange: text => {
            files.cancelSelection();
            patchDraft({ text, errorLine: 0, editorSnapshot: undefined });
        },
        onSizesChange: sizes => setField('splitSizes', sizes),
        onLibraryOpen: open => setField('libraryOpen', open),
        onLibraryTab: tab => setField('libraryTab', tab),
        running: run.running, runStatus: run.status, onStop: run.stop,
        onRun: () => {
            if (files.busy) return;
            files.cancelSelection();
            void run.start(script);
        },
    });
}
