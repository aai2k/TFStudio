import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { ErrorControls, ErrorEditor } from './ErrorControls.js';
import { errorAnalysisSession } from './sessionState.js';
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

it('keeps the side independent of the design mode and restores it when returning to T/R/A', () => {
    const ea = en.errorAnalysis;
    const design = {
        ...makeDefaultDesign('Coating', 'mc-view-controls'),
        frontLayers: [{ id: 'f', material: 'builtin:SiO2', thickness: 100 }],
        backLayers: [{ id: 'b', material: 'builtin:TiO2', thickness: 90 }],
    };
    function Toolbar() {
        const state = useErrorAnalysis({ design, evalMode: 'front', noLayersMessage: ea.noLayers });
        return h(ErrorControls, { c: getPalette('Charcoal'), t: en, ea, state, notices: [], trailing: [], axisRange: null });
    }

    try {
        render(h(Toolbar));
        const picker = screen.getByRole('combobox', { name: ea.viewLabel });
        const total = screen.getByRole('button', { name: ea.sides.total });
        fireEvent.click(total);
        expect(total.getAttribute('aria-pressed')).toBe('true');

        fireEvent.change(picker, { target: { value: 'field' } });
        expect(screen.queryByRole('button', { name: ea.sides.total })).toBeNull();
        const back = screen.getByRole('button', { name: en.eField.back });
        fireEvent.click(back);
        expect(back.getAttribute('aria-pressed')).toBe('true');
        fireEvent.click(screen.getByRole('button', { name: en.analysisChrome.settings }));
        expect(screen.getByText(en.eField.wavelength)).toBeTruthy();
        expect(screen.getByText(en.eField.component)).toBeTruthy();
        expect(screen.getByText(ea.runSettings)).toBeTruthy();

        fireEvent.change(picker, { target: { value: 'spectrum' } });
        expect(screen.getByRole('button', { name: ea.sides.total }).getAttribute('aria-pressed')).toBe('true');
    } finally {
        errorAnalysisSession.reset(design);
    }
});
