import { memo, useEffect, useId, useMemo, useRef, type KeyboardEvent } from 'react';
import type en from '../../constants/locales/en.js';
import type { CadFace } from './cad.js';
import { coatingSourceLabel, localCoatingLabels } from './coatingLabels.js';
import type { SourceLookup } from './coatingSourcesFaces.js';

type Words = typeof en.coatingAppearance;
type Props = {
    w: Words; faces: readonly CadFace[]; selectedIndex: number; onSelect: (id: string) => void;
    assignments: Record<string, string>; getSource: SourceLookup; pickCount: number;
};

function faceLabel(w: Words, index: number, partName: string) {
    const face = w.numberedFace(index + 1);
    const part = partName.trim();
    return !part || /^Open CASCADE(?:\s+STEP\s+translator\b.*)?$/i.test(part) ? face : `${face} · ${part}`;
}

export const CadFaceList = memo(function CadFaceList({ w, faces, selectedIndex, onSelect, assignments, getSource, pickCount }: Props) {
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
        list.current?.children.item(selectedIndex)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }, [faces, selectedIndex, pickCount]);

    function navigate(event: KeyboardEvent<HTMLDivElement>) {
        const next: Record<string, number> = { ArrowUp: Math.max(0, selectedIndex - 1), ArrowDown: Math.min(faces.length - 1, selectedIndex + 1),
            Home: 0, End: faces.length - 1 };
        const index = next[event.key];
        if (index === undefined) return;
        event.preventDefault();
        if (index !== selectedIndex) onSelect(faces[index]!.id);
    }

    return <>
        <div className="appearance-face-heading">
            <h3 id={`${id}-label`}>{w.stepFaces}</h3>
            <small>{faces.length}</small>
        </div>
        <small id={`${id}-help`}>{w.chooseFace}</small>
        <div className="appearance-face-list" role="listbox" tabIndex={0} ref={list} onKeyDown={navigate}
            aria-labelledby={`${id}-label`} aria-describedby={`${id}-help`}
            aria-activedescendant={selectedIndex >= 0 ? `${id}-${selectedIndex}` : undefined}>
            {faces.map((face, index) => {
                const coating = coatings.get(assignments[face.id] ?? 'bare');
                return <div key={face.id} id={`${id}-${index}`} role="option" aria-selected={index === selectedIndex}
                    className="appearance-face-option" onClick={() => {
                        list.current?.focus({ preventScroll: true });
                        if (index !== selectedIndex) onSelect(face.id);
                    }}>
                    <span title={labels[index]}>{labels[index]}</span>
                    <span title={coating}>{coating}</span>
                </div>;
            })}
        </div>
    </>;
});
