/**
 * The panel chrome the Data Exchange windows are built from.
 *
 * These windows are pairs of side panels rather than plots, so they do not use
 * the analysis frame's control row; they do use the same controls, sizes and
 * type from `analysis/chrome`, which is why the pieces here are only layout.
 */

import { ActionButton, FieldLabel } from '../../analysis/chrome/controls.js';
import { CenteredMessage, EditorGroupTitle, SidePanel } from '../../analysis/chrome/layout.js';
import { startDividerDrag } from '../../../ui/dividerDrag.js';
import type * as ReactTypes from 'react';
declare const React: typeof ReactTypes;
type Colors = ReactTypes.ComponentProps<typeof ActionButton>['c'] & ReactTypes.ComponentProps<typeof SidePanel>['c'] & { error: string };
type Content = { c: Colors; children?: ReactTypes.ReactNode };
type FileProps = { c: Colors; title?: ReactTypes.ReactNode; label: ReactTypes.ReactNode; onImport: () => void; loading?: boolean; disabled?: boolean; fileName?: string | null; hint?: ReactTypes.ReactNode; extra?: ReactTypes.ReactNode; clearQueue?: () => void; clearQueueLabel?: string };
type LayoutProps = Content & { panelWidth?: number | null; onPanelWidthChange?: (value: number) => void };

const { createElement: h, useCallback, useRef } = React;

const FONT = 'system-ui, -apple-system, sans-serif';

// Tab strips are not Data Exchange's alone, so the button itself is shared.
export { TabBtn } from '../../../ui/tabBtn.js';

/** One titled band of a panel, separated from the next by a rule. */
export function PanelSection({ c, title, children }: Content & { title?: ReactTypes.ReactNode }) {
    return h('section', {
        style: {
            padding: '10px', borderBottom: `1px solid ${c.border}`,
            display: 'flex', flexDirection: 'column', gap: 8,
        },
    },
        title && h('div', {
            style: {
                color: c.textDim, fontSize: 10, fontWeight: 700,
                textTransform: 'uppercase', letterSpacing: '0.06em',
            },
        }, title),
        children,
    );
}

/**
 * The Open file button, the name of the file it opened, and a line saying
 * what the window loads. The same on every import tab. `extra` sits beside
 * the button: a window that can also take a curve typed by hand puts its
 * button for that there.
 */
export function ImportFilePanel({ c, title, label, onImport, loading, disabled, fileName, hint, extra, clearQueue, clearQueueLabel }: FileProps) {
    return h(PanelSection, { c, title },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h(ActionButton, { c, label, onClick: onImport, disabled: loading || disabled }),
            clearQueue && h(ActionButton, { c, label: clearQueueLabel, onClick: clearQueue, disabled: loading }),
            extra,
            fileName && h('span', {
                title: fileName,
                style: {
                    minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap', color: c.textDim, fontSize: 11,
                },
            }, fileName),
        ),
        h('div', { style: { color: c.textDim, fontSize: 10.5, lineHeight: 1.45 } }, hint),
    );
}

// The width the panel opens at, matching the `.tfs-spectrum-import-sidebar`
// fallback so a window that never touches the divider looks the same as one
// that has no divider at all.
const PANEL_WIDTH = 380;
// Under this the panel's rows no longer fit: a label column plus the widest
// control on one row.
const PANEL_MIN_WIDTH = 340;
// The share of the window the plot keeps, so the divider cannot push it away.
const PLOT_MIN_SHARE = 0.4;
// What `.tfs-spectrum-import-sidebar` reads its width from, so the two import
// windows keep one set of layout rules between them.
const WIDTH_VAR = '--tfs-import-panel-width';

function clampPanelWidth(container: HTMLElement, requested: number) {
    const max = Math.max(PANEL_MIN_WIDTH, container.getBoundingClientRect().width * (1 - PLOT_MIN_SHARE));
    return Math.min(max, Math.max(PANEL_MIN_WIDTH, requested));
}

/**
 * An import tab's two halves: the panel at a width the user sets by dragging
 * the divider, and the plot taking the rest.
 *
 * The panel holds fields of fixed sizes, so it is sized in pixels rather than
 * as a share of the window, and keeps a floor under which its rows would stop
 * fitting. `panelWidth` is kept in the window's session so the split survives
 * a remount, and is null until the user has dragged anything.
 */
export function ImportLayout({ c, panelWidth, onPanelWidthChange, children }: LayoutProps) {
    const [panel, plot] = Array.isArray(children) ? children : [children];
    const containerRef = useRef<HTMLDivElement>(null);
    const width = panelWidth || PANEL_WIDTH;

    const startDrag = useCallback((event: ReactTypes.MouseEvent<HTMLDivElement>) => {
        const container = containerRef.current;
        if (!container) return;
        const startX = event.clientX;
        startDividerDrag(event, {
            axis: 'h',
            track: (move) => {
                const next = clampPanelWidth(container, width + move.clientX - startX);
                container.style.setProperty(WIDTH_VAR, `${next}px`);
                return next;
            },
            commit: value => onPanelWidthChange?.(value),
        });
    }, [width, onPanelWidthChange]);

    return h('div', {
        ref: containerRef,
        className: 'tfs-spectrum-import-layout',
        style: { flex: 1, [WIDTH_VAR]: `${width}px` },
    },
        h('div', { className: 'tfs-spectrum-import-sidebar' }, panel),
        h('div', {
            onMouseDown: startDrag,
            style: {
                width: 5, flexShrink: 0, cursor: 'col-resize',
                backgroundColor: c.border, transition: 'background-color 0.12s',
            },
            onMouseEnter: (hover: ReactTypes.MouseEvent<HTMLDivElement>) => { hover.currentTarget.style.backgroundColor = c.accent; },
            onMouseLeave: (hover: ReactTypes.MouseEvent<HTMLDivElement>) => { hover.currentTarget.style.backgroundColor = c.border; },
        }),
        h('div', { className: 'tfs-spectrum-import-preview' }, plot),
    );
}

