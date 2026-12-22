export type PickerPalette = { bg: string; panel: string; text: string; textDim: string; accent: string; border: string; hover?: string };
import type { RefObject, Dispatch, SetStateAction } from 'react';
declare const React: typeof import('react');
type Group = { id: string; label: string };
export type PickerItem = { id: string; label?: string; color?: string | null; badge?: string | null; title?: string; group?: string; matId?: string; catalogId?: string };
type Cell = { item?: PickerItem; header?: Group; group: Group | null };
type Position = { top: number | null; bottom?: number | null; left: number; width: number; maxH: number };
type CloseReason = 'pick' | 'escape' | 'trigger' | 'outside' | null;
type Props = { value: string; onChange: (id: string) => void; c: PickerPalette; compact?: boolean; triggerLabel: string; triggerColor?: string | null; buttonLabel?: string; groups?: Group[]; currentGroup?: string | null; search: (query: string, groupId: string | null) => PickerItem[]; isActive?: (item: PickerItem) => boolean; sections?: boolean; searchPlaceholder: string; allLabel: string; emptyText: string; minDropWidth?: number; autoOpen?: boolean; initialQuery?: string; onClose?: (reason: CloseReason) => void; mark?: 'focus' | 'selected' | null; openOnDoubleClick?: boolean; bare?: boolean };
type State = { dropRef: RefObject<HTMLDivElement | null>; dropPos: Position; c: PickerPalette; searchRef: RefObject<HTMLInputElement | null>; query: string; setQuery: Dispatch<SetStateAction<string>>; searchPlaceholder: string; buttonLabel?: string; catFilter: string; setCatFilter: Dispatch<SetStateAction<string>>; currentGroup: string | null; allLabel: string; groups: Group[]; listRef: RefObject<HTMLDivElement | null>; onListScroll: (event: React.UIEvent<HTMLDivElement>) => void; cells: Cell[]; tops: number[]; scrollTop: number; emptyText: string; activeOf: (item: PickerItem) => boolean; select: (id: string) => void; highlight: number; onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void };
/**
 * PickerDropdown — generic searchable dropdown with category filter tabs.
 *
 * The shared shell behind MaterialPicker (materials grouped by catalog) and the
 * merit-function OperandTypePicker (operands grouped by category): a trigger
 * button that opens a positioned overlay with a search box, category tabs, and a
 * result list. Domain specifics — how items are produced, coloured, labelled,
 * and matched to the current value — are supplied by the caller.
 *
 * The list is windowed. A material picker on a machine carrying the substrate
 * and coating libraries offers a few thousand entries, and putting every one of
 * them in the DOM made opening the list, and every keystroke in its search box,
 * take the better part of a second. Only the entries on screen are built, so the
 * cost no longer grows with the size of the installed catalogs.
 *
 * The list is picked from by keys as well as by mouse. A highlight sits on the
 * current entry when the list opens and on the first match once something is
 * typed; Up and Down move it over the rows, Enter picks the row it is on, and
 * Escape closes the list. The keys are in pickerKeys.js, the tabs in
 * pickerTabs.js and the closed trigger in pickerTrigger.js.
 *
 * @param {string}   value       current selected id
 * @param {function} onChange    called with the picked item id
 * @param {object}   c           color palette
 * @param {boolean}  [compact]   narrow trigger (table cells) vs full-width
 * @param {string}   triggerLabel   text shown in the closed trigger
 * @param {string}   [buttonLabel] field name for a focusable standalone trigger, followed by its current value
 * @param {string}   [triggerColor] dot colour in the trigger (omit for no dot)
 * @param {Array}    [groups]    [{ id, label }] filter tabs; tabs shown when >1
 * @param {string}   [currentGroup] group the current value belongs to. Its tab
 *                   is marked when the list opens; the list itself opens
 *                   unfiltered, scrolled to the current value
 * @param {function} search      (query, groupId|null) => [{ id, label, color?, badge?, title?, group? }]
 * @param {function} [isActive]  (item) => bool; defaults to item.id === value
 * @param {boolean}  [sections]  when the "all" tab is active, render group headers
 * @param {string}   searchPlaceholder
 * @param {string}   allLabel    label for the "all categories" tab
 * @param {string}   emptyText   shown when the result list is empty
 */

