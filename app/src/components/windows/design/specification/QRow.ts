import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { KindMeta } from './model.js';
import type { ComponentProps } from 'react';
import type { makeQualifier } from '../../../../utils/synthesis/qualifiers.js';
import type { useIntegralPresets } from '../../../../utils/physics/integralValues.js';
declare const React: typeof import('react');
type Q = ReturnType<typeof makeQualifier> & { side?: string; env?: string | null; edgeSide?: string };
type Result = Parameters<typeof resultTip>[0];
type Words = typeof en.specification;
type Units = typeof en.units;
type OnField = (key: string, value: unknown) => void;
type Presets = ReturnType<typeof useIntegralPresets>;
type Curves = { id: string; name: string; quantity: string }[];
type Environments = ComponentProps<typeof EnvironmentField>['environments'];
type Props = { q: Q; r: Result; c: Palette; ts: Words; units: Units; updateQualifier: (id: string, patch: Partial<Q>) => void; removeQualifier: (id: string) => void; integralPresets: Presets; measuredCurves: Curves; isSelected: boolean; onSelect: (id: string) => void; environments: Environments; setQualifierEnv: ComponentProps<typeof EnvironmentField>['setQualifierEnv'] };
import { QUALIFIER_KINDS, defaultTolForKind, qualifierSummary, qualifierValueText } from '../../../../utils/synthesis/qualifiers.js';
import { crossingLevel } from '../../../../utils/synthesis/qualifiers/bandScan.js';
import { OPERAND_POLS } from '../../../../utils/physics/optimizer.js';
import { Checkbox } from '../../../ui/Checkbox.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { KIND_META, hasOpticalConditions } from './model.js';
import { Field, numInp, numInpTarget, inpStyle, selStyle, btnStyle } from './fields.js';
import { renderStep, renderSide } from './stepSideFields.js';
import { EnvironmentField } from './EnvironmentField.js';
import { resultTip } from './specEnvironments.js';

const { createElement: h } = React;

// `r` is the result the row shows (specEnvironments.js shownResult) and
// `environments` the design's (specEnvironments), null on a design with one
// environment, whose rows have no Env field.
export function QRow({ q, r, c, ts, units, updateQualifier, removeQualifier, integralPresets, measuredCurves, isSelected, onSelect, environments, setQualifierEnv }: Props) {
    const meta = KIND_META[q.kind] || {};
    const onF     = (k: string, v: unknown) => updateQualifier(q.id, { [k]: v });
    const onPatch = (patch: Partial<Q>) => updateQualifier(q.id, patch);

    const passColor = r?.pass === true  ? c.success
                   : r?.pass === false ? c.error
                                      : c.textDim;
    const passBadge = r?.pass === true  ? '✓'
                   : r?.pass === false ? '✗'
                                      : '—';

    return h('div', {
        onMouseDown: (e) => {
            // Don't steal focus from inline inputs/selects the user is editing.
            const target = e.target as HTMLElement;
            const tag = target?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.closest?.('button')) return;
            onSelect && onSelect(q.id);
        },
        style: {
            display: 'flex', flexDirection: 'column', gap: 4,
            padding: '8px 10px', background: isSelected ? (c.hover || c.panel) : c.panel,
            border: `1px solid ${isSelected ? c.accent : c.border}`,
            borderLeft: `3px solid ${passColor}`,
            borderRadius: 4,
            outline: isSelected ? `1px solid ${c.accent}55` : 'none',
        }
    },
        renderRowHeader({ q, r, c, ts, units, onF, updateQualifier, removeQualifier, passColor, passBadge, environments }),

        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11, color: c.textDim } },
            h(EnvironmentField, { q, environments, setQualifierEnv, c, ts }),
            renderChannelPick(meta, q, onF, c, ts),
            renderChannelFixed(meta, c),
            renderWavelength(meta, q, onF, c, ts),
            renderAoi(meta, q, onF, c, ts),
            renderPol(meta, q, onF, c, ts),
            renderDirection(meta, q, onF, c, ts),
            renderStep(q as unknown as Parameters<typeof renderStep>[0], onF, c, ts, units),
            renderLevel(meta, q, onF, c, ts),
            renderEdgeSide(meta, q, onF, c, ts),
            meta.integral && renderIntegral(q, onPatch, c, ts, { integralPresets, units }),
            meta.curve && renderCurvePick(q, onF, c, ts, measuredCurves),
            renderSide(meta, q as unknown as Parameters<typeof renderSide>[1], onF, c, ts),
            renderCmp(q, onF, c, ts),
            renderTargets(q, meta, onF, c, ts),
        ),

        // Tooltip / summary line for non-pass cases
        r?.pass === false && qualifierSummary(r, ts.summaries, units) && h('div', {
            style: { fontSize: 10, color: c.textDim, fontStyle: 'italic', paddingLeft: 4 },
        }, qualifierSummary(r, ts.summaries, units))
    );
}