/**
 * An import tab of a window that reads one file and lists what is in it: the
 * file panel with the tab's own section under it on the left, the listing on
 * the right.
 *
 *   file      props for ImportFilePanel
 *   section   the tab's panel section, under the file panel
 *   children  the right-hand side
 */
export function ImportPage({ c, file, section, panelWidth, onPanelWidthChange, children }: LayoutProps & { file: Omit<FileProps, 'c'>; section?: ReactTypes.ReactNode }) {
    return h(ImportLayout, { c, panelWidth, onPanelWidthChange },
        h(SidePanel, { c, width: '100%' },
            h(ImportFilePanel, { c, ...file }),
            section,
        ),
        h('div', {
            style: {
                flex: 1, minWidth: 0, minHeight: 0, overflow: 'auto', padding: 10,
                display: 'flex', flexDirection: 'column', gap: 8,
            },
        }, children),
    );
}

/**
 * A labelled field. The label column is wide enough for the longest of them,
 * "Angle of incidence", so the controls line up down the panel and no label
 * clips into its own input.
 */
export function FieldRow({ c, label, children }: Content & { label?: ReactTypes.ReactNode }) {
    return h('div', {
        style: {
            display: 'grid', gridTemplateColumns: '112px minmax(0, 1fr)',
            gap: 7, alignItems: 'center', minHeight: 28,
        },
    }, h(FieldLabel, { c }, label), h('div', {
        style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flexWrap: 'wrap' },
    }, children));
}

/** A row that wraps rather than aligning to a label column. */
export function InlineRow({ c, label, children }: Content & { label?: ReactTypes.ReactNode }) {
    return h('div', {
        style: {
            display: 'flex', alignItems: 'center', gap: 8,
            flexWrap: 'wrap', minHeight: 28,
        },
    }, label && h(FieldLabel, { c }, label), children);
}

/** Text input matching the height and type of the shared number input. */
export function textInputStyle(c: Colors): ReactTypes.CSSProperties {
    return {
        height: 24, minWidth: 0, flex: 1, boxSizing: 'border-box',
        backgroundColor: c.field, color: c.text, border: `1px solid ${c.border}`,
        borderRadius: 3, padding: '0 5px', outline: 'none', fontSize: 11,
        fontFamily: FONT,
    };
}

/** A one-line text field `width` pixels wide at most. */
export function TextInput({ c, value, onChange, width, maxLength }: { c: Colors; value: string; onChange: (value: string) => void; width: number; maxLength?: number }) {
    return h('input', {
        value, maxLength, onChange: (event: ReactTypes.ChangeEvent<HTMLInputElement>) => onChange(event.target.value),
        style: { ...textInputStyle(c), flex: `0 1 ${width}px` },
    });
}

/** A file an export tab generated, in full, taking the height the options leave. */
export function FilePreview({ c, title, text }: { c: Colors; title?: ReactTypes.ReactNode; text: string }) {
    return h('div', { style: { flex: 1, minHeight: 160, display: 'flex', flexDirection: 'column', padding: '0 10px 10px' } },
        h(EditorGroupTitle, { c }, title),
        h('textarea', {
            value: text, readOnly: true, spellCheck: false,
            style: {
                flex: 1, width: '100%', resize: 'none', boxSizing: 'border-box',
                background: c.bg, color: c.text, border: `1px solid ${c.border}`, borderRadius: 4,
                fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 10.5, padding: 8, outline: 'none', whiteSpace: 'pre',
            },
        }),
    );
}

/**
 * An export tab that writes the open design into a coating file: the window's
 * options with the generated file under them. With no design open there is no
 * design to write, and while the design uses a material nothing here resolves
 * the file would carry wrong n,k, so either is said in place of the options.
 *
 *   z         the window's strings: exportTitle, exportBlocked(ids), preview
 *   children  the window's options
 */
export function CoatingExportPage({ c, t, z, hasActiveDesign = true, missingMaterialIds, preview, children }: Content & { t: { windowChrome: { noDesign: string } }; z: { exportTitle: string; exportBlocked: (ids: string) => string; preview: string }; hasActiveDesign?: boolean; missingMaterialIds: string[]; preview: string }) {
    if (!hasActiveDesign) return h(CenteredMessage, { c, message: t.windowChrome.noDesign });
    if (missingMaterialIds.length > 0) {
        return h(PanelSection, { c, title: z.exportTitle },
            h('div', { role: 'alert', style: { color: c.error, fontSize: 11.5, lineHeight: 1.5 } },
                z.exportBlocked(missingMaterialIds.join(', '))),
        );
    }
    return h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column' } },
        children,
        h(FilePreview, { c, title: z.preview, text: preview }),
    );
}
