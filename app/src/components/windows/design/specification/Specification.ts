import type { ComponentProps } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Props = { c: Palette; theme: string; t: typeof en; setInputDialog?: Parameters<typeof useDiskPresets>[0]['setInputDialog'] };
/**
 * Specification — design-requirements / qualifiers window.
 *
 * Each row is a single PASS/FAIL design requirement against the active
 * design. The window auto-recomputes on design change. A "Generate MF
 * from spec" button converts qualifiers into OPGT/OPLT merit-function
 * operands and writes them into design.meritOperands.
 *
 * See `src/utils/qualifiers.js` for the math; this file is UI only.
 */

import { useDesign } from '../../../../state/DesignContext.js';
import { useIntegralPresets } from '../../../../utils/physics/integralValues.js';
import { useSpecificationState } from './useSpecificationState.js';
import { useDiskPresets } from './useDiskPresets.js';
import { failingEnvironments, useSpecEnvironments } from './specEnvironments.js';
import { VerdictBar } from './VerdictBar.js';
import { Toolbar } from './Toolbar.js';
import { QTable } from './QTable.js';
import { EmptyState } from './EmptyState.js';

const { createElement: h } = React;

export function Specification({ c, t, setInputDialog }: Props) {
    const ts = t.specification || {};

    const { design, updateDesign, checkpoint } = useDesign();
    const integralPresets = useIntegralPresets();
    const {
        qualifiers, results, verdict, selectedId, containerRef, selectAndFocus,
        addQualifier, updateQualifier, removeQualifier, setQualifierEnv,
        writeQualifiers, qualifierKeyDown, generateMF, onApplyBuiltinPreset,
    } = useSpecificationState({ design: design as Parameters<typeof useSpecificationState>[0]['design'], updateDesign, checkpoint });
    const environments = useSpecEnvironments(design);

    const {
        diskPresets, diskBusy, diskMsg,
        onSavePreset, onLoadDiskPreset, onDeleteDiskPreset,
    } = useDiskPresets({ qualifiers, writeQualifiers: writeQualifiers as Parameters<typeof useDiskPresets>[0]['writeQualifiers'], checkpoint, design, ts, t, setInputDialog });

    return h('div', {
        ref: containerRef,
        tabIndex: 0,
        onKeyDown: qualifierKeyDown,
        style: {
            display: 'flex', flexDirection: 'column', height: '100%',
            background: c.bg, color: c.text,
            fontFamily: 'system-ui, -apple-system, sans-serif', overflow: 'hidden',
            outline: 'none',
        }
    },
        h(VerdictBar, { verdict, c, ts, qualifiers, generateMF, design, t, environments, failing: failingEnvironments(results) }),
        h(Toolbar,    {
            addQualifier, c, ts,
            onApplyBuiltinPreset,
            diskPresets, diskBusy, diskMsg,
            onSavePreset, onLoadDiskPreset, onDeleteDiskPreset,
        }),
        h('div', { style: { flex: 1, overflow: 'auto', minHeight: 0 } },
            qualifiers.length === 0
                ? h(EmptyState, { c, ts, addQualifier })
                : h(QTable, { qualifiers, results, c, ts, units: t.units, updateQualifier, removeQualifier,
                              integralPresets, measuredCurves: (design.measuredCurves || []) as ComponentProps<typeof QTable>['measuredCurves'],
                              selectedId, onSelect: selectAndFocus, environments, setQualifierEnv })
        )
    );
}
