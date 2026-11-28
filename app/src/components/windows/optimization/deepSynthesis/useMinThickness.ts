import { usePersistentNumber } from '../../../ui/usePersistentState.js';
import { synthesisMntFloor, deriveDMinDefault, loadDMinTrack, dMinTyped } from '../synthesisShared/minThickness.js';
import { DEEP_RUN_DEFAULTS } from '../../../../utils/synthesis/deepSynthesis/settings.js';
import { DEEP_DMIN_KEY } from './deepSynthesisSettings.js';

declare const React: typeof import('react');
const { useCallback, useEffect, useRef, useState } = React;

// The thickness floor follows the strictest MNT row of the merit function and
// the window default without one (synthesisShared/minThickness.js); a value
// the user typed stays until the design changes. Stored under the window's own
// key, so it moves independently of the Structural and GE floors. Returns the
// floor (nm), its setter for a typed value, and the MNT floor the note under
// the field compares against.
export function useMinThickness(design: Parameters<typeof synthesisMntFloor>[0], runningRef: { current: boolean }) {
    const fallback = DEEP_RUN_DEFAULTS.dMin;
    const [dMin, setDMin] = usePersistentNumber(DEEP_DMIN_KEY, fallback);
    const maxMNT = synthesisMntFloor(design);
    const dMinRef = useRef(dMin);
    const [track] = useState(() => loadDMinTrack(DEEP_DMIN_KEY));
    useEffect(() => { dMinRef.current = dMin; }, [dMin]);
    useEffect(() => {
        deriveDMinDefault(design, maxMNT > 0 ? maxMNT : fallback, { track, runningRef, dMinRef, setDMin });
    }, [maxMNT, design?.id]);
    const onTyped = useCallback((value: number) => { dMinTyped(track); setDMin(value); }, []);
    return { dMin, setDMin: onTyped, maxMNT };
}
