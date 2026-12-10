import { useEffect, useRef, useState } from 'react';
import { SelectField } from '../../components/windows/analysis/chrome/controls.js';
import type { Palette } from '../../constants/colorPalettes.js';
import type en from '../../constants/locales/en.js';
import { ILLUMINANTS } from '../../utils/physics/colorimetry/tables.js';
import { describedLabel } from '../../utils/physics/spectralWeightings.js';
import { IlluminantFileError, parseIlluminantFile } from './illuminantImport.js';
import type { AppearanceIlluminant, ImportedIlluminant, LampIlluminant, StandardIlluminant } from './illuminants.js';

type Words = typeof en.coatingAppearance;
type ImportStatus = IlluminantFileError['code'] | 'illuminantReadFailed' | 'illuminantLoading' | null;

export function useIlluminantImport(onImport: (source: ImportedIlluminant) => void) {
    const revision = useRef(0);
    const [status, setStatus] = useState<ImportStatus>(null);
    useEffect(() => () => { revision.current++; }, []);

    function clear() {
        revision.current++;
        setStatus(null);
    }

    async function load(file: File) {
        const request = ++revision.current;
        setStatus('illuminantLoading');
        try {
            const text = await file.text();
            if (request !== revision.current) return;
            onImport(parseIlluminantFile(text, file.name));
            setStatus(null);
        } catch (error) {
            if (request !== revision.current) return;
            setStatus(error instanceof IlluminantFileError ? error.code : 'illuminantReadFailed');
        }
    }

    return { status, load, clear };
}

const lampLabels = {
    'LED-B1': 'warmLed',
    'LED-B3': 'neutralLed',
    'LED-B5': 'coolLed',
    FL2: 'standardFluorescent',
    FL7: 'broadbandFluorescent',
    FL11: 'narrowbandFluorescent',
} as const satisfies Record<LampIlluminant, keyof Words>;

const sourceId = (source: AppearanceIlluminant) => typeof source === 'string' ? source : 'file:' + source.name;

export function IlluminantControl({ c, w, sourceWords, selected, imported, onSelect }: {
    c: Palette; w: Words; sourceWords: typeof en.illuminants; selected: AppearanceIlluminant;
    imported: readonly ImportedIlluminant[]; onSelect: (source: AppearanceIlluminant) => void;
}) {
    const choices = [
        ...ILLUMINANTS.map(entry => ({ source: entry.id as StandardIlluminant, label: 'CIE ' + describedLabel(entry, sourceWords) })),
        ...(Object.entries(lampLabels) as [LampIlluminant, typeof lampLabels[LampIlluminant]][])
            .map(([source, key]) => ({ source, label: 'CIE ' + source + ' (' + w[key] + ')' })),
        ...imported.map(source => ({ source, label: source.name })),
    ];
    const options = choices.map(({ source, label }) => ({ id: sourceId(source), label }));

    return <label className="appearance-field"><span>{w.source}</span>
        <SelectField c={c} value={sourceId(selected)} options={options} width="100%" onChange={id => {
            const choice = choices.find(({ source }) => sourceId(source) === id);
            if (choice) onSelect(choice.source);
        }}/>
    </label>;
}