const { createElement: h, useState, useEffect, useLayoutEffect, useMemo, useRef } = React;

import { PickerTabs } from './pickerTabs.js';
import { mix } from '../../constants/colorPalettes.js';
import { dotStyle, triggerEl } from './pickerTrigger.js';
import { firstRow, handleListKey } from './pickerKeys.js';
import { ownerWindow, listenForDismiss } from './ownerWindow.js';

// Heights of a row and of a section header, in px. They are applied to the
// elements rather than left to the font metrics: the windowed list places an
// entry from its index alone, so both have to hold on every platform.
const ROW_H = 21;
const HEADER_H = 20;

// Entries kept in the DOM past each edge of the viewport, so a scroll of a line
// or two reveals rows that are already there.
const OVERSCAN = 6;

function stopPropagation(event: React.SyntheticEvent) {
    event.stopPropagation();
}

// Overlay position from the trigger rect; flips upward near the viewport bottom.
//
// Opening downward the overlay hangs from its top edge, so `top` places it. A
// flipped one has to hang from its *bottom* edge instead, pinned to the top of
// the trigger. Deriving a `top` from maxH would assume the list fills all the
// room available, and a shorter one (a filter tab with three entries, say) would
// then be pushed that much too high and float away from the row it belongs to.
//
// `view` is the window the trigger is drawn in. A rect measured in a torn-off
// window against the main window's viewport reports room that is not there, so
// the overlay neither flips nor clamps and runs off the edge of the small window
// it belongs to.
export function dropPositionFrom(rect: DOMRect, minDropWidth: number, view: Window = window) {
    const dropWidth = Math.max(rect.width, minDropWidth);
    const spaceBelow = view.innerHeight - rect.bottom - 4;
    const spaceAbove = rect.top - 4;
    const flipUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxH = flipUp
        ? Math.min(320, Math.max(120, spaceAbove))
        : Math.min(320, Math.max(120, spaceBelow));
    return {
        top: flipUp ? null : rect.bottom + 2,
        bottom: flipUp ? Math.max(4, view.innerHeight - rect.top + 2) : null,
        left: Math.max(4, Math.min(rect.left, view.innerWidth - dropWidth - 4)),
        width: dropWidth, maxH,
    };
}

/**
 * The list flattened into one run of cells: each group's header followed by its
 * rows when sections are shown, the rows alone otherwise. Flattening is what
 * lets an entry be placed from its index instead of being measured.
 *
 * A row whose group is not among `groups` is dropped, having no header to sit
 * under.
 */
export function listCells(results: PickerItem[], groups: Group[], showHeaders: boolean): Cell[] {
    if (!showHeaders) return results.map(item => ({ item, group: null }));
    const byGroup = new Map<string | undefined, PickerItem[]>();
    for (const item of results) {
        const rows = byGroup.get(item.group);
        if (rows) rows.push(item);
        else byGroup.set(item.group, [item]);
    }
    const cells: Cell[] = [];
    for (const group of groups) {
        const rows = byGroup.get(group.id);
        if (!rows) continue;
        cells.push({ header: group, group });
        for (const item of rows) cells.push({ item, group });
    }
    return cells;
}

/** Offset of every cell from the top of the list, plus the total as a last entry. */
export function cellTops(cells: Cell[]) {
    const tops = new Array(cells.length + 1);
    let y = 0;
    for (let i = 0; i < cells.length; i++) {
        tops[i] = y;
        y += cells[i]!.header ? HEADER_H : ROW_H;
    }
    tops[cells.length] = y;
    return tops;
}

