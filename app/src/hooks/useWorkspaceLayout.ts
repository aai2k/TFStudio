/**
 * What the workspace is asked to show: which tools to open and which docking
 * layout to apply. It also keeps the list of tools currently open, which it
 * needs for itself, to decide whether a first design should auto-arrange.
 *
 * A request carries a timestamp because the docking layer reacts to the newest
 * one, so asking twice for the same tool has to look like two requests.
 */

import { hasSavedLayout } from '../components/docking/layoutStorage.js';
import { OPEN_TOOL_EVENT } from '../utils/misc/toolRequest.ts';

declare const React: typeof import('react');
type ToolOptions = { region?: string; focusExisting?: boolean };
type ToolRequest = ToolOptions & { toolId: string; ts: number };
type LayoutRequest = { type: 'preset'; id: string; ts: number } | { type: 'save' | 'restore'; ts: number };
const { useState, useEffect, useCallback } = React;

export function useWorkspaceLayout(activeDesignId: string | null) {
    const [toolRequests,  setToolRequests]  = useState<ToolRequest[]>([]);
    const [layoutRequest, setLayoutRequest] = useState<LayoutRequest | null>(null);
    const [openWindowIds, setOpenWindowIds] = useState<string[]>([]);

    // `opts` may name the region to dock into and whether an already-open copy
    // should be focused instead of a second one opened.
    const openTool = useCallback((toolId: string, opts?: ToolOptions) => {
        setToolRequests(prev => [...prev, { toolId, ts: Date.now(), ...opts }]);
    }, []);

    const applyPreset = useCallback((id: string) => {
        setLayoutRequest({ type: 'preset', id, ts: Date.now() });
    }, []);

    const saveLayout = useCallback(() => {
        setLayoutRequest({ type: 'save', ts: Date.now() });
    }, []);

    // Nothing saved leaves the workspace as it is, which at startup is the
    // empty state rather than a preset.
    const restoreLayout = useCallback(() => {
        if (hasSavedLayout()) setLayoutRequest({ type: 'restore', ts: Date.now() });
    }, []);

    // ── Open a default layout the first time a design is shown ─────────────────
    // Startup opens no design (empty workspace). When the user creates or picks
    // the first design and nothing is docked yet, drop in the Filter-Design
    // preset (Design Editor left, Optical Evaluation right) so they aren't left
    // staring at the empty state. Once any window is open we never auto-arrange.
    useEffect(() => {
        if (activeDesignId && openWindowIds.length === 0) applyPreset('filter-design');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeDesignId]);

    // A window pointing the user to another one, as the merit function wizard
    // does to Measured Spectra when a design has no curve (utils/misc/toolRequest.ts).
    useEffect(() => {
        const onRequest = (event: Event) => {
            const e = event as CustomEvent<{ toolId?: string }>;
            if (e.detail?.toolId) openTool(e.detail.toolId, { focusExisting: true });
        };
        window.addEventListener(OPEN_TOOL_EVENT, onRequest);
        return () => window.removeEventListener(OPEN_TOOL_EVENT, onRequest);
    }, [openTool]);

    return {
        toolRequests, layoutRequest, setOpenWindowIds,
        openTool, applyPreset, saveLayout, restoreLayout,
    };
}
