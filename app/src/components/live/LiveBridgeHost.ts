import { listenLiveLink, liveLinkApi, type LiveAnswer, type LiveRequest, type LiveState } from '../../backend/liveLink.js';
import { useDesign } from '../../state/DesignContext.js';
import { BACKDROP, BTN_BASE, MODAL_BASE, TITLE_STYLE } from '../dialogs/InputDialog.js';
import { holdKeys, LIVE_DIALOG, setAppHeld } from './appHold.js';
import { answerLiveRequest, type Desktop } from './liveAnswers.js';
import type { useDesignStore } from '../../hooks/useDesignStore.js';
import type { useProjectTree } from '../../hooks/useProjectTree.js';
import type { useAppSettings } from '../../hooks/useAppSettings.js';

declare const React: typeof import('react');
declare const ReactDOM: Pick<typeof import('react-dom'), 'flushSync'>;
const { createElement: h, Fragment, useEffect, useLayoutEffect, useRef, useState } = React;
type Settings = ReturnType<typeof useAppSettings>;
type Notice = (notice: { type: string; message: string }) => void;
type Props = Pick<Settings, 'c' | 't'> & {
    store: ReturnType<typeof useDesignStore>; project: ReturnType<typeof useProjectTree>;
    notify: Notice; onReady: (ready: boolean) => void; available: boolean;
};

const empty: LiveState = { interactive: false, programs: [], asks: [], session: null };
const held = (state: LiveState) => state.interactive || state.programs.length > 0;
const active = (state: LiveState) => held(state) || state.asks.length > 0;
type RenderWait = { test: (app: Desktop) => boolean; done: (app: Desktop | null) => void };

function useDesktop({ project, store, t, notify }: Props) {
    const design = useDesign();
    const latest = useRef<Desktop>(null!);
    const waiting = useRef(new Set<RenderWait>());
    latest.current = {
        ...design, folders: project.folders, selectedFolder: project.selectedFolder, dirtyDesigns: store.dirtyDesigns,
        applyRunDesign(start, incoming) {
            return ReactDOM.flushSync(() => design.applyRunDesign(start, incoming));
        },
        select(folder, item) {
            ReactDOM.flushSync(() => {
                project.handleItemClick(item, folder);
                store.activateDesign(item);
            });
            return latest.current;
        },
        add: (folder, incoming) => incoming ? project.addItemFromDesign(incoming, folder) : project.addItem(folder),
        remove: (folder, item) => project.removeItemForProgram({ ...item, folderId: folder.id }),
        rendered(test, deadline) {
            if (test(latest.current)) return Promise.resolve(latest.current);
            return new Promise(resolve => {
                const entry: RenderWait = { test, done(app) {
                    clearTimeout(timer);
                    waiting.current.delete(entry);
                    resolve(app);
                } };
                const timer = setTimeout(() => entry.done(null), Math.max(0, deadline - Date.now()));
                waiting.current.add(entry);
            });
        },
        notify: (kind, name) => notify({ type: 'info', message: t.dialogs[kind](name) }),
    };
    useLayoutEffect(() => {
        for (const entry of waiting.current) if (entry.test(latest.current)) entry.done(latest.current);
    });
    useEffect(() => () => { for (const entry of waiting.current) entry.done(null); }, []);
    return latest;
}

async function executeRequest(request: LiveRequest, desktop: Desktop, setWritingFile: (busy: boolean) => void): Promise<LiveAnswer> {
    const writesFile = request.method === 'add' || request.method === 'delete';
    if (writesFile) setWritingFile(true);
    try { return await answerLiveRequest(request, desktop); }
    catch { return { error: { code: 'failed' } }; }
    finally { if (writesFile) setWritingFile(false); }
}

function useRequests(props: Props) {
    const desktop = useDesktop(props);
    const [link, setLink] = useState(empty);
    const [writingFile, setWritingFile] = useState(false);
    const state = useRef(empty);
    const stopping = useRef(false);
    const { available, onReady } = props;
    useEffect(() => {
        if (!available) return;
        return listenLiveLink(
            next => {
                state.current = next;
                setLink(next);
            },
            async request => {
                if (stopping.current || !held(state.current) || request.session !== state.current.session) return { error: { code: 'off' } };
                return executeRequest(request, desktop.current, setWritingFile);
            },
            () => onReady(true),
        );
    }, [available, desktop, onReady]);
    const terminate = async () => {
        if (stopping.current) return;
        stopping.current = true;
        const result = await liveLinkApi.terminate();
        stopping.current = false;
        if (result.error) props.notify({ type: 'error', message: props.t.live.failed(result.error) });
    };
    return { link, terminate, writingFile };
}

const buttons = { display: 'flex', gap: 8, justifyContent: 'flex-end' };

export function LiveBridgeHost(props: Props) {
    const { c, t } = props;
    const { link, terminate, writingFile } = useRequests(props);
    const blocking = active(link) || writingFile;
    useLayoutEffect(() => {
        if (!blocking) return;
        setAppHeld(true);
        const release = holdKeys(window);
        return () => { release(); setAppHeld(false); };
    }, [blocking]);
    if (!blocking) return null;

    const panel = { style: MODAL_BASE(c), role: 'dialog', 'aria-modal': true, [LIVE_DIALOG]: '' };
    const primary = { ...BTN_BASE, backgroundColor: c.accent, color: '#fff' };
    const secondary = { ...BTN_BASE, backgroundColor: c.panel, color: c.text, border: `1px solid ${c.border}` };
    const hint = { margin: '0 0 16px', color: c.textDim, fontSize: 13, lineHeight: 1.5 };
    const ask = link.asks[0];
    const linked = held(link);
    const status = writingFile && !linked ? t.live.finishing
        : link.programs.length ? t.live.connected(link.programs.map(name => name ?? t.live.unnamed).join(', ')) : t.live.waiting;
    const answer = (id: number, allowed: boolean) => { void liveLinkApi.answer(id, allowed).catch(() => {}); };
    return h(Fragment, null,
        (linked || writingFile) && h('div', { style: { ...BACKDROP, backgroundColor: 'rgba(0,0,0,0.2)', zIndex: 10004 } },
            h('div', panel,
                h('h3', { style: TITLE_STYLE(c) }, t.live.title),
                h('p', { role: 'status', title: status, style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, status),
                linked && h('p', { style: hint }, t.live.holdHint),
                linked && h('div', { style: buttons }, h('button', { onClick: terminate, autoFocus: !ask, style: primary }, t.live.terminate)))),
        ask && h('div', { key: ask.id, style: { ...BACKDROP, zIndex: 10005 } },
            h('div', panel,
                h('h3', { style: { ...TITLE_STYLE(c), overflowWrap: 'anywhere' } }, t.live.asks(ask.program)),
                h('p', { style: hint }, t.live.askHint),
                h('div', { style: buttons },
                    h('button', { onClick: () => answer(ask.id, false), autoFocus: true, style: secondary }, t.live.deny),
                    h('button', { onClick: () => answer(ask.id, true), style: primary }, t.live.allow)))));
}

export async function startInteractive(ready: boolean, t: Props['t'], notify: Notice) {
    if (!ready) {
        notify({ type: 'info', message: t.live.desktopOnly });
        return;
    }
    const answer = await liveLinkApi.interactive();
    if (!answer.open) notify({ type: 'error', message: t.live.failed(answer.error ?? '') });
}
