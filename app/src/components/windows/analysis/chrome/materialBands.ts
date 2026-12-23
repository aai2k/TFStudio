import type { ComponentProps } from 'react';
import type en from '../../../../constants/locales/en.js';
import { uncoveredMaterialRegions } from '../../../../utils/materials/materialRange.js';
import { materialCoverageBands } from '../../../ui/chartOptions.js';
import { CheckField } from './controls.js';
import { SettingRow } from './popover.js';

declare const React: typeof import('react');
const { createElement: h, useMemo } = React;
type Materials = Parameters<typeof uncoveredMaterialRegions>[0];
type Band = readonly [number | null, number | null];
type Props = { c: ComponentProps<typeof SettingRow>['c']; t: typeof en; checked: boolean; onChange: (show: boolean) => void };

export function MaterialBandSetting({ c, t, checked, onChange }: Props) {
    return h(SettingRow, { c },
        h(CheckField, {
            c, label: t.settings.analysis.savedFields.showMaterialBands, checked,
            onChange: event => onChange(event.target.checked),
        }),
    );
}

// Only the shading and its labels are optional. The notice badge still reports
// the range and offers to restrict the plot to the available data.
export function useMaterialBands(materials: Materials, range: Band | null, t: typeof en, visible: boolean) {
    const from = range?.[0], to = range?.[1];
    return useMemo(() => {
        if (!visible || from == null || to == null) return [];
        return materialCoverageBands(uncoveredMaterialRegions(materials, [from, to]), t.materialRange.bandLabel);
    }, [materials, from, to, t, visible]);
}