// Index of the cell covering offset y.
function cellAt(tops: number[], y: number) {
    let lo = 0;
    let hi = tops.length - 2;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (tops[mid]! <= y) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}

/**
 * The cells to render at a given scroll offset, with the blank space that stands
 * in for those above and below them.
 *
 * `stuck` is the header of the group the window starts inside, for the case
 * where that header lies above the window. It is rendered at the head of the
 * window so a list scrolled well into a long catalog still says which catalog,
 * and the space above it is shortened by its height so the rows keep their
 * offsets.
 */
export function visibleWindow(cells: Cell[], tops: number[], scrollTop: number, viewportH: number) {
    if (cells.length === 0) return { from: 0, to: -1, padTop: 0, padBottom: 0, stuck: null };
    const from = Math.max(0, cellAt(tops, scrollTop) - OVERSCAN);
    const to = Math.min(cells.length - 1, cellAt(tops, scrollTop + viewportH) + OVERSCAN);
    const stuck = cells[from]!.header ? null : cells[from]!.group;
    return {
        from, to, stuck,
        padTop: tops[from]! - (stuck ? HEADER_H : 0),
        padBottom: tops[cells.length]! - tops[to + 1]!,
    };
}

/**
 * Where the list rests when it opens: the current entry centred, so a picker
 * with thousands of entries opens on the one already chosen instead of at the
 * top. Clamped to both ends, and 0 when nothing in the list is current.
 */
export function scrollTopFor(tops: number[], index: number, viewportH: number) {
    if (!(index >= 0) || index >= tops.length - 1) return 0;
    const centred = tops[index]! - (viewportH - (tops[index + 1]! - tops[index]!)) / 2;
    return Math.max(0, Math.min(centred, tops[tops.length - 1]! - viewportH));
}

/**
 * Where the list rests and which row is highlighted, each time the list opens
 * or its contents change. Opened with nothing typed, it rests on the current
 * entry, centred and highlighted. Once something is typed, or a tab filters the
 * list, it goes back to the top with the first match highlighted, so a typed
 * name and Enter picks it.
 */
export function restingPlace(cells: Cell[], tops: number[], { opening, query, activeOf, viewportH }: { opening: boolean; query: string; activeOf: (item: PickerItem) => boolean; viewportH: number }) {
    const first = firstRow(cells);
    if (!opening || query) return { top: 0, highlight: first };
    const current = cells.findIndex(cell => cell.item && activeOf(cell.item));
    return { top: scrollTopFor(tops, current, viewportH), highlight: current >= 0 ? current : first };
}

