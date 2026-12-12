import { useId, useState } from 'react';
import { tablerIcon } from '../../components/ui/tablerIcons.js';
import type en from '../../constants/locales/en.js';
import type { Palette } from '../../constants/colorPalettes.js';
import { CoatingDesignChooser, coatingSourceTab, type ChooserTab } from '../coatingChooser/CoatingDesignChooser.js';
import type { CoatingPreviewDestination } from '../coatingChooser/coatingStackPreview.js';
import type { useCoatingSources } from '../coatingChooser/coatingSourcesHook.js';
import { coatingSourceLabel, localCoatingLabels } from './coatingLabels.js';

type Catalog = ReturnType<typeof useCoatingSources>;
type Props = { c: Palette; t: typeof en; catalog: Catalog; label: string; value: string | null; assign: (id: string) => void;
    destination?: CoatingPreviewDestination };
export function CoatingPicker(props: Props) {
    const { t, catalog, value, label, assign } = props, w = t.coatingAppearance;
    const [browser, setBrowser] = useState<ChooserTab | null>(null);
    const fieldId = useId();
    const localSources = localCoatingLabels(w);
    const source = value !== null && !localSources.has(value) ? catalog.getSource(value) : undefined;
    const assignedTab = coatingSourceTab(source);
    const current = value === null ? w.mixedCoatings : localSources.get(value) ?? coatingSourceLabel(source, w);
    function select(id: string) {
        if (id === 'library' || id === 'designs') setBrowser(id);
        else assign(id);
    }
    return <>
        <div className="appearance-field"><label htmlFor={fieldId}>{label}</label>
            <div className="appearance-coating-choice">
                <select id={fieldId} title={current} value={value ?? ''} onChange={event => select(event.target.value)}>
                    {value === null && <option value="" disabled>{current}</option>}
                    {Array.from(localSources, ([id, name]) => <option key={id} value={id}>{name}</option>)}
                    {value !== null && !localSources.has(value) && <option value={value}>{current}</option>}
                    <option value="library">{w.browseLibrary}</option><option value="designs">{w.browseDesigns}</option>
                </select>
                {assignedTab && <button type="button" aria-haspopup="dialog" title={w.previewOrChangeCoating}
                    aria-label={`${w.previewOrChangeCoating} (${label})`} onClick={() => setBrowser(assignedTab)}>
                    {tablerIcon('folder-open', 15)}
                </button>}
            </div>
        </div>
        {browser && <CoatingDesignChooser c={props.c} t={t} catalog={catalog} initialTab={browser} initialId={value ?? undefined} target={label} destination={props.destination}
            onApply={source => { assign(source.id); setBrowser(null); }} onCancel={() => setBrowser(null)}/>}
    </>;
}
