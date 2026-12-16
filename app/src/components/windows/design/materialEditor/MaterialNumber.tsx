import { useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { SpinInput, stepValue } from '../../../ui/numberField.js';
import { stepModifiers, useWheelStep, type StepModifiers } from '../../../ui/wheelStep.js';
import { parseNumberStrict } from '../../../../utils/misc/numberParsing.js';
import type { EditorColors } from './materialEditorUI.js';

type Props = {
    c: EditorColors; label: string; value: string; onChange: (value: string) => void;
    style: CSSProperties; placeholder?: string; step?: number; positive?: boolean;
    integer?: boolean; min?: number; max?: number;
    autoFocus?: boolean; onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
    accepts?: (value: number) => boolean;
};

// The editor previews every keystroke. Keep its exact draft text until the
// user steps a complete number, or a displayed default in an empty field.
export function MaterialNumber({ c, label, value, onChange, style, placeholder, accepts, autoFocus, onKeyDown, ...bounds }: Props) {
    const ref = useRef<HTMLInputElement>(null);
    const from = parseNumberStrict(value.trim() || placeholder || '');
    function nudge(ticks: number, modifiers: StepModifiers) {
        const next = stepValue(bounds.integer ? Math.trunc(from) : from, ticks, modifiers, bounds);
        if (next == null || next === from || (accepts && !accepts(next))) return;
        flushSync(() => onChange(String(next)));
    }
    useWheelStep(ref, Number.isFinite(from), nudge, {
        blocked: field => field.ownerDocument.activeElement !== field,
    });
    function keyDown(event: KeyboardEvent<HTMLInputElement>) {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return onKeyDown?.(event);
        event.preventDefault();
        nudge(event.key === 'ArrowUp' ? 1 : -1, stepModifiers(event));
    }
    return <SpinInput c={c} onStep={nudge} wrapperStyle={{ minWidth: 0, flexShrink: 1, width: style.width ?? '100%' }}
        input={{
            ref, type: 'text', inputMode: bounds.integer ? 'numeric' : 'decimal', 'aria-label': label, value, placeholder, autoFocus,
            style: { ...style, minWidth: 0, width: '100%' },
            onChange: event => onChange(event.target.value), onKeyDown: keyDown,
        }} />;
}
