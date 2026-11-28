// Entry point: mounts the app shell into index.html, as the JavaScript app's renderer.js does.

import './globals.js';
import './styles.css';
import 'katex/dist/katex.min.css';
import { installElectronApi } from './backend/electronApi.ts';

installElectronApi();

const [{ getPalette }, { getLocale, getCurrentLocale }, { ErrorBoundary, AppFailedPage }, { initialTheme }, { App }] = await Promise.all([
    import('./constants/colorPalettes.ts'),
    import('./constants/locales/index.js'),
    import('./components/ui/ErrorBoundary.js'),
    import('./utils/theme/appearance.ts'),
    import('./App.js'),
]);

declare const React: typeof import('react');
const { createElement: h } = React;
const { createRoot } = await import('react-dom/client');

const root = createRoot(document.getElementById('root')!);
// A throw outside any window still blanks the page, so the shell gets a boundary of its own.
// Its theme and language come from the same cached preferences the first paint uses.
const shellPalette = getPalette(initialTheme());
const shellLocale = getLocale(getCurrentLocale());
root.render(h(ErrorBoundary, {
    label: 'app',
    fallback: (error) => h(AppFailedPage, { error, c: shellPalette, t: shellLocale }),
}, h(App)));

// The window is made hidden; it is shown once the first frame of the page has been painted.
requestAnimationFrame(() => requestAnimationFrame(() => (window as Window & { electronAPI?: { windowReady?: () => void } }).electronAPI?.windowReady?.()));
