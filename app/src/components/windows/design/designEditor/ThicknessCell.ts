import { nmToUnit, thicknessEntryToNm, thicknessText } from './units.js';
import { LAYER_TABLE } from './layerTableLayout.js';
import { useWheelStep } from '../../../ui/wheelStep.js';
import { SPIN_WIDTH, SpinArrows } from '../../../ui/SpinArrows.js';
import type { ChangeEvent, KeyboardEvent, MouseEvent, ReactNode, RefObject } from 'react';
import type { StepModifiers } from '../../../ui/wheelStep.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
declare const React: typeof import('react');
type Direction = 'up' | 'down' | 'left' | 'right';
type Activate = (event?: MouseEvent<HTMLElement>) => void;
type EditProps = { locked?: boolean; valueText: string; toNm: (raw: string) => number | null; setHover: (value: boolean) => void; onChange: (value: number) => void; onActivate?: Activate; onNavigate?: (direction: Direction) => void; onExit?: () => void; editRequest?: number; editSeed?: string | null };

const { createElement: h, useEffect, useState, useRef } = React;

/**
 * True while a thickness cell in the element's document has its text input
 * open. A step then would be undone when that input commits the value it
 * opened with, so the arrows and the wheel leave the table alone until it
 * closes.
 */
function editOpen(element: HTMLElement) {
    return element.ownerDocument.activeElement?.hasAttribute?.('data-thickness-edit') === true;
}

// ── Thickness cell ────────────────────────────────────────────────────────────
// Edits one of {nm, OT, QWOT, FWOT}. value_nm is the source of truth; the cell
// converts in/out via nmToUnit/thicknessEntryToNm so all four cells in a row
// stay in sync. Editing the QW cell, for example, recomputes the nm value (and
// every other cell rerenders from the new value_nm next paint).
//
// `primary` = true → emphasized styling for the editable "main" representation;
// the others render slightly dimmed but are equally editable.

// Editing state of a thickness cell: a centered text input. Enter commits,
// Escape cancels (via the injected commit/cancel callbacks), and blur commits.
function thicknessCellInput({ inputRef, raw, setRaw, commitAndNavigate, cancel, onActivate, c }: { inputRef: RefObject<HTMLInputElement | null>; raw: string; setRaw: (value: string) => void; commitAndNavigate: (direction: Direction | null) => void; cancel: () => void; onActivate?: Activate; c: Palette }) {
    return h('input', {
        ref: inputRef, value: raw,
        // Marks an open edit for the step arrows and the wheel (editOpen).
        'data-thickness-edit': '',
        onFocus: onActivate,
        onChange: (e: ChangeEvent<HTMLInputElement>) => setRaw(e.target.value),
        // The layer row selects itself on click and puts focus back on the list
        // for keyboard navigation. While this cell is being edited the input owns
        // the focus, so a click meant to place the caret must not reach the row —
        // it would blur the input and commit the value mid-edit.
        onClick: (e: MouseEvent<HTMLInputElement>) => e.stopPropagation(),
        onBlur: () => commitAndNavigate(null),
        onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                commitAndNavigate(e.shiftKey ? 'up' : 'down');
            }
            if (e.key === 'Tab') {
                e.preventDefault();
                commitAndNavigate(e.shiftKey ? 'left' : 'right');
            }
            if (e.key === 'Escape') { e.preventDefault(); cancel(); }
        },
        style: {
            width: '100%', height: 22, boxSizing: 'border-box',
            backgroundColor: c.bg, color: c.text,
            border: `1px solid ${c.accent}`, borderRadius: 3,
            fontSize: 12, fontFamily: 'system-ui, -apple-system, sans-serif',
            padding: `0 ${LAYER_TABLE.numericTextInset}px`, outline: 'none', textAlign: 'right'
        }
    });
}

// Read-only state of a thickness cell. All unlocked cells use the full text
// color (not textDim) so OT/QW/FW don't look disabled. The primary nm column is
// heavier and slightly larger to mark it as the canonical representation. A
// hover background signals "you can click here" for all four units, and a
// hovered cell that can step shows its arrows with the value moved clear of them.
// The arrows take the room of the text insets rather than the text's own, so a
// value up to 9999.99 nm stays whole while it is being stepped. A cell inside a
// rectangle of selected cells is shaded; the focused one is outlined.
function cellBackground({ active, inRange, hover, locked, c }: { active: boolean; inRange: boolean; hover: boolean; locked?: boolean; c: Palette }) {
    if (active) return c.accent + '12';
    if (inRange) return c.accent + '33';
    return hover && !locked ? (c.hover || c.panel) : 'transparent';
}

function thicknessCellDisplay({ text, titleText, locked, primary, active, inRange, hover,
    startEdit, setHover, onActivate, displayRef, spin, c }: { text: string; titleText?: string; locked?: boolean; primary?: boolean; active: boolean; inRange: boolean; hover: boolean; startEdit: () => void; setHover: (value: boolean) => void; onActivate?: Activate; displayRef: RefObject<HTMLDivElement | null>; spin: ReactNode; c: Palette }) {
    const inset = LAYER_TABLE.numericTextInset;
    return h('div', {
        ref: displayRef,
        onClick: event => onActivate?.(event),
        onDoubleClick: () => startEdit(),
        onMouseEnter: () => setHover(true),
        onMouseLeave: () => setHover(false),
        title: `${text} — ${titleText}${locked ? ' (locked)' : ' — double-click to edit'}`,
        style: {
            width: '100%', height: 22, lineHeight: '20px', boxSizing: 'border-box',
            color: locked ? c.textDim : c.text,
            fontSize: primary ? 12 : 11,
            fontWeight: primary ? 600 : 400,
            textAlign: 'right', padding: spin ? `0 ${SPIN_WIDTH + 2}px 0 1px` : `0 ${inset}px`,
            position: 'relative',
            cursor: locked ? 'default' : 'text',
            borderRadius: 3,
            border: `1px solid ${active ? c.accent : (hover && !locked ? c.border : 'transparent')}`,
            backgroundColor: cellBackground({ active, inRange, hover, locked, c }),
            userSelect: 'none', fontVariantNumeric: 'tabular-nums',
            transition: 'background-color 80ms, border-color 80ms',
            // Never let a long value spill into neighbouring columns — clip to
            // the fixed cell width; the full value is in the title tooltip.
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }
    }, text, spin);
}

