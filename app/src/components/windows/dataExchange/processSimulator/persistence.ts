const PERSIST_KEY = 'tfstudio-process-sim-v1';

export interface ProcessOutput {
    format: 'res' | 'csv' | 'txt';
    files: 'step' | 'table';
    header: 'layers' | 'conditions' | 'none';
    delimiter: ',' | ';' | '\t' | ' ';
    scale: 'percent' | 'fraction';
    decimals: number;
    decimalMark: '.' | ',';
}

interface ProcessSetup {
    activeSide: 'front' | 'back';
    mode: 'part' | 'chips';
    secondSurface: 'bare' | 'coated';
    quantity: 'T' | 'R';
    aoi: number;
    polarization: 'avg' | 's' | 'p';
    lambdaStart: number;
    lambdaEnd: number;
    lambdaStep: number;
    exportStep: number;
    showAll: boolean;
    rates: Record<string, number>;
    playSpeed: number;
}

export type PersistedProcessSetup = Partial<ProcessSetup> & { output?: Partial<ProcessOutput> };

export function loadPersist(): PersistedProcessSetup {
    let persisted: PersistedProcessSetup = {};
    try {
        const raw = localStorage.getItem(PERSIST_KEY);
        if (raw) {
            const value: unknown = JSON.parse(raw);
            persisted = value && typeof value === 'object' ? value as PersistedProcessSetup : {};
        }
    } catch (_) {}
    return persisted;
}

export function savePersist(patch: PersistedProcessSetup): void {
    try {
        const previous = loadPersist();
        localStorage.setItem(PERSIST_KEY, JSON.stringify({ ...previous, ...patch }));
    } catch (_) {}
}
