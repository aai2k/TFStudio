import { defaultAxisRange } from '../../../../utils/physics/plotQuantities.js';
import { FieldLabel, NumInput, RangeField, SelectField } from '../chrome/controls.js';
import { SettingRow } from '../chrome/popover.js';
import { axisOptionLabel } from './quantityLabels.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
declare const React: typeof import('react');
export type SurfaceSpec = { z: string; polarization: string; surfaceMode: string; fixedLambda_nm: number; fixedAOI_deg: number;
    xVar: string; xFrom: number; xTo: number; xSteps: number; yVar: string; yFrom: number; yTo: number; ySteps: number;
    colorscale: string; render?: string; env?: string | null };
type Values = { variable: string; from: number; to: number; steps: number };
type Patch = { from?: number | null; to?: number | null; steps?: number | null };

const { createElement: h } = React;

function axisValues(spec: SurfaceSpec, which: 'x' | 'y'): Values {
    if (which === 'x') {
        return { variable: spec.xVar, from: spec.xFrom, to: spec.xTo, steps: spec.xSteps };
    }
    return { variable: spec.yVar, from: spec.yFrom, to: spec.yTo, steps: spec.ySteps };
}

function variablePatch(which: 'x' | 'y', token: string, range: { from: number; to: number }) {
    return which === 'x'
        ? { xVar: token, xFrom: range.from, xTo: range.to }
        : { yVar: token, yFrom: range.from, yTo: range.to };
}

function rangePatch(which: 'x' | 'y', values: Values, patch: Patch) {
    return which === 'x'
        ? { xFrom: patch.from ?? values.from, xTo: patch.to ?? values.to, xSteps: patch.steps ?? values.steps }
        : { yFrom: patch.from ?? values.from, yTo: patch.to ?? values.to, ySteps: patch.steps ?? values.steps };
}

function compactInputNumber(value: number) {
    return Number.isFinite(value) ? Number(value.toFixed(4)) : value;
}

/**
 * One axis of the surface: what it sweeps, and over what. A layer stands for
 * its thickness, so a hundred-layer stack is a hundred entries.
 */
export function SurfaceAxisGroup({ which, spec, design, onUpdate, targetOptions, selectWidth, c, t }: { which: 'x' | 'y'; spec: SurfaceSpec; design: SavedDesign; onUpdate: (patch: Partial<SurfaceSpec>) => void; targetOptions: { value: string; label: string }[]; selectWidth: number; c: Palette; t: typeof en }) {
    const pe = t.plotEngine;
    const values = axisValues(spec, which);

    const setVariable = (token: string) => {
        onUpdate(variablePatch(which, token, defaultAxisRange(design, token)));
    };
    const setRange = (patch: Patch) => onUpdate(rangePatch(which, values, patch));

    return h('div', null,
        h(SettingRow, { c, label: which === 'x' ? (pe.xAxisVar || 'X axis') : (pe.yAxisVar || 'Y axis') },
            h(SelectField, {
                c, width: selectWidth, value: values.variable,
                onChange: setVariable,
                options: targetOptions.map(option => ({
                    id: option.value, label: axisOptionLabel(option, t),
                })),
            }),
        ),
        h(SettingRow, { c, label: pe.range || 'Range' },
            h(RangeField, {
                c, width: 58,
                from: {
                    value: compactInputNumber(values.from),
                    onChange: value => setRange({ from: value }),
                },
                to: {
                    value: compactInputNumber(values.to),
                    onChange: value => setRange({ to: value }),
                },
            }),
            h(FieldLabel, { c }, pe.steps || 'steps'),
            h(NumInput, {
                c, width: 52, value: values.steps, min: 2,
                // A grid axis is sampled a whole number of times.
                onChange: value => setRange({ steps: Math.round(value!) }),
            }),
        ),
    );
}
