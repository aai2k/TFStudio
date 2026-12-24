import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { toolIcon } from './ribbonIcons.js';
import { useRibbonCommands, type RibbonItem } from './Toolbar.js';
import { observeResize } from './ui/observeResize.js';
import { tablerIcon } from './ui/tablerIcons.js';
import type en from '../constants/locales/en.js';
import './quickAccessBar.css';

type Props = { ids: string[]; t: typeof en; onToolAction: (id: string) => void; onMenuAction: (id: string) => void };
const slotWidth = 27;

function navigateOverflow(event: KeyboardEvent<HTMLDetailsElement>) {
    const node = event.currentTarget;
    if (event.key === 'Escape' && node.open) {
        event.preventDefault();
        node.open = false;
        node.querySelector('summary')?.focus();
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    node.open = true;
    const buttons = Array.from(node.querySelectorAll<HTMLButtonElement>('button:enabled'));
    const current = buttons.indexOf(node.ownerDocument.activeElement as HTMLButtonElement);
    const next = event.key === 'ArrowDown' ? current + 1 : (current <= 0 ? buttons.length : current) - 1;
    buttons[next % buttons.length]?.focus();
}

function Overflow({ items, run, label }: {
    items: RibbonItem[]; run: (item: RibbonItem) => void; label: string;
}) {
    const details = useRef<HTMLDetailsElement>(null);
    const trigger = useRef<HTMLElement>(null);
    const [open, setOpen] = useState(false);
    useEffect(() => {
        const node = details.current;
        if (!open || !node) return;
        const outside = (event: Event) => { if (!node.contains(event.target as Node)) node.open = false; };
        node.ownerDocument.addEventListener('pointerdown', outside);
        return () => node.ownerDocument.removeEventListener('pointerdown', outside);
    }, [open]);

    return <details ref={details} data-tauri-drag-region="false" onToggle={e => setOpen(e.currentTarget.open)} onKeyDown={navigateOverflow}
        onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}>
        <summary ref={trigger} title={label} aria-label={label}>{tablerIcon('chevron-right', 14)}</summary>
        <div className="tf-shortcut-list" role="group" aria-label={label}>
            {items.map(item => <button key={item.id} disabled={item.disabled} title={item.title}
                onClick={() => {
                    details.current!.open = false;
                    trigger.current?.focus();
                    run(item);
                }}>{toolIcon(item.id)}<span>{item.label}</span></button>)}
        </div>
    </details>;
}

export function QuickAccessBar({ ids, t, onToolAction, onMenuAction }: Props) {
    const { tabs, runCommand } = useRibbonCommands(t, onToolAction, onMenuAction);
    const byId = new Map(tabs.flatMap(tab => tab.groups.flatMap(group => group.items)).map(item => [item.id, item]));
    const pinned = Array.from(new Set(ids)).flatMap(id => byId.get(id) ?? []);
    const row = useRef<HTMLDivElement>(null);
    const [slots, setSlots] = useState(0);
    useLayoutEffect(() => {
        const element = row.current!;
        const measure = () => setSlots(Math.floor((element.clientWidth + 1) / slotWidth));
        measure();
        const observer = observeResize(element, measure);
        return () => observer?.disconnect();
    }, []);
    const count = pinned.length <= slots ? pinned.length : Math.max(0, slots - 1);
    // Let the row shrink into overflow, but keep the update badge next to the last command.
    const maxWidth = Math.max(0, pinned.length * slotWidth - 1);
    return <div ref={row} className="tf-quick-access" style={{ gridAutoColumns: slotWidth - 1, maxWidth }}>
        {pinned.slice(0, count).map(item => <button key={item.id} title={item.title || item.label}
            disabled={item.disabled} onClick={() => runCommand(item)}>{toolIcon(item.id)}</button>)}
        {count < pinned.length && <Overflow items={pinned.slice(count)} run={runCommand} label={t.titleBar.moreCommands} />}
    </div>;
}
