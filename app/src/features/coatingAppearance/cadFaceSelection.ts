import type { CadFace, CadPoint } from './cad.js';

export type FaceGesture = 'pick' | 'only' | 'toggle' | 'range' | 'addRange' | 'focus' | 'all' | 'clear';
export type FacePick = { point: CadPoint; normal: CadPoint };
export type SelectFace = (id: string | null, gesture: FaceGesture, pick?: FacePick) => void;
export interface FaceSelection {
    ids: ReadonlySet<string>;
    active: number;
    anchor: number;
    pick?: FacePick;
}
export const emptyFaceSelection: FaceSelection = { ids: new Set(), active: -1, anchor: -1 };

export function faceGesture(event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): FaceGesture {
    const additive = event.ctrlKey || event.metaKey;
    if (event.shiftKey) return additive ? 'addRange' : 'range';
    return additive ? 'toggle' : 'pick';
}

export function selectCadFaces(faces: readonly CadFace[], previous: FaceSelection, id: string | null,
    gesture: FaceGesture, pick?: FacePick): FaceSelection {
    if (gesture === 'all' || gesture === 'clear') {
        const ids = gesture === 'all' ? new Set(faces.map(face => face.id)) : emptyFaceSelection.ids;
        return { ids, active: previous.active, anchor: ids.size ? previous.active : -1 };
    }
    const active = faces.findIndex(face => face.id === id);
    if (active < 0) return previous;
    if (gesture === 'focus') return { ...previous, active };
    if (gesture === 'range' || gesture === 'addRange') {
        const anchor = previous.anchor < 0 ? active : previous.anchor;
        const ids = new Set(gesture === 'addRange' ? previous.ids : []);
        for (let i = Math.min(active, anchor); i <= Math.max(active, anchor); i++) ids.add(faces[i]!.id);
        return { active, anchor, ids };
    }
    const selected = faces[active]!.id;
    const ids = pickFace(previous.ids, selected, gesture);
    return { active, anchor: active, ids, pick: ids.size === 1 && ids.has(selected) ? pick : undefined };
}

function pickFace(previous: ReadonlySet<string>, id: string, gesture: 'pick' | 'only' | 'toggle') {
    if (gesture === 'toggle') {
        const ids = new Set(previous);
        if (!ids.delete(id)) ids.add(id);
        return ids;
    }
    if (gesture === 'pick' && previous.size === 1 && previous.has(id)) return emptyFaceSelection.ids;
    return new Set([id]);
}
