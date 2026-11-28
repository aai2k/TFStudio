import { useWindowSession } from '../../windowSession.js';
import { gdGddTargetSession } from './sessionState.js';
import {
    createGdGddTarget, deleteGdGddTarget, editGdGddTarget, gdGddEditBlocker, levelSnapStep,
    meritTargetSide,
} from './gdTargets.js';
import type { SetStateAction } from 'react';
import type { useDesign } from '../../../../state/DesignContext.js';
import type { useGDGDDState } from './useGDGDDState.js';
import type { TargetLine, TargetMeta } from './gdTargets.js';

type Context = ReturnType<typeof useDesign>;
type Props = { design: Context['design']; updateDesign: Context['updateDesign']; state: ReturnType<typeof useGDGDDState>;
    yRange?: (number | null)[] };

/**
 * Drawing on the plot writes to the design's merit operands, so the Merit
 * Function Editor shows the same rows and each gesture is one undo step. The
 * operand a drawing becomes is fixed by what the window shows: quantity,
 * response, polarization and angle are the plot's own settings, so there is
 * nothing to choose in the editor.
 */
export function useGdGddTargetEditor({ design, updateDesign, state, yRange }: Props) {
    const [session, setField] = useWindowSession(gdGddTargetSession, design);
    const { editTool, snapOn, snapNm } = session;
    const options = {
        quantity: state.quantity, target: state.target, polarization: state.pol,
        thetaDeg: state.theta, side: state.side, surfaceMode: design?.surfaceMode,
    };
    const editBlocker = gdGddEditBlocker(options);
    const levelStep = levelSnapStep(yRange);
    const edit = {
        operands: design?.meritOperands || [], targets: state.targets, snapOn, snapNm, levelStep,
    };
    return {
        editBlocker,
        editMode: session.editMode && !editBlocker,
        setEditMode: (value: SetStateAction<boolean>) => setField('editMode', value),
        meritSide: meritTargetSide(design?.surfaceMode),
        editTool, setEditTool: (value: string) => setField('editTool', value),
        snapOn, setSnapOn: (value: SetStateAction<boolean>) => setField('snapOn', value),
        snapNm, setSnapNm: (value: number | null) => setField('snapNm', value as number),
        levelStep,
        onCreate: (line: TargetLine) => updateDesign({
            meritOperands: createGdGddTarget({ ...edit, line, options }),
        }),
        onEdit: (meta: TargetMeta, coords: TargetLine) => updateDesign({
            meritOperands: editGdGddTarget({ ...edit, meta, coords }),
        }),
        onDelete: (opId: string | number | null | undefined) => updateDesign({ meritOperands: deleteGdGddTarget(edit.operands, opId) }),
    };
}
