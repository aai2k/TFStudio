import { useEffect, useMemo, useRef, useState } from 'react';
import { MaterialNumber } from './MaterialNumber.js';
import { DialogFrame } from '../../analysis/chrome/dialog.js';
import { ActionButton, SelectField, SolidButton } from '../../analysis/chrome/controls.js';
import { parseNumberStrict } from '../../../../utils/misc/numberParsing.js';
import { extrapolateMaterial, sourceBand } from '../../../../utils/materials/materialExtrapolation.js';
import { clearMaterialChart, drawIndexChart } from './materialChart.js';
import { formatK, formatN, formatNm, materialField } from './materialEditorUI.js';
import type { EditorColors } from './materialEditorUI.js';
import type { Catalog, CatalogMaterial } from '../../../../utils/materials/catalogManager/state.js';
import type en from '../../../../constants/locales/en.js';

type Props = {
    source: CatalogMaterial; catalogs: Catalog[]; catalogId?: string; dirty: boolean;
    onSave: (material: CatalogMaterial, target: string, newName: string) => void;
    onClose: () => void; c: EditorColors; t: typeof en;
};
type Model = Exclude<ReturnType<typeof extrapolateMaterial>, string>;
const fields = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 };
const label = { display: 'grid', gap: 4, minWidth: 0 };
const band = (a: number, b: number, nm: string) => `${formatNm(a)}–${formatNm(b)} ${nm}`;

function ExtensionPreview({ model, c, t }: Pick<Props, 'c' | 't'> & { model: Model }) {
    const ref = useRef<HTMLDivElement>(null);
    const { preview, left, right } = model;
    const sourceRange = model.material.extrapolatedFromNm as number[];
    useEffect(() => {
        const element = ref.current;
        drawIndexChart(element, {
            sourceRange, wavelengths: preview.map(row => row[0]), n: preview.map(row => row[1]), k: preview.map(row => row[2]),
            hasK: preview.some(row => row[2] > 0), c, xLabel: t.materialEditor.wavelengthNm,
        });
        return () => clearMaterialChart(element);
    }, [preview, sourceRange, c, t]);
    const note = t.materialEditor.extrapolate;
    const caution = [left, right].some(fit => fit && (fit.absorbing || fit.slope < 0));
    return <>
        <div ref={ref} style={{ height: 170, backgroundColor: c.bg }} />
        <div style={{ ...fields, fontVariantNumeric: 'tabular-nums' }}>
            {[preview[0]!, preview.at(-1)!].map(([w, n, k], i) => {
                const fit = i ? right : left;
                return <div key={i}>
                    <b>{formatNm(w)} {t.units.nm}</b> · n = {formatN(n)} · k = {formatK(k)}
                    {fit && <div style={{ color: c.textDim }}>RMS Δn = {fit.rms.toPrecision(3)} · N = {fit.count}</div>}
                </div>;
            })}
        </div>
        {caution && <div role="status" style={{ color: c.text }}>{note.caution}</div>}
    </>;
}

function initialValues(source: CatalogMaterial) {
    const [a, b] = sourceBand(source);
    const rows = source.tabData ?? [];
    return { low: String(a), high: String(b), step: '10',
        fitTo: String(rows[4]?.[0] ?? b), fitFrom: String(rows.at(-5)?.[0] ?? a) };
}

function extensionNote(source: CatalogMaterial, model: Model, from: number, to: number, t: typeof en) {
    const [a, b] = sourceBand(source);
    const range = (x: number, y: number) => band(x, y, t.units.nm);
    const fits = [model.left && range(a, to), model.right && range(from, b)].filter(Boolean);
    const method = fits.length ? 'Cauchy · ' + fits.join(', ') : t.materialEditor.typeFormula;
    return [`${source.name || source.id} · ${t.materialEditor.extrapolate.source} ${range(a, b)} · ${method}`,
        source.comment].filter(Boolean).join('\n');
}

