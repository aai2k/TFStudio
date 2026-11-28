import { useWindowSession } from '../../windowSession.js';
import { createColorTarget, deleteColorTarget, markKey, moveColorTarget } from './colorTargetEdits.js';
import { colorTargetSession } from './sessionState.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { colorTargetMarks } from './colorTargets.js';
import type { ReportEntry } from './colorModel.js';
import type { useEnvironmentChoice } from '../chrome/environmentChoice.js';
import type { SetStateAction } from 'react';
type Mark = ReturnType<typeof colorTargetMarks>[number];
type State = { characteristic: string; pol: string; illuminant: string; observer: string; diagram: string };
type Props = { design: SavedDesign; updateDesign: (patch: Partial<SavedDesign>) => void; state: State; marks: Mark[]; reports: ReportEntry[] | null | undefined; environment: ReturnType<typeof useEnvironmentChoice> };
type Item = { x0: number; y0: number };

/**
 * Drawing on the diagram writes to the design's merit rows, so the Merit
 * Function Editor shows the same rows and each gesture is one undo step. The
 * rows a drawing becomes are fixed by what the window shows: side,
 * polarization, illuminant, observer and diagram are its own settings. The
 * angle is the one chosen in the editing row, Nearest (the angle of the
 * coating point nearest the click) or one of the window's angles; a chosen
 * angle the window no longer shows reads as Nearest. `marks` are the diamonds
 * drawn (colorTargets.js), the only ones a gesture can reach; `reports` and
 * `environment` the coating's points and the window's environment choice.
 */
export function useColorTargetEditor({ design, updateDesign, state, marks, reports, environment }: Props) {
    const [session, setField] = useWindowSession(colorTargetSession, design);
    const operands = design?.meritOperands || [];
    const angles = [...new Set((reports || []).map(entry => entry.theta))].sort((a, b) => a - b);
    const drawAoi = angles.some(theta => String(theta) === session.drawAoi) ? session.drawAoi : 'nearest';
    const markOf = (key: string) => marks.find(mark => markKey(mark) === key);
    const view = {
        characteristic: state.characteristic, pol: state.pol, illuminant: state.illuminant,
        observer: state.observer, diagram: state.diagram,
    };
    const write = (meritOperands: NonNullable<SavedDesign['meritOperands']>) => updateDesign({ meritOperands });
    return {
        editMode: session.editMode,
        setEditMode: (value: SetStateAction<boolean>) => setField('editMode', value),
        editTool: session.editTool,
        setEditTool: (value: string) => setField('editTool', value),
        angles,
        drawAoi,
        setDrawAoi: (value: string) => setField('drawAoi', value),
        onCreate: (item: Item) => {
            if (!reports?.length) return;
            const aoi = drawAoi === 'nearest' ? null : Number(drawAoi);
            write(createColorTarget({ operands, point: [item.x0, item.y0], view, reports, environment, aoi }));
        },
        onEdit: (meta: { opId: string }, item: Item) => {
            const mark = markOf(meta.opId);
            if (mark) write(moveColorTarget(operands, mark, [item.x0, item.y0]));
        },
        onDelete: (key: string) => {
            const mark = markOf(key);
            if (mark) write(deleteColorTarget(operands, mark));
        },
    };
}
