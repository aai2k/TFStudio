// Entry point: mounts the app shell into index.html, as the JavaScript app's renderer.js does.

import './globals.js';
import './styles.css';
import 'katex/dist/katex.min.css';
import { installElectronApi } from './backend/electronApi.ts';

installElectronApi();

const [{ getPalette }, { getLocale, getCurrentLocale }, { ErrorBoundary, AppFailedPage }, { initialTheme }, { App }, { createRoot }] = await Promise.all([
    import('./constants/colorPalettes.ts'),
    import('./constants/locales/index.js'),
    import('./components/ui/ErrorBoundary.js'),
    import('./utils/theme/appearance.ts'),
    import('./App.js'),
    import('react-dom/client'),
]);

declare const React: typeof import('react');
const { createElement: h } = React;

const root = createRoot(document.getElementById('root')!);
// A throw outside any window still blanks the page, so the shell gets a boundary of its own.
// Its theme and language come from the same cached preferences the first paint uses.
const shellPalette = getPalette(initialTheme());
const shellLocale = getLocale(getCurrentLocale());

function MainWindow() {
    React.useLayoutEffect(() => {
        const { electronAPI } = window as Window & { electronAPI?: { platform: string; windowReady?: () => void } };
        if (!electronAPI?.windowReady) return;
        // WebKitGTK pauses animation frames in a hidden window. Reveal it once
        // React has committed the shell or its error page so painting can start.
        if (electronAPI.platform === 'linux' && document.hidden) {
            electronAPI.windowReady();
            return;
        }
        requestAnimationFrame(() => requestAnimationFrame(() => electronAPI.windowReady?.()));
    }, []);

    return h(ErrorBoundary, {
        label: 'app',
        fallback: (error) => h(AppFailedPage, { error, c: shellPalette, t: shellLocale }),
    }, h(App));
}

root.render(h(MainWindow));
