import { useRibbonFit, ribbonDefaults, type RibbonLayout } from './ribbonLayout.js';
import './ribbonLayout.css';
import APP_ICON from '../../src-tauri/icons/32x32.png';
import { toolIcon } from './ribbonIcons.js';
import { useUpdate } from './ui/UpdateContext.js';
import { listenForDismiss } from './ui/ownerWindow.js';
import { settingsCategoryIds } from './dialogs/settings/categories.js';
import { environmentGroup, useRibbonEnvironment } from './ribbonEnvironments.js';
import { isToolAvailable, useToolAvailability } from './toolAvailability.js';
import type { CSSProperties, ReactNode, MouseEvent as ReactMouseEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { useAppSettings } from '../hooks/useAppSettings.js';
import type { electronApi } from '../backend/electronApi.js';

declare const React: typeof import('react');
type Settings = ReturnType<typeof useAppSettings>;
type Colors = Settings['c'];
type Locale = Settings['t'];
export type RibbonItem = { id: string; label: string; title: string; action?: string; disabled: boolean };
type CommandStack = { stack: 'always' | 'overflow'; items: RibbonItem[] };
type RibbonGroupModel = { key: string; label: string; items: RibbonItem[]; columns: (RibbonItem | CommandStack)[] };
type RibbonTab = { key: string; label: string; groups: RibbonGroupModel[] };
type SearchHit = RibbonItem & { rank: number; tabKey: string; tabLabel: string };
type MenuItem = { type?: 'sep'; label?: string; action?: string; shortcut?: string; children?: MenuItem[] };
type Host = Window & { electronAPI?: Partial<Pick<typeof electronApi, 'toggleDevTools'>> };

const { createElement: h, useState, useRef, useEffect } = React;

// ── Per-family signature colors (the "colorful" ribbon mode) ──────
// One hue per tool family; used to tint icons in colorful mode and the mini
// icons in the docking tabs, so a tool keeps its color wherever it appears.
// Chosen to read on both dark and light themes.
export const GROUP_COLORS = {
    file:         '#4a90e2',  // blue
    edit:         '#7c8aa5',  // slate
    design:       '#1abc9c',  // teal
    analysis:     '#46b450',  // green
    optimization: '#e8943a',  // amber
    simulation:   '#a472d8',  // purple
    'data-exchange': '#cf5fa0', // rose, import/export hub
    information:  '#9aa0a8',  // gray
};

// toolId → family key (locale-independent). A tool's family is what kind of
// tool it is, which is not always the ribbon tab it is filed under.
const TOOL_GROUP: Record<string, keyof typeof GROUP_COLORS> = {
    'new-design': 'file', 'open-project': 'file', 'import-designs': 'file', 'save': 'file', 'save-as': 'file',
    'undo': 'edit', 'redo': 'edit', 'history': 'edit',
    'design-editor': 'design', 'material-editor': 'design', 'coating-library': 'design',
    'specification': 'design', 'stack-formula': 'design', 'edge-filter': 'design',
    'environments': 'design', 'environment-previous': 'design', 'environment-next': 'design',
    'preferences': 'information',
    'optical-eval': 'analysis', 'color-eval': 'analysis', 'coating-appearance': 'analysis', 'admittance': 'analysis', 'efield': 'analysis',
    'ellipsometry': 'analysis', 'gd-gdd': 'analysis', 'pulse-analysis': 'analysis', 'material-dispersion': 'analysis', 'ri-profiler': 'analysis', 'layer-thicknesses': 'analysis', 'integral-values': 'analysis',
    'plot-engine': 'analysis', 'error-analysis': 'analysis', 'sensitivity': 'analysis', 'turning-point-monitoring-sensitivity': 'analysis',
    'wavelength-angle-map': 'analysis', 'efield-map': 'analysis',
    'inhomogeneities': 'analysis', 'systematic-dev': 'analysis', 'roughness': 'analysis',
    'stress': 'analysis', 'antireflection-limit': 'analysis', 'tilted-admittances': 'analysis',
    'merit-function': 'optimization', 'refinement': 'optimization', 'needle': 'optimization',
    'needle-manual': 'optimization', 'gradual': 'optimization', 'structural': 'optimization',
    'variator': 'optimization', 'design-cleaner': 'optimization', 'filter-design': 'optimization',
    'script-console': 'optimization', 'interactive': 'optimization',
    'bbm-simulator': 'simulation', 'mono-simulator': 'simulation', 'monitor-worksheet': 'simulation',
    'process-sim': 'simulation',
    'zemax-coatings': 'data-exchange', 'spectrum-exchange': 'data-exchange', 'measured-ellipsometry': 'data-exchange',
    'codev-coatings': 'data-exchange',
    'batch-measurements': 'data-exchange', 'nk-characterization': 'data-exchange',
    'report-gen': 'information', 'help-docs': 'information',
    'welcome': 'information', 'tutorials': 'information',
    'about': 'information', 'check-updates': 'information',
};

export function iconColorForTool(id: string, ribbonStyle: string) {
    const group = TOOL_GROUP[id];
    return group && ribbonStyle === 'colorful' ? GROUP_COLORS[group] : null;
}


// ── Ribbon tabs (locale-driven) ───────────────────────────────────────────────
//
// Four tabs in the order a design is worked on: build it, look at it, optimize
// it, take it to the coating plant. The title bar repeats New/Open/Save/Undo/Redo
// as a quick-access strip so those never cost a tab switch, but they stay on the
// Design tab too, where anyone looking for them will look first.

export const RIBBON_TABS = ['setup', 'analysis', 'optimization', 'production', 'help'];

// `environment` places the current environment of a design with more than
// one (ribbonEnvironments.js), for the Environment group.
export function makeTabs(t: Locale, environment: { number: number; count: number } | null = null, available = isToolAvailable): RibbonTab[] {
    const tb = t.toolbar;
    // Most buttons open a tool. A few run an application action instead (the
    // welcome tour, the tutorials, About, an update check); those carry the
    // action and are routed to the same handler the application menu uses.
    const btn = (id: string, action?: string): RibbonItem => ({
        id, label: (tb.buttons as Record<string, string>)[id]!, title: (tb.tooltips as Record<string, string>)[id]!, action,
        disabled: !available(id, action),
    });
    const stack = (when: CommandStack['stack'], ...ids: string[]): CommandStack => ({
        stack: when, items: ids.map(id => btn(id)),
    });
    const grp = (key: keyof typeof tb.groups, ids: (string | [string, string] | CommandStack)[]): RibbonGroupModel => {
        const columns = ids.map(id => typeof id === 'string' ? btn(id) : Array.isArray(id) ? btn(id[0], id[1]) : id);
        return { key, label: tb.groups[key], columns, items: columns.flatMap(column => 'stack' in column ? column.items : [column]) };
    };
    return [
        {
            key: 'setup', label: tb.tabs.setup, groups: [
                grp('project',     ['new-design', 'open-project', 'import-designs', 'save', 'save-as']),
                grp('edit',        ['preferences', stack('always', 'undo', 'redo', 'history')]),
                grp('design',      ['design-editor', 'material-editor', 'coating-library', 'specification', 'stack-formula', 'edge-filter']),
                environmentGroup(tb, btn, environment),
            ]
        },
        {
            key: 'analysis', label: tb.tabs.analysis, groups: [
                grp('general',   ['optical-eval', 'wavelength-angle-map', stack('always', 'color-eval', 'coating-appearance'), 'integral-values',
                                  'admittance', 'efield', 'efield-map', stack('overflow', 'ri-profiler', 'layer-thicknesses'), 'plot-engine']),
                grp('phase',     [stack('overflow', 'gd-gdd', 'pulse-analysis', 'material-dispersion'), 'ellipsometry']),
                grp('tolerance', ['error-analysis', stack('always', 'sensitivity', 'turning-point-monitoring-sensitivity', 'systematic-dev'),
                                  stack('always', 'inhomogeneities', 'roughness'), 'stress']),
                grp('miscellaneous', [stack('always', 'antireflection-limit', 'tilted-admittances')]),
            ]
        },
        {
            key: 'optimization', label: tb.tabs.optimization, groups: [
                grp('refinement', ['merit-function', 'refinement', 'variator']),
                grp('synthesis',  ['needle', 'needle-manual', 'gradual', 'structural', 'filter-design']),
                grp('cleanup',    ['design-cleaner']),
                grp('scripts',    ['script-console', 'interactive']),
            ]
        },
        {
            key: 'production', label: tb.tabs.production, groups: [
                grp('monitoring', ['bbm-simulator', 'mono-simulator', 'monitor-worksheet', 'process-sim']),
                grp('measured',   ['spectrum-exchange', 'measured-ellipsometry', 'batch-measurements', 'nk-characterization']),
                grp('exchange',   ['zemax-coatings', 'codev-coatings', 'report-gen']),
            ]
        },
        {
            key: 'help', label: tb.tabs.help, groups: [
                grp('guides', [['welcome', 'welcome'], ['tutorials', 'tutorials'], 'help-docs']),
                grp('about',  [['about', 'about'], ['check-updates', 'check-updates']]),
            ]
        },
    ];
}

// ── Application and help menus ────────────────────────────────────────────────
//
// The former File and Edit menus are gone: every entry they carried is a ribbon
// button or a quick-access button. What is left needs a menu, and sits behind
// the logo button (application) and the ? button (help) on the tab strip. The
// Reload, DevTools and the experimental Deep Synthesis window are available
// when development tools are enabled. Preferences lists the settings panes.

export function appMenuItems(t: Locale, devAllowed: boolean, gamesUnlocked: boolean): MenuItem[] {
    return [
        { label: t.menu.layoutFilterDesign, action: 'layout-filter-design', shortcut: 'Ctrl+1' },
        { label: t.menu.layoutFullAnalysis, action: 'layout-full-analysis' },
        { label: t.menu.layoutSynthesis,    action: 'layout-synthesis' },
        { label: t.menu.saveLayout,         action: 'layout-save' },
        { label: t.menu.restoreLayout,      action: 'layout-restore' },
        { type: 'sep' },
        { label: t.menu.toggleFullscreen, action: 'toggleFullscreen', shortcut: 'F11' },
        // Offered only once it has been found. See AboutDialog.
        ...(gamesUnlocked ? [
            { label: t.menu.games, action: 'tool:games', shortcut: 'Ctrl+G' },
        ] : []),
        ...(devAllowed ? [
            { label: t.menu.reload,         action: 'reload',          shortcut: 'Ctrl+R' },
            { label: t.menu.toggleDevTools, action: 'toggle-devtools', shortcut: 'Ctrl+Shift+I' },
            { label: t.menu.deepSynthesis, action: 'tool:deep-synthesis' },
        ] : []),
        { type: 'sep' },
        {
            label: t.settings.title,
            children: settingsCategoryIds().map(id => ({ label: (t.settings.categories as Record<string, string>)[id], action: `preferences:${id}` })),
        },
    ];
}

// Window-level actions have no renderer state to change, so they are handled
// here; everything else is forwarded.
function runMenuAction(action: string, onMenuAction: (action: string) => void) {
    if (action === 'reload')          { window.location.reload(); return; }
    if (action === 'toggle-devtools') { (window as Host).electronAPI?.toggleDevTools?.(); return; }
    if (action === 'toggleFullscreen') {
        document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
        return;
    }
    onMenuAction?.(action);
}

// ── Ribbon button ─────────────────────────────────────────────────────────────

function RibbonBtn({ id, label, title, active, disabled, c, onClick, ribbonStyle }: { id: string; label: string; title: string; active: boolean; disabled: boolean; c: Colors; onClick: () => void; ribbonStyle: string }) {
    const [hov, setHov] = useState(false);
    const icon = toolIcon(id, ribbonStyle, c.light);
    const iconTint = disabled ? c.textDim : iconColorForTool(id, ribbonStyle);
    return h('button', {
        className: 'tf-ribbon-command',
        'data-icon-style': ribbonStyle,
        title: title || label,
        disabled: !!disabled,
        onClick,
        // Tutorial steps point at a ribbon button by this anchor.
        'data-tour': `ribbon-button-${id}`,
        onMouseEnter: () => setHov(true),
        onMouseLeave: () => setHov(false),
        style: {
            border: 'none', borderRadius: 3,
            backgroundColor: active  ? c.accent + '30'
                           : hov     ? c.hover
                           : 'transparent',
            color: disabled ? c.textDim : active ? c.accent : c.text,
            cursor: disabled ? 'default' : 'pointer',
            fontSize: 10, fontFamily: 'system-ui, -apple-system, sans-serif',
            lineHeight: 1,
            outline: 'none', flexShrink: 0,
            transition: 'background-color 0.1s'
        }
    },
        h('span', {
            style: {
                display: 'flex',
                color: iconTint || 'inherit',
                transition: 'color 0.1s, filter 0.1s'
            }
        }, icon || h('div', { style: { width: 20, height: 20 } })),
        h('span', { style: { whiteSpace: 'nowrap' } }, label)
    );
}

// ── Menu button (logo / help) with its popup ──────────────────────────────────

// The panel a menu or a submenu is drawn on, its top left corner at x, y.
const menuPanelStyle = (c: Colors, x: number, y: number, minWidth: number): CSSProperties => ({
    position: 'fixed', left: x, top: y, zIndex: 10000,
    backgroundColor: c.panel, border: `1px solid ${c.border}`,
    borderRadius: 5, boxShadow: '0 6px 18px rgba(0,0,0,0.35)',
    minWidth, padding: 4
});

// `active` keeps a row lit while the submenu it opened is showing.
function MenuRow({ c, onClick, onEnter, active, children }: { c: Colors; onClick: (e: ReactMouseEvent<HTMLDivElement>) => void; onEnter?: (e: ReactMouseEvent<HTMLDivElement>) => void; active?: boolean; children?: ReactNode }) {
    return h('div', {
        onClick,
        style: {
            padding: '6px 12px', fontSize: 13, color: c.text,
            cursor: 'pointer', borderRadius: 4,
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            backgroundColor: active ? c.hover : 'transparent'
        },
        onMouseEnter: (e: ReactMouseEvent<HTMLDivElement>) => { e.currentTarget.style.backgroundColor = c.hover; onEnter?.(e); },
        onMouseLeave: (e) => { if (!active) e.currentTarget.style.backgroundColor = 'transparent'; }
    }, children);
}

// An item with `children` runs nothing itself: hovering or clicking it opens
// them in a submenu to its right, and hovering another row closes it.
export function MenuButton({ c, items, title, tourId, onAction, align = 'left', width = 230, children }: { c: Colors; items: MenuItem[]; title: string; tourId?: string; onAction: (action: string) => void; align?: 'left' | 'right'; width?: number; children?: ReactNode }) {
    const [open, setOpen] = useState(false);
    const [sub, setSub] = useState<{ index: number; x: number; y: number } | null>(null);
    const [pos, setPos] = useState({ x: 0, y: 0 });
    const wrapRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        return listenForDismiss(wrapRef.current, {
            mousedown: e => { if (!wrapRef.current?.contains(e.target as Node)) setOpen(false); },
            keydown: e => { if ((e as KeyboardEvent).key === 'Escape') setOpen(false); },
        });
    }, [open]);

    const toggle = () => {
        if (!open && wrapRef.current) {
            const r = wrapRef.current.getBoundingClientRect();
            setPos({ x: align === 'right' ? r.right - width : r.left, y: r.bottom });
        }
        setSub(null);
        setOpen(o => !o);
    };

    const pick = (action?: string) => { setOpen(false); if (action) onAction(action); };
    // The submenu's panel starts just past the menu's border, with its first
    // row level with the row that opened it.
    const openSub = (i: number) => (e: ReactMouseEvent<HTMLDivElement>) => {
        const r = e.currentTarget.getBoundingClientRect();
        setSub({ index: i, x: r.right + 5, y: r.top - 5 });
    };
    const closeSub = () => setSub(null);
    const shortcut = (item: MenuItem) => item.shortcut && h('span', { style: { color: c.textDim, fontSize: 11, marginLeft: 24 } }, item.shortcut);
    const actionRow = (item: MenuItem, key: number, onEnter?: (e: ReactMouseEvent<HTMLDivElement>) => void) => h(MenuRow, { key, c, onEnter, onClick: () => pick(item.action) },
        h('span', null, item.label),
        shortcut(item)
    );
    const subRow = (item: MenuItem, i: number) => h(MenuRow, { key: i, c, active: sub?.index === i, onEnter: openSub(i), onClick: openSub(i) },
        h('span', null, item.label),
        h('span', { className: 'tf-caret', style: { transform: 'rotate(-90deg)', marginLeft: 24 } })
    );

    return h('div', {
        ref: wrapRef,
        'data-tour': tourId || undefined,
        style: { position: 'relative', flexShrink: 0, WebkitAppRegion: 'no-drag' }
    },
        h('button', {
            onClick: toggle,
            title,
            style: {
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4,
                height: '100%', padding: '0 8px',
                border: 'none', borderRadius: 3,
                backgroundColor: open ? c.hover : 'transparent',
                color: c.text, cursor: 'pointer', outline: 'none',
                fontSize: 13, fontFamily: 'system-ui, -apple-system, sans-serif'
            },
            onMouseEnter: (e) => { e.currentTarget.style.backgroundColor = c.hover; },
            onMouseLeave: (e) => { if (!open) e.currentTarget.style.backgroundColor = 'transparent'; }
        }, children),
        open && h('div', { style: menuPanelStyle(c, pos.x, pos.y + 2, width) }, items.map((item, i) =>
            item.type === 'sep' ? h('div', { key: i, style: { height: 1, backgroundColor: c.border, margin: '3px 8px' } })
            : item.children     ? subRow(item, i)
            :                     actionRow(item, i, closeSub)
        )),
        open && sub && h('div', { style: menuPanelStyle(c, sub.x, sub.y, 160) },
            items[sub.index]?.children?.map((child, j) => actionRow(child, j))
        )
    );
}

