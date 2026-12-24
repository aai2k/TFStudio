import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

afterEach(cleanup);

it('disables workspace text selection by default and lets fields and results opt in', () => {
    const styles = readFileSync(join(import.meta.dirname, 'styles.css'), 'utf8');
    const { container } = render(<>
        <style>{styles}</style>
        <label>Wavelength<input type="number" /></label>
        <textarea readOnly />
        <div contentEditable />
        <pre>Output</pre>
        <code>Value</code>
        <table><tbody className="tf-copyable"><tr><td>12.5</td></tr></tbody></table>
    </>);
    expect(getComputedStyle(document.body).userSelect).toBe('none');
    for (const element of container.querySelectorAll('input, textarea, [contenteditable], pre, code, tbody')) {
        expect(getComputedStyle(element).userSelect).toBe('text');
    }
});
