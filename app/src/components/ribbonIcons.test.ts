import { createElement as h, useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { getPalette } from '../constants/colorPalettes.ts';
import { getLocale } from '../constants/locales/index.js';
import { toolIcon } from './ribbonIcons.js';
import { iconColorForTool, makeTabs, Toolbar } from './Toolbar.js';
import { AppearancePane } from './dialogs/settings/AppearancePane.js';
import { TabIcon } from './docking/TabGroup.js';

const c = getPalette('Light');
const t = getLocale('en');

afterEach(cleanup);

it('gives both electric field tools their own full-size Analysis ribbon buttons', () => {
    const analysis = makeTabs(t).find(tab => tab.key === 'analysis')!;
    const buttons = analysis.groups.flatMap(group => group.columns)
        .flatMap(column => 'stack' in column ? [] : [column.id]);
    expect(buttons).toEqual(expect.arrayContaining(['efield', 'efield-map']));
});

it('supplies individually painted artwork for every ribbon command, including both environment arrows', () => {
    const commands = makeTabs(t, { number: 2, count: 3 }).flatMap(tab => tab.groups.flatMap(group => group.items));
    const monochrome = ['undo', 'redo', 'environment-previous', 'environment-next', 'preferences', 'history'];
    expect(commands.map(command => command.id)).toEqual(expect.arrayContaining(monochrome));
    const { container } = render(h('div', null, ...commands.map(({ id }) =>
        h('span', { key: id, 'data-tool': id }, toolIcon(id, 'multicolor', true)))));
    for (const cell of container.querySelectorAll('[data-tool]')) {
        const svg = cell.querySelector('svg.tf-multicolor-icon');
        expect(svg, cell.getAttribute('data-tool')!).toBeTruthy();
        const paints = Array.from(svg!.querySelectorAll('[stroke], [fill]'), part =>
            part.getAttribute('stroke') || part.getAttribute('fill'));
        if (monochrome.includes(cell.getAttribute('data-tool')!)) {
            expect(new Set(paints)).toEqual(new Set(['currentColor']));
        } else {
            expect(new Set(paints).size).toBeGreaterThan(1);
        }
    }
    const pillars = container.querySelectorAll('[data-tool="layer-thicknesses"] path[fill]');
    expect(new Set(Array.from(pillars, pillar => pillar.getAttribute('fill'))).size).toBe(4);
});

it('uses the same drawing for every command in Minimalist, Colorful and Multicolor', () => {
    const commands = makeTabs(t, { number: 2, count: 3 }).flatMap(tab => tab.groups.flatMap(group => group.items));
    const { container } = render(h('div', null, ...commands.map(({ id }) =>
        h('div', { key: id, 'data-tool': id }, ...['minimalist', 'colorful', 'multicolor'].map(style =>
            toolIcon(id, style, true))))));
    const geometry = (svg: SVGElement) => [...svg.querySelectorAll('path, circle, rect, line, polygon')].map(part =>
        [part.tagName, ...['d', 'cx', 'cy', 'r', 'x', 'y', 'width', 'height', 'x1', 'x2', 'y1', 'y2',
            'points', 'stroke-width', 'transform'].map(name => part.getAttribute(name))]);
    for (const cell of container.querySelectorAll('[data-tool]')) {
        const [minimalist, colorful, multicolor] = cell.querySelectorAll('svg');
        const reference = geometry(multicolor!);
        expect(reference.length, cell.getAttribute('data-tool')!).toBeGreaterThan(0);
        expect(geometry(minimalist!)).toEqual(reference);
        expect(geometry(colorful!)).toEqual(reference);
    }
});

it('keeps gradient references local to each full-size and docking icon', () => {
    const { container } = render(h('div', null, ...['color-eval', 'coating-appearance'].flatMap(id =>
        [toolIcon(id, 'multicolor', true), h(TabIcon, { toolId: id, ribbonStyle: 'multicolor', light: false })])));
    const seen = new Set<string>();
    for (const svg of container.querySelectorAll('svg')) {
        const local = Array.from(svg.querySelectorAll('defs [id]'), gradient => gradient.id);
        expect(local.length).toBeGreaterThan(0);
        for (const id of local) {
            expect(seen.has(id)).toBe(false);
            expect(svg.querySelector(`[fill="url(#${id})"]`)).toBeTruthy();
            seen.add(id);
        }
    }
    expect(container.querySelectorAll('svg[height="14"]')).toHaveLength(2);
});

function StylePicker() {
    const [ribbonStyle, setRibbonStyle] = useState('minimalist');
    return h('div', null,
        h(AppearancePane, { c, t, theme: 'Light', setTheme: () => {}, ribbonStyle, setRibbonStyle }),
        h(Toolbar, { c, t, ribbonStyle, onToolAction: () => {}, onMenuAction: () => {} }));
}

it('switches the same command and its search result between the three styles', () => {
    const { container } = render(h(StylePicker));
    const picker = screen.getByRole('combobox', { name: t.settings.ribbonStyle });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: t.toolbar.buttons['new-design'] } });
    const buttonIcon = () => container.querySelector('[data-tour="ribbon-button-new-design"] svg')!;
    expect(buttonIcon().classList.contains('tf-multicolor-icon')).toBe(false);
    fireEvent.change(picker, { target: { value: 'multicolor' } });
    expect(buttonIcon().classList.contains('tf-multicolor-icon')).toBe(true);
    expect(container.querySelector('.tf-ribbon-tabs .tf-multicolor-icon')).toBeTruthy();
    fireEvent.change(picker, { target: { value: 'colorful' } });
    expect(container.querySelector('.tf-multicolor-icon')).toBeNull();
    expect((buttonIcon().parentElement as HTMLElement).style.color).toBe(
        CSSColor(iconColorForTool('new-design', 'colorful')!));
    fireEvent.change(picker, { target: { value: 'minimalist' } });
    expect((buttonIcon().parentElement as HTMLElement).style.color).toBe('inherit');
});

function CSSColor(value: string) {
    const style = document.createElement('span').style;
    style.color = value;
    return style.color;
}
