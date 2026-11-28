import { getMaterial } from '../../../../utils/materials/materialDatabase.js';
import { describePool } from '../../../../utils/benchmark/optimizerBenchmark.js';
import { poolSize } from './store.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
declare const React: typeof import('react');

const { createElement: h } = React;

export function ConfigHeader({ c }: { c: Palette }) {
    return h(React.Fragment, null,
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' } },
            h('span', { style: { fontWeight: 700, fontSize: 14 } }, 'Optimizer Benchmark'),
            h('span', { style: { fontSize: 11, color: c.textDim } }, `${poolSize()} workers · dev/QA · results persist across tab switches`)),
        h('div', { style: { fontSize: 10.5, color: c.textDim, marginBottom: 6, fontFamily: 'monospace' } },
            `Synthesis pool: ${describePool(getMaterial)}`),
    );
}
