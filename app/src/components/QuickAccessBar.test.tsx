import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getLocale } from '../constants/locales/index.js';
import { QuickAccessBar } from './QuickAccessBar.js';

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('moves pinned commands between the bar and overflow in order as the available width changes', () => {
    let width = 80;
    let resize = () => {};
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    vi.stubGlobal('ResizeObserver', class {
        constructor(callback: () => void) { resize = callback; }
        observe() {}
        disconnect() {}
    });
    const onToolAction = vi.fn(), onMenuAction = vi.fn();
    const ids = ['new-design', 'save', 'optical-eval', 'welcome'];
    const { container } = render(<QuickAccessBar ids={ids} t={getLocale('en')}
        onToolAction={onToolAction} onMenuAction={onMenuAction} />);
    const row = container.querySelector<HTMLElement>('.tf-quick-access')!;
    expect(row.style.maxWidth).toBe('107px'); // Four 26px buttons and three gaps.
    const visible = () => [...container.querySelectorAll('.tf-quick-access > button')].map(button => button.getAttribute('title'));
    const words = getLocale('en').toolbar.tooltips;
    expect(visible()).toEqual([words['new-design'], words.save]);
    const more = screen.getByLabelText('More commands', { selector: 'summary' });
    fireEvent.click(more);
    const menu = screen.getByRole('group', { name: 'More commands' });
    expect(within(menu).getAllByRole('button').map(button => button.title)).toEqual([words['optical-eval'], words.welcome]);
    fireEvent.click(within(menu).getAllByRole('button')[1]!);
    expect(onMenuAction).toHaveBeenCalledWith('welcome');
    expect(container.querySelector('details')?.open).toBe(false);
    act(() => { width = 107; resize(); });
    expect(visible()).toEqual(ids.map(id => words[id as keyof typeof words]));
    expect(container.querySelector('details')).toBeNull();
    act(() => { width = 26; resize(); });
    expect(visible()).toEqual([]);
    fireEvent.click(screen.getByLabelText('More commands', { selector: 'summary' }));
    fireEvent.click(screen.getByRole('button', { name: 'T/R/A' }));
    expect(onToolAction).toHaveBeenCalledWith('optical-eval');
});
