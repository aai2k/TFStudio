/**
 * Import dialog for design files from other coating programs (TFCalc .tfd,
 * Essential Macleod .dds, OptiLayer .dsg).
 *
 * The picked files are parsed here; more can be added from the header. The
 * left side lists every design with its program, layer count and how many of
 * its material names still need a TFStudio material, plus the files that
 * could not be read. The right side shows the highlighted design: media,
 * reference wavelength, the stack with thicknesses as they will be imported,
 * a table of its material names with a picker each, and the spectrum once
 * every name resolves. Each material row says how it was arrived at, and where
 * the file carries an index of its own it shows that index beside the picked
 * material's: a catalog material with the same name is not the same claim as
 * the material the design was computed with. A name the file defines itself
 * (a definition from an OptiLayer folder, a constant index) keeps that
 * definition unless a catalog material is picked for it, and can be given
 * back to the file's definition. Names are shared across the batch, so
 * assigning a material once covers every design that uses it. Ticked designs go to the chosen
 * project folder on Import. The dialog closes only through Cancel or Import.
 */

import {
    parseDesignFiles, batchMaterialNames, designMaterialNames, materialKey, constantIndexOf, embeddedDefinition, nameHasDefinition, sourceIndexOf,
} from '../../../utils/io/designImport/designFileImport.js';
import { constantIndexRecord, getNKOf, suggestMaterialId } from '../../../utils/io/designImport/materialResolution.js';
import { buildImportedDesign, importNoteText, importWarningText, MISSING_PREFIX } from '../../../utils/io/designImport/buildDesign.js';
import { editorLayerNumber } from '../../../utils/misc/layerNumbers.ts';
import { useAnalysisEvaluation } from '../../windows/analysis/useAnalysisEvaluation.js';
import { materialLabel } from '../../../utils/materials/catalogManager.js';
import { resolveEvalMode } from '../../../utils/physics/optimizer.js';

import { MaterialPicker } from '../../ui/MaterialPicker.js';
import { disposeChart, drawChart, useChartTeardown } from '../../ui/plotSurface.js';
import { axisTooltip, cartesianOption, horizontalLegend, lineSeries, valueAxis } from '../../ui/chartOptions.js';
import { cell, headCell, fieldStyle } from '../../ui/importDialogUI.js';
import { smallBtn, catTabStyle, formatNm } from '../../windows/design/materialEditor/materialEditorUI.js';
import type { CSSProperties, Dispatch, SetStateAction, ReactNode, ChangeEvent } from 'react';
import type { EChartsType } from 'echarts';
import type { useAppSettings } from '../../../hooks/useAppSettings.js';
import type { useProjectTree } from '../../../hooks/useProjectTree.js';

declare const React: typeof import('react');
type Settings = ReturnType<typeof useAppSettings>;
type Colors = Settings['c'];
type Locale = Settings['t'];
type Words = Locale['designImport'];
type Parsed = ReturnType<typeof parseDesignFiles>;
type Entry = Parsed['items'][number];
type Item = Entry['item'];
type Names = ReturnType<typeof batchMaterialNames>;
type Mapping = Record<string, string>;
type Built = { entry: Entry } & ReturnType<typeof buildImportedDesign>;
type ImportState = { files: Parameters<typeof parseDesignFiles>[0]; units: NonNullable<Parameters<typeof parseDesignFiles>[1]> };
type Spectrum = { lambda: number[]; series: Array<{ T: number[]; R: number[]; A: number[] }> };
type Host = Window & { electronAPI: { importDesignFiles: () => Promise<{ canceled?: boolean; success: boolean; error?: string; files: ImportState['files'] }>;
    pickMacleodDatabase: () => Promise<{ canceled?: boolean; success: boolean; error?: string; dir: string; database: { dir: string; siblings: NonNullable<ImportState['files'][number]['siblings']>; unitsText?: string } }> } };
const { createElement: h, Fragment, useState, useMemo, useEffect, useRef } = React;

const SPECTRUM_POINTS = 301;
const CURVES = [['T', '#4fc3f7'], ['R', '#ef5350'], ['A', '#ffb74d']] as const;
const WARNING_COLOR = '#e6a23c';

