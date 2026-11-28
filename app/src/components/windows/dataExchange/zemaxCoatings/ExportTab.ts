import {
    ActionButton, ChoiceGroup, FieldLabel, NumInput, RangeField,
} from '../../analysis/chrome/controls.js';
import {
    CoatingExportPage, InlineRow, PanelSection, TextInput,
} from '../chrome/panel.js';
import type * as ReactTypes from 'react';
import type en from '../../../../constants/locales/en.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
declare const React: typeof ReactTypes;

type Props = { c: ReactTypes.ComponentProps<typeof CoatingExportPage>['c'] & ReactTypes.ComponentProps<typeof ActionButton>['c'];
    t: typeof en; z: typeof en.zemaxCoatings; design: SavedDesign; thMode: string; setThMode: (value: string) => void;
    scope: string; setScope: (value: string) => void; coatName: string; setCoatName: (value: string) => void; refNm: number;
    gStart: number; setGStart: (value: number | null) => void; gEnd: number; setGEnd: (value: number | null) => void;
    gStep: number; setGStep: (value: number | null) => void; preview: string; onGenerate: () => void; onSave: () => void;
    hasActiveDesign: boolean; missingMaterialIds: string[] };

const { createElement: h } = React;

function ExportOptions(props: Props) {
    const {
        c, t, z, design, thMode, setThMode, scope, setScope, coatName, setCoatName, refNm,
        gStart, setGStart, gEnd, setGEnd, gStep, setGStep, preview, onGenerate, onSave,
    } = props;
    return h(PanelSection, { c, title: z.exportTitle },
        h('div', { style: { fontSize: 11, color: c.textDim } }, z.frontLayerCount((design.frontLayers || []).length)),
        h(InlineRow, { c, label: z.thicknessMode },
            h(ChoiceGroup, {
                c, activeId: thMode, onSelect: setThMode,
                items: [{ id: 'absolute', label: z.thicknessAbs }, { id: 'relative', label: z.thicknessRel }],
            }),
        ),
        h('div', { style: { fontSize: 10.5, color: c.textDim, lineHeight: 1.45 } },
            thMode === 'absolute' ? z.thicknessAbsHint : `${z.thicknessRelHint}  (λ₀ = ${refNm} ${t.units.nm})`),
        h(InlineRow, { c, label: z.materialScope },
            h(ChoiceGroup, {
                c, activeId: scope, onSelect: setScope,
                items: [{ id: 'used', label: z.scopeUsed }, { id: 'all', label: z.scopeAll }],
            }),
        ),
        h(InlineRow, { c, label: z.coatingName },
            h(TextInput, { c, value: coatName, onChange: setCoatName, width: 200 }),
        ),
        h(InlineRow, { c, label: z.sampleGrid },
            h(RangeField, {
                c,
                from: { value: gStart, onChange: setGStart, positive: true, step: 10 },
                to: { value: gEnd, onChange: setGEnd, positive: true, step: 10 },
            }),
            h(FieldLabel, { c }, z.step),
            h(NumInput, { value: gStep, onChange: setGStep, positive: true, step: 5, c, width: 56 }),
        ),
        h(InlineRow, { c },
            h(ActionButton, { c, label: z.generate, onClick: onGenerate, tour: 'generate' }),
            h(ActionButton, { c, label: z.saveBtn, onClick: onSave, disabled: !preview, tour: 'save' }),
        ),
    );
}

export function ExportTab(props: Props) {
    return h(CoatingExportPage, props, h(ExportOptions, props));
}
