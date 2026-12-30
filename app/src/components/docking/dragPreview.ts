/**
 * The window-shaped thing that follows the cursor while a tab is being dragged,
 * and the handle a drag uses to move and dismiss it.
 */

import { toScreenPoint } from './PopoutWindow.js';
type Rect = { width: number; height: number; left: number; top: number };
type Colors = { panel: string; bg: string; border: string; accent: string; text: string; textDim: string };
type Pane = { x: number; y: number; width: number; height: number };
type Snapshot = (opts: { pane: Pane; width: number; height: number }) => Promise<string | null>;
type Ghost = { show: (value: object) => void; move: (point: object) => void; hide: () => void };

// ── Drag preview ──────────────────────────────────────────────────────────────
//
// Dragging a tab drags the window, so the thing under the cursor is shaped like
// the window: the same proportions as the pane it came from, its title strip and
// window buttons, and a dimmed body. A name chip on its own gave no sense of
// what was about to be moved or where it would end up.

const PREVIEW_MAX_W = 340;
const PREVIEW_MAX_H = 250;

export function previewSize(sourceRect: Rect | null | undefined) {
    const w = sourceRect?.width || 720;
    const h = sourceRect?.height || 520;
    const scale = Math.min(PREVIEW_MAX_W / w, PREVIEW_MAX_H / h, 1);
    return {
        width: Math.max(200, Math.round(w * scale)),
        height: Math.max(130, Math.round(h * scale)),
    };
}

function makeDragPreview(c: Colors, title: string, width: number, height: number) {
    const el = document.createElement('div');
    el.className = 'tf-tab-preview';
    Object.assign(el.style, {
        position: 'fixed', width: `${width}px`, height: `${height}px`,
        // Held near the title strip, the way a window is held by its title bar.
        transform: 'translate(-38px, -12px)',
        background: c.panel,
        border: `1px solid ${c.accent}`,
        borderRadius: '4px',
        boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
        pointerEvents: 'none', overflow: 'hidden',
        zIndex: '99999', userSelect: 'none',
        fontFamily: 'system-ui, -apple-system, sans-serif',
    });

    const strip = document.createElement('div');
    Object.assign(strip.style, {
        display: 'flex', alignItems: 'center', height: '24px',
        padding: '0 8px', background: c.bg,
        borderBottom: `1px solid ${c.border}`,
        color: c.text, fontSize: '11px',
    });
    const name = document.createElement('span');
    name.textContent = title;
    Object.assign(name.style, {
        flex: '1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
    });
    const buttons = document.createElement('span');
    buttons.textContent = '– □ ×';
    Object.assign(buttons.style, { color: c.textDim, fontSize: '10px', letterSpacing: '2px' });
    strip.append(name, buttons);

    const body = document.createElement('div');
    Object.assign(body.style, { flex: '1', height: `${height - 24}px`, background: c.panel });

    el.append(strip, body);
    return { el, body };
}

// Wayland draws the preview in the same page that WebKit captures. Keep it
// hidden until the capture finishes, but let the pointer keep moving it.
function fillPreview(el: HTMLElement, body: HTMLElement, capture: () => Promise<string | null>) {
    el.style.visibility = 'hidden';
    const reveal = (image: string | null) => {
        if (!el.isConnected || !el.style.visibility) return;
        clearTimeout(timeout);
        if (image) {
            const picture = new Image();
            picture.alt = '';
            picture.style.cssText = 'display:block;width:100%;height:100%';
            picture.src = image;
            body.append(picture);
        }
        el.style.visibility = '';
    };
    // A late capture could include the preview itself. Keep just the frame.
    const timeout = setTimeout(() => reveal(null), 300);
    // Let WebKit deliver a quick release or Escape before it snapshots the page.
    const start = setTimeout(() => {
        void capture().then(reveal, () => reveal(null));
    }, 32);
    return () => { clearTimeout(start); clearTimeout(timeout); };
}

function overPane(target: EventTarget | null) {
    return target instanceof Element && !!target.closest('[data-dock-overlay]');
}

// Start the preview and hand back the two things a drag does with it.
//
// A native preview can cross the main window's edge. Wayland keeps control
// of window placement, so it uses the in-page preview like the browser.
export function startDragPreview({ c, title, sourceRect, isActive, clientX, clientY }: { c: Colors; title: string; sourceRect?: Rect | null; isActive: boolean; clientX: number; clientY: number }) {
    const { width, height } = previewSize(sourceRect);
    const api = (window as Window & { electronAPI?: { dragGhost?: Ghost; dragPaneImage?: Snapshot } }).electronAPI;
    const bridge = api?.dragGhost;
    // Only the active tab owns the pixels visible in this pane.
    const pane = isActive && sourceRect ? {
        x: sourceRect.left, y: sourceRect.top, width: sourceRect.width, height: sourceRect.height,
    } : undefined;
    if (bridge) {
        bridge.show({
            ...toScreenPoint(window, clientX, clientY), width, height, title, pane,
            panel: c.panel, bg: c.bg, border: c.border,
            accent: c.accent, text: c.text, textDim: c.textDim,
        });
        return {
            move: ({ clientX, clientY, target }: MouseEvent) => bridge.move({
                ...toScreenPoint(window, clientX, clientY),
                overPane: overPane(target),
            }),
            end: () => bridge.hide(),
        };
    }

    const { el, body } = makeDragPreview(c, title, width, height);
    el.style.left = `${clientX}px`;
    el.style.top = `${clientY}px`;
    const capture = api?.dragPaneImage;
    const cancel = pane && capture ? fillPreview(el, body, () => capture({ pane, width, height })) : undefined;
    document.body.appendChild(el);
    return {
        move: ({ clientX, clientY, target }: MouseEvent) => {
            el.style.left = `${clientX}px`;
            el.style.top = `${clientY}px`;
            el.toggleAttribute('data-over-pane', overPane(target));
        },
        end: () => { cancel?.(); el.remove(); },
    };
}