function sectionTitle(text: string, c: Colors) {
    return h('div', { style: { color: c.textDim, textTransform: 'uppercase', letterSpacing: 1, fontSize: 10, padding: '8px 12px 2px' } }, text);
}

function propRow(label: string, value: ReactNode, c: Colors) {
    return h('div', { style: { display: 'flex', gap: 8, fontSize: 11, lineHeight: '17px' } },
        h('span', { style: { color: c.textDim, minWidth: 150 } }, label),
        h('span', null, value));
}

function formatValue(v: unknown) {
    return String(Number(Number(v).toPrecision(7)));
}

// Number of names a design uses that have no material yet: not mapped and not defined by the file itself.
function missingCount(item: Item, program: string, mapping: Mapping) {
    return designMaterialNames(item).filter(name => !mapping[materialKey(program, name)] && !nameHasDefinition(item, name)).length;
}

function renderList({ items, errors, current, excluded, toggle, setCurrent, mapping, di, c }: { items: Parsed['items']; errors: Parsed['errors']; current: Entry | null; excluded: Set<number>; toggle: (index: number) => void; setCurrent: (index: number) => void; mapping: Mapping; di: Words; c: Colors }) {
    return h('div', { style: { flex: '0 0 40%', minWidth: 0, overflow: 'auto', borderRight: `1px solid ${c.border}` } },
        h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 12, tableLayout: 'fixed' } },
            h('thead', null, h('tr', null,
                headCell('', c, { width: 26 }),
                headCell(di.colDesign, c),
                headCell(di.colProgram, c, { width: 110 }),
                headCell(di.colLayers, c, { width: 52, textAlign: 'right' }),
                headCell(di.colMaterials, c, { width: 96 })
            )),
            h('tbody', null, items.map(entry => {
                const off = excluded.has(entry.fileIndex);
                const missing = missingCount(entry.item, entry.program, mapping);
                return h('tr', {
                    key: entry.fileIndex,
                    onClick: () => setCurrent(entry.fileIndex),
                    style: { cursor: 'pointer', backgroundColor: current === entry ? c.accent + '22' : 'transparent', color: off ? c.textDim : c.text },
                },
                    cell(h('input', { type: 'checkbox', checked: !off, onClick: e => e.stopPropagation(), onChange: () => toggle(entry.fileIndex) })),
                    cell(entry.item.name, { title: entry.file } as CSSProperties),
                    cell((di.programName as Record<string, string>)[entry.program]),
                    cell(entry.item.front.length + entry.item.back.length, { textAlign: 'right' }),
                    cell(missing ? di.materialsMissing(missing) : di.materialsOk, { color: missing ? WARNING_COLOR : c.textDim })
                );
            }))
        ),
        errors.length > 0 && h('div', { style: { padding: '8px 8px 4px', fontSize: 11 } },
            h('div', { style: { color: c.textDim, textTransform: 'uppercase', letterSpacing: 1, fontSize: 10, marginBottom: 4 } }, di.failedFiles),
            errors.map(err => h('div', { key: err.fileIndex, style: { color: '#e74c3c', marginBottom: 2, wordBreak: 'break-word' } },
                `${err.file}: ${err.code === 'unsupported-type' ? di.unsupportedFile : err.error}`))
        )
    );
}

