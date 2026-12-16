import type en from '../../constants/locales/en.js';
import type { CoatingSource } from '../coatingChooser/coatingSources.js';
import { blackenedSource, groundGlassSource } from './coatingSourcesFaces.js';

type Words = typeof en.coatingAppearance;

export function localCoatingLabels(w: Words): Map<string, string> {
    return new Map([
        ['front', w.frontStack], ['back', w.backStack], ['bare', w.bare],
        [groundGlassSource, w.groundGlass], [blackenedSource, w.blackenedFace],
    ]);
}

export function coatingSourceLabel(source: CoatingSource | undefined, w: Words) {
    if (!source) return w.unavailable;
    if (source.kind === 'file' || source.kind === 'project') {
        const side = source.side === 'back' ? w.rearFace : w.frontFace;
        return [source.name, side, source.folderPath].filter(Boolean).join(' · ');
    }
    return source.name;
}