// One selectable row. The keyboard highlight is an outline, so it shows on the
// current entry without hiding that entry's own marking.
function itemRow(item: PickerItem, key: string, { c, activeOf, select }: Pick<State, 'c' | 'activeOf' | 'select'>, highlighted: boolean) {
    const active = activeOf(item);
    // Keep an opaque surface behind the glyphs in both states. WebKitGTK
    // can render text on transparent rows heavier than on the hovered row.
    const background = active ? mix(c.bg, c.accent, 0.21) : c.bg;
    return h('div', {
        key,
        onClick: () => select(item.id),
        title: item.title,
        style: {
            display: 'flex', alignItems: 'center', gap: 6,
            height: ROW_H, boxSizing: 'border-box',
            padding: '3px 8px', lineHeight: '15px', cursor: 'pointer',
            backgroundColor: background,
            boxShadow: highlighted ? `inset 0 0 0 1px ${c.accent}` : 'none',
            color: active ? mix(c.text, c.accent, 0.6) : c.text, fontSize: 12, fontWeight: 400,
        },
        onMouseEnter: (e) => { if (!active) e.currentTarget.style.backgroundColor = mix(c.hover ?? c.bg, c.text, 0.09); },
        onMouseLeave: (e) => { e.currentTarget.style.backgroundColor = background; }
    },
        item.color != null && h('span', { style: dotStyle(item.color) }),
        h('span', { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, item.label),
        item.badge && h('span', { style: { fontSize: 10, color: c.textDim, flexShrink: 0 } }, item.badge)
    );
}

// One group heading. It is opaque and sticky, so the rows of a group scroll
// under its name rather than through it.
function headerRow(group: Group, c: PickerPalette) {
    return h('div', {
        key: 'hdr-' + group.id,
        style: {
            height: HEADER_H, boxSizing: 'border-box',
            padding: '3px 8px', fontSize: 10, fontWeight: 700, lineHeight: '13px',
            textTransform: 'uppercase', letterSpacing: '0.04em',
            color: c.textDim, backgroundColor: c.panel,
            borderBottom: `1px solid ${c.border}`,
            position: 'sticky', top: 0, zIndex: 1
        }
    }, group.label);
}

// The children of the scrolling list: a spacer, the cells in the window, a
// second spacer. A row is keyed by its group as well as its id, because the
// same material is listed both under the design that uses it and under the
// catalog it came from.
function listBody(s: State, win: ReturnType<typeof visibleWindow>) {
    const { c, cells, emptyText, activeOf, select } = s;
    if (cells.length === 0) {
        return h('div', { style: { padding: '12px 8px', color: c.textDim, fontSize: 12, textAlign: 'center' } }, emptyText);
    }
    const children = [];
    if (win.padTop > 0) children.push(h('div', { key: 'pad-top', style: { height: win.padTop } }));
    if (win.stuck) children.push(headerRow(win.stuck, c));
    for (let i = win.from; i <= win.to; i++) {
        const cell = cells[i]!;
        children.push(cell.header
            ? headerRow(cell.header, c)
            : itemRow(cell.item!, `${cell.group ? cell.group.id + '/' : ''}${cell.item!.id}`, { c, activeOf, select }, i === s.highlight));
    }
    if (win.padBottom > 0) children.push(h('div', { key: 'pad-bottom', style: { height: win.padBottom } }));
    return children;
}

// Open-state positioned overlay: search box, filter tabs, result list.
export function overlayEl(s: State) {
    const { dropRef, dropPos, c, searchRef, query, setQuery, searchPlaceholder, buttonLabel,
            catFilter, setCatFilter, currentGroup, allLabel, groups,
            listRef, onListScroll, cells, tops, scrollTop } = s;
    // The window is measured against the overlay's maximum height rather than
    // the list's own: the list is the shorter of the two by a search box and a
    // tab strip, so this errs by a couple of rows in the direction of rendering
    // one too many, and needs no measurement of the DOM to render the first time.
    const win = visibleWindow(cells, tops, scrollTop, dropPos.maxH);
    return h('div', {
        ref: dropRef,
        // The overlay is a descendant of whatever cell holds the trigger, so a
        // click on a tab or an arrow would bubble to that host: a layer row
        // answers a click by focusing its table, which takes focus off the
        // search box mid-word, and a press in a layer cell starts a drag over
        // the table's cells. Nothing inside the list is the host's business.
        onClick: stopPropagation,
        onContextMenu: stopPropagation,
        onPointerDown: stopPropagation,
        onKeyDown: buttonLabel ? undefined : s.onKeyDown,
        style: {
            position: 'fixed', zIndex: 9999,
            ...(dropPos.top != null ? { top: dropPos.top } : { bottom: dropPos.bottom }),
            left: dropPos.left, width: dropPos.width,
            maxHeight: dropPos.maxH, display: 'flex', flexDirection: 'column',
            backgroundColor: c.bg, border: `1px solid ${c.accent}`,
            borderRadius: 4, boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            overflow: 'hidden'
        }
    },
        h('div', { style: { padding: '4px 6px', borderBottom: `1px solid ${c.border}` } },
            h('input', {
                ref: searchRef, value: query,
                onChange: (e) => setQuery(e.target.value),
                onKeyDown: buttonLabel ? s.onKeyDown : undefined,
                placeholder: searchPlaceholder,
                'aria-label': buttonLabel ? searchPlaceholder : undefined,
                style: {
                    width: '100%', height: 22, boxSizing: 'border-box',
                    backgroundColor: c.panel, color: c.text,
                    border: `1px solid ${c.border}`, borderRadius: 3,
                    fontSize: 12, padding: '0 6px', outline: buttonLabel ? undefined : 'none'
                }
            })
        ),
        // A picker opened at mount draws once before it is placed, at no width.
        // The tabs centre the marked tab as they mount, and centred in a row of
        // no width it ends up off the side of the real one, so they mount again
        // once the overlay has its width. They are drawn in that first frame
        // all the same: the list below has its height then, and opens scrolled
        // to the current entry by it.
        h(PickerTabs, { key: dropPos.width > 0 ? 'placed' : 'unplaced', groups, catFilter, setCatFilter, currentGroup, allLabel, c, showFocus: Boolean(buttonLabel) }),
        h('div', {
            ref: listRef, onScroll: onListScroll,
            style: { flex: 1, overflowY: 'auto' }
        }, listBody(s, win))
    );
}

// Close the overlay on outside-click or Escape while it is open. `setOpen` is
// called with false and how the overlay closed, 'outside' or 'escape'.
//
// The listeners go on the trigger's own document as well as the main one. A
// picker in a torn-off window sees none of that window's clicks through the main
// document, so listening there alone left every picker the user opened standing
// open until it was picked from or dismissed with Escape.
export function useDismiss(open: boolean, setOpen: (open: boolean, reason: CloseReason) => void, dropRef: RefObject<HTMLElement | null>, triggerRef: RefObject<HTMLElement | null>) {
    useEffect(() => {
        if (!open) return undefined;
        const onDown = (e: Event) => {
            if (!dropRef.current?.contains(e.target as Node | null) && !triggerRef.current?.contains(e.target as Node | null)) setOpen(false, 'outside');
        };
        const onKey = (e: Event) => { if ((e as KeyboardEvent).key === 'Escape') setOpen(false, 'escape'); };
        return listenForDismiss(triggerRef.current, { mousedown: onDown, keydown: onKey });
    }, [open]); // eslint-disable-line
}

export function PickerDropdown(props: Props) {
    const {
        value, onChange, c, compact, triggerLabel, triggerColor, buttonLabel,
        groups = [], currentGroup = null, search, isActive, sections = false,
        searchPlaceholder, allLabel, emptyText, minDropWidth = 240,
        // A picker mounted already open, as a table cell does when its editor
        // starts: `initialQuery` is what was typed to start it, and `onClose`
        // tells the host the picker has closed so it can take the cell back. It
        // is told how: 'pick', 'escape', 'trigger' for a press on the trigger,
        // or 'outside' for a click elsewhere, which has put the keyboard focus
        // where it wanted it.
        autoOpen = false, initialQuery = '', onClose, mark = null, openOnDoubleClick = false, bare = false,
    } = props;

    const [open,      setOpen]      = useState(!!autoOpen);
    const [query,     setQuery]     = useState(autoOpen ? initialQuery : '');
    const [catFilter, setCatFilter] = useState('all');
    const [scrollTop, setScrollTop] = useState(0);
    const [highlight, setHighlight] = useState(-1);
    const [dropPos,   setDropPos]   = useState<Position>({ top: 0, left: 0, width: 0, maxH: 320 });

    const triggerRef = useRef<HTMLDivElement | HTMLButtonElement>(null);
    const dropRef    = useRef<HTMLDivElement>(null);
    const searchRef  = useRef<HTMLInputElement>(null);
    const listRef    = useRef<HTMLDivElement>(null);
    const opening    = useRef(!!autoOpen);

    // Opened at mount, the overlay is placed from the trigger once it exists.
    useLayoutEffect(() => {
        if (!autoOpen) return;
        const trigger = triggerRef.current;
        if (trigger) setDropPos(dropPositionFrom(trigger.getBoundingClientRect(), minDropWidth, ownerWindow(trigger)));
    }, []); // eslint-disable-line

    const closedBy = useRef<CloseReason>(null);
    const close = (how: CloseReason) => {
        closedBy.current = how;
        setOpen(false);
        if (buttonLabel && how !== 'outside') triggerRef.current?.focus();
    };
    const wasOpen = useRef(open);
    useEffect(() => {
        if (wasOpen.current && !open) onClose?.(closedBy.current);
        wasOpen.current = open;
    }, [open]); // eslint-disable-line

    const activeOf = isActive || (item => item.id === value);

    // The result list, rebuilt when the query or the filter changes rather than
    // on every render of the row the picker sits in. A picker is mounted per
    // layer, and searching thousands of materials is not free. `search` is left
    // out of the dependencies on purpose: callers rebuild that closure every
    // render, and nothing it reads changes while the list is open.
    const { cells, tops } = useMemo(() => {
        if (!open) return { cells: [], tops: [0] };
        const results = search(query, catFilter === 'all' ? null : catFilter);
        const next = listCells(results, groups, sections && catFilter === 'all');
        return { cells: next, tops: cellTops(next) };
    }, [open, query, catFilter, sections, groups.length]); // eslint-disable-line

    // Focus the search box on open; clear the query on close.
    useEffect(() => {
        if (open) setTimeout(() => searchRef.current?.focus(), 0);
        else setQuery('');
    }, [open]);

    // The list opens on the current entry, and goes back to the top whenever a
    // query or a filter changes what is in it: the best matches for what was
    // just typed are at the top, and jumping to the old value would hide them.
    // Finding the current entry means walking the whole list, which on a machine
    // carrying the full catalogs is thousands of rows, so only the render that
    // opens the picker looks for it (restingPlace).
    useLayoutEffect(() => {
        if (!open) { opening.current = false; return; }
        const list = listRef.current;
        if (!list) return;
        const rest = restingPlace(cells, tops, {
            opening: opening.current, query, activeOf, viewportH: list.clientHeight,
        });
        opening.current = false;
        list.scrollTop = rest.top;
        setScrollTop(rest.top);
        setHighlight(rest.highlight);
    }, [open, query, catFilter]); // eslint-disable-line

    useDismiss(open, (_, how) => close(how), dropRef, triggerRef);

    // The trigger toggles. Outside-click dismissal ignores the trigger, so
    // without this a click on an open picker would be swallowed by the exclusion
    // and then re-open, leaving the only ways out a pick, Escape, or a click
    // somewhere else entirely.
    const onTrigger = () => {
        if (open) { close('trigger'); return; }
        const trigger = triggerRef.current;
        if (trigger) setDropPos(dropPositionFrom(trigger.getBoundingClientRect(), minDropWidth, ownerWindow(trigger)));
        // The list opens unfiltered every time: a tab left over from an earlier
        // visit can hide the current value, and a filtered view hides the other
        // groups the user may want next. Where the value comes from is said by
        // marking its group's tab instead.
        setCatFilter('all');
        opening.current = true;
        setOpen(true);
    };
    const select = (id: string) => { onChange(id); close('pick'); };
    const onListScroll = (e: React.UIEvent<HTMLDivElement>) => setScrollTop(e.currentTarget.scrollTop);

    const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => handleListKey(e, {
        cells, tops, highlight, setHighlight, select, listRef, setScrollTop,
    });

    const shared = {
        triggerRef, dropRef, searchRef, listRef, onTrigger, open, compact, c,
        triggerColor, triggerLabel, buttonLabel, mark, openOnDoubleClick, bare, groups, catFilter, setCatFilter, currentGroup, allLabel,
        dropPos, query, setQuery, searchPlaceholder, emptyText,
        cells, tops, scrollTop, onListScroll, activeOf, select, highlight, onKeyDown,
    };

    if (!open) return triggerEl(shared);
    return h(React.Fragment, null, triggerEl(shared), overlayEl(shared));
}
