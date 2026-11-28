/**
 * The Environments grid: one column per environment, environment 1 first,
 * and a row per field the environments can set, grouped under Media, Cone,
 * back side and temperature, and Layers, then the merit of each environment
 * under Merit.
 */
import { environmentsOf } from '../../../../utils/environments/environments.js';
import { designMaterialShortName } from '../../../../utils/materials/designMaterials.js';
import { DASH, fmtContribution } from './meritFormat.js';
import { CONE_DEFAULT } from '../designEditor/ConeAngleControl.js';
import { CONDITION_FIELDS, MEDIA_FIELDS, layerMaterials, missingConstantsWords } from './environmentFields.js';
import { FieldCell, HeadCell, currentTint } from './EnvironmentCells.js';
import type { ComponentProps, CSSProperties } from 'react';
import type { EnvironmentBar } from './Environments.js';
import type { EnvironmentMerit } from './environmentMerits.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Context = ComponentProps<typeof EnvironmentBar>['ctx'];
type Env = { id: string; name?: string | null };
type Field = { key: string; material?: string };
type Row = { key: string; label: string; field?: Field; kind?: string; copy?: (value: object) => object; cell?: typeof ConstantsCell };

const { createElement: h } = React;

// The label column and the least an environment's column narrows to, px.
const LABEL_W = 164;
const COLUMN_W = 132;

const MEDIA_KINDS: Record<string, string> = { incidentMedium: 'material', substrateMaterial: 'material', substrateThickness: 'thickness', exitMedium: 'material' };
const CONDITION_KINDS: Record<string, string> = { cone: 'cone', mfEvalMode: 'backSide', temperatureC: 'temperature' };

// The materials an environment computes with at its temperature that lack a
// constant of the model, by name, with each one's missing constants on hover.
function ConstantsCell({ ctx, env }: { ctx: Context; env: Env }) {
    const { design, c, t } = ctx;
    const lacking = missingConstantsWords(design, env.id, t);
    if (!lacking) return null;
    return h('div', {
        title: lacking.hover,
        style: { fontSize: 11, color: c.warning || '#ef9800', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', padding: '0 5px' },
    }, lacking.names);
}

// The rows of the cone, the back side and the temperature, and under the
// temperature the materials lacking a constant of its model.
function conditionRows(te: typeof en.environments): Row[] {
    const labels: Record<string, string> = { cone: te.cone, mfEvalMode: te.backSide, temperatureC: te.temperature };
    return [
        ...CONDITION_FIELDS.map(field => ({
            key: field.key, field, kind: CONDITION_KINDS[field.key], label: labels[field.key]!,
            // A click on environment 1's cone copies it as the control shows it.
            ...(field.key === 'cone' ? { copy: (value: object) => ({ ...CONE_DEFAULT, ...value }) } : {}),
        })),
        { key: 'constants', label: te.constantsMissing, cell: ConstantsCell },
    ];
}

// The field rows, grouped: the media and the substrate, the cone, the back
// side and the temperature, then a thickness factor and a material in place
// for each layer material.
function fieldGroups(design: Context['design'], t: typeof en) {
    const de = t.designEditor;
    const te = t.environments;
    const labels: Record<string, string> = {
        incidentMedium: de.incidentMedium, substrateMaterial: de.substrate,
        substrateThickness: te.substrateThickness, exitMedium: de.exitMedium,
    };
    const media = MEDIA_FIELDS.map(field => ({ key: field.key, field, kind: MEDIA_KINDS[field.key], label: labels[field.key]! }));
    const materials = layerMaterials(design);
    const name = (id: string) => designMaterialShortName(design, id);
    const layers = [
        ...materials.map(material => ({
            key: `factor:${material}`, field: { key: 'factor', material }, kind: 'factor', label: te.factorOf(name(material)),
        })),
        ...materials.map(material => ({
            key: `swap:${material}`, field: { key: 'swap', material }, kind: 'material', label: te.swapOf(name(material)),
        })),
    ];
    return [
        { key: 'media', title: te.media, rows: media },
        { key: 'conditions', title: te.conditions, rows: conditionRows(te) },
        { key: 'layers', title: te.layers, rows: layers },
    ];
}

// What each environment's merit cells read (environmentMerits.js).
function meritRows(te: typeof en.environments) {
    return [
        { key: 'rows', label: te.rowsScored, text: (merit: EnvironmentMerit) => String(merit.rows) },
        { key: 'mf', label: te.meritOf, text: (merit: EnvironmentMerit) => (!merit.on ? te.off : merit.mf == null ? DASH : merit.mf.toFixed(6)) },
        { key: 'part', label: te.partOf, text: (merit: EnvironmentMerit) => (merit.part == null ? '' : fmtContribution(merit.part)) },
    ];
}

export function EnvironmentGrid({ ctx, merits }: { ctx: Context; merits: EnvironmentMerit[] }) {
    const { design, current, c, t } = ctx;
    const te = t.environments;
    const list = environmentsOf(design);
    const line = `1px solid ${c.border}`;
    const cellStyle = (env: Env): CSSProperties => ({
        padding: '3px 5px', height: 29, overflow: 'hidden', borderLeft: line, borderBottom: line,
        background: env.id === current.id ? currentTint(c) : 'transparent',
    });
    const label = (text: string) => h('th', {
        scope: 'row', title: text,
        style: {
            textAlign: 'left', fontWeight: 400, color: c.text, padding: '0 6px 0 10px', borderBottom: line,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        },
    }, text);
    const heading = (key: string, title: string) => h('tr', { key: `group-${key}` }, h('td', {
        colSpan: list.length + 1,
        style: {
            padding: '6px 10px 3px', fontSize: 10, fontWeight: 600, letterSpacing: 1, textTransform: 'uppercase',
            color: c.textDim, background: c.bg, borderBottom: line,
        },
    }, title));
    const fieldRow = (row: Row) => h('tr', { key: row.key }, label(row.label),
        list.map(env => h('td', { key: env.id, style: cellStyle(env) }, h(row.cell || FieldCell, { ctx, env, row: row as ComponentProps<typeof FieldCell>['row'] }))));
    const meritRow = (row: ReturnType<typeof meritRows>[number]) => h('tr', { key: `merit-${row.key}` }, label(row.label),
        list.map((env, index) => h('td', {
            key: env.id, style: { ...cellStyle(env), paddingLeft: 11, fontVariantNumeric: 'tabular-nums', color: merits[index]!.on ? c.text : c.textDim },
        }, row.text(merits[index]!))));
    return h('table', {
        style: {
            borderCollapse: 'collapse', tableLayout: 'fixed', width: '100%', minWidth: LABEL_W + list.length * COLUMN_W,
            fontSize: 11, fontFamily: 'system-ui, -apple-system, sans-serif', color: c.text,
        },
    },
        h('colgroup', null, h('col', { style: { width: LABEL_W } }), list.map(env => h('col', { key: env.id }))),
        h('thead', null, h('tr', null,
            h('th', {
                style: {
                    textAlign: 'left', verticalAlign: 'bottom', padding: '4px 10px', fontSize: 10, fontWeight: 600,
                    color: c.textDim, background: c.panel, borderBottom: line,
                },
            }, te.environment),
            list.map((env, index) => h(HeadCell, { key: env.id, ctx, env, index })))),
        h('tbody', null,
            fieldGroups(design, t).filter(group => group.rows.length > 0)
                .flatMap(group => [heading(group.key, group.title), ...group.rows.map(fieldRow)]),
            heading('merit', te.merit),
            meritRows(te).map(meritRow)),
    );
}
