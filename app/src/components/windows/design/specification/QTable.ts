import { QRow } from './QRow.js';
import { shownResult } from './specEnvironments.js';
import type { ComponentProps } from 'react';
declare const React: typeof import('react');
type Props = Omit<ComponentProps<typeof QRow>, 'q' | 'r' | 'isSelected' | 'environments'> & { qualifiers: ComponentProps<typeof QRow>['q'][]; results: Parameters<typeof shownResult>[0][]; selectedId: string | null; environments?: Parameters<typeof shownResult>[1] };

const { createElement: h } = React;

export function QTable({ qualifiers, results, c, ts, units, updateQualifier, removeQualifier, integralPresets, measuredCurves, selectedId, onSelect, environments = null, setQualifierEnv }: Props) {
    return h('div', { style: { padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 6 } },
        qualifiers.map((q, i) => h(QRow, {
            key: q.id, q, r: shownResult(results[i], environments), c, ts, units, updateQualifier, removeQualifier, integralPresets, measuredCurves,
            isSelected: q.id === selectedId,
            onSelect, environments, setQualifierEnv,
        }))
    );
}
