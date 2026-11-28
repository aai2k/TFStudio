import type { ChangeEvent } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { DialogButton, DialogSegment, dialogField } from '../../analysis/chrome/dialogControls.js';
import type { FormulaSide } from './recipe.js';

declare const React: typeof import('react');
const { createElement: h } = React;
type Props = {
    c: Palette; t: typeof en; side: FormulaSide; setSide: (side: FormulaSide) => void; symmetric: boolean;
    name: string; setName: (name: string) => void; canApply: boolean; canCreate: boolean; hasDesign: boolean;
    hasFolder: boolean; apply: (replace: boolean) => void; create: () => void; onClose?: () => void;
};

export function RecipeFooter({ c, t, side, setSide, symmetric, name, setName, canApply, canCreate,
    hasDesign, hasFolder, apply, create, onClose }: Props) {
    const z = t.stackFormula;
    const applied = symmetric ? 'both' : side;
    return h(React.Fragment, null,
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', color: c.textDim } },
            h('span', null, z.applyToSide),
            symmetric ? h('small', null, z.symmetricNote) : h(DialogSegment<FormulaSide>, { c, label: z.applyToSide, value: side,
                items: [['front', z.sideFront], ['back', z.sideBack], ['both', z.sideBoth]], onChange: setSide }),
            h('label', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
                z.newName, h('input', { value: name, style: dialogField(c, 140, 12),
                    onChange: (event: ChangeEvent<HTMLInputElement>) => setName(event.target.value) }))),
        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
            onClose && h(DialogButton, { c, label: z.cancel, onClick: onClose }),
            h(DialogButton, { c, label: z.append, disabled: !canApply, title: hasDesign ? z.appendTip[applied] : z.noActiveDesign, onClick: () => apply(false) }),
            h(DialogButton, { c, label: z.replace, disabled: !canApply, title: hasDesign ? z.replaceTip[applied] : z.noActiveDesign, onClick: () => apply(true) }),
            h(DialogButton, { c, primary: true, label: z.newDesign, disabled: !canCreate, title: hasFolder ? z.newTip : z.noFolder, onClick: create })));
}
