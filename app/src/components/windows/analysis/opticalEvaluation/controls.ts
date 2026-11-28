import { buildCurves } from './model.js';
import { activeFill, CurveToggleGroup } from '../chrome/controls.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import { yScaleReadsQuantity } from './yScale.js';
import type { ComponentProps, ReactNode } from 'react';

declare const React: typeof import('react');
type Palette = ComponentProps<typeof CurveToggleGroup>['c'];
type Group = { q: string; members: { pol: string; key: string }[] };

const { createElement: h } = React;

export function CurveGroup({ group, showCurves, onToggle, c, polLabels, yScale, oe }: { group: Group; showCurves: Record<string, boolean>; onToggle: (key: string) => void; c: Palette; polLabels: Record<string, string>; yScale: string; oe: { curveLabels: Record<string, string>; unitTransmittanceOnly: string } }) {
    // Swatches follow the configured curve colours so the toolbar matches the plot.
    const curveColors = useAnalysisColors('opticalEvaluation');
    const byKey = Object.fromEntries(buildCurves(curveColors as Parameters<typeof buildCurves>[0]).map(cv => [cv.key, cv]));
    // Optical density reads transmittance and nothing else, so the other two
    // groups are parked rather than left switching curves the plot will not draw.
    const disabled = !yScaleReadsQuantity(yScale, group.q);
    return h(CurveToggleGroup, {
        c,
        quantity: group.q,
        color: byKey[group.members[0]!.key]!.color,
        members: group.members.map(member => ({ ...member, title: oe.curveLabels[member.key] })),
        active: showCurves,
        onToggle,
        labels: polLabels,
        disabled,
        disabledTitle: oe.unitTransmittanceOnly,
        tour: `curves-${group.q}`,
    });
}

export function SegmentedButton({ item, activeId, onSelect, c, title }: { item: { id: string; tip?: string; label: ReactNode }; activeId: string; onSelect: (id: string) => void; c: Palette; title?: string }) {
    const active = activeId === item.id;
    return h('button', {
        onClick: () => onSelect(item.id),
        title: item.tip || title,
        'aria-pressed': active,
        style: {
            height: 24, padding: '0 8px', cursor: 'pointer', outline: 'none', border: 'none',
            borderRadius: 4,
            backgroundColor: active ? activeFill(c) : 'transparent',
            color: active ? c.text : c.textDim,
            fontSize: 11, fontFamily: 'system-ui, -apple-system, sans-serif',
            fontWeight: 500,
        }
    }, item.label);
}