export function ExtrapolationDialog({ source, catalogs, catalogId, dirty, onSave, onClose, c, t }: Props) {
    const me = t.materialEditor, words = me.extrapolate;
    const users = catalogs.filter(cat => cat.source === 'user');
    const [target, setTarget] = useState(users.find(cat => cat.id === catalogId)?.id ?? users[0]?.id ?? '');
    const [newName, setNewName] = useState(me.newCatalogDefault);
    const [name, setName] = useState(`${source.name || source.id} (${words.suffix})`);
    const [values, setValues] = useState(() => initialValues(source));
    const [a, b] = sourceBand(source);
    const table = source.formulaNum === -1;
    const request = useMemo(() => ({
        range: [parseNumberStrict(values.low), parseNumberStrict(values.high)] as [number, number],
        fitFrom: parseNumberStrict(values.fitFrom), fitTo: parseNumberStrict(values.fitTo), step: parseNumberStrict(values.step),
    }), [values]);
    const result = useMemo(() => extrapolateMaterial(source, request), [source, request]);
    const input = materialField(c);
    const field = (key: keyof typeof values, title: string) =>
        <label style={label}>{title}<MaterialNumber c={c} label={title} style={input} positive
            value={values[key]} onChange={text => setValues({ ...values, [key]: text })} /></label>;
    const ready = typeof result !== 'string' && !!name.trim() && (target ? users.some(cat => cat.id === target) : !!newName.trim());
    function save() {
        if (!ready || typeof result === 'string') return;
        const comment = extensionNote(source, result, request.fitFrom, request.fitTo, t);
        onSave({ ...result.material, name: name.trim(), comment }, target, newName.trim());
    }
    const nm = t.units.nm;
    return <DialogFrame c={c} title={words.title} width="min(620px, 96vw)" onClose={onClose} closeTitle={t.windowChrome.close}
        footer={<>
            <ActionButton c={c} label={me.importCancel} onClick={onClose} />
            <SolidButton c={c} color={c.accent} label={words.copy} disabled={!ready} onClick={save} />
        </>}>
        <div style={{ display: 'grid', gap: 10, padding: 14, maxHeight: 'calc(100vh - 154px)', overflow: 'auto', lineHeight: 1.4 }}>
            <div style={{ overflowWrap: 'anywhere' }}><b>{source.name || source.id}</b> · {words.source} {band(a, b, nm)}</div>
            <div style={{ color: c.textDim }}>{table ? words.table : words.formula}
                {(table || !!source.kTable?.length) && source.interp !== 'linear' && ' ' + words.pchip}</div>
            <div style={fields}>
                {field('low', me.lambdaMinLabel)}
                {field('high', me.lambdaMaxLabel)}
                {table && field('step', `${words.spacing} (${nm})`)}
            </div>
            {table && <div style={{ ...fields, gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                {request.range[0] < a && field('fitTo', `${words.short} (${nm})`)}
                {request.range[1] > b && field('fitFrom', `${words.long} (${nm})`)}
            </div>}
            {typeof result === 'string'
                ? <div role="status" style={{ color: c.textDim }}>{words[result]}</div>
                : <ExtensionPreview model={result} c={c} t={t} />}
            <div style={fields}>
                <label style={label}>{me.materialName}<input style={input} value={name} onChange={e => setName(e.target.value)} /></label>
                <label style={label}>{me.importInto}
                    <SelectField c={c} width="100%" value={target} onChange={setTarget}
                        options={[...users.map(cat => ({ id: cat.id, label: cat.name })), { id: '', label: me.importTargetNew }]} />
                </label>
                {!target && <label style={label}>{me.importNewCatalogName}
                    <input style={input} value={newName} onChange={e => setNewName(e.target.value)} /></label>}
            </div>
            {dirty && <span style={{ color: c.textDim }}>{words.dirty}</span>}
        </div>
    </DialogFrame>;
}
