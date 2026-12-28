import type { CSSProperties, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { textClipboard } from '../../utils/misc/textClipboard.js';
import { useDismiss } from './PickerDropdown.js';
import { ownerWindow } from './ownerWindow.js';
import { PendingResultCount } from './ResultsSection.js';
import { useExportMenuState } from './useExportMenuState.js';
import type { electronApi } from '../../backend/electronApi';

declare const React: typeof import('react');

type Colors = { text: string; accent: string; error: string; border: string; panel: string };
type Labels = { export: string; copyCsv?: string; saveCsv?: string; copied: string; saved: string; failed?: string };
type ExportItem = { key: string; label: string; onClick: () => void };
type ExportMenuProps = {
    c: Colors; labels: Labels; enabled: boolean; copied: boolean; saved: boolean;
    copyCSV?: () => void; saveCSV?: () => void; drop?: 'up' | 'down';
    items?: ExportItem[] | null; failed?: string | null;
};
type ExportWindow = Window & { electronAPI?: Partial<Pick<typeof electronApi, 'spectrumSaveFile'>> };

const { createElement: h, useLayoutEffect, useRef, useState } = React;

function placeMenu(menu: HTMLElement, trigger: HTMLElement, preferDown: boolean) {
    const view = ownerWindow(trigger);
    const rect = trigger.getBoundingClientRect();
    const above = Math.max(0, rect.top - 8), below = Math.max(0, view.innerHeight - rect.bottom - 8);
    const down = preferDown ? below >= menu.scrollHeight + 2 || below >= above
        : above < menu.scrollHeight + 2 && below > above;
    menu.style.maxHeight = `${down ? below : above}px`;
    menu.style.top = `${down ? rect.bottom + 4 : rect.top - 4 - menu.offsetHeight}px`;
    menu.style.left = `${Math.max(4, Math.min(rect.right - menu.offsetWidth, view.innerWidth - menu.offsetWidth - 4))}px`;
}

/**
 * Export dropdown for the analysis windows: Copy CSV / Save CSV, with the
 * button label reporting what just happened.
 *
 *   labels  { export, copyCsv, saveCsv, copied, saved, failed }
 *   enabled false blocks export when there is nothing to export
 *   drop    'up' for a menu in a footer, which opens above it; 'down' for one in
 *           a window's top row, where a list opened upward would be off the
 *           window and out of reach
 *   items   [{ key, label, onClick }] in place of Copy CSV and Save CSV, for a
 *           window that exports more than one table
 *   failed  why the last export did not happen; the button says so and its
 *           tooltip gives the reason
 */
export function ExportMenu({
    c, labels, enabled: ready, copied, copyCSV, saved, saveCSV, drop = 'up', items = null, failed = null,
}: ExportMenuProps) {
    const pending = React.useContext(PendingResultCount) !== null;
    const { enabled, optimizing, open, setOpen } = useExportMenuState(ready, pending);
    const dimmed = optimizing || (!ready && !pending);
    const trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
    useDismiss(open, (_, reason) => {
        setOpen(false);
        if (reason === 'escape') trigger.current?.focus();
    }, menu, trigger);
    useLayoutEffect(() => {
        if (!open || !trigger.current || !menu.current) return;
        const anchor = trigger.current, list = menu.current, view = ownerWindow(anchor);
        const place = () => placeMenu(list, anchor, drop === 'down');
        place();
        list.querySelector('button')?.focus({ preventScroll: true });
        view.addEventListener('resize', place);
        view.addEventListener('scroll', place, true);
        return () => { view.removeEventListener('resize', place); view.removeEventListener('scroll', place, true); };
    }, [open, drop]);
    const run = (action?: () => void) => {
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
        action?.();
    };
    const entries = items || [
        { key: 'copy', label: labels.copyCsv, onClick: copyCSV },
        { key: 'save', label: labels.saveCsv, onClick: saveCSV },
    ];
    let status: string | undefined = labels.export;
    let statusColor = c.text;
    if (copied || saved) {
        status = copied ? labels.copied : labels.saved;
        statusColor = c.accent;
    } else if (failed) {
        status = labels.failed;
        statusColor = c.error;
    }
    const itemStyle: CSSProperties = {
        width: '100%', padding: '6px 10px', border: 'none', background: 'transparent',
        color: c.text, cursor: 'pointer', textAlign: 'left', fontSize: 11,
        fontFamily: 'system-ui, -apple-system, sans-serif', whiteSpace: 'nowrap',
    };
    return h('div', { style: { position: 'relative', flexShrink: 0 } },
        h('button', {
            ref: trigger, type: 'button', onClick: () => enabled && setOpen(current => !current), disabled: !enabled,
            'aria-expanded': open, title: failed || undefined,
            style: {
                height: 22, display: 'flex', alignItems: 'center', gap: 5,
                padding: '0 8px', fontSize: 11, cursor: dimmed ? 'default' : 'pointer',
                border: `1px solid ${c.border}`, borderRadius: 6,
                backgroundColor: 'transparent', color: statusColor,
                outline: 'none', fontFamily: 'system-ui', opacity: dimmed ? 0.5 : 1,
            },
        },
            h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none' },
                h('path', {
                    d: 'M8 2v8M5 7l3 3 3-3M3 11v2h10v-2', stroke: 'currentColor',
                    strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
                })),
            status,
            h('svg', { width: 9, height: 9, viewBox: '0 0 10 10', fill: 'none' },
                h('path', {
                    d: 'M2 3.5l3 3 3-3', stroke: 'currentColor',
                    strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
                })),
        ),
        open && trigger.current && createPortal(h('div', {
            ref: menu,
            style: {
                position: 'fixed', zIndex: 10000, width: 'max-content', minWidth: 'min(130px, calc(100vw - 8px))',
                maxWidth: 'calc(100vw - 8px)', boxSizing: 'border-box', overflow: 'auto',
                padding: '4px 0', backgroundColor: c.panel, border: `1px solid ${c.border}`,
                borderRadius: 5, boxShadow: '0 4px 16px rgba(0,0,0,0.35)',
            },
        },
            entries.map(item => h('button', { type: 'button', key: item.key, onClick: () => run(item.onClick), style: itemStyle }, item.label)),
        ), trigger.current.closest('dialog[open]') ?? trigger.current.ownerDocument.body),
    );
}

/**
 * Clipboard and file writes for a CSV the caller builds on demand, with the
 * short-lived "copied" / "saved" acknowledgements the menu shows.
 */
export function useCsvExport(buildCsv: () => string | null | undefined, fileName: () => string, source?: RefObject<HTMLElement | null>) {
    const [copied, setCopied] = useState(false);
    const [saved, setSaved] = useState(false);
    const copyCSV = async () => {
        const csv = buildCsv();
        const clipboard = textClipboard(ownerWindow(source?.current));
        if (!csv || !clipboard) return;
        try {
            await clipboard.writeText(csv);
        } catch {
            return;
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    };
    const saveCSV = async () => {
        const csv = buildCsv();
        if (!csv) return;
        const api = (window as ExportWindow).electronAPI;
        if (!api?.spectrumSaveFile) return;
        const result = await api.spectrumSaveFile(csv, fileName());
        if (result?.success) { setSaved(true); setTimeout(() => setSaved(false), 1500); }
    };
    return { copied, saved, copyCSV, saveCSV };
}