// Place the caret in a freshly opened input: behind a typed seed character, or
// selecting the whole value so typing replaces it.
function focusNewInput(input: HTMLInputElement | null, seeded: boolean) {
    if (!input) return;
    if (seeded) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
    } else {
        input.select();
    }
}

// Editing state of one thickness cell. `valueText` is what an edit opens with,
// `toNm(raw)` reads typed text as nm or null, and `editRequest` opens an edit
// from outside (keyboard navigation), seeded with `editSeed`.
export function useThicknessEdit({ locked, valueText, toNm, setHover,
    onChange, onActivate, onNavigate, onExit, editRequest, editSeed }: EditProps) {
    const [editing, setEditing] = useState(false);
    const [raw, setRaw]         = useState('');
    const inputRef = useRef<HTMLInputElement>(null);
    const finishRef = useRef(false);
    const openedRef = useRef<string | null>(null);       // the text an edit opened with, until something is typed
    const lastEditRequestRef = useRef(0);

    // `seed` is the character the user typed to start the edit. The cell then
    // opens holding just that character, caret behind it, rather than the
    // current value selected for replacement.
    const startEdit = (seed: string | null = null) => {
        if (locked) return;
        onActivate?.();
        finishRef.current = false;
        setHover(false);
        openedRef.current = seed != null ? null : valueText;
        setRaw(seed != null ? seed : valueText);
        setEditing(true);
        setTimeout(() => focusNewInput(inputRef.current, seed != null), 0);
    };

    const commit = () => {
        if (finishRef.current) return false;
        finishRef.current = true;
        const nm = toNm(raw);
        // Text left as it opened is the rounded display of the value, not an
        // edit: writing it back would round the stored thickness and add an
        // undo step.
        if (nm != null && raw !== openedRef.current) onChange(nm);
        setHover(false);
        setEditing(false);
        return nm != null;
    };
    const cancel = () => {
        finishRef.current = true;
        setHover(false);
        setEditing(false);
        requestAnimationFrame(() => onExit?.());
    };
    const commitAndNavigate = (direction: Direction | null) => {
        if (commit() && direction) onNavigate?.(direction);
    };

    useEffect(() => {
        if (editRequest && editRequest !== lastEditRequestRef.current) {
            lastEditRequestRef.current = editRequest;
            startEdit(editSeed);
        }
    }, [editRequest]);

    return { editing, raw, setRaw, inputRef, startEdit, cancel, commitAndNavigate };
}

// `designMaterials` is the design's own `materials` block, so a layer whose
// material travels inside the design converts with that definition. An optical
// unit of a material that resolves nowhere has no value to show and shows a
// dash; typing into it commits nothing, and it has no arrows to step with.
// `onStep(ticks, modifiers)` steps the value from the arrows, and from the wheel
// while the cell is `active`; `stepTitles` holds the arrows' `up` and `down`
// tooltips. `title` names the unit, as the column heading's tooltip does.
// `inRange` marks the cell as inside a rectangle of selected cells.
export function ThicknessCell({ value_nm, onChange, locked, c, materialId, refLambda,
    unit, title, primary, active = false, inRange = false, editRequest = 0, editSeed = null,
    onActivate, onNavigate, onExit, designMaterials, onStep, stepTitles }: { value_nm: number; onChange: (value: number) => void; locked?: boolean; c: Palette; materialId?: string; refLambda: number; unit: string; title?: string; primary?: boolean; active?: boolean; inRange?: boolean; editRequest?: number; editSeed?: string | null; onActivate?: Activate; onNavigate?: (direction: Direction) => void; onExit?: () => void; designMaterials?: Parameters<typeof nmToUnit>[4]; onStep?: (ticks: number, modifiers: StepModifiers) => void; stepTitles?: { up: string; down: string } }) {
    const [hover, setHover] = useState(false);
    const displayRef = useRef<HTMLDivElement>(null);

    const valueText = thicknessText(nmToUnit(value_nm, materialId, refLambda, unit, designMaterials), unit);
    const hasValue  = valueText !== '';
    const edit = useThicknessEdit({
        locked, setHover, onChange, onActivate, onNavigate, onExit, editRequest, editSeed,
        valueText,
        toNm: raw => thicknessEntryToNm(raw, materialId, refLambda, unit, designMaterials),
    });
    const steppable = hasValue && !locked && !!onStep;
    // Only the active cell, the outlined one in the selected row, takes the
    // wheel. Over any other the wheel scrolls the list, so scrolling past a
    // column of thicknesses changes none of them.
    useWheelStep(displayRef, steppable && active && !edit.editing, onStep!, { blocked: editOpen });

    if (edit.editing) {
        return thicknessCellInput({ ...edit, onActivate, c });
    }

    return thicknessCellDisplay({
        text: hasValue ? valueText : '–',
        titleText: title,
        locked, primary, active, inRange, hover, startEdit: edit.startEdit, setHover, onActivate, displayRef,
        spin: hover && steppable ? h(SpinArrows, { titles: stepTitles!, onStep: onStep!, blocked: editOpen, c }) : null,
        c,
    });
}
