// The Step and side selects of a Specification row (QRow.js).

import { checkStepKind, scanStepFlag, stepFlags, takesCheckFlag, budgetSide } from '../../../../utils/synthesis/qualifiers.js';
import { extremumStepNm } from '../../../../utils/physics/optimizer.js';
import { Field, selStyle } from './fields.js';
import type { ChangeEvent, ComponentProps } from 'react';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Qualifier = { flag: number; [key: string]: unknown };
type Colors = ComponentProps<typeof Field>['c'] & { panel: string };
type Words = typeof en.specification;

const { createElement: h } = React;

// The Step of a check (checkStepKind), the flags its merit row takes. A peak,
// or centre check searches at 1 nm without one; an average or
// integral check takes its grid from the design's fringes, so 1 nm is one of
// its choices. A step in nm the check was given elsewhere, a negative flag, is
// listed too, so the control shows what the check reads.
export function renderStep(q: Qualifier, onF: (key: string, value: number | string | undefined) => void, c: Colors, ts: Words, units: { nm: string }) {
    const kind = checkStepKind(q);
    if (!kind) return null;
    const flags = [...stepFlags(q), ...(q.flag < 0 && takesCheckFlag(q, q.flag) ? [q.flag] : [])];
    const value = kind === 'scan' ? String(scanStepFlag(q).flag) : flags.includes(q.flag) ? String(q.flag) : '';
    const nm = (flag: number) => `${extremumStepNm({ flag })} ${units.nm}`;
    return h(Field, { label: ts.step, c, tip: ts.stepTips[kind] },
        h('select', {
            value, onChange: (e: ChangeEvent<HTMLSelectElement>) => onF('flag', e.target.value ? Number(e.target.value) : undefined),
            style: { ...selStyle(c), width: 82 },
        },
            kind !== 'scan' && h('option', { value: '', style: { background: c.panel } }, kind === 'band' ? ts.stepAuto : nm(1)),
            flags.map(f => h('option', { key: f, value: String(f), style: { background: c.panel } }, nm(f))),
        )
    );
}

// Side a thickness budget or layer count adds up
export function renderSide(meta: { side?: boolean }, q: Qualifier, onF: (key: string, value: number | string | undefined) => void, c: Colors, ts: Words) {
    return meta.side && h(Field, { label: ts.side, c, tip: ts.sideTip },
        h('select', {
            value: budgetSide(q), onChange: (e: ChangeEvent<HTMLSelectElement>) => onF('side', e.target.value),
            style: { ...selStyle(c), width: 92 },
        },
            h('option', { value: 'front', style: { background: c.panel } }, ts.sideFront),
            h('option', { value: 'back',  style: { background: c.panel } }, ts.sideBack),
            h('option', { value: 'both',  style: { background: c.panel } }, ts.sideBoth),
        )
    );
}
