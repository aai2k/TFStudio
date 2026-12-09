import { useState } from 'react';
import type en from '../../constants/locales/en.js';
import type { Palette } from '../../constants/colorPalettes.js';
import { CoatingDesignChooser, type ChooserTab } from '../coatingChooser/CoatingDesignChooser.js';
import type { CoatingPreviewDestination } from '../coatingChooser/coatingStackPreview.js';
import { type CoatingSource } from '../coatingChooser/coatingSources.js';
import type { useCoatingSources } from '../coatingChooser/coatingSourcesHook.js';
import { groundGlassSource } from './coatingSourcesFaces.js';

type Catalog = ReturnType<typeof useCoatingSources>;
type Props = { c: Palette; t: typeof en; catalog: Catalog; label: string; value: string; assign: (id: string) => void;
    destination?: CoatingPreviewDestination };
function sourceLabel(source: CoatingSource | undefined, w: typeof en.coatingAppearance) {
    if (!source) return w.unavailable;
    if (source.kind === 'file' || source.kind === 'project') {
        return [source.folderPath, source.name, source.side === 'back' ? w.rearFace : w.frontFace].filter(Boolean).join(' · ');
    }
    return source.name;
}

export function CoatingPicker(props: Props) {
    const { t, catalog, value, label, assign } = props, w = t.coatingAppearance;
    const [browser, setBrowser] = useState<ChooserTab | null>(null);
    const localSources: Readonly<Record<string, string>> = { front: w.frontStack, back: w.backStack, bare: w.bare, [groundGlassSource]: w.groundGlass };
    const local = Object.hasOwn(localSources, value);
    const current = local ? localSources[value] : sourceLabel(catalog.getSource(value), w);
    function select(id: string) {
        if (id === 'library' || id === 'designs') setBrowser(id);
        else assign(id);
    }
    return <>
        <label className="appearance-field"><span>{label}</span>
            <select aria-label={label} title={current} value={value} onChange={event => select(event.target.value)}>
                {Object.entries(localSources).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                {!local && <option value={value}>{current}</option>}
                <option value="library">{w.browseLibrary}</option><option value="designs">{w.browseDesigns}</option>
            </select>
        </label>
        {browser && <CoatingDesignChooser c={props.c} t={t} catalog={catalog} initialTab={browser} initialId={value} target={label} destination={props.destination}
            onApply={source => { assign(source.id); setBrowser(null); }} onCancel={() => setBrowser(null)}/>}
    </>;
}