// The # column is the number the Design Editor will give each layer.
function stackTable({ title, side, sourceLayers, builtLayers }: { title: string; side: 'front' | 'back'; sourceLayers: Item['front']; builtLayers: Built['design']['frontLayers'] }, di: Words, c: Colors) {
    if (!sourceLayers.length) return null;
    const rows = sourceLayers.map((layer, i) => {
        const number = editorLayerNumber(side, sourceLayers.length, i);
        const built = builtLayers[i];
        const inFile = [];
        if (layer.optical) inFile.push(layer.optical.kind === 'qwot' ? di.sourceQwot(formatValue(layer.optical.value)) : di.sourceFwot(formatValue(layer.optical.value)));
        if (layer.locked) inFile.push(di.locked);
        return h('tr', { key: i },
            cell(number, { color: c.textDim, textAlign: 'right' }),
            cell(layer.material, { title: built ? materialLabel(built.material) : '' } as CSSProperties),
            cell(built ? formatNm(built.thickness!) : '', { textAlign: 'right', fontVariantNumeric: 'tabular-nums' }),
            cell(inFile.join(', '), { color: c.textDim })
        );
    });
    return h(Fragment, null,
        sectionTitle(title, c),
        h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 12, tableLayout: 'fixed' } },
            h('thead', null, h('tr', null,
                headCell(di.colLayer, c, { width: 34, textAlign: 'right' }),
                headCell(di.colMaterial, c),
                headCell(di.colThickness, c, { width: 110, textAlign: 'right' }),
                headCell(di.colSource, c, { width: 150 })
            )),
            h('tbody', null, rows)
        )
    );
}

// Names new to the batch get the catalog match as their starting point. A name
// whose definition came with the file's folder keeps it: that is the material
// the design was computed with, and the picker can still override it. An
// assignment already made is never overwritten.
function withSuggestions(mapping: Mapping, names: Names) {
    let next: Mapping | null = null;
    for (const { name, program, embedded } of names) {
        const key = materialKey(program, name);
        if (key in mapping || embedded) continue;
        const id = suggestMaterialId(name, program);
        if (id) (next ||= { ...mapping })[key] = id;
    }
    return next || mapping;
}

// Index at the reference wavelength of whatever a row resolves to now: the
// picked catalog material, or the definition the file carries.
function assignedIndex(item: Item, name: string, id: string | null, lam0: number) {
    const constant = constantIndexOf(item, name);
    const target = id || embeddedDefinition(item, name) || (constant ? constantIndexRecord(constant.n, constant.k) : null);
    const nk = target ? getNKOf(target as Parameters<typeof getNKOf>[0]) : null;
    const n = nk ? nk(lam0)[0] : NaN;
    return n > 0 ? n : null;
}

function materialsTable({ entry, names, mapping, setMapping, di, t, c }: { entry: Entry; names: Names; mapping: Mapping; setMapping: Dispatch<SetStateAction<Mapping>>; di: Words; t: Locale; c: Colors }) {
    const item = entry.item;
    const lam0 = item.referenceWavelengthNm;
    const assign = (key: string, id: string) => setMapping(prev => ({ ...prev, [key]: id }));
    const release = (key: string) => setMapping(prev => {
        // eslint-disable-next-line no-unused-vars
        const { [key]: dropped, ...rest } = prev;
        return rest;
    });
    let anyNameMatch = false;
    let anySourceIndex = false;
    const rows = designMaterialNames(item).map(name => {
        const key = materialKey(entry.program, name);
        const info = names.find(n => n.program === entry.program && n.name === name);
        const id = mapping[key] || null;
        const constant = constantIndexOf(item, name);
        const defined = nameHasDefinition(item, name);
        const status = id ? di.statusNameMatch
            : embeddedDefinition(item, name) ? (entry.program === 'macleod' ? di.statusProgramDatabase : di.statusFolderFile)
            : constant ? di.statusConstant(constant.k ? `${formatValue(constant.n)}, k = ${formatValue(constant.k)}` : formatValue(constant.n))
            : di.statusMissing;
        const missing = !id && !defined;
        // Air resolves by rule, not through a catalog name, so it is no name match.
        const byRule = id === 'builtin:Air' && name.trim().toLowerCase() === 'air';
        if (id && !defined && !byRule) anyNameMatch = true;
        // The index the file was computed with, beside the one the row resolves
        // to now. A name match that moved the index moved the design with it.
        const source = sourceIndexOf(item, name);
        if (source) anySourceIndex = true;
        const chosen = assignedIndex(item, name, id, lam0);
        const pair = source && chosen != null ? [source.n.toFixed(4), chosen.toFixed(4)] : null;
        return h('tr', { key },
            cell(name),
            cell(info ? info.designs : 1, { textAlign: 'right', color: c.textDim }),
            cell(h('div', { style: { borderRadius: 3, outline: missing ? `1px solid ${WARNING_COLOR}` : 'none' } },
                h(MaterialPicker, { value: id || MISSING_PREFIX + name, onChange: (next) => assign(key, next), c, t, catalogsOnly: true })
            ), { overflow: 'visible' }),
            cell(h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                h('span', null, status),
                id && defined && h('button', { onClick: () => release(key), style: smallBtn(c), title: di.useFileDefinition }, '↺'),
                // Differing at the precision shown is the whole signal; no
                // threshold decides it and nothing is rejected on it.
                pair && h('span', {
                    style: { flexBasis: '100%', fontVariantNumeric: 'tabular-nums', color: pair[0] === pair[1] ? c.textDim : WARNING_COLOR },
                }, di.indexPair(pair[0], pair[1]))
            ), { color: id || defined ? c.textDim : WARNING_COLOR, whiteSpace: 'normal' })
        );
    });
    const anyMissing = designMaterialNames(item).some(name => !mapping[materialKey(entry.program, name)] && !nameHasDefinition(item, name));
    // Only a file that stores optical thickness converts through the material.
    const opticalThickness = [...item.front, ...item.back].some(layer => layer.thicknessNm == null);
    const hints = [
        anyMissing && di.missingHint,
        anyNameMatch && di.nameMatchHint,
        anyNameMatch && !anySourceIndex && di.noSourceIndexHint((di.programName as Record<string, string>)[entry.program]),
        opticalThickness && di.thicknessFollowsMaterialHint,
    ].filter(Boolean);
    return h(Fragment, null,
        sectionTitle(di.materialsTitle, c),
        h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 12, tableLayout: 'fixed' } },
            h('thead', null, h('tr', null,
                headCell(di.colName, c),
                headCell(di.colUses, c, { width: 60, textAlign: 'right' }),
                headCell(di.colAssigned, c, { width: 190 }),
                headCell(di.colMatch, c, { width: 170 })
            )),
            h('tbody', null, rows)
        ),
        hints.length > 0 && h('div', { style: { fontSize: 11, color: c.textDim, padding: '4px 12px 0' } },
            hints.map((text, i) => h('div', { key: i, style: { marginBottom: 2 } }, text)))
    );
}

