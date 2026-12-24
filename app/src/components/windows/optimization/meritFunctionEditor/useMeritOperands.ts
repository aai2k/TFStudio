import type { SetStateAction } from 'react';
import type { SavedDesign, SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type { useDesign } from '../../../../state/DesignContext.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Operand = SavedMeritOperand;
type Id = string | number;
type Dialog = { confirm?: boolean; title: string; message?: string; confirmLabel?: string; onConfirm: () => void; onCancel: () => void };
type Props = { design: SavedDesign; updateDesign: ReturnType<typeof useDesign>['updateDesign']; checkpoint?: () => void; setInputDialog?: (value: Dialog | null) => void; te: typeof en['meritFunctionEditor'] };
type Context = { operands: Operand[]; setOperands: (value: SetStateAction<Operand[]>) => void; setSelectedId: (value: Id | null) => void };
type Edit = { id: Id; key: string; value: unknown };
import {
    editOperand, replaceOperandTail, addOperands, insertOperand,
    duplicateOperands, deleteOperands, moveOperand,
} from './meritOperandModel.js';
import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { meritOperandSession } from './sessionState.js';
import { useWindowSession } from '../../windowSession.js';
import { useRetainedResult } from '../../analysis/useRetainedResult.js';
import { useMeritValues } from '../useMeritValues.js';

const { useCallback, useMemo } = React;
const EMPTY_OPERANDS: Operand[] = [];

function applyAdd(ctx: Context, data: Partial<Operand> | null | undefined, atIndex?: number) {
    const result = addOperands(ctx.operands, data, atIndex);
    if (!result) return;
    ctx.setOperands(result.operands);
    ctx.setSelectedId(result.selectedId!);
}

function applyDuplicate(ctx: Context, ids: Id[]) {
    const result = duplicateOperands(ctx.operands, ids);
    if (!result) return;
    ctx.setOperands(result.operands);
    if (result.selectedId) ctx.setSelectedId(result.selectedId!);
}

function applyMove(ctx: Pick<Context, "setOperands"> & { selectedId: Id | null }, direction: number) {
    if (!ctx.selectedId) return;
    ctx.setOperands(prev => moveOperand(prev, ctx.selectedId, direction));
}

function requestClear(ctx: Pick<Props, "te" | "setInputDialog"> & { operands: Operand[]; doClear: () => void }) {
    if (ctx.operands.length === 0) return;
    const message = ctx.te.clearConfirm || 'Clear all operands from the merit function table?';
    if (ctx.setInputDialog) {
        ctx.setInputDialog({
            confirm: true, title: ctx.te.clearTable || 'Clear', message,
            confirmLabel: ctx.te.clearTable || 'Clear',
            onConfirm: () => { ctx.setInputDialog!(null); ctx.doClear(); },
            onCancel: () => ctx.setInputDialog!(null),
        });
    } else if (window.confirm(message)) {
        ctx.doClear();
    }
}

export function useMeritOperands({ design, updateDesign, checkpoint, setInputDialog, te }: Props) {
    const [session, setSessionField] = useWindowSession(meritOperandSession, design);
    const selectedId = session.selectedId;
    // Handed to the table as its selection callback and held in the preset
    // hook's dependencies, so it keeps its identity rather than being rebuilt
    // on every render of a window that can be showing thousands of rows.
    const setSelectedId = useCallback(
        (value: Id | null) => setSessionField('selectedId', value), [setSessionField]);
    const operands = design?.meritOperands || EMPTY_OPERANDS;

    const setOperands = useCallback((updater: SetStateAction<Operand[]>) => {
        const newOperands = typeof updater === 'function' ? updater(operands) : updater;
        updateDesign({ meritOperands: newOperands });
    }, [operands, updateDesign]);

    // Evaluated from the sampled design so the table follows an optimizer run
    // at the live-preview cadence rather than once per progress message.
    const { design: liveDesign, preview } = useLiveDesign();
    const reading = useMeritValues(liveDesign, operands, preview);
    // Keep the table and both merit values together between preview frames.
    // Editing the operands or switching designs invalidates the previous reading.
    const rows = useMemo(() => ({ id: liveDesign.id, operands }), [liveDesign.id, operands]);
    const values = useRetainedResult(rows, reading, !!reading.awaitingFirst);
    const errors = useMemo(
        () => (values.failed ? [te.evaluationFailed] : values.errors), [values, te]);

    const handleEdit = useCallback((id: Id, key: string, value: unknown) => {
        setOperands(prev => editOperand(prev, id, key, value));
    }, [setOperands]);

    // A paste over many cells lands as one change to the design, so it is one
    // step to undo and one re-evaluation.
    const handleEditMany = useCallback((edits: Edit[]) => {
        setOperands(prev => edits.reduce((list, edit) => editOperand(list, edit.id, edit.key, edit.value), prev));
    }, [setOperands]);

    // A curve wizard type can add the curve its rows read, which goes on the
    // design in the same change, so one undo takes both back.
    const handleGenerate = useCallback((block: Operand[], startRow: number, curves: object[] = []) => {
        const result = replaceOperandTail(operands, block, startRow);
        if (curves.length) {
            updateDesign({
                meritOperands: result.operands,
                measuredCurves: [...((design?.measuredCurves || []) as object[]), ...curves],
            });
        } else {
            setOperands(result.operands);
        }
        setSelectedId(result.selectedId!);
    }, [operands, setOperands, updateDesign, design]);

    const handleAdd = useCallback((data: Partial<Operand> | null | undefined, atIndex?: number) => {
        applyAdd({ operands, setOperands, setSelectedId }, data, atIndex);
    }, [operands, setOperands]);

    const handleInsertAt = useCallback((insertIndex: number) => {
        const result = insertOperand(operands, insertIndex);
        setOperands(result.operands);
        setSelectedId(result.selectedId!);
    }, [operands, setOperands]);

    const handleDuplicate = useCallback((ids: Id[]) => {
        applyDuplicate({ operands, setOperands, setSelectedId }, ids);
    }, [operands, setOperands]);

    const handleDelete = useCallback((ids: Id[]) => {
        const result = deleteOperands(operands, ids);
        setOperands(result.operands as Operand[]);
        setSelectedId(result.selectedId!);
    }, [operands, setOperands]);

    const handleMoveUp = useCallback(() => {
        applyMove({ selectedId, setOperands }, -1);
    }, [selectedId, setOperands]);

    const handleMoveDown = useCallback(() => {
        applyMove({ selectedId, setOperands }, 1);
    }, [selectedId, setOperands]);

    const doClear = useCallback(() => {
        if (typeof checkpoint === 'function') checkpoint();
        setOperands([]);
        setSelectedId(null);
    }, [checkpoint, setOperands]);

    const handleClear = useCallback(() => {
        requestClear({ operands, te, setInputDialog, doClear });
    }, [operands.length, te, setInputDialog, doClear]);

    return {
        operands, selectedId, setSelectedId, computed: values.computed, errors, bandLevels: values.bandLevels,
        environmentValues: (values as typeof values & { environments?: object }).environments ?? null,
        mf: values.mf, omf: values.omf, provisional: values.provisional, mfProvisional: values.mfProvisional,
        setOperands,
        handleEdit, handleEditMany, handleGenerate, handleAdd, handleInsertAt, handleDuplicate,
        handleDelete, handleClear, handleMoveUp, handleMoveDown,
    };
}