// ── Ribbon group (buttons + labeled footer) ───────────────────────────────────

function RibbonGroup({ label, children, c, isLast }: { label: string; children?: ReactNode; c: Colors; isLast: boolean }) {
    return h('div', {
        style: {
            display: 'flex', flexDirection: 'column',
            borderRight: isLast ? 'none' : `1px solid ${c.border}`,
            paddingRight: isLast ? 0 : 6,
            marginRight: isLast ? 0 : 6,
            flexShrink: 0
        }
    },
        h('div', {
            className: 'tf-ribbon-commands'
        }, children),
        // The group is as wide as its buttons and no wider. `width: 0` keeps the
        // label out of that measurement, `minWidth: 100%` then stretches it back
        // over the buttons, so a long name wraps to a second line instead of
        // padding the whole ribbon out sideways.
        h('div', {
            style: {
                width: 0, minWidth: '100%', boxSizing: 'border-box',
                textAlign: 'center', fontSize: 9,
                color: c.textDim, paddingTop: 3, paddingBottom: 2,
                borderTop: `1px solid ${c.border}`,
                letterSpacing: '0.04em', textTransform: 'uppercase',
                userSelect: 'none', lineHeight: 1.2,
                maxHeight: 24, overflow: 'hidden'
            }
        }, label)
    );
}

