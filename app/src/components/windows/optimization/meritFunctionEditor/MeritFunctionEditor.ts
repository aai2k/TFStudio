import { useDesign } from '../../../../state/DesignContext.js';
import { MFTable } from './mfTable/MFTable.js';
import { DMFWizard } from './DMFWizard.js';
import { SavedMfMenu } from './SavedMfMenu.js';
import { useMeritOperands } from './useMeritOperands.js';
import { useMeritPresets } from './useMeritPresets.js';
import { phaseOperandScopeNotice } from '../phaseOperandScope.js';
import { stressOperandNotices } from '../stressOperandScope.js';
import { useMeritRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { useTableEnvironments } from './mfTable/tableEnvironments.js';
import type { useAppSettings } from '../../../../hooks/useAppSettings.js';

declare const React: typeof import('react');
const { createElement: h } = React;

export function MeritFunctionEditor({ c, t, setInputDialog }: { c: ReturnType<typeof useAppSettings>['c']; t: ReturnType<typeof useAppSettings>['t']; setInputDialog?: Parameters<typeof useMeritOperands>[0]['setInputDialog'] }) {
    const { design, updateDesign, checkpoint } = useDesign();
    const te = t.meritFunctionEditor;
    const merit = useMeritOperands({ design, updateDesign, checkpoint, setInputDialog, te });
    const environments = useTableEnvironments(design, te);
    const presets = useMeritPresets({
        design, operands: merit.operands, setOperands: merit.setOperands,
        setSelectedId: merit.setSelectedId, checkpoint, setInputDialog: setInputDialog as unknown as Parameters<typeof useMeritPresets>[0]['setInputDialog'], te, t,
    });
    const scopeNotice = phaseOperandScopeNotice(design, merit.operands, te);
    const rangeNotice = useMeritRangeNotice(design as Parameters<typeof useMeritRangeNotice>[0], t);
    const stressNotices = stressOperandNotices(design, merit.operands, te);

    return h('div', {
        style: {
            display: 'flex', flexDirection: 'column', height: '100%',
            background: c.bg, color: c.text,
            fontFamily: 'system-ui, -apple-system, sans-serif', overflow: 'hidden'
        }
    },
        h(DMFWizard, {
            design, onGenerate: merit.handleGenerate, operandCount: merit.operands.length,
            mf: merit.mf, omf: merit.omf, mfProvisional: merit.mfProvisional, busy: merit.evaluationBusy, c, t,
        }),
        h('div', { style: { flex: 1, overflow: 'hidden' } },
            h(MFTable, {
                operands: merit.operands, computed: merit.computed,
                evaluationErrors: merit.errors, bandLevels: merit.bandLevels, provisional: merit.provisional,
                environments, environmentValues: merit.environmentValues,
                selectedId: merit.selectedId,
                notices: [scopeNotice && { label: scopeNotice }, rangeNotice, ...stressNotices].filter(Boolean),
                noOperandsMsg: te.noOperands,
                onSelect: merit.setSelectedId,
                onEdit: merit.handleEdit,
                onEditMany: merit.handleEditMany,
                onAdd: merit.handleAdd,
                onInsertAt: merit.handleInsertAt,
                onDuplicate: merit.handleDuplicate,
                onDelete: merit.handleDelete,
                onClear: merit.handleClear,
                onMoveUp: merit.handleMoveUp,
                onMoveDown: merit.handleMoveDown,
                toolbarStart: h(SavedMfMenu, { c, te, ...presets } as unknown as Parameters<typeof SavedMfMenu>[0]),
                c, t
            } as unknown as Parameters<typeof MFTable>[0])
        )
    );
}
