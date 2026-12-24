import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { profileOf } from './insertion.js';
import { PreviewPanel } from './PreviewPanel.js';
import { usePredictedOMF } from './useNeedleManual.js';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it('keeps the needle merit row while the thickness changes and clears the old delta', async () => {
    const answers: ((after: number) => void)[] = [];
    vi.stubGlobal('electronAPI', {
        analysisEvaluate: () => new Promise(resolve => answers.push(omf => resolve({ before: { omf: 2 }, after: { omf } }))),
    });
    const operands = [{ id: 'target', type: 'RAV', enabled: true, weight: 1, target: 0.1 }];
    const design = { id: 'needle-cone', backLayers: [], cone: { enabled: true, halfAngleDeg: 5, gridPoints: 3 },
        frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness: 100 }], meritOperands: operands };
    const selected = { pos: 0, z: 0, materialId: 'builtin:TiO2', grad: 0 };
    const scan = profileOf({ candidates: [selected] }, design, 'front');
    function Preview({ dNew }: { dNew: number }) {
        const values = usePredictedOMF({ selected, scan, design, operands, dNew, requestedSide: 'front', hold: false });
        return <PreviewPanel {...values} omf0={values.omfNow}
            omf0Provisional={values.omfNowProvisional} selected={selected} design={design} hostInfo={{ gapLabel: '1' }}
            dRange={[1, 200]} dNew={dNew} c={getPalette()} t={en} picking={false} busy={false} stoppable={false}
            onApply={vi.fn()} onStop={vi.fn()} onDNew={vi.fn()} />;
    }
    const view = render(<Preview dNew={5} />);
    await act(async () => answers[0]!(1));
    const delta = screen.getByText(en.needleManual.dOMF);
    expect(delta.textContent).toContain('-1.000000');
    view.rerender(<Preview dNew={10} />);
    expect(delta.isConnected).toBe(true);
    expect(delta.textContent).not.toContain('-1.000000');
    await act(async () => answers[1]!(3));
    expect(delta.textContent).toContain('+1.000000');
});
