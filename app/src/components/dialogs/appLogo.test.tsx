import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import icon128 from '../../../src-tauri/icons/128x128.png';
import icon256 from '../../../src-tauri/icons/128x128@2x.png';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { ribbonDefaults } from '../ribbonLayout.js';
import { AboutDialog } from './AboutDialog.js';
import { WelcomeScreen } from './WelcomeScreen.js';

afterEach(cleanup);

it('uses the 128 px icon for Welcome to avoid large reductions in WebKit', () => {
    const { container } = render(<WelcomeScreen c={getPalette()} t={en} onClose={vi.fn()}
        ribbonStyle={ribbonDefaults.style} setRibbonStyle={vi.fn()} onOpenSample={vi.fn()} />);
    const logo = container.querySelector('img')!;
    expect(logo.style.width).toBe('64px');
    expect(logo.getAttribute('src')).toBe(icon128);
});

it('offers a higher density icon for the larger About logo', () => {
    const { getByAltText } = render(<AboutDialog c={getPalette()} t={en} onClose={vi.fn()} />);
    const logo = getByAltText('TFStudio');
    expect(logo.getAttribute('src')).toBe(icon128);
    expect(logo.getAttribute('srcset')).toBe(`${icon256} 2x`);
});
