import type { Dispatch, SetStateAction } from 'react';
import type en from '../../../../constants/locales/en.js';
import type { electronApi } from '../../../../backend/electronApi.js';
import type { useDesign } from '../../../../state/DesignContext.js';
import type { useSetupState } from './useSetupState.js';
import type { buildDepositionModel } from './model.js';
declare const React: typeof import('react');
declare const scheduler: { yield?: () => Promise<void> } | undefined;
type Design = ReturnType<typeof useDesign>['design'];
type Setup = ReturnType<typeof useSetupState>;
type Chips = Parameters<typeof buildDepositionModel>[2];
type Progress = { i: number; total: number } | null;
type Status = { type: 'error' | 'success'; message: string } | null;
type File = { subdir?: string; filename: string; content: string };
type Options = { design: Design; setup: Setup; layerCount: number; sp: typeof en.processSim; saving: boolean; setSaving: Dispatch<SetStateAction<boolean>>; setStatusMsg: Dispatch<SetStateAction<Status>>; setProgress: Dispatch<SetStateAction<Progress>>; chipPlan: Chips };
type Host = Window & { electronAPI?: Pick<typeof electronApi, 'getAppVersion' | 'pickProcessSaveDir' | 'saveProcessFiles'> };
type Answer = { success?: boolean; canceled?: boolean; error?: string; dir?: string };

import { processFileSteps } from '../../../../utils/io/processFileExport.js';

const { useState, useEffect, useCallback } = React;

// How long the export may hold the window before handing it a turn: one
// frame. A turn after every file would cost more than the files do.
const FRAME_MS = 16;

// Lets the window repaint between steps. scheduler.yield() where the runtime
// has it; a zero timeout otherwise, which is also what tests run on.
function yieldToWindow() {
    if (typeof scheduler !== 'undefined' && typeof scheduler.yield === 'function') {
        return scheduler.yield();
    }
    return new Promise<void>(resolve => setTimeout(resolve, 0));
}

// The files of the run, built with the window kept alive. The count so far
// goes to the progress hairline each time the export hands the window a turn.
// A step that completes no file, inside a table written once per run, still
// counts.
async function collectFiles(design: Design, exportOptions: Parameters<typeof processFileSteps>[1], setProgress: Dispatch<SetStateAction<Progress>>) {
    const files: File[] = [];
    let lastTurn = performance.now();
    for await (const { file, index, total } of processFileSteps(design, exportOptions)) {
        if (file) files.push(file);
        if (performance.now() - lastTurn >= FRAME_MS) {
            setProgress({ i: index, total });
            await yieldToWindow();
            lastTurn = performance.now();
        }
    }
    return files;
}

function reportSaveError(options: Options, message: string) {
    options.setStatusMsg({ type: 'error', message });
    options.setProgress(null);
    options.setSaving(false);
}

function successMessage(sp: typeof en.processSim, files: File[], dir: string | undefined, ext: string) {
    const chips = new Set(files.map(file => file.subdir).filter(Boolean)).size;
    return chips
        ? sp.successMsgChips(files.length, ext, chips, dir)
        : sp.successMsg(files.length, ext, dir);
}

async function continueProcessSave(options: Options, pick: Answer) {
    try {
        if (pick?.canceled) {
            options.setSaving(false);
            return;
        }
        const dir = pick?.dir;
        if (!dir) {
            reportSaveError(options, options.sp.errSave(pick?.error || 'no folder'));
            return;
        }
        const appVersion = await (window as Host).electronAPI!.getAppVersion().catch(() => '');
        const files = await collectFiles(options.design, {
            activeSide: options.setup.activeSide,
            secondSurface: options.setup.secondSurface,
            quantity: options.setup.quantity,
            aoi: options.setup.aoi,
            polarization: options.setup.polarization,
            lambdaStart: options.setup.lambdaStart,
            lambdaEnd: options.setup.lambdaEnd,
            lambdaStep: options.setup.exportStep,
            outputDir: dir,
            appVersion,
            projectLabel: options.design!.name,
            chips: options.chipPlan,
            output: options.setup.output,
        }, options.setProgress);
        options.setProgress(null);
        if (!files.length) {
            reportSaveError(options, options.sp.errNoLayers);
            return;
        }
        const result = await (window as Host).electronAPI!.saveProcessFiles(files, dir) as Answer;
        if (!result?.success) {
            reportSaveError(options, options.sp.errSave(result?.error || 'unknown'));
            return;
        }
        options.setStatusMsg({
            type: 'success',
            message: successMessage(options.sp, files, result.dir, `.${options.setup.output.format}`),
        });
        options.setSaving(false);
    } catch (error) {
        reportSaveError(options, options.sp.errSave((error as { message?: string }).message || String(error)));
    }
}

async function startProcessSave(options: Options) {
    if (options.layerCount !== 0 && !options.saving) {
        options.setSaving(true);
        try {
            const pick = await (window as Host).electronAPI!.pickProcessSaveDir() as Answer;
            return continueProcessSave(options, pick);
        } catch (error) {
            reportSaveError(options, options.sp.errSave((error as { message?: string }).message || String(error)));
        }
    }
}

/**
 * The Save button. `chipPlan` is the witness chip plan when the run is being
 * read on chips, null for the part. `progress` is `{ i, total }` while the
 * files are being built and null otherwise.
 */
export function useProcessSave(design: Design, setup: Setup, layerCount: number, sp: typeof en.processSim, chipPlan: Chips = null) {
    const [saving, setSaving] = useState(false);
    const [statusMsg, setStatusMsg] = useState<Status>(null);
    const [progress, setProgress] = useState<Progress>(null);

    const handleSave = useCallback(() => startProcessSave({
        design, setup, layerCount, sp, saving, setSaving, setStatusMsg, setProgress, chipPlan,
    }), [design, layerCount, saving, setup.activeSide, setup.secondSurface,
        setup.quantity, setup.aoi, setup.polarization, setup.lambdaStart,
        setup.lambdaEnd, setup.exportStep, setup.output, sp, chipPlan]);

    useEffect(() => {
        if (!statusMsg) return;
        const timer = setTimeout(() => setStatusMsg(null), 6000);
        return () => clearTimeout(timer);
    }, [statusMsg]);

    return { saving, statusMsg, progress, handleSave };
}
