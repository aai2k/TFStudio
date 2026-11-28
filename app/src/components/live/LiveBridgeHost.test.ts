import { createElement as h } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { DesignProvider } from '../../state/DesignContext.js';
import { LiveBridgeHost } from './LiveBridgeHost.js';
import { isAppHeld } from './appHold.js';
import type { LiveRequest, LiveState } from '../../backend/liveLink.js';

const bridge = vi.hoisted(() => ({ invoke: vi.fn(), listeners: new Map<string, (event: { payload: unknown }) => void>() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: bridge.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: async (event: string, callback: (event: { payload: unknown }) => void) => {
    bridge.listeners.set(event, callback);
    return () => bridge.listeners.delete(event);
} }));

function state(payload: LiveState) { bridge.listeners.get('live-state')!({ payload }); }
function request(payload: LiveRequest) { bridge.listeners.get('live-request')!({ payload }); }

it('holds the editor until an admitted file operation settles after Terminate', async () => {
    let finish!: (result: null) => void;
    const addItem = vi.fn(() => new Promise<null>(resolve => { finish = resolve; }));
    const removeItemForProgram = vi.fn();
    const props = {
        c: getPalette(), t: en, notify: vi.fn(), onReady: vi.fn(), available: true,
        store: { dirtyDesigns: {} } as Parameters<typeof LiveBridgeHost>[0]['store'],
        project: { folders: [{ id: 'Test', name: 'Test', items: [{ id: 'a', name: 'A' }] }],
            selectedFolder: null, addItem, removeItemForProgram } as unknown as Parameters<typeof LiveBridgeHost>[0]['project'],
    };
    bridge.invoke.mockImplementation(async (command: string) => {
        if (command === 'live_terminate') state({ interactive: false, programs: [], asks: [], session: null });
        return { open: false };
    });

    render(h(DesignProvider, null, h(LiveBridgeHost, props)));
    await waitFor(() => expect(props.onReady).toHaveBeenCalled());
    const base = { session: 1, deadline: Date.now() + 1000 };
    act(() => state({ interactive: true, programs: ['Python'], asks: [], session: 1 }));
    await act(async () => {
        request({ ...base, id: 1, method: 'add', params: {} });
        request({ ...base, id: 2, method: 'delete', params: { appDesignId: 'a' } });
    });
    expect(addItem).toHaveBeenCalledOnce();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.live.terminate })); });
    expect(isAppHeld()).toBe(true);
    expect(screen.getByText(en.live.finishing)).toBeTruthy();
    await act(async () => finish(null));
    expect(isAppHeld()).toBe(false);
    expect(removeItemForProgram).not.toHaveBeenCalled();
    expect(bridge.invoke).toHaveBeenCalledWith('live_reply', { id: 2, answer: { error: { code: 'off' } } });
});
