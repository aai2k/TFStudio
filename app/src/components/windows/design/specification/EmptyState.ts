import { tablerIcon } from '../../../ui/tablerIcons.js';
import { btnStyle } from './fields.js';
import type { ComponentProps } from 'react';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');

const { createElement: h } = React;

export function EmptyState({ c, ts, addQualifier }: { c: ComponentProps<typeof import('./fields.js').Field>['c']; ts: typeof en.specification; addQualifier: (kind: string) => void }) {
    const suggested = ['T_AVG', 'CENTRAL_LAMBDA', 'FWHM', 'INTEGRAL'];
    return h('div', {
        style: {
            padding: 32, textAlign: 'center', color: c.textDim, fontSize: 12,
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10,
        }
    },
        h('div', { style: { fontSize: 13, color: c.text, opacity: 0.6 } },
          ts.emptyTitle || 'No design requirements yet.'),
        h('div', null, ts.emptyHint || 'Add specifications your design must satisfy (T/R/A levels, central wavelength, FWHM, integral targets, etc.).'),
        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center', marginTop: 8 } },
            suggested.map(k => h('button', {
                key: k, onClick: () => addQualifier(k),
                style: { ...btnStyle(c), background: c.bg, display: 'inline-flex', alignItems: 'center', gap: 4 },
            }, tablerIcon('plus', 13), (ts.kinds && (ts.kinds as Record<string, string>)[k]) || k))
        )
    );
}
