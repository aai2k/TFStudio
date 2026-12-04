import { describe, expect, it, vi } from 'vitest';
import { keyComboOf } from './tableKeyboard.js';

function keyEvent(key: string, modifiers: Partial<Parameters<typeof keyComboOf>[0]>) {
    return {
        key, code: '', ctrlKey: false, metaKey: false, shiftKey: false,
        altKey: false, target: null, preventDefault: vi.fn(), ...modifiers,
    };
}

describe('Merit Function table shortcuts', () => {
    it.each(['c', 'v', 'x', 'd'])('binds %s with Command or Control', key => {
        expect(keyComboOf(keyEvent(key, { metaKey: true }))).toBe(`Ctrl+${key}`);
        expect(keyComboOf(keyEvent(key, { ctrlKey: true }))).toBe(`Ctrl+${key}`);
    });

    it('uses the typed Latin character and falls back to the key position on other layouts', () => {
        expect(keyComboOf(keyEvent('C', { code: 'KeyJ', metaKey: true }))).toBe('Ctrl+c');
        expect(keyComboOf(keyEvent('с', { code: 'KeyC', ctrlKey: true }))).toBe('Ctrl+c');
    });

    it('leaves shifted and AltGr typing alone and keeps F2 bound to editing', () => {
        expect(keyComboOf(keyEvent('D', { shiftKey: true, metaKey: true }))).toBe('D');
        expect(keyComboOf(keyEvent('c', { altKey: true, ctrlKey: true }))).toBe('c');
        expect(keyComboOf(keyEvent('F2', {}))).toBe('Enter');
    });
});