// What the backend is asked for the spectrum of the built design over the file's own range,
// in the evaluation mode the design will have, or the reason there is none to ask for.
function previewRequest(built: Built | null) {
    if (!built || built.unresolved.length) return { error: 'unresolved' };
    const { design, entry } = built;
    const lam0 = design.referenceWavelength!;
    const range = (entry.item.spectrum as { fromNm: number; toNm: number } | null) || { fromNm: Math.round(lam0 * 0.6), toNm: Math.round(lam0 * 1.6) };
    const mode = resolveEvalMode(design);
    return {
        mode,
        payload: {
            designs: [design], evalModes: [mode],
            params: {
                lambdaStart: range.fromNm, lambdaEnd: range.toNm,
                lambdaStep: (range.toNm - range.fromNm) / (SPECTRUM_POINTS - 1), thetas: [0],
            },
        },
    };
}

function spectrumOption(spectrum: Spectrum, title: string, c: Colors, lambdaAxis: string) {
    const s = spectrum.series[0]!;
    return cartesianOption({
        colors: c,
        grid: { left: 44, right: 12, top: 34, bottom: 30 },
        title: { text: title, left: 44, top: 0, textStyle: { fontSize: 11, fontWeight: 'normal', color: c.textDim } },
        legend: horizontalLegend({ color: c.text, top: 14 }),
        tooltip: axisTooltip({ colors: c, valueSuffix: '%' }),
        xAxis: valueAxis({ name: lambdaAxis, color: c.text, gridColor: c.border, nameGap: 22, min: spectrum.lambda[0], max: spectrum.lambda.at(-1), wavelength: true }),
        yAxis: valueAxis({ name: '%', color: c.text, gridColor: c.border, min: 0, max: 100, interval: 20, nameGap: 28 }),
        series: CURVES.map(([key, color]) => lineSeries({ x: spectrum.lambda, y: s[key].map(v => v * 100), name: key, color, width: 1.6 })),
    });
}

