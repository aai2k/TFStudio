import { useEffect, useRef, useState } from 'react';
import { ActionButton, SelectField } from '../../components/windows/analysis/chrome/controls.js';
import { CurveEditor } from '../../components/windows/dataExchange/curveEditor/CurveEditor.js';
import { emptyTable, type Table } from '../../components/windows/dataExchange/curveEditor/curveTable.js';
import { pickCurveFile, type ApplyCurve } from '../../components/windows/dataExchange/curveEditor/toolActions.js';
import type { Palette } from '../../constants/colorPalettes.js';
import type en from '../../constants/locales/en.js';
import { ILLUMINANTS } from '../../utils/physics/colorimetry/tables.js';
import { describedLabel } from '../../utils/physics/spectralWeightings.js';
import { IlluminantFileError, illuminantFromTable, type LampAttachment } from './illuminantImport.js';
import type { AppearanceIlluminant, LampIlluminant, StandardIlluminant } from './illuminants.js';

type Words = typeof en.coatingAppearance;
type ImportStatus = 'illuminantFileFormat' | 'illuminantReadFailed' | 'illuminantLoading' | null;

export function useIlluminantImport(w: Words, onImport: (source: LampAttachment) => void) {
    const revision = useRef(0);
    const [status, setStatus] = useState<ImportStatus>(null);
    const [draft, setDraft] = useState<Table | null>(null);
    useEffect(() => () => { revision.current++; }, []);

    function clear() {
        revision.current++;
        setStatus(null);
        setDraft(null);
    }

    function edit(source: LampAttachment) {
        clear();
        setDraft(source.table);
    }

    async function load() {
        const request = ++revision.current;
        setStatus('illuminantLoading');
        const result = await pickCurveFile(emptyTable('weight'));
        if (request !== revision.current) return;
        if (result && 'error' in result) {
            setStatus(result.error === 'read' ? 'illuminantReadFailed' : 'illuminantFileFormat');
            return;
        }
        setStatus(null);
        if (result) setDraft(result.table);
    }

    const apply: ApplyCurve = (table, { reportError }) => {
        try {
            onImport(illuminantFromTable(table));
            clear();
        } catch (error) {
            if (!(error instanceof IlluminantFileError)) throw error;
            reportError(w[error.code]);
        }
    };

    return { status, load, clear, edit, draft, apply };
}

export function IlluminantEditor({ c, t, editor }: {
    c: Palette; t: typeof en; editor: ReturnType<typeof useIlluminantImport>;
}) {
    if (!editor.draft) return null;
    const w = t.coatingAppearance;
    const curveEditor = { ...t.curveEditor, weight: w.relativePower, needTwoRows: w.illuminantFileFormat };
    return <CurveEditor c={c} t={{ ...t, curveEditor }} title={w.illuminantEditor}
        table={editor.draft} design={null} onApply={editor.apply} onCancel={editor.clear}/>;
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

export function IlluminantControl({ c, w, sourceWords, selected, attached, onSelect, editor }: {
    c: Palette; w: Words; sourceWords: typeof en.illuminants; selected: AppearanceIlluminant;
    attached: LampAttachment | null; onSelect: (source: AppearanceIlluminant) => void;
    editor: ReturnType<typeof useIlluminantImport>;
}) {
    const choices = [
        ...ILLUMINANTS.map(entry => ({ source: entry.id as StandardIlluminant, label: 'CIE ' + describedLabel(entry, sourceWords) })),
        ...(Object.entries(lampLabels) as [LampIlluminant, typeof lampLabels[LampIlluminant]][])
            .map(([source, key]) => ({ source, label: 'CIE ' + source + ' (' + w[key] + ')' })),
        ...(attached ? [{ source: attached, label: attached.name }] : []),
    ];
    const options = choices.map(({ source, label }) => ({ id: sourceId(source), label }));

    const loading = editor.status === 'illuminantLoading';
    return <>
        <label className="appearance-field"><span>{w.source}</span>
            <SelectField c={c} value={sourceId(selected)} options={options} width="100%" onChange={id => {
                const choice = choices.find(({ source }) => sourceId(source) === id);
                if (choice) onSelect(choice.source);
            }}/>
        </label>
        {attached && typeof selected === 'string' && <small>{attached.name}</small>}
        <div className="appearance-lamp-actions">
            {attached && <ActionButton c={c} label={w.editIlluminant} onClick={() => editor.edit(attached)}/>}
            <ActionButton c={c} label={attached ? w.replaceIlluminant : w.importIlluminant} onClick={editor.load} disabled={loading}/>
        </div>
        <small>{w.illuminantFormatHelp}</small>
        {editor.status && <small role={loading ? 'status' : 'alert'}>{w[editor.status]}</small>}
    </>;
}