// ── Row header: enabled toggle / kind / label / verdict ──────────────────────

function renderRowHeader({ q, r, c, ts, units, onF, updateQualifier, removeQualifier, passColor, passBadge, environments }: Pick<Props, 'q' | 'r' | 'c' | 'ts' | 'units' | 'updateQualifier' | 'removeQualifier' | 'environments'> & { onF: OnField; passColor: string; passBadge: string }) {
    return h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
        h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: c.textDim, cursor: 'pointer' } },
            h(Checkbox, {
                c, checked: q.enabled !== false,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) => onF('enabled', e.target.checked),
            }),
            ts.enabledLabel || 'on'
        ),
        h('select', {
            value: q.kind,
            // Changing kind can switch the unit (% ↔ nm ↔ count), so reset the
            // eq tolerance to the new kind's native-unit default in the same
            // update (otherwise a 0.01 fraction tol lingers as 0.01 nm).
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) => updateQualifier(q.id, { kind: e.target.value, tol: defaultTolForKind(e.target.value) }),
            style: { ...selStyle(c), minWidth: 170 },
        }, QUALIFIER_KINDS.map(k =>
            h('option', { key: k, value: k, style: { background: c.panel } },
              (ts.kinds && (ts.kinds as Record<string, string>)[k]) || k))
        ),
        h('input', {
            type: 'text', value: q.label || '',
            placeholder: ts.labelPlaceholder || 'optional label',
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => onF('label', e.target.value),
            style: { ...inpStyle(c), flex: 1, width: 'auto' },
        }),
        // Verdict badge: value, comparison and pass mark. A provisional result, read
        // at a default step until the check's own Step is worked out, is shown
        // faded with ≈ before its value.
        h('div', {
            title: resultTip(r, environments as Parameters<typeof resultTip>[1], ts),
            style: {
                fontSize: 11, color: passColor, fontWeight: 700,
                padding: '3px 8px', borderRadius: 11,
                background: `${passColor}1a`, border: `1px solid ${passColor}55`,
                minWidth: 60, textAlign: 'center', opacity: r?.provisional ? 0.6 : 1,
            }
        }, passBadge + '  ' + (r?.provisional ? '≈ ' : '') + qualifierValueText(r, units)),
        h('button', {
            onClick: () => removeQualifier(q.id),
            title: ts.remove || 'Remove',
            style: {
                ...btnStyle(c), padding: '2px 8px', color: c.textDim,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            },
        }, tablerIcon('trash', 14)),
    );
}

// ── Row body: kind-specific field groups ─────────────────────────────────────

// Channel (when not fixed by kind)
function renderChannelPick(meta: KindMeta, q: Q, onF: OnField, c: Palette, ts: Words) {
    return meta.channelPick && h(Field, { label: ts.channel || 'Ch', c },
        h('select', {
            value: q.channel || 'T', onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onF('channel', e.target.value),
            style: { ...selStyle(c), width: 48 },
        },
            ['T','R','A'].map(x => h('option', { key: x, value: x, style: { background: c.panel } }, x))
        )
    );
}

function renderChannelFixed(meta: KindMeta, c: Palette) {
    return meta.channelFixed && h('div', { style: { fontSize: 10, color: c.text, padding: '2px 6px', background: c.bg, borderRadius: 3, border: `1px solid ${c.border}` } },
        meta.channelFixed
    );
}

