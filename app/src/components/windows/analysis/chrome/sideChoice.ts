import { ChoiceGroup } from './controls.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { Side } from '../../../../backend/types/Side.js';

declare const React: typeof import('react');
const { createElement: h } = React;

type Props = {
    c: Palette;
    labels: { side: string; front: string; back: string };
    activeId: string;
    offered: Record<Side, boolean>;
    onSelect: (side: Side) => void;
};

/** Front and back use the same markers wherever this switch appears. */
export function SideChoice({ c, labels, activeId, offered, onSelect }: Props) {
    return h(ChoiceGroup, {
        c, label: labels.side, activeId,
        items: [
            { id: 'front', label: labels.front, color: '#1e88e5', disabled: !offered.front },
            { id: 'back', label: labels.back, color: '#e53935', disabled: !offered.back },
        ],
        onSelect: id => onSelect(id as Side),
    });
}