// ── Ribbon search ─────────────────────────────────────────────────────────────
//
// Forty-odd tools across four tabs means knowing which tab a tool is on before
// you can reach it. Typing its name finds it wherever it lives, and the result
// says which tab it came from so the next time you go straight there.

// Ranked matches for `query` across every tab. A label that starts with the
// query beats one that merely contains it, which beats a tooltip match, so the
// tool someone is typing the name of comes first.
export function searchRibbon(tabs: RibbonTab[], query: string) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const hits: SearchHit[] = [];
    for (const tab of tabs) {
        for (const group of tab.groups) {
            for (const item of group.items) {
                const label = (item.label || '').toLowerCase();
                const title = (item.title || '').toLowerCase();
                let rank = -1;
                if (label.startsWith(q)) rank = 0;
                else if (label.includes(q)) rank = 1;
                else if (item.id.includes(q)) rank = 2;
                else if (title.includes(q)) rank = 3;
                if (rank >= 0) hits.push({ ...item, rank, tabKey: tab.key, tabLabel: tab.label });
            }
        }
    }
    return hits.sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label)).slice(0, 8);
}

function RibbonSearch({ c, t, tabs, ribbonStyle, onPick }: { c: Colors; t: Locale; tabs: RibbonTab[]; ribbonStyle: string; onPick: (hit: SearchHit) => void }) {
    const [query, setQuery] = useState('');
    const [open, setOpen] = useState(false);
    const [cursor, setCursor] = useState(0);
    const wrapRef = useRef<HTMLDivElement>(null);

    const hits = open ? searchRibbon(tabs, query) : [];

    useEffect(() => { setCursor(0); }, [query]);

    useEffect(() => {
        if (!open) return;
        return listenForDismiss(wrapRef.current, {
            mousedown: e => { if (!wrapRef.current?.contains(e.target as Node)) setOpen(false); },
        });
    }, [open]);

    const choose = (hit: SearchHit | undefined) => {
        if (!hit || hit.disabled) return;
        setQuery('');
        setOpen(false);
        onPick(hit);
    };

    const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Escape') { setQuery(''); setOpen(false); e.currentTarget.blur(); return; }
        if (!hits.length) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); setCursor(i => (i + 1) % hits.length); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor(i => (i - 1 + hits.length) % hits.length); }
        else if (e.key === 'Enter') { e.preventDefault(); choose(hits[cursor]); }
    };

    // Same shape as the explorer's search box: magnifier, field, clear button.
    return h('div', {
        ref: wrapRef,
        style: {
            position: 'relative',
            // The strip stretches its children, so the box has to centre itself
            // or it sits against the top border.
            display: 'flex', alignItems: 'center',
            flexShrink: 1, minWidth: 110, maxWidth: 240, width: 240,
            WebkitAppRegion: 'no-drag',
        }
    },
        h('div', {
            style: {
                display: 'flex', alignItems: 'center', gap: 5, width: '100%',
                padding: '0 6px', height: 22, boxSizing: 'border-box',
                backgroundColor: c.field, border: `1px solid ${c.border}`,
                borderRadius: 4, color: c.textDim,
            }
        },
            h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', style: { flexShrink: 0 } },
                h('circle', { cx: 7, cy: 7, r: 4, stroke: 'currentColor', strokeWidth: 1.3 }),
                h('path', { d: 'M10 10l3 3', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' })),
            h('input', {
                value: query,
                type: 'search',
                className: 'tfs-search',
                placeholder: t.toolbar.searchPlaceholder,
                'aria-label': t.toolbar.searchPlaceholder,
                onChange: (e) => { setQuery(e.target.value); setOpen(true); },
                onFocus: () => setOpen(true),
                onKeyDown,
                style: {
                    flex: 1, minWidth: 0, border: 'none', outline: 'none', padding: 0,
                    backgroundColor: 'transparent', color: c.text, fontSize: 12,
                    fontFamily: 'system-ui, -apple-system, sans-serif',
                }
            }),
            query && h('span', {
                onClick: () => { setQuery(''); setOpen(false); },
                title: t.toolbar.clearSearch,
                style: {
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    width: 14, height: 14, flexShrink: 0, cursor: 'pointer', color: c.textDim,
                }
            },
                h('svg', { width: 11, height: 11, viewBox: '0 0 16 16', fill: 'none' },
                    h('path', { d: 'M4 4l8 8M12 4l-8 8', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' })))
        ),

        open && hits.length > 0 && h('div', {
            style: {
                position: 'absolute', top: 26, right: 0, zIndex: 10000,
                minWidth: 280, maxWidth: 360,
                background: c.panel, border: `1px solid ${c.border}`,
                borderRadius: 5, boxShadow: '0 6px 18px rgba(0,0,0,0.35)', padding: 4,
            }
        }, hits.map((hit, i) =>
            h('button', {
                key: hit.id, className: 'tf-ribbon-search-hit', type: 'button', tabIndex: -1, disabled: hit.disabled,
                onMouseEnter: () => setCursor(i),
                onMouseDown: (e) => e.preventDefault(),
                onClick: () => choose(hit),
                title: hit.title,
                style: {
                    display: 'flex', alignItems: 'center', gap: 9,
                    padding: '6px 9px', borderRadius: 4, width: '100%', border: 'none', textAlign: 'start',
                    background: i === cursor ? c.hover : 'transparent',
                    color: c.text, fontSize: 12.5,
                    fontFamily: 'system-ui, -apple-system, sans-serif',
                }
            },
                h('span', { style: { display: 'flex', flexShrink: 0, width: 20, color: iconColorForTool(hit.id, ribbonStyle) || 'inherit' } },
                    toolIcon(hit.id, ribbonStyle, c.light)),
                h('span', { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, hit.label),
                h('span', { style: { color: c.textDim, fontSize: 10.5, flexShrink: 0 } }, hit.tabLabel)
            )
        ))
    );
}

// ── Tab button ────────────────────────────────────────────────────────────────

// `tour` is the tab's `data-tour` anchor, for a tutorial step that sends the
// user to a button on another tab.
function TabBtn({ label, active, c, tour, onMouseDown, onClick, onDoubleClick }: { label: string; active: boolean; c: Colors; tour: string; onMouseDown: (e: ReactMouseEvent<HTMLButtonElement>) => void; onClick: () => void; onDoubleClick: () => void }) {
    const [hov, setHov] = useState(false);
    return h('button', {
        onMouseDown, onClick, onDoubleClick, 'data-tour': tour,
        onMouseEnter: () => setHov(true),
        onMouseLeave: () => setHov(false),
        style: {
            height: '100%', padding: '0 14px',
            border: 'none', borderBottom: `2px solid ${active ? c.accent : 'transparent'}`,
            backgroundColor: active ? c.panel : hov ? c.hover : 'transparent',
            color: active ? c.accent : c.text,
            fontSize: 12.5, fontWeight: active ? 600 : 400,
            fontFamily: 'system-ui, -apple-system, sans-serif',
            cursor: 'pointer', outline: 'none', flexShrink: 0,
            WebkitAppRegion: 'no-drag'
        }
    }, label);
}

// ── Ribbon ────────────────────────────────────────────────────────────────────

// Renderer-local UI state: which tab was last used and whether the ribbon body
// is collapsed. Kept out of settings.json because it is per-window chrome, not a
// preference the user configures.
const TAB_KEY = 'tfstudio-ribbon-tab';
const COLLAPSE_KEY = 'tfstudio-ribbon-collapsed';

const readTab = () => {
    try {
        const v = localStorage.getItem(TAB_KEY);
        return v && RIBBON_TABS.includes(v) ? v : 'setup';
    } catch (_) { return 'setup'; }
};
const readCollapsed = () => {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch (_) { return false; }
};

export function useRibbonCommands(t: Locale, onToolAction: (id: string) => void, onMenuAction: (id: string) => void) {
    const ribbonEnvironment = useRibbonEnvironment();
    const available = useToolAvailability();
    const tabs = makeTabs(t, ribbonEnvironment.environment, available);
    const update = useUpdate();
    const ribbonActions: Record<string, () => void> = { 'check-updates': () => update?.onBadgeClick?.(), ...ribbonEnvironment.actions };
    const runAction = (action: string) => {
        const ribbonAction = ribbonActions[action];
        if (ribbonAction) { ribbonAction(); return; }
        runMenuAction(action, onMenuAction);
    };
    const runCommand = (item: RibbonItem) => item.action ? runAction(item.action) : onToolAction(item.id);
    return { tabs, runAction, runCommand };
}

export function Toolbar({ c, onToolAction, onMenuAction, t, devAllowed = true, ribbonStyle = ribbonDefaults.style, ribbonLayout = ribbonDefaults.layout, gamesUnlocked = false }: { c: Colors; onToolAction: (id: string) => void; onMenuAction: (action: string) => void; t: Locale; devAllowed?: boolean; ribbonStyle?: string; ribbonLayout?: RibbonLayout; gamesUnlocked?: boolean }) {
    const { tabs, runAction, runCommand } = useRibbonCommands(t, onToolAction, onMenuAction);

    const [activeTab, setActiveTab] = useState(readTab);
    const [collapsed, setCollapsed] = useState(readCollapsed);
    // Collapse-on-double-click has to know whether the ribbon was already open
    // when the click sequence started, since the first click of the pair expands
    // a collapsed ribbon.
    const wasCollapsed = useRef(false);

    useEffect(() => { try { localStorage.setItem(TAB_KEY, activeTab); } catch (_) {} }, [activeTab]);
    useEffect(() => { try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); } catch (_) {} }, [collapsed]);

    // The guided tour steps through tabs it does not own; it asks for one by
    // dispatching this event rather than reaching into ribbon state.
    useEffect(() => {
        const onRequest = (e: Event) => {
            if (!(e instanceof CustomEvent) || typeof e.detail !== 'string' || !RIBBON_TABS.includes(e.detail)) return;
            setActiveTab(e.detail);
            setCollapsed(false);
        };
        window.addEventListener('tfstudio:ribbon-tab', onRequest);
        return () => window.removeEventListener('tfstudio:ribbon-tab', onRequest);
    }, []);

    const tab = tabs.find(x => x.key === activeTab) || tabs[0]!;

    const barRef = useRibbonFit(ribbonLayout, tab.key, collapsed, t);

    const chevron = h('svg', { width: 12, height: 12, viewBox: '0 0 12 12', fill: 'none' },
        h('path', {
            d: collapsed ? 'M2.5 4.5L6 8l3.5-3.5' : 'M2.5 7.5L6 4l3.5 3.5',
            stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round'
        })
    );

    const renderCommand = (b: RibbonItem) => h(RibbonBtn, {
        key: b.id, id: b.id, label: b.label, title: b.title,
        active: false, disabled: b.disabled, c,
        ribbonStyle,
        onClick: () => runCommand(b),
    });

    return h('div', { style: { display: 'flex', flexDirection: 'column', flexShrink: 0 } },
        // Tab strip. Empty space stays draggable so the window keeps a grab area
        // beyond the 32px title bar.
        h('div', {
            className: 'tf-ribbon-tabs',
            'data-tauri-drag-region': 'true',
            style: {
                display: 'flex', alignItems: 'stretch',
                height: 30, minHeight: 30,
                backgroundColor: c.bg,
                borderBottom: `1px solid ${c.border}`,
                padding: '0 6px', gap: 2, userSelect: 'none', WebkitUserSelect: 'none',
                WebkitAppRegion: 'drag'
            }
        },
            h(MenuButton, {
                c,
                items: appMenuItems(t, devAllowed, gamesUnlocked),
                title: 'TFStudio',
                onAction: runAction,
                width: 240,
            },
                h('img', { src: APP_ICON, alt: '', style: { width: 18, height: 18, objectFit: 'contain' } }),
                h('span', { style: { fontSize: 15, opacity: 0.9, lineHeight: 1 } }, '▾')
            ),

            h('div', { 'data-tauri-drag-region': 'true', style: { width: 1, backgroundColor: c.border, margin: '6px 4px' } }),

            tabs.map(x => h(TabBtn, {
                key: x.key,
                label: x.label,
                active: x.key === activeTab,
                c, tour: `ribbon-tab-${x.key}`,
                onMouseDown: (e) => { if (e.detail === 1) wasCollapsed.current = collapsed; },
                onClick: () => { setActiveTab(x.key); if (collapsed) setCollapsed(false); },
                onDoubleClick: () => { if (!wasCollapsed.current && x.key === activeTab) setCollapsed(true); },
            })),

            h('div', { 'data-tauri-drag-region': 'true', style: { flex: 1, minWidth: 8 } }),

            h(RibbonSearch, {
                c, t, tabs, ribbonStyle,
                // Run the tool, and move to its tab so the button it came from
                // is where the eye lands next.
                onPick: (hit) => {
                    setActiveTab(hit.tabKey);
                    setCollapsed(false);
                    runCommand(hit);
                },
            }),

            h('button', {
                onClick: () => setCollapsed(v => !v),
                title: collapsed ? t.toolbar.expandRibbon : t.toolbar.collapseRibbon,
                style: {
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    width: 28, border: 'none', borderRadius: 3,
                    backgroundColor: 'transparent', color: c.textDim,
                    cursor: 'pointer', outline: 'none', flexShrink: 0,
                    WebkitAppRegion: 'no-drag'
                },
                onMouseEnter: (e) => { e.currentTarget.style.backgroundColor = c.hover; },
                onMouseLeave: (e) => { e.currentTarget.style.backgroundColor = 'transparent'; }
            }, chevron)
        ),

        // Ribbon body for the active tab.
        !collapsed && h('div', {
            ref: barRef, className: 'tf-ribbon',
            'data-layout': ribbonLayout,
            'data-tour': `ribbon-${tab.key}`,
            style: {
                display: 'flex', alignItems: 'stretch',
                height: 74, minHeight: 74,
                backgroundColor: c.panel,
                borderBottom: `1px solid ${c.border}`,
                padding: '4px 8px 0',
                gap: 0, userSelect: 'none', WebkitUserSelect: 'none',
                overflowX: 'auto', overflowY: 'hidden'
            }
        },
            tab.groups.map((group, gi) =>
                h(RibbonGroup, {
                    key: group.key,
                    label: group.label,
                    c,
                    isLast: gi === tab.groups.length - 1,
                },
                    group.columns.map(column => 'stack' in column
                        ? h('div', { key: column.items[0]!.id, 'data-command-stack': column.stack }, column.items.map(renderCommand))
                        : renderCommand(column))
                )
            ),
            // Only the unused width moves the window. Keep the scrollbar outside the drag region.
            h('div', { 'data-tauri-drag-region': 'true', style: { flex: 1 } })
        )
    );
}