// λ — single, band, or hidden (geom-only kinds). Integral kinds derive their
// band from the chosen preset, so the editable band inputs are suppressed and
// the band is shown read-only by renderIntegral instead.
function renderWavelength(meta: KindMeta, q: Q, onF: OnField, c: Palette, ts: Words) {
    if (meta.integral) return null;
    return meta.single
        ? h(Field, { label: 'λ', c },
            numInp(q.lambda, v => onF('lambda', v), c))
        : hasOpticalConditions(meta)
            ? [
                h(Field, { label: ts.lamStart, c, key: 'ls' },
                    numInp(q.lambdaStart, v => onF('lambdaStart', v), c)),
                h(Field, { label: ts.lamEnd, c, key: 'le' },
                    numInp(q.lambdaEnd,   v => onF('lambdaEnd',   v), c)),
              ]
            : null;
}

// AOI, pol — only for optical kinds
function renderAoi(meta: KindMeta, q: Q, onF: OnField, c: Palette, ts: Words) {
    return hasOpticalConditions(meta) && h(Field, { label: ts.aoi, c },
        numInp(q.aoi, v => onF('aoi', v), c));
}

function renderPol(meta: KindMeta, q: Q, onF: OnField, c: Palette, ts: Words) {
    return hasOpticalConditions(meta) && h(Field, { label: ts.pol || 'pol', c },
        h('select', {
            value: q.pol || 'avg', onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onF('pol', e.target.value),
            style: { ...selStyle(c), width: 54 },
        }, OPERAND_POLS.map(p =>
            h('option', { key: p, value: p, style: { background: c.panel } }, p === 'avg' ? ts.polAvg : p)
        ))
    );
}

// Peak direction
function renderDirection(meta: KindMeta, q: Q, onF: OnField, c: Palette, ts: Words) {
    return meta.direction && h(Field, { label: ts.direction || 'dir', c },
        h('select', {
            value: q.direction || 'max', onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onF('direction', e.target.value),
            style: { ...selStyle(c), width: 70 },
        },
            h('option', { value: 'max', style: { background: c.panel } }, ts.dirMax || 'max'),
            h('option', { value: 'min', style: { background: c.panel } }, ts.dirMin || 'min'),
        )
    );
}

// FWHM / edge crossing level, with a note when the scan reads a level other
// than the one typed (crossingLevel).
function renderLevel(meta: KindMeta, q: Q, onF: OnField, c: Palette, ts: Words) {
    if (!meta.level) return null;
    const typed = q.level ?? 0.5, used = crossingLevel(q);
    return [
        h(Field, { label: ts.level || 'level', c, key: 'level', tip: ts.levelTip || 'Crossing level as a fraction of peak (e.g. 0.5 = half-max).' },
            numInp(typed, v => onF('level', v), c)),
        used !== typed && h('span', { key: 'levelUsed', style: { color: c.warning } }, ts.levelUsedAs(used)),
    ];
}

// Edge side
function renderEdgeSide(meta: KindMeta, q: Q, onF: OnField, c: Palette, ts: Words) {
    return meta.edgeSide && h(Field, { label: ts.edge || 'edge', c },
        h('select', {
            value: q.edgeSide || 'auto', onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onF('edgeSide', e.target.value),
            style: { ...selStyle(c), width: 70 },
        },
            h('option', { value: 'auto', style: { background: c.panel } }, ts.stepAuto),
            h('option', { value: 'left',  style: { background: c.panel } }, ts.left  || 'left'),
            h('option', { value: 'right', style: { background: c.panel } }, ts.right || 'right'),
        )
    );
}

