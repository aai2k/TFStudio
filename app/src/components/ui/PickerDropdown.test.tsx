import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { contrastRatio, getPalette } from '../../constants/colorPalettes.js';
import { PickerDropdown } from './PickerDropdown.js';

afterEach(cleanup);

function asHex(rgb: string) {
    return '#' + rgb.match(/\d+/g)!.map(channel => Number(channel).toString(16).padStart(2, '0')).join('');
}

it.each(['Light', 'Dark Gray'])('keeps selection, hover and keyboard focus distinct in %s', theme => {
    const c = getPalette(theme);
    const onChange = vi.fn();
    render(<PickerDropdown value="Zr" onChange={onChange} c={c} triggerLabel="Material" autoOpen
        search={() => [{ id: 'Zr', label: 'ZrO2P' }, { id: 'Si', label: 'SiO2P (extended)' }]}
        searchPlaceholder="Search" allLabel="All" emptyText="Empty" />);
    const selected = screen.getByText('ZrO2P').parentElement!;
    const other = screen.getByText('SiO2P (extended)').parentElement!;
    const tint = selected.style.backgroundColor;
    const background = other.style.backgroundColor;
    expect(background).not.toBe('transparent');
    expect(tint).not.toBe(background);
    fireEvent.mouseEnter(selected);
    expect(selected.style.backgroundColor).toBe(tint);
    fireEvent.mouseLeave(selected);
    fireEvent.mouseEnter(other);
    expect(other.style.backgroundColor).not.toBe(background);
    expect(other.style.backgroundColor).not.toBe(tint);
    expect(other.style.fontWeight).toBe('400');
    expect(contrastRatio(asHex(other.style.backgroundColor), c.bg)).toBeGreaterThan(contrastRatio(c.hover, c.bg));
    fireEvent.keyDown(screen.getByPlaceholderText('Search'), { key: 'ArrowDown' });
    expect(other.style.boxShadow).toContain('inset');
    expect(selected.style.backgroundColor).toBe(tint);
    fireEvent.mouseLeave(other);
    expect(other.style.backgroundColor).toBe(background);
    expect(other.style.fontWeight).toBe('400');
    fireEvent.click(other);
    expect(onChange).toHaveBeenCalledWith('Si');
});
