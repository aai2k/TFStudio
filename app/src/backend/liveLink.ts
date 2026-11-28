import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { SavedDesign } from '../utils/io/newDesign.js';

export type LiveRequest = { id: number; method: string; deadline: number; session: number; params: {
    appDesignId?: string; design?: SavedDesign; revision?: string; folder?: string;
} };
export type LiveAnswer = { result: unknown } | { error: { code: string; message?: string } };
export type LiveState = { interactive: boolean; programs: (string | null)[]; asks: { id: number; program: string | null }[]; session: number | null };
type Status = { open: boolean; error?: string };

async function change(command: string, args?: { enabled: boolean }): Promise<Status> {
    try { return await invoke<Status>(command, args); }
    catch (error) { return { open: false, error: String(error) }; }
}

export const liveLinkApi = {
    listen: (enabled: boolean) => change('live_listen', { enabled }),
    interactive: () => change('live_interactive'),
    terminate: () => change('live_terminate'),
    answer: (id: number, allowed: boolean) => invoke<void>('live_answer', { id, allowed }),
    reply: (id: number, answer: LiveAnswer) => invoke<void>('live_reply', { id, answer }),
    onRequest: (callback: (request: LiveRequest) => void) => listen<LiveRequest>('live-request', ({ payload }) => callback(payload)),
    onState: (callback: (state: LiveState) => void) => listen<LiveState>('live-state', ({ payload }) => callback(payload)),
};

export function listenLiveLink(onState: (state: LiveState) => void, onRequest: (request: LiveRequest) => Promise<LiveAnswer>, ready: () => void) {
    let mounted = true;
    let queue = Promise.resolve();
    const subscriptions = [
        liveLinkApi.onState(state => { if (mounted) onState(state); }),
        liveLinkApi.onRequest(request => {
            queue = queue.then(async () => {
                if (!mounted) return;
                const answer = await onRequest(request);
                if (mounted) await liveLinkApi.reply(request.id, answer);
            }).catch(() => {});
        }),
    ];
    void Promise.all(subscriptions).then(() => { if (mounted) ready(); }).catch(() => {});
    return () => {
        mounted = false;
        for (const subscription of subscriptions) void subscription.then(unlisten => unlisten()).catch(() => {});
    };
}
