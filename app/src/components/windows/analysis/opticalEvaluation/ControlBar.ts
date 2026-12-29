import { CURVE_GROUPS } from './model.js';
import { CurveGroup } from './controls.js';
import { activeFill, pencilIcon, rowButtonStyle } from '../chrome/controls.js';
import { ControlRow } from '../chrome/layout.js';
import { NoticeBadge } from '../chrome/popover.js';
import { SetupPanel } from './SetupPanel.js';
import type { SetupProps } from './SetupPanel.js';
import type { ComponentProps, Dispatch, SetStateAction } from 'react';

declare const React: typeof import('react');
type Words = { measurement: { measure: string } } & SetupProps['oe'] & ComponentProps<typeof CurveGroup>['oe'] & { editTargetsTooltipOn: string; editTargetsTooltipOff: string; editTargets: string; targetsTooltipOn: string; targetsTooltipOff: string; targets: string; polAvg: string; polSShort: string; polPShort: string };
type Props = SetupProps & { measure: boolean; hasSpectrum: boolean; pending: boolean; setMeasure: (on: boolean) => void; oe: Words; t: SetupProps['t'] & { analysisChrome: { notices: string } }; showCurves: Record<string, boolean>; toggleCurve: (key: string) => void; notices: ComponentProps<typeof NoticeBadge>['notices']; editMode: boolean; setEditMode: Dispatch<SetStateAction<boolean>>; showTargets: boolean; setShowTargets: Dispatch<SetStateAction<boolean>>; hasTargets: boolean };

const { createElement: h } = React;

function MeasureButton({ c, oe, measure, setMeasure, hasSpectrum, pending, editMode }: Props) {
    const disabled = editMode || (!hasSpectrum && !measure);
    const dimmed = disabled && (editMode || !pending);
    const active = measure && !editMode;
    return h('button', {
        type: 'button', title: oe.measurement.measure, 'aria-label': oe.measurement.measure,
        'aria-expanded': active, disabled, onClick: () => setMeasure(!measure),
        style: { ...rowButtonStyle(c, { active, disabled: dimmed }), width: 26, padding: 0, justifyContent: 'center' },
    }, h('svg', { width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 1.5, y: 4.5, width: 13, height: 7, rx: 1.1, stroke: 'currentColor', strokeWidth: 1.2 }),
        h('path', { d: 'M4.5 5v3M7 5v2M9.5 5v3M12 5v2', stroke: 'currentColor', strokeWidth: 1.1 })));
}

function EditTargetsButton({ c, oe, editMode, setEditMode }: Props) {
    return h('button', {
            onClick: () => setEditMode(current => !current),
            title: editMode ? oe.editTargetsTooltipOn : oe.editTargetsTooltipOff,
            'aria-label': oe.editTargets, 'aria-pressed': editMode, 'data-tour': 'edit-targets',
            style: {
                display: 'flex', alignItems: 'center', gap: 4,
                height: 24, padding: '0 8px', cursor: 'pointer', outline: 'none',
                border: `1px solid ${c.border}`, borderRadius: 5,
                backgroundColor: editMode ? activeFill(c) : 'transparent',
                color: c.text,
                fontSize: 11, fontFamily: 'system-ui, -apple-system, sans-serif',
                fontWeight: 500,
            }
        },
            pencilIcon(),
            h('span', { 'data-compact-label': '2' }, oe.editTargets));
}

function ShowTargetsButton({ c, oe, editMode, showTargets, setShowTargets, hasTargets }: Props) {
    const active = showTargets || editMode;
    const targetColor = active ? c.accent : c.textDim;
    return h('button', {
            onClick: () => setShowTargets(current => !current),
            disabled: !hasTargets || editMode,
            title: hasTargets ? oe.targetsTooltipOn : oe.targetsTooltipOff,
            'aria-label': oe.targets, 'aria-pressed': active,
            style: {
                display: 'flex', alignItems: 'center', gap: 4,
                height: 24, padding: '0 8px', cursor: (hasTargets && !editMode) ? 'pointer' : 'default',
                outline: 'none',
                border: `1px solid ${c.border}`, borderRadius: 5,
                backgroundColor: active ? activeFill(c) : 'transparent',
                color: (active || hasTargets) ? c.text : c.textDim,
                fontSize: 11, fontFamily: 'system-ui, -apple-system, sans-serif',
                fontWeight: 500,
                opacity: (!hasTargets && !editMode) ? 0.45 : 1
            }
        },
            h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true,
                stroke: targetColor, strokeWidth: 1.4 },
                h('circle', { cx: 8, cy: 8, r: 7 }),
                h('circle', { cx: 8, cy: 8, r: 4 }),
                h('circle', { cx: 8, cy: 8, r: 1.5, fill: targetColor, stroke: 'none' })),
            h('span', { 'data-compact-label': '3' }, oe.targets)
        );
}

/**
 * The curves on the plot, the target overlay, and the way into the target
 * editor. The spectral range, the angles and the vertical range are settings
 * rather than switches, so they live in the Setup panel.
 */
export function ControlBar(props: Props) {
    const { c, t, oe, showCurves, toggleCurve, notices, yScale } = props;
    return h(ControlRow, {
        c, className: 'oe-controls',
        trailing: [
            h(MeasureButton, { key: 'measure', ...props }),
            h(ShowTargetsButton, { key: 'targets', ...props }),
            h(EditTargetsButton, { key: 'edit', ...props }),
            h(NoticeBadge, { key: 'notices', c, notices, label: t.analysisChrome.notices }),
            h(SetupPanel, { key: 'setup', ...props }),
        ],
    },
        CURVE_GROUPS.map(group => h(CurveGroup, {
            key: group.q, group, showCurves, onToggle: toggleCurve, c, yScale, oe,
            polLabels: { avg: oe.polAvg, s: oe.polSShort, p: oe.polPShort },
        })),
    );
}
