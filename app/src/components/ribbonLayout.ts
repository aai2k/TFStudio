import { ribbonLayouts, type RibbonLayout } from '../utils/theme/appearance.js';
export { readRibbonLayout, ribbonDefaults, type RibbonLayout } from '../utils/theme/appearance.js';
import type en from '../constants/locales/en.js';
import { observeResize } from './ui/observeResize.js';

declare const React: typeof import('react');

export function ribbonLayoutOptions(t: typeof en) {
    return ribbonLayouts.map(value => React.createElement('option', { key: value, value }, t.settings.ribbonLayouts[value]));
}

export function ribbonStyleOptions(t: typeof en) {
    return [
        ['colorful', t.settings.ribbonColorful],
        ['minimalist', t.settings.ribbonMinimalist],
        ['multicolor', t.settings.ribbonMulticolor],
    ].map(([value, label]) => React.createElement('option', { key: value, value }, label));
}

// Use the rendered labels so translations, font settings and environment commands count toward the fit.
function fitRibbon(bar: HTMLElement) {
    const columns = Array.from(bar.querySelectorAll<HTMLElement>('[data-command-stack="overflow"]'));
    for (const column of columns) column.removeAttribute('data-stacked');
    for (const column of columns.reverse()) {
        if (bar.scrollWidth <= bar.clientWidth) break;
        const row = column.parentElement!;
        const wide = row.offsetWidth;
        column.setAttribute('data-stacked', '');
        if (row.offsetWidth >= wide) column.removeAttribute('data-stacked');
    }
}

export function useRibbonFit(layout: RibbonLayout, tab: string, collapsed: boolean, t: typeof en) {
    const ref = React.useRef<HTMLDivElement>(null);
    React.useLayoutEffect(() => {
        const bar = ref.current;
        if (!bar || layout !== 'grouped' || tab !== 'analysis') return;
        const fit = () => fitRibbon(bar);
        fit();
        const observer = observeResize(bar, fit);
        document.fonts?.addEventListener('loadingdone', fit);
        return () => {
            observer?.disconnect();
            document.fonts?.removeEventListener('loadingdone', fit);
            for (const column of bar.querySelectorAll('[data-stacked]')) column.removeAttribute('data-stacked');
        };
    }, [layout, tab, collapsed, t]);
    return ref;
}
