/**
 * The Monitor Worksheet's export: the table copied or saved, the signal curves
 * saved, and the chart saved as a picture, written the way the export settings
 * say (exportModel.ts).
 *
 * The settings are the user's, not the design's: they are kept in this
 * browser's storage, as the Process Exporter keeps its own, and every design
 * exports the same way. One file goes through a save dialog; one file per chip
 * goes into a folder the user picks.
 */

import { textClipboard } from '../../../../utils/misc/textClipboard.js';
import { saveChartPicture } from '../../../ui/chartPicture.js';
import { matName } from '../wizardShared.ts';
import { curveFiles, outputFrom, tableFiles } from './exportModel.ts';

import type { RefObject } from 'react';
import type { EChartsType } from 'echarts';
import type en from '../../../../constants/locales/en.js';
import type { useMonitorWorksheet } from './useMonitorWorksheet.js';
declare const React: typeof import('react');
type Output = ReturnType<typeof outputFrom>;
type File = ReturnType<typeof tableFiles>[number];
type Host = Window & { electronAPI?: { spectrumSaveFile: (text: string, name: string) => Promise<{ success?: boolean; canceled?: boolean; error?: string }>;
    pickProcessSaveDir: () => Promise<{ dir?: string; error?: string }>; saveProcessFiles: (files: File[], dir: string) => Promise<{ success?: boolean; error?: string }> } };
const { useEffect, useRef, useState } = React;

const PERSIST_KEY = 'tfstudio-monitor-worksheet-export-v1';
// As long as the shared menu shows its own Copied and Saved.
const ACK_MS = 1500;

function loadOutput() {
    try {
        return outputFrom(JSON.parse(localStorage.getItem(PERSIST_KEY)!));
    } catch (_) {
        return outputFrom(null);
    }
}

function storeOutput(output: Output) {
    try { localStorage.setItem(PERSIST_KEY, JSON.stringify(output)); } catch (_) {}
}

// { saved: true }, { error } with why, or {} for a dialog the user closed.
async function writeFiles(files: File[]) {
    const api = (window as Host).electronAPI!;
    if (files.length === 1) {
        const result = await api.spectrumSaveFile(files[0]!.content, files[0]!.filename);
        if (result?.success) return { saved: true };
        return result?.canceled ? {} : { error: result?.error || 'unknown' };
    }
    const pick = await api.pickProcessSaveDir();
    if (!pick?.dir) return pick?.error ? { error: pick.error } : {};
    const result = await api.saveProcessFiles(files, pick.dir);
    return result?.success ? { saved: true } : { error: result?.error || 'unknown' };
}

// The chip glass by name; a glass no catalog holds, which the window already
// reports, by its id.
function glassName(resolveMat: Parameters<typeof matName>[0], id: string) {
    try { return matName(resolveMat, id); } catch (_) { return id; }
}

// What the run was, for the files' # lines.
function runMeta(state: ReturnType<typeof useMonitorWorksheet>) {
    const { design, session, resolveMat, chipMaterial } = state;
    return {
        designName: design?.name || 'design',
        char: session.char, theta: session.theta, pol: session.polarization,
        chipGlass: glassName(resolveMat, chipMaterial || design?.substrate?.material || 'builtin:BK7'),
        witnessRatio: session.witnessRatio,
    };
}

export function useWorksheetExport({ state, columns, tableRows, chartRef, t }: { state: ReturnType<typeof useMonitorWorksheet>; columns: Parameters<typeof tableFiles>[0]['columns']; tableRows: Parameters<typeof tableFiles>[0]['rows']; chartRef: RefObject<EChartsType | null>; t: typeof en }) {
    const mw = t.monitorWorksheet;
    const [output, setOutput] = useState(loadOutput);
    const [ack, setAck] = useState<string | null>(null);
    const [failed, setFailed] = useState<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => clearTimeout(timer.current!), []);

    const setOutputOption = (key: string, value: string | number) => setOutput(previous => {
        const next = { ...previous, [key]: value };
        storeOutput(next);
        return next;
    });
    const acknowledge = (kind: string) => {
        clearTimeout(timer.current!);
        setFailed(null);
        setAck(kind);
        timer.current = setTimeout(() => setAck(null), ACK_MS);
    };
    const fail = (reason: string) => { setAck(null); setFailed(reason); };
    const run = async (operation: () => Promise<boolean>, kind: 'saved' | 'copied') => {
        try {
            if (await operation()) acknowledge(kind);
        } catch (error) {
            fail(error instanceof Error ? error.message : String(error));
        }
    };
    const save = (files: File[]) => run(async () => {
        const result = await writeFiles(files);
        if (result.error) fail(result.error);
        return !!result.saved;
    }, 'saved');

    const meta = () => runMeta(state);
    const table = (options: Output) => tableFiles({ columns, rows: tableRows, meta: meta(), output: options });
    const curveNames = {
        step: '#', chip: mw.colChip, lambda: mw.colLambda,
        thickness: mw.colLayerThickness, position: mw.axisThickness, signal: mw.axisSignal,
    };
    const items = [
        {
            key: 'copy-table', label: mw.copyTable,
            onClick: () => run(async () => {
                const clipboard = textClipboard();
                if (!clipboard) throw new Error(t.designEditor.layerTools.clipboardBlocked);
                await clipboard.writeText(table({ ...output, files: 'table' })[0]!.content);
                return true;
            }, 'copied'),
        },
        { key: 'save-table', label: mw.saveTable, onClick: () => save(table(output)) },
        {
            key: 'save-curves', label: mw.saveCurves,
            onClick: () => save(curveFiles({ rows: state.rows, names: curveNames, meta: meta(), output })),
        },
        {
            key: 'save-chart', label: mw.saveChart,
            onClick: () => run(() => saveChartPicture(chartRef.current), 'saved'),
        },
    ];
    return {
        output, setOutputOption, items, failed,
        copied: ack === 'copied', saved: ack === 'saved',
    };
}
