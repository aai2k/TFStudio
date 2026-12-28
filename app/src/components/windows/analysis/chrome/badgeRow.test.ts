import { cleanup, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { BadgeRow } from './badgeRow.js';
import { useEnvironmentChoice } from './environmentChoice.js';

afterEach(cleanup);

function Footer({ design, evalBadge }: { design: ReturnType<typeof makeDefaultDesign>; evalBadge?: boolean }) {
    const environment = useEnvironmentChoice(design);
    return h(BadgeRow, { c: getPalette(), t: en, design, environment, evalBadge });
}

it('keeps space for the environment dropdown beside Eval when switching designs', () => {
    const plain = makeDefaultDesign();
    const wet = { ...plain, id: 'wet', environments: [{ id: 'base' }, { id: 'water' }] };
    const { rerender, container } = render(h(Footer, { design: wet }));
    const height = screen.getByRole('combobox').style.height;
    expect(parseFloat(height)).toBeGreaterThan(0);
    const badge = screen.getByText(/^Eval:/);
    rerender(h(Footer, { design: plain }));
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText(/^Eval:/)).toBe(badge);
    expect(badge.parentElement!.style.minHeight).toBe(height);

    rerender(h(Footer, { design: plain, evalBadge: false }));
    expect(container.firstChild).toBeNull();
});
