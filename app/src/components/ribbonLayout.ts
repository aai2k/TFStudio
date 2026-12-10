import { ribbonLayouts, type RibbonLayout } from '../utils/theme/appearance.js';
export { readRibbonLayout, type RibbonLayout } from '../utils/theme/appearance.js';
import type en from '../constants/locales/en.js';
import { observeResize } from './ui/observeResize.js';

declare const React: typeof import('react');

export function ribbonLayoutOptions(t: typeof en) {
    return ribbonLayouts.map(value => React.createElement('option', { key: value, value }, t.settings.ribbonLayouts[value]));
}

// Use the rendered labels so translations, font settings and environment commands count toward the fit.
function fitRibbon(bar: HTMLElement) {
    const groups = Array.from(bar.children).filter((el): el is HTMLElement => el instanceof HTMLElement);
    for (const group of groups) group.removeAttribute('data-stacked');
    for (const group of groups.reverse()) {
        if (bar.scrollWidth <= bar.clientWidth) break;
        if (group.querySelectorAll('button').length < 3) continue;
        const wide = group.offsetWidth;
        group.setAttribute('data-stacked', '');
        if (group.offsetWidth >= wide) group.removeAttribute('data-stacked');
    }
}

export function useRibbonFit(layout: RibbonLayout, tab: string, collapsed: boolean, t: typeof en, environmentCount?: number) {
    const ref = React.useRef<HTMLDivElement>(null);
    React.useLayoutEffect(() => {
        const bar = ref.current;
        if (!bar || layout !== 'adaptive') return;
        const fit = () => fitRibbon(bar);
        fit();
        const observer = observeResize(bar, fit);
        document.fonts?.addEventListener('loadingdone', fit);
        return () => {
            observer?.disconnect();
            document.fonts?.removeEventListener('loadingdone', fit);
            for (const group of bar.children) group.removeAttribute('data-stacked');
        };
    }, [layout, tab, collapsed, t, environmentCount]);
    return ref;
}