function SpectrumPanel({ built, di, c, lambdaAxis }: { built: Built | null; di: Words; c: Colors; lambdaAxis: string }) {
    const divRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<EChartsType | null>(null);
    const request = useMemo(() => previewRequest(built), [built]);
    const evaluation = useAnalysisEvaluation<Spectrum[]>(!request.error, 'opticalSpectra', request.payload || null);
    const spectrum = !request.error && !evaluation.error && evaluation.data ? evaluation.data[0] : null;
    const result = {
        error: request.error || (evaluation.error ? 'failed' : null),
        mode: request.mode, spectrum,
    };
    useEffect(() => {
        if (!result.spectrum) { disposeChart(divRef.current, chartRef); return; }
        const title = result.mode === 'back' ? di.spectrumBack : result.mode === 'front' ? di.spectrumFront : di.spectrumTotal;
        drawChart(divRef.current, chartRef, spectrumOption(result.spectrum, title, c, lambdaAxis));
    });
    useChartTeardown(divRef, chartRef);
    return h('div', { style: { position: 'relative', height: 190, flexShrink: 0, borderTop: `1px solid ${c.border}` } },
        h('div', { ref: divRef, style: { width: '100%', height: 190 } }),
        result.error && h('div', {
            style: { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                     color: c.textDim, fontSize: 12, fontStyle: 'italic', padding: 12, textAlign: 'center', pointerEvents: 'none' },
        }, result.error === 'unresolved' ? di.spectrumUnresolved : di.spectrumFailed)
    );
}

function exitMediumText(item: Item, di: Words) {
    if (!item.exitMedium || item.exitMedium === item.substrate) return di.exitIsSubstrate;
    return item.backSurface ? di.exitBothSurfaces(item.exitMedium) : di.exitSemiInfinite(item.exitMedium);
}

