import './dockMenu.css';
import { useDismiss } from '../ui/PickerDropdown.js';
import { findFirstGroup, findNode } from './treeUtils.js';
import type { DockNode } from './treeUtils.js';
import type { KeyboardEvent, RefObject } from 'react';
declare const React: typeof import('react');

const { createElement: h, useLayoutEffect, useRef, useState } = React;
const zones = ['center', 'left', 'right', 'top', 'bottom'] as const;
type Zone = typeof zones[number];
export type DockPlacement = { groupId: string; zone: Zone };
export type PlacementLabels = Record<Zone | 'choose' | 'pane', string>;
type Preview = (target: DockPlacement | null) => void;

const highlight = {
    center: 'M8 3h7v3H8z',
    left: 'M3 3h5v10H3z', right: 'M10 3h5v10h-5z',
    top: 'M3 3h12v4H3z', bottom: 'M3 9h12v4H3z',
};

function diagram(zone: Zone) {
    return h('svg', { width: 18, height: 16, viewBox: '0 0 18 16', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 1.5, y: 1.5, width: 15, height: 13, rx: 1.5, stroke: 'currentColor' }),
        zone === 'center' && h('path', { d: 'M2 7.5h14M6.5 2v5', stroke: 'currentColor' }),
        h('path', { d: highlight[zone], fill: 'var(--tf-accent)' }));
}

// The arrow keys follow the compass, crossing the centre on the way back.
const arrows: Record<string, Zone> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom' };
const opposite: Record<Zone, Zone> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top', center: 'center' };

function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const direction = arrows[event.key];
    if (!direction) return;
    event.preventDefault();
    const current = (event.target as HTMLElement).dataset.position;
    const next = current === opposite[direction] ? 'center' : direction;
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-position="${next}"]`)?.focus();
}

type MapProps = {
    selected: string; titles?: Record<string, string>; onSelect: (id: string) => void; onPreview: Preview;
};

// Removing a sibling can leave a single child around a nested split.
function hasChoices(node: DockNode): boolean {
    return node.type === 'split' && (node.children.length > 1 || node.children.some(hasChoices));
}

// Mirror the actual split tree so two copies of the same tool remain distinguishable.
function paneMap(node: DockNode, props: MapProps): React.ReactNode {
    if (node.type === 'split') {
        return h('div', { style: { flexDirection: node.direction === 'h' ? 'row' : 'column' } },
            node.children.map((child, i) => h('div', {
                key: child.id, style: { flexGrow: node.sizes[i] },
            }, paneMap(child, props))));
    }
    const tab = node.tabs[node.activeTab] ?? node.tabs[0];
    const title = tab && (props.titles?.[tab.toolId] || tab.title);
    const preview = () => props.onPreview({ groupId: node.id, zone: 'center' });
    return h('button', {
        type: 'button', title, 'aria-label': title, 'aria-pressed': node.id === props.selected,
        onMouseEnter: preview, onFocus: preview, onClick: () => props.onSelect(node.id),
    });
}

type Props = {
    tree: DockNode; lastGroupRef: RefObject<string | null>; labels: PlacementLabels;
    titles?: Record<string, string>; onPreview: Preview; onPick: (target: DockPlacement) => void;
};

export function DockMenu({ tree, lastGroupRef, labels, titles, onPick, onPreview }: Props) {
    const trigger = useRef<HTMLButtonElement>(null);
    const popup = useRef<HTMLDivElement>(null);
    const [selected, setSelected] = useState<string | null>(null);
    const open = selected !== null;
    const group = selected && findNode(tree, selected);
    const pane = group && group.type === 'tabs' ? group : findFirstGroup(tree);
    useDismiss(open, (_, reason) => {
        setSelected(null);
        if (reason === 'escape') trigger.current?.focus();
    }, popup, trigger);
    useLayoutEffect(() => {
        if (!open) return;
        const { body, defaultView: view } = trigger.current!.ownerDocument;
        const host = window as Window & { electronAPI?: { transparentTools?: boolean } };
        if (host.electronAPI?.transparentTools) body.classList.add('tf-dock-selecting');
        const close = () => setSelected(null);
        view?.addEventListener('blur', close);
        popup.current?.querySelector<HTMLButtonElement>('[data-position="center"]')?.focus({ preventScroll: true });
        return () => {
            view?.removeEventListener('blur', close);
            body.classList.remove('tf-dock-selecting');
            onPreview(null);
        };
    }, [open, onPreview]);

    if (!pane) return null;
    return h('div', {
        className: 'tf-dock-menu', onMouseDown: event => event.stopPropagation(),
        onBlur: event => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) setSelected(null);
        },
    },
        h('button', {
            ref: trigger, type: 'button', className: 'tf-dock-arrow', title: labels.choose,
            'aria-label': labels.choose, 'aria-haspopup': 'dialog', 'aria-expanded': open,
            onClick: () => setSelected(open ? null : lastGroupRef.current ?? pane.id),
        }, h('span', { className: 'tf-caret' })),
        open && h('div', {
            ref: popup, role: 'dialog', 'aria-label': labels.choose, title: '', className: 'tf-menu',
            onMouseLeave: () => onPreview(null),
        },
            hasChoices(tree) && h('div', {
                role: 'group', 'aria-label': labels.pane, className: 'tf-dock-panes',
            }, paneMap(tree, { selected: pane.id, titles, onSelect: setSelected, onPreview })),
            h('div', { className: 'tf-dock-compass', onKeyDown: navigate },
                zones.map(zone => {
                    const target = { groupId: pane.id, zone };
                    return h('button', {
                        key: zone, type: 'button', title: labels[zone], 'aria-label': labels[zone],
                        'data-position': zone, style: { gridArea: zone },
                        onMouseEnter: () => onPreview(target), onFocus: () => onPreview(target),
                        onClick: () => onPick(target),
                    }, diagram(zone));
                })),
        ));
}
