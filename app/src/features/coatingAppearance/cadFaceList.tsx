import { memo, useEffect, useId, useMemo, useRef, type KeyboardEvent } from 'react';
import type en from '../../constants/locales/en.js';
import type { CadFace, CadModel } from './cad.js';
import { selectedFaceTarget, type FaceTarget } from './cadFaceView.js';
import type { Palette } from '../../constants/colorPalettes.js';
import { ActionButton } from '../../components/windows/analysis/chrome/controls.js';
import { faceGesture, type FaceSelection, type SelectFace } from './cadFaceSelection.js';
import { coatingSourceLabel, localCoatingLabels } from './coatingLabels.js';
import type { SourceLookup } from './coatingSourcesFaces.js';

type Words = typeof en.coatingAppearance;
type Props = {
    c: Palette; w: Words; model: CadModel; selection: FaceSelection; onSelect: SelectFace; onNormal: (target: FaceTarget) => void;
    assignments: Record<string, string>; getSource: SourceLookup; pickCount: number;
};

function faceLabel(w: Words, index: number, partName: string) {
    const face = w.numberedFace(index + 1);
    const part = partName.trim();
    return !part || /^Open CASCADE(?:\s+STEP\s+translator\b.*)?$/i.test(part) ? face : `${face} · ${part}`;
}

function navigateFaces(event: KeyboardEvent, faces: readonly CadFace[], active: number, onSelect: SelectFace) {
    const additive = event.ctrlKey || event.metaKey;
    const next: Record<string, number> = { ArrowUp: Math.max(0, active - 1), ArrowDown: Math.min(faces.length - 1, active + 1),
        Home: 0, End: faces.length - 1 };
    const index = next[event.key];
    if (event.key === 'Escape') onSelect(null, 'clear');
    else if (additive && event.key.toLowerCase() === 'a') onSelect(null, 'all');
    else if (event.key === ' ' || event.key === 'Enter') onSelect(faces[Math.max(active, 0)]!.id, 'toggle');
    else if (index !== undefined) onSelect(faces[index]!.id, event.shiftKey ? faceGesture(event) : additive ? 'focus' : 'only');
    else return;
    event.preventDefault();
}

export const CadFaceList = memo(function CadFaceList({ c, w, model, selection, onSelect, onNormal, assignments, getSource, pickCount }: Props) {
    const { faces } = model;
    const target = useMemo(() => selectedFaceTarget(model, selection), [model, selection]);
    const { active, ids } = selection;
    const list = useRef<HTMLDivElement>(null);
    const id = useId();
    const labels = useMemo(() => faces.map((face, index) => faceLabel(w, index, face.partName)), [faces, w]);
    const coatings = useMemo(() => {
        const names = localCoatingLabels(w);
        for (const source of Object.values(assignments)) {
            if (!names.has(source)) names.set(source, coatingSourceLabel(getSource(source), w));
        }
        return names;
    }, [assignments, getSource, w]);

    useEffect(() => {
        list.current?.children.item(active)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }, [faces, active, pickCount]);

    return <>
        <div className="appearance-face-heading">
            <h3 id={`${id}-label`}>{w.stepFaces}</h3>
            <small role="status">{w.faceCount(ids.size, faces.length)}</small>
        </div>
        <small id={`${id}-help`}>{w.chooseFace}</small>
        <div className="appearance-face-actions">
            <ActionButton c={c} label={w.allFaces} disabled={ids.size === faces.length} onClick={() => onSelect(null, 'all')}/>
            <ActionButton c={c} label={w.clearFaces} disabled={!ids.size} onClick={() => onSelect(null, 'clear')}/>
            <ActionButton c={c} label={w.normalToFace} title={w.normalToFaceTip} disabled={!target}
                onClick={() => { if (target) onNormal(target); }}/>
        </div>
        <div className="appearance-face-list" role="listbox" aria-multiselectable="true" tabIndex={0} ref={list}
            onKeyDown={event => navigateFaces(event, faces, active, onSelect)}
            aria-labelledby={`${id}-label`} aria-describedby={`${id}-help`}
            aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}>
            {faces.map((face, index) => {
                const coating = coatings.get(assignments[face.id] ?? 'bare');
                return <div key={face.id} id={`${id}-${index}`} role="option" aria-selected={ids.has(face.id)} data-active={index === active}
                    className="appearance-face-option" onClick={event => {
                        list.current?.focus({ preventScroll: true });
                        const check = (event.target as HTMLElement).closest('.appearance-face-check');
                        onSelect(face.id, check && !event.shiftKey ? 'toggle' : faceGesture(event));
                    }}>
                    <i className="appearance-face-check" aria-hidden="true"/>
                    <span title={labels[index]}>{labels[index]}</span>
                    <span title={coating}>{coating}</span>
                </div>;
            })}
        </div>
    </>;
});
