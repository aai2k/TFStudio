import { useState, useEffect, useRef } from 'react';
import { loadPersist, savePersist, type PersistedProcessSetup, type ProcessOutput } from './persistence.ts';

/**
 * The settings the window opens with before any are remembered: the front
 * deposited on the part with its back bare, T at normal incidence for
 * unpolarized light, 400 to 1100 nm at 0.5 nm on screen and in the files.
 */
const PROCESS_SETUP_DEFAULTS = Object.freeze({
    activeSide: 'front', secondSurface: 'bare', quantity: 'T', aoi: 0, polarization: 'avg',
    lambdaStart: 400, lambdaEnd: 1100, lambdaStep: 0.5, exportStep: 0.5,
});

function persistedOutput(persisted: PersistedProcessSetup, defaultOutput: Readonly<ProcessOutput>): ProcessOutput {
    const output = persisted.output;
    return { ...defaultOutput, ...(output && typeof output === 'object' ? output : {}) };
}

export function useSetupState(defaultOutput: Readonly<ProcessOutput>) {
    const persisted = useRef(loadPersist()).current;
    const D = PROCESS_SETUP_DEFAULTS;
    const [activeSide, setActiveSide] = useState(persisted.activeSide || D.activeSide);
    // What is being read in the chamber: the part, or witness chips that carry
    // only the layers assigned to them.
    const [mode, setMode] = useState<'part' | 'chips'>(persisted.mode === 'chips' ? 'chips' : 'part');
    const [secondSurface, setSecondSurface] = useState(persisted.secondSurface || D.secondSurface);
    // What the monitor reads, T or R; any other saved value opens on the default.
    const [quantity, setQuantity] = useState<'T' | 'R'>(persisted.quantity === 'R' ? 'R' : D.quantity);
    const [aoi, setAoi] = useState(persisted.aoi != null ? persisted.aoi : D.aoi);
    const [polarization, setPolarization] = useState(persisted.polarization || D.polarization);
    const [lambdaStart, setLambdaStart] = useState(persisted.lambdaStart || D.lambdaStart);
    const [lambdaEnd, setLambdaEnd] = useState(persisted.lambdaEnd || D.lambdaEnd);
    const [lambdaStep, setLambdaStep] = useState(persisted.lambdaStep || D.lambdaStep);
    const [exportStep, setExportStep] = useState(persisted.exportStep || D.exportStep);
    // What a save writes: format, file layout, header and number options.
    const [output, setOutput] = useState(() => persistedOutput(persisted, defaultOutput));
    const [showAll, setShowAll] = useState(persisted.showAll === true);
    const [rates, setRates] = useState(persisted.rates || {});
    const [playSpeed, setPlaySpeed] = useState(persisted.playSpeed || 1);
    const setOutputOption = <Key extends keyof ProcessOutput>(key: Key, value: ProcessOutput[Key]) =>
        setOutput(previous => ({ ...previous, [key]: value }));

    useEffect(() => {
        savePersist({
            activeSide, mode, secondSurface, quantity, aoi, polarization,
            lambdaStart, lambdaEnd, lambdaStep, exportStep, output, showAll,
            rates, playSpeed,
        });
    }, [activeSide, mode, secondSurface, quantity, aoi, polarization, lambdaStart,
        lambdaEnd, lambdaStep, exportStep, output, showAll, rates, playSpeed]);

    return {
        activeSide, setActiveSide,
        mode, setMode,
        secondSurface, setSecondSurface,
        quantity, setQuantity,
        aoi, setAoi,
        polarization, setPolarization,
        lambdaStart, setLambdaStart,
        lambdaEnd, setLambdaEnd,
        lambdaStep, setLambdaStep,
        exportStep, setExportStep,
        output, setOutputOption,
        showAll, setShowAll,
        rates, setRates,
        playSpeed, setPlaySpeed,
    };
}