function renderPreview({ built, names, mapping, setMapping, di, t, c }: { built: Built | null; names: Names; mapping: Mapping; setMapping: Dispatch<SetStateAction<Mapping>>; di: Words; t: Locale; c: Colors }) {
    if (!built) {
        return h('div', { style: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: c.textDim, fontStyle: 'italic', fontSize: 12 } }, di.previewEmpty);
    }
    const { entry, design, warnings } = built;
    const item = entry.item;
    const remarks = [...item.notes.map(note => importNoteText(note, di)), ...warnings.map(warning => importWarningText(warning, di))];
    return h('div', { style: { flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' } },
        h('div', { style: { padding: '8px 12px', flexShrink: 0 } },
            h('div', { style: { fontSize: 14, fontWeight: 600 } }, item.name),
            h('div', { style: { fontSize: 11, color: c.textDim, marginTop: 2, marginBottom: 6 } }, `${(di.programName as Record<string, string>)[entry.program]} · ${di.sourceFile}: ${entry.file}`),
            propRow(di.refWavelength, `${formatNm(item.referenceWavelengthNm)} ${t.units.nm}`, c),
            propRow(di.incident, item.incidentMedium, c),
            propRow(di.substrate, item.substrateThicknessMm != null ? `${item.substrate}, ${item.substrateThicknessMm} ${t.units.mm}` : item.substrate, c),
            propRow(di.exit, exitMediumText(item, di), c),
            item.angleDeg ? propRow(di.angle, `${item.angleDeg}°`, c) : null,
            item.matchAngleDeg ? propRow(di.matchAngle, di.matchAngleValue(formatValue(item.matchAngleDeg), formatValue(item.matchMedium)), c) : null,
            remarks.length > 0 && h('div', { style: { fontSize: 11, color: WARNING_COLOR, marginTop: 4 } },
                remarks.map((text, i) => h('div', { key: i }, text)))
        ),
        stackTable({ title: di.stackFront, side: 'front', sourceLayers: item.front, builtLayers: design.frontLayers }, di, c),
        stackTable({ title: di.stackBack, side: 'back', sourceLayers: item.back, builtLayers: design.backLayers }, di, c),
        materialsTable({ entry, names, mapping, setMapping, di, t, c }),
        item.comments.length > 0 && h(Fragment, null,
            sectionTitle(di.notes, c),
            h('div', { style: { fontSize: 11, color: c.textDim, padding: '0 12px 8px', whiteSpace: 'pre-wrap' } }, item.comments.join('\n'))
        )
    );
}

export function DesignImportDialog({ fileImport, setFileImport, folders, defaultFolderId, onCommit, t, c }: { fileImport: ImportState; setFileImport: (state: ImportState | null) => void; folders: ReturnType<typeof useProjectTree>['folders']; defaultFolderId?: string; onCommit: ReturnType<typeof useProjectTree>['commitDesignImport']; t: Locale; c: Colors }) {
    const di = t.designImport;
    const { files, units } = fileImport;
    const parsed = useMemo(() => parseDesignFiles(files, units), [files, units]);
    const names = useMemo(() => batchMaterialNames(parsed.items), [parsed]);
    const [mapping, setMapping] = useState(() => withSuggestions({}, names));
    const [excluded, setExcluded] = useState(() => new Set<number>());
    const [current, setCurrent] = useState<number | null>(null);
    const [folderId, setFolderId] = useState(() => defaultFolderId || folders[0]?.id || '');
    const [pickError, setPickError] = useState<string | null>(null);

    // Files added from the header bring names of their own.
    useEffect(() => { setMapping(prev => withSuggestions(prev, names)); }, [names]);

    const built = useMemo(() => parsed.items.map(entry => ({
        entry, ...buildImportedDesign(entry.item, name => mapping[materialKey(entry.program, name)] || null, di),
    })), [parsed, mapping, di]);

    const { items, errors } = parsed;
    const currentEntry = items.find(entry => entry.fileIndex === current) || items[0] || null;
    const currentBuilt = built.find(b => b.entry === currentEntry) || null;
    const selected = built.filter(b => !excluded.has(b.entry.fileIndex));
    const programs = new Set([...items.map(entry => entry.program), ...errors.map(err => err.program).filter(Boolean)]);

    const toggle = (fileIndex: number) => setExcluded(prev => {
        const next = new Set(prev);
        if (next.has(fileIndex)) next.delete(fileIndex); else next.add(fileIndex);
        return next;
    });
    const setUnit = (program: string, value: string) => setFileImport({ ...fileImport, units: { ...units, [program]: value } });

    // Append another pick to the batch; indices of the files already listed
    // stay put, so ticks, assignments and the highlighted row survive. A
    // Macleod design the main process found no database for takes the one the
    // batch already has, which may be the folder the user pointed at.
    const addFiles = async () => {
        try {
            const result = await (window as unknown as Host).electronAPI.importDesignFiles();
            if (result.canceled) return;
            if (!result.success) { setPickError(result.error || di.unknownError); return; }
            setPickError(null);
            const known = files.find(file => file.ext === 'dds' && file.databaseDir);
            const added = result.files.map(file => known && file.ext === 'dds' && !file.databaseDir
                ? { ...file, siblings: known.siblings, unitsText: known.unitsText, databaseDir: known.databaseDir }
                : file);
            setFileImport({ ...fileImport, files: [...files, ...added] });
        } catch (err) {
            setPickError((err as Error).message);
        }
    };

    // Point every Essential Macleod design of the batch at a materials database
    // the program did not record. A name the database defines drops the
    // assignment made for it before, so the database's definition takes its
    // place; every other assignment stays as the user left it.
    const pickMacleodDatabase = async () => {
        try {
            const result = await (window as unknown as Host).electronAPI.pickMacleodDatabase();
            if (result.canceled) return;
            if (!result.success) {
                setPickError(result.error === 'no-materials' ? di.noMaterialFiles(result.dir) : (result.error || di.unknownError));
                return;
            }
            setPickError(null);
            const { dir, siblings, unitsText } = result.database;
            const updated = files.map(file => file.ext === 'dds' ? { ...file, siblings, unitsText, databaseDir: dir } : file);
            const defined = new Set(parseDesignFiles(updated, units).items
                .filter(entry => entry.program === 'macleod')
                .flatMap(entry => designMaterialNames(entry.item)
                    .filter(name => embeddedDefinition(entry.item, name))
                    .map(name => materialKey(entry.program, name))));
            setMapping(prev => Object.fromEntries(Object.entries(prev).filter(([key]) => !defined.has(key))));
            setFileImport({ ...fileImport, files: updated });
        } catch (err) {
            setPickError((err as Error).message);
        }
    };

    const unitSwitch = (program: keyof typeof units, label: string, options: [string, string][]) => h('div', { style: { display: 'flex', alignItems: 'center', gap: 4 } },
        h('span', { style: { fontSize: 11, color: c.textDim, marginRight: 2 } }, label),
        options.map(([value, text]) => h('button', {
            key: value, onClick: () => setUnit(program, value), style: catTabStyle(units[program] === value, c),
        }, text))
    );

    const header = h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderBottom: `1px solid ${c.border}`, flexShrink: 0 } },
        h('span', { style: { fontSize: 14, fontWeight: 600 } }, di.title),
        h('span', { style: { fontSize: 11, color: c.textDim } }, di.summary(items.length, errors.length)),
        pickError && h('span', { style: { fontSize: 11, color: '#e74c3c' } }, di.error(pickError)),
        h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 6 } },
            h('button', { onClick: addFiles, style: smallBtn(c) }, di.addFiles),
            programs.has('macleod') && h('button', { onClick: pickMacleodDatabase, style: smallBtn(c), title: di.pickMacleodDatabaseTip }, di.pickMacleodDatabase),
            h('button', { onClick: () => setExcluded(new Set()), style: smallBtn(c) }, di.selectAll),
            h('button', { onClick: () => setExcluded(new Set(items.map(entry => entry.fileIndex))), style: smallBtn(c) }, di.selectNone)
        )
    );

    const canImport = selected.length > 0 && !!folderId;
    const footer = h('div', { style: { display: 'flex', alignItems: 'center', gap: 14, padding: '8px 12px', borderTop: `1px solid ${c.border}`, flexWrap: 'wrap', flexShrink: 0 } },
        programs.has('tfcalc') && unitSwitch('tfcalc', di.unitTfcalc, [['auto', di.unitAuto], ['nm', t.units.nm], ['um', t.units.um]]),
        h('div', { style: { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 } },
            h('span', { style: { fontSize: 11, color: c.textDim } }, di.into),
            folders.length
                ? h('select', { value: folderId, onChange: (e: ChangeEvent<HTMLSelectElement>) => setFolderId(e.target.value), style: fieldStyle(c) },
                    // Named by path: two folders under different parents can
                    // share a name.
                    folders.map(folder => h('option', { key: folder.id, value: folder.id }, folder.id)))
                : h('span', { style: { fontSize: 11, color: WARNING_COLOR } }, di.noFolder),
            h('button', { onClick: () => setFileImport(null), style: smallBtn(c) }, di.cancel),
            h('button', {
                onClick: () => onCommit(selected.map(b => b.design), folderId),
                disabled: !canImport,
                style: smallBtn(c, { backgroundColor: c.accent, color: '#fff', borderColor: c.accent, opacity: canImport ? 1 : 0.5 }),
            }, di.importButton(selected.length))
        )
    );

    return h('div', {
        style: { position: 'fixed', inset: 0, zIndex: 300, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center' }
    },
        h('div', {
            style: { width: 'min(1000px, 94vw)', height: 'min(680px, 92vh)', display: 'flex', flexDirection: 'column',
                     background: c.panel, border: `1px solid ${c.border}`, borderRadius: 6, boxShadow: '0 6px 24px rgba(0,0,0,0.4)',
                     color: c.text, fontSize: 12, overflow: 'hidden' }
        },
            header,
            h('div', { style: { flex: 1, display: 'flex', minHeight: 0 } },
                renderList({ items, errors, current: currentEntry, excluded, toggle, setCurrent, mapping, di, c }),
                h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' } },
                    renderPreview({ built: currentBuilt, names, mapping, setMapping, di, t, c }),
                    h(SpectrumPanel, { built: currentBuilt, di, c, lambdaAxis: t.spectralAxis.lambdaShort })
                )
            ),
            footer
        )
    );
}
