import { useDesign } from '../../../../state/DesignContext.js';
import { useWindowSession } from '../../windowSession.js';
import { useActionStatus } from '../../dataExchange/chrome/actionStatus.js';
import { ScriptConsoleLayout } from './ScriptConsoleLayout.js';
import { keepNewest } from './output.js';
import { pythonStatus, withExtension } from './scriptLanguage.js';
import { loadLastScript, saveLastScript, scriptConsoleSession } from './sessionState.js';
import { useScriptFiles } from './useScriptFiles.js';
import { errorText, useScriptRun } from './useScriptRun.js';
import { useReportWindowProgress, windowProgressOf } from '../../windowProgress.js';
import type { ScriptApi } from './useScriptRun.js';
import type { ScriptSession } from './sessionState.js';
import type { OutputLine, ScriptFile, ScriptLanguage } from '../../../../backend/scriptConsole.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
const { createElement: h, useCallback, useEffect, useRef } = React;

type Props = { c: Palette; t: typeof en; setInputDialog?: (dialog: object | null) => void };
type Host = Window & { electronAPI?: Partial<ScriptApi> };

export function ScriptConsole({ c, t, setInputDialog }: Props) {
    const z = t.scriptConsole;
    const context = useDesign();
    const bridge = (window as Host).electronAPI;
    const api = bridge?.runScript && bridge.onScriptOutput ? bridge as ScriptApi : undefined;
    const [session, setField, patch] = useWindowSession(scriptConsoleSession, null);
    const report = useActionStatus();
    const action = useRef(0);
    const opened = useRef(false);
    useEffect(() => {
        if (opened.current) return;
        opened.current = true;
        const last = session.text ? null : loadLastScript();
        if (last) patch(last);
    }, [session.text, patch]);
    useEffect(() => () => { action.current += 1; }, []);

    const patchDraft = (changes: Partial<ScriptSession>) => patch(current => {
        saveLastScript({ ...current, ...changes });
        return changes;
    });

    const append = useCallback((lines: OutputLine[], dropped = 0) => {
        if (!lines.length && !dropped) return;
        patch(current => {
            const kept = keepNewest([...current.output, ...lines]);
            return { output: kept.lines, outputHidden: current.outputHidden + dropped + kept.dropped };
        });
    }, [patch]);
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

    const files = useScriptFiles({ z, api, script, unsaved: session.text !== session.fileText, patch: patchDraft, report, setInputDialog });
    const chooseLanguage = async (language: ScriptLanguage) => {
        patchDraft({ language, errorLine: 0 });
        const id = ++action.current;
        report.clear();
        if (language !== 'python' || !api?.findPython) return;
        try {
            const probe = pythonStatus(z, await api.findPython());
            if (id === action.current) report.flash(probe.type === 'success' ? 'success' : 'error', probe.text);
        } catch (error) {
            if (id === action.current) report.flash('error', errorText(error));
        }
    };

    useReportWindowProgress(windowProgressOf(run.running));
    return h(ScriptConsoleLayout, {
        c, t, z, session, status: report.status, fileBusy: files.busy,
        onTextChange: text => patchDraft({ text, errorLine: 0 }),
        onLanguage: chooseLanguage,
        onSizesChange: sizes => setField('splitSizes', sizes),
        running: run.running, runStatus: run.status, onRun: () => run.start(script), onStop: run.stop,
        onOpen: () => { action.current += 1; files.open(); },
        onSave: () => { action.current += 1; void files.save(); },
    });
}