// INTEGRAL — pick a named integral preset (Tvis/Rsol/… + user presets) from
// the Integrals window rather than raw source/detector ids. Picking a preset
// stamps channel, source, detector and band atomically, so the generated MF
// operand carries `presetKey` and stays named/inspectable in the Merit
// Function Editor. A qualifier whose fields match no known preset shows
// "(custom)" but still evaluates from its stored source/detector/band.
function renderIntegral(q: Q, onPatch: (patch: Partial<Q>) => void, c: Palette, ts: Words, { integralPresets, units }: { integralPresets: Presets; units: Units }) {
    const presets  = integralPresets || [];
    const matchKey = q.presetKey && presets.some(p => p.key === q.presetKey) ? q.presetKey : '';
    const applyPreset = (key: string) => {
        const p = presets.find(pp => pp.key === key);
        if (!p) return;
        onPatch({
            channel:     p.char,
            presetKey:   p.key,
            presetLabel: p.label,
            source:      { ...p.sourceSpec },
            detector:    { ...p.detectorSpec },
            lambdaStart: p.band[0],
            lambdaEnd:   p.band[1],
        });
    };
    return [
        h(Field, { label: ts.integralPreset || 'preset', c, key: 'preset' },
            h('select', {
                value: matchKey,
                onChange: (e: React.ChangeEvent<HTMLSelectElement>) => applyPreset(e.target.value),
                title: matchKey
                    ? (presets.find(p => p.key === matchKey)?.label || matchKey)
                    : (ts.pickPreset || 'Pick a saved integral preset'),
                style: { ...selStyle(c), width: 120 },
            },
                !matchKey && h('option', { value: '', style: { background: c.panel, color: c.textDim } },
                    ts.customPreset || '(custom)'),
                presets.map(p => h('option', { key: p.key, value: p.key, title: p.label, style: { background: c.panel } }, p.label))
            )),
        h('div', { key: 'band', style: { fontSize: 10, color: c.textDim, fontVariantNumeric: 'tabular-nums' } },
            `${q.lambdaStart}–${q.lambdaEnd} ${units.nm}`),
    ];
}

// PPEF: one of the design's measured T, R or A curves, which supplies the
// wavelengths, the angle and the polarization the error is taken at.
function renderCurvePick(q: Q, onF: OnField, c: Palette, ts: Words, measuredCurves: Curves) {
    const curves = measuredCurves || [];
    const known = curves.some(curve => curve.id === q.curveId);
    return h(Field, { label: ts.curve, c, key: 'curve' },
        h('select', {
            value: known ? q.curveId : '',
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onF('curveId', e.target.value || null),
            style: { ...selStyle(c), width: 180 },
        },
            h('option', { value: '', style: { background: c.panel, color: c.textDim } }, ts.pickCurve),
            curves.map(curve => h('option', { key: curve.id, value: curve.id, style: { background: c.panel } },
                `${curve.name} (${curve.quantity})`)),
        ));
}

// Comparison cmp + target(s)
function renderCmp(q: Q, onF: OnField, c: Palette, ts: Words) {
    return h(Field, { label: ts.cmp || 'cmp', c },
        h('select', {
            value: q.cmp || 'ge', onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onF('cmp', e.target.value),
            style: { ...selStyle(c), width: 78 },
        },
            h('option', { value: 'ge',      style: { background: c.panel } }, '≥'),
            h('option', { value: 'le',      style: { background: c.panel } }, '≤'),
            h('option', { value: 'eq',      style: { background: c.panel } }, '= ±tol'),
            h('option', { value: 'between', style: { background: c.panel } }, '∈ [lo,hi]'),
        )
    );
}

function renderTargets(q: Q, meta: KindMeta, onF: OnField, c: Palette, ts: Words) {
    return (q.cmp === 'between')
        ? [
            h(Field, { label: ts.lo || 'lo', c, key: 'lo' },
                numInpTarget(q.lo,  meta, v => onF('lo', v), c)),
            h(Field, { label: ts.hi || 'hi', c, key: 'hi' },
                numInpTarget(q.hi,  meta, v => onF('hi', v), c)),
          ]
        : [
            h(Field, { label: ts.target || 'target', c, key: 'tgt' },
                numInpTarget(q.target, meta, v => onF('target', v), c)),
            q.cmp === 'eq' && h(Field, { label: ts.tol || 'tol', c, key: 'tol' },
                numInpTarget(q.tol,    meta, v => onF('tol',    v), c)),
          ];
}
