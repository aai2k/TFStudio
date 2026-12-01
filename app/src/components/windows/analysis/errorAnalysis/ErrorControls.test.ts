import { createElement as h } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { ErrorEditor } from './ErrorControls.js';
import { useErrorAnalysis } from './useErrorAnalysis.js';

afterEach(cleanup);

it('explains each error input when hovering its field name', () => {
    const ea = en.errorAnalysis;
    const design = makeDefaultDesign();
    function Editor() {
        const state = useErrorAnalysis({ design, evalMode: 'front', noLayersMessage: ea.noLayers });
        return h(ErrorEditor, { c: getPalette('Charcoal'), ea, state, units: en.units });
    }

    render(h(Editor));

    expect(screen.getByText(ea.nTrials).getAttribute('title')).toBe(ea.nTrialsTip);
    expect(screen.getByText(ea.seed).getAttribute('title')).toBe(ea.seedTip);
    expect(screen.getByText(ea.distribution).getAttribute('title')).toBe(ea.distributionTip);
    for (const [label, tip] of [
        [ea.rmsAbs, ea.rmsAbsTip],
        [ea.rmsRel, ea.rmsRelTip],
        [ea.rmsReN, ea.rmsReNTip],
        [ea.rmsImN, ea.rmsImNTip],
    ]) {
        const title = `${tip} ${ea.sigmaMagnitudeTip}`;
        expect(screen.getByText(label!).getAttribute('title')).toBe(title);
        expect(screen.getAllByTitle(title).some(element => element.tagName === 'INPUT')).toBe(true);
    }
    expect(screen.getByTitle(ea.perMaterialTip).textContent).toBe(ea.perMaterial);
    expect(screen.getByTitle(ea.keepOPTDisabledTip).textContent).toBe(ea.keepOPT);
});
