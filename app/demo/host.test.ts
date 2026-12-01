// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { installElectronApi } from './host.js';
import { mailUrl } from '../src/utils/coatingLibrary/share.js';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it('opens a browser mail draft and keeps other schemes out of the host', () => {
    vi.stubGlobal('electronAPI', undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    installElectronApi();
    const host = (window as unknown as { electronAPI: { openExternal: (url: string) => void } }).electronAPI;
    const draft = mailUrl(null);

    host.openExternal(draft);
    host.openExternal('https://example.test/');
    for (const denied of ['file:///tmp/file', 'javascript:alert(1)', 'mailto:', 'mailto://example.test/path', 'mailto:hi@example.test\n', 'invalid']) {
        host.openExternal(denied);
    }

    expect(click).toHaveBeenCalledTimes(1);
    expect((click.mock.contexts[0] as HTMLAnchorElement | undefined)?.href).toBe(draft);
    expect(open).toHaveBeenCalledExactlyOnceWith(new URL('https://example.test/'), '_blank', 'noopener,noreferrer');
});
