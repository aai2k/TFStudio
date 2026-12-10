import { useState } from 'react';
import type en from '../../constants/locales/en.js';
import type { Palette } from '../../constants/colorPalettes.js';
import { CoatingDesignChooser, type ChooserTab } from '../coatingChooser/CoatingDesignChooser.js';
import type { CoatingPreviewDestination } from '../coatingChooser/coatingStackPreview.js';
import type { useCoatingSources } from '../coatingChooser/coatingSourcesHook.js';
import { coatingSourceLabel, localCoatingLabels } from './coatingLabels.js';

type Catalog = ReturnType<typeof useCoatingSources>;
type Props = { c: Palette; t: typeof en; catalog: Catalog; label: string; value: string | null; assign: (id: string) => void;
    destination?: CoatingPreviewDestination };
export function CoatingPicker(props: Props) {
    const { t, catalog, value, label, assign } = props, w = t.coatingAppearance;
    const [browser, setBrowser] = useState<ChooserTab | null>(null);
    const localSources = localCoatingLabels(w);
    const current = value === null ? w.mixedCoatings : localSources.get(value) ?? coatingSourceLabel(catalog.getSource(value), w);
    function select(id: string) {
        if (id === 'library' || id === 'designs') setBrowser(id);
        else assign(id);
    }
    return <>
        <label className="appearance-field"><span>{label}</span>
            <select aria-label={label} title={current} value={value ?? ''} onChange={event => select(event.target.value)}>
                {value === null && <option value="" disabled>{current}</option>}
                {Array.from(localSources, ([id, name]) => <option key={id} value={id}>{name}</option>)}
                {value !== null && !localSources.has(value) && <option value={value}>{current}</option>}
                <option value="library">{w.browseLibrary}</option><option value="designs">{w.browseDesigns}</option>
            </select>
        </label>
        {browser && <CoatingDesignChooser c={props.c} t={t} catalog={catalog} initialTab={browser} initialId={value ?? undefined} target={label} destination={props.destination}
            onApply={source => { assign(source.id); setBrowser(null); }} onCancel={() => setBrowser(null)}/>}
    </>;
}
