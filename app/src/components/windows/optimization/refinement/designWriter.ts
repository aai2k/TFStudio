import { useSyncExternalStore, type RefObject } from 'react';

// A stopped solver may deliver its final record until another window takes over.
const writers = new Map<string, AbortController>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());
function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function busyInAnotherWindow(id: string, own: AbortController | null) {
    const writer = writers.get(id);
    return !!writer && writer !== own && !writer.signal.aborted;
}

export function useOtherRefinementWriter(id: string, own: RefObject<AbortController | null>) {
    return useSyncExternalStore(subscribe, () => busyInAnotherWindow(id, own.current));
}

export function claimRefinementWriter(id: string, controller: AbortController) {
    if (busyInAnotherWindow(id, null)) return null;
    writers.set(id, controller);
    controller.signal.addEventListener('abort', notify, { once: true });
    notify();
    const current = () => writers.get(id) === controller;
    const release = () => {
        controller.signal.removeEventListener('abort', notify);
        if (!current()) return;
        writers.delete(id);
        notify();
    };
    return { current, release };
}
