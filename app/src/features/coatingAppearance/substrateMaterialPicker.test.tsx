import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { initCatalogs } from '../../utils/materials/catalogManager.js';
import { SubstrateMaterialPicker } from './substrateMaterialPicker.js';

const w = en.coatingAppearance;
afterEach(cleanup);

it('opens, filters, and selects solid materials from the keyboard', async () => {
    initCatalogs();
    const user = userEvent.setup();
    const onChange = vi.fn();
    const props = { c: getPalette(), t: en, substrate: 'BK7', onChange };
    const { rerender } = render(<SubstrateMaterialPicker {...props} selection={null}/>);
    const trigger = screen.getByRole('button', { name: `${w.bodyMaterial} BK7 (Schott)` });
    const searchName = { name: en.materialPicker.searchPlaceholder };
    const search = () => screen.getByRole('textbox', searchName);

    await user.tab();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    await user.keyboard('{Enter}');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(search()));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox', searchName)).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(onChange).not.toHaveBeenCalled();

    await user.keyboard(' ');
    await waitFor(() => expect(document.activeElement).toBe(search()));
    await user.tab();
    await user.tab();
    const metals = screen.getByRole('button', { name: w.metals, pressed: false });
    expect(document.activeElement).toBe(metals);
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: w.metals, pressed: true })).toBe(metals);
    expect(screen.queryByText('Ge (Germanium)')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();

    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(search());
    await user.keyboard('Gold');
    expect(screen.getByText('Au (Gold)')).toBeTruthy();
    expect(screen.queryByText('Ag (Silver)')).toBeNull();
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ id: 'builtin:Au' });
    expect(screen.queryByRole('textbox', searchName)).toBeNull();
    expect(document.activeElement).toBe(trigger);

    rerender(<SubstrateMaterialPicker {...props} selection={{ id: 'builtin:Au' }}/>);
    expect(screen.getByRole('button', { name: `${w.bodyMaterial} Au (Gold)` })).toBe(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
});
