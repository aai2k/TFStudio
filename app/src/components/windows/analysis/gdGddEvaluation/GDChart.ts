import { buildGDChartOption } from './chartModel.js';
import { buildEditableGdGddTargetGeometry } from './gdTargets.js';
import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { TargetEditorOverlay } from '../../../ui/TargetEditorOverlay.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import type { EChartsType } from 'echarts';
import type { ComponentProps } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { ChartOptions } from './chartModel.js';
import type { useGdGddTargetEditor } from './useGdGddTargetEditor.js';

declare const React: typeof import('react');
type Editor = ReturnType<typeof useGdGddTargetEditor>;
type EditorProps = { lamRange: { min: number; max: number }; drawColor: string;
    onCreate: Editor['onCreate']; onEdit: Editor['onEdit']; onDelete: Editor['onDelete'] };
type Props = Omit<ChartOptions, 'referenceLambda' | 'showReference' | 'colors' | 'curveColors' | 'editMode'> & {
    refLambda?: number; showRef: boolean; c: Pick<Palette, 'bg' | 'panel' | 'border' | 'text'>;
} & (({ editMode: true } & EditorProps) | ({ editMode?: false } & Partial<EditorProps>));

const { createElement: h, useLayoutEffect, useMemo, useRef } = React;

export function GDChart(props: Props) {
    const {
        data, sets, meta, refLambda, showRef, targets = [], yRange, yInterval, c, xLabel,
        editMode = false, editTool = 'draw', lamRange, drawColor, onCreate, onEdit, onDelete,
        materialBands,
    } = props;
    const divRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<EChartsType | null>(null);
    // Under All each environment's curve takes its colour from this palette.
    const curveColors = useAnalysisColors('gdGddEvaluation');
    const colors = {
        background: c.bg || '#1e1e1e', paper: c.panel || '#252526',
        grid: c.border || '#3a3a3a', text: c.text || '#cccccc',
    };
    const editableGeometry = useMemo(
        () => props.editMode ? buildEditableGdGddTargetGeometry(targets, props.lamRange) : [],
        [editMode, targets, lamRange],
    );
    useLayoutEffect(() => {
        if (data) drawChart(divRef.current, chartRef, buildGDChartOption({
            data, sets, meta, referenceLambda: refLambda, showReference: showRef,
            targets, yRange, yInterval, colors, curveColors, xLabel, editMode, editTool, materialBands,
        }));
    });
    useChartTeardown(divRef, chartRef);
    return h('div', { style: { position: 'relative', width: '100%', height: '100%', overflow: 'hidden' } },
        h('div', { ref: divRef, style: { position: 'absolute', inset: 0 } }),
        // A click places a target at one wavelength: the pointwise operands
        // have no width to drag out.
        h(TargetEditorOverlay, {
            chartRef, geometry: editableGeometry, enabled: editMode, tool: editTool,
            drawColor, handleFill: colors.paper, createOnClick: true,
            onCreate: onCreate as ComponentProps<typeof TargetEditorOverlay>['onCreate'],
            onEdit: onEdit as ComponentProps<typeof TargetEditorOverlay>['onEdit'], onDelete,
        }),
    );
}
