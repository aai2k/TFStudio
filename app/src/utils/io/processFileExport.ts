import type { ProcessOptions } from './processRunSteps.js';
type Design = Parameters<typeof runSteps>[0];
type Step = ReturnType<typeof runSteps> extends AsyncGenerator<infer T, unknown, unknown> ? T : never;
type Config = Step['cfg'];
type Run = Step['run'];
type Output = { format: string; files: string; header: string; delimiter: string; scale: string; decimals: number; decimalMark: string };
type Options = ProcessOptions & { output?: Partial<Output> | null };
type Column = { name: string; values: number[] };
type Conditions = { name: string; run: string; aoi: number; pol: string; side: string };
/**
 * Process-file export for in-chamber spectrophotometric monitoring.
 *
 * For an N-layer active coating, one .res file is written per deposition
 * step (01.res, 02.res, ...). Each file is the spectrum the spectrophotometer
 * would see at that intermediate state: layers 1..k deposited at full thickness,
 * layers k+1..N still at zero. The non-active surface of the substrate is fixed
 * (either bare or fully coated) for the entire sequence.
 *
 * The same spectra can be written as CSV or text tables instead, one file per
 * step or one table with a column per step; see DEFAULT_OUTPUT.
 *
 * Layer-numbering convention (chamber deposition order):
 *   Layer 1 = first deposited = layer touching substrate.
 *   Layer N = last deposited  = outermost layer.
 *
 * TFStudio array convention:
 *   frontLayers: [topmost, ..., layer touching substrate]   (last = substrate-side)
 *   backLayers:  [layer touching substrate, ..., outermost] (first = substrate-side)
 *
 * Mapping (active = front):
 *   deposition index i (1..N) → frontLayers[N - i]
 * Mapping (active = back):
 *   deposition index i (1..N) → backLayers[i - 1]
 *
 * A .res file is plain ASCII with CRLF line endings (matches reference files
 * produced for Windows 8.18n).
 */

import { runSteps } from './processRunSteps.js';
import { spectrumConditionLines, tableToCsv } from './spectrumTable/csvExport.js';

/**
 * What a save writes.
 *
 *   format       'res' | 'csv' | 'txt'. A .res file has one fixed layout and
 *                takes none of the options below. A text file is a CSV file
 *                under a .txt name.
 *   files        'step': one file per deposition step, like .res.
 *                'table': one file with a column per step; one per chip on a
 *                witness-chip run.
 *   header       'layers': the .res header with its layer table.
 *                'conditions': design, step, angle, side and polarization, the
 *                shape the spectrum importer reads them back from.
 *                'none': numbers only, without column names.
 *   delimiter    ',' | ';' | '\t' | ' '
 *   scale        'percent' | 'fraction'
 *   decimals     decimals of every value; wavelengths are written exactly
 *   decimalMark  '.' | ','
 */
export const DEFAULT_OUTPUT = Object.freeze({
    format: 'res', files: 'step', header: 'layers',
    delimiter: ',', scale: 'percent', decimals: 5, decimalMark: '.',
});

// ── Formatting helpers ────────────────────────────────────────────────────────

function pad(s: string | number, width: number) {
    const text = String(s);
    return text.length >= width ? text : ' '.repeat(width - text.length) + text;
}

function fmtFixed(num: number, width: number, decimals: number) {
    return pad(num.toFixed(decimals), width);
}

/**
 * Strip any character outside printable ASCII (0x20..0x7E) — the monitoring
 * software reads .res files as Windows ANSI / CP1251; non-ASCII Cyrillic
 * text in design names would otherwise emit UTF-8 multi-byte sequences that
 * the parser doesn't understand. Replace such chars with '?'.
 */
function asciiSafe(s: unknown) {
    if (s == null) return '';
    let out = '';
    for (const ch of String(s)) {
        const c = ch.charCodeAt(0);
        out += (c >= 0x20 && c <= 0x7E) ? ch : '?';
    }
    return out;
}

function pad2(n: number) { return n < 10 ? '0' + n : String(n); }

function timestampString(d = new Date()) {
    // dd.mm.yyyy h:mm:ss  — .res style (no leading zero on hour)
    return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} `
         + `${d.getHours()}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

// Short material label without catalog prefix (e.g. 'builtin:ZrO2' → 'ZrO2').
function shortMatLabel(id: string | null | undefined) {
    if (!id) return '';
    const i = id.indexOf(':');
    return asciiSafe(i >= 0 ? id.slice(i + 1) : id);
}

// ── H/L abbreviation ──────────────────────────────────────────────────────────
// The .res layer table tags each layer 'H' (high) or 'L' (low) for compactness in the
// layer table. Threshold n > 1.7 at the control wavelength catches the usual
// pairs (TiO2/SiO2, ZrO2/SiO2, Ta2O5/SiO2, …) without needing to inspect the
// full design.

function abbrFor(n_at_control: number) {
    return (n_at_control > 1.7) ? 'H' : 'L';
}

// ── Spectrum tag ──────────────────────────────────────────────────────────────
// Column header in the data section: "Ta" or "Ra".

function tagForQuantity(q: string) {
    return q === 'R' ? 'Ra' : 'Ta';
}

function seriesOf(spec: Config['spectrum'], q: string) {
    return (q === 'R' ? spec.R : spec.T)!;
}

// ── Build one .res file content for a given partial-deposition state ──────────
//
// allLayers              — full design layer array in DEPOSITION ORDER
//                          (index 0 = first deposited = substrate-side)
// stepK                  — how many layers have been deposited (1..N).
//                          Layers 1..k are at full thickness; k+1..N at 0.
// controlLambda          — control wavelength in nm

function buildLayerTable(allLayers: Config['allLayers'], stepK: number, controlLambda: number) {
    const N = allLayers.length;
    const rows = [];
    rows.push('   #  Physical th. Optical th.    FWOT         QWOT   Abbr State Material');
    for (let i = 0; i < N; i++) {
        const deposited = (i + 1) <= stepK;
        const mat       = allLayers[i]!.matObj;
        const matName   = shortMatLabel(allLayers[i]!.materialId);
        const n         = mat.getNK(controlLambda)[0];
        const d         = deposited ? allLayers[i]!.thickness : 0;
        const opt       = n * d;
        const fwot      = controlLambda > 0 ? opt / controlLambda : 0;
        const qwot      = 4 * fwot;

        rows.push(
            pad(i + 1, 4) +
            fmtFixed(d,    11, 3) +
            fmtFixed(opt,  12, 3) +
            fmtFixed(fwot, 13, 6) +
            fmtFixed(qwot, 13, 6) +
            pad(abbrFor(n), 4) +
            pad('A', 5) +
            '   ' + matName
        );
    }
    return rows.join('\r\n');
}

/**
 * @param {object} cfg
 *   cfg.designName     — string
 *   cfg.controlLambda  — nm
 *   cfg.aoi            — degrees
 *   cfg.polarization   — 'avg' | 's' | 'p'
 *   cfg.quantity       'R' | 'T'
 *   cfg.lambdaStart, cfg.lambdaEnd, cfg.lambdaStep — nm
 *   cfg.allLayers      — [{ materialId, thickness, matObj }, ...] in DEPOSITION ORDER
 *                        (index 0 = substrate-side = first deposited)
 *   cfg.stepK          — 1..N
 *   cfg.substrateMat   — material object
 *   cfg.substrateThk   — mm
 *   cfg.incidentMat    — material object
 *   cfg.exitMat        — material object
 *   cfg.otherSideLayers — [{ materialId, thickness, matObj }, ...] for the OPPOSITE
 *                        coating, in DEPOSITION ORDER from substrate outward.
 *                        Pass [] for a bare opposite surface.
 *   cfg.activeSide     — 'front' | 'back'
 *   cfg.outputDir      — string, the actual destination folder. Embedded in
 *                        the header so the .res file self-documents where it
 *                        was written. Pass '' if unknown.
 *   cfg.appVersion     — string, TFStudio version stamped in the header.
 *   cfg.projectLabel   — string, optional project / design label for the
 *                        4th header line (defaults to the design name).
 *   cfg.comment        the design comment line of the header; 'No comment'
 *                        when absent. A witness-chip file names the design
 *                        layer it belongs to here.
 *   cfg.spectrum       the step's spectrum: the wavelengths and the one quantity
 *                        that is saved, as the backend gives them.
 * @returns {string} .res file content with CRLF line endings (ASCII-safe).
 */
export function buildResFileContent(cfg: Config) {
    const { quantity } = cfg;

    // Use spec.lambda as the authoritative wavelength array — building a
    // parallel local grid risks a length mismatch (multiplication vs the
    // engine's float-accumulation loop) that puts undefined in the last row.
    const spec = cfg.spectrum;
    const lambdas = spec.lambda;
    const series = seriesOf(spec, quantity);

    const lines = resHeaderLines(cfg, lambdas.length);
    lines.push(` Wavelength      ${tagForQuantity(quantity)}    `);
    for (let i = 0; i < lambdas.length; i++) {
        const val_pct = series[i]! * 100;
        lines.push(`${fmtFixed(lambdas[i]!, 10, 4)}    ${val_pct.toFixed(5)}`);
    }

    return lines.join('\r\n') + '\r\n';
}

// The .res header, from the report block down to the page line above the
// column names: report, design, layer table and target-file blocks. A CSV or
// text table under the layer-table header carries the same lines.
function resHeaderLines(cfg: Config, nPoints: number) {
    const {
        designName, controlLambda, aoi, lambdaStart, lambdaEnd,
        allLayers, stepK,
        outputDir = '',
        appVersion = '',
        projectLabel = '',
    } = cfg;

    const N = allLayers.length;
    const lines = [];

    // Header — line count matches the original .res 5-line block so
    // parsers that use fixed line offsets still locate the layer table and
    // spectrum at the expected positions.
    const verStr = appVersion ? `, version: ${asciiSafe(appVersion)}` : '';
    const dirStr = outputDir
        ? asciiSafe(outputDir).replace(/[\\/]+$/, '') + '\\'
        : '';
    const projStr = asciiSafe(projectLabel || designName || '');
    lines.push(`TFStudio Process Deposition Report${verStr}`);
    lines.push(timestampString());
    lines.push(`Output directory:  ${dirStr}`);
    lines.push(`Project:           ${projStr}`);
    lines.push('**********************************************************');
    lines.push('');
    lines.push(`Design: ${asciiSafe(designName)}`);
    lines.push(`Comment: ${asciiSafe((cfg as Config & { comment?: string }).comment || 'No comment')}`);
    lines.push(`The number of layers = ${N}`);
    lines.push(`Control wavelength   = ${controlLambda} nm`);
    lines.push('Match angle          = 0 deg');
    lines.push('Match medium         = 1.000000    ');
    lines.push('');
    lines.push(buildLayerTable(allLayers, stepK, controlLambda));
    lines.push('');
    lines.push(`Target file: ${Math.round(lambdaStart)}-${Math.round(lambdaEnd)} `);
    lines.push('Comment: No comment');
    lines.push('');
    lines.push(`Spectral characteristics: ${nPoints} points`);
    lines.push('');
    lines.push(`Page # 1,  Angle of incidence = ${aoi.toFixed(2).padStart(5)}`);
    return lines;
}

// ── Public driver: build all step files for one save action ───────────────────
//
// design        — TFStudio design object (id, name, frontLayers, backLayers,
//                 substrate, incidentMedium, exitMedium, referenceWavelength)
// opts:
//   activeSide    'front' | 'back'
//   secondSurface 'bare' | 'coated'
//   quantity      'R' | 'T'
//   aoi           degrees
//   polarization  'avg' | 's' | 'p'
//   lambdaStart, lambdaEnd, lambdaStep    nm
//   chips         { chipByStep, chipMaterial, witnessRatio } for a run read on
//                 witness chips, null for the part
//   output        what the files are, merged over DEFAULT_OUTPUT; .res when
//                 absent
//
// Returns [{ filename, content }]: one entry per file, with a `subdir` per
// chip on a witness-chip run written one file per step.

export async function buildAllProcessFiles(design: Design, opts: Options) {
    const files = [];
    for await (const step of processFileSteps(design, opts)) if (step.file) files.push(step.file);
    return files;
}

/**
 * The files of one save, produced step by step in run order as
 * `{ file, index, total }` so a caller can write them, or hand the window a
 * turn, between steps. One table per run carries its file on the run's last
 * step and `file: null` on the steps before it.
 *
 * The spectra are those of runSteps: a front-side run and a witness chip are
 * evaluated in one pass before the first file, a back-side run step by step
 * as its files are built.
 */
export async function* processFileSteps(design: Design, opts: Options) {
    const output = { ...DEFAULT_OUTPUT, ...(opts.output || {}) };
    if (output.format === 'res') {
        for await (const { cfg, run, index, total } of runSteps(design, opts)) {
            yield { file: placed(run, `${padK(cfg.stepK)}.res`, buildResFileContent(cfg)), index, total };
        }
    } else if (output.files === 'table') {
        yield* runTables(design, opts, output);
    } else {
        for await (const { cfg, run, index, total } of runSteps(design, opts)) {
            const columns = [{ name: valueLabel(cfg.quantity, output), values: seriesOf(cfg.spectrum, cfg.quantity) }];
            const content = tableContent(cfg, columns, stepConditions(cfg, run), output);
            yield { file: placed(run, `${padK(cfg.stepK)}.${output.format}`, content), index, total };
        }
    }
}

// One table per run: the part, or each chip. Its columns are the run's steps
// in order, and its layer-table header shows the run complete.
async function* runTables(design: Design, opts: Options, output: Output) {
    let columns: Column[] = [];
    for await (const { cfg, run, index, total } of runSteps(design, opts)) {
        columns.push({
            name: `Step ${cfg.stepK} ${valueLabel(cfg.quantity, output)}`,
            values: seriesOf(cfg.spectrum, cfg.quantity),
        });
        if (cfg.stepK < run.size) {
            yield { file: null, index, total };
            continue;
        }
        const finished = run.chip == null ? cfg : {
            ...cfg,
            outputDir: opts.outputDir || '',
            comment: `Witness chip ${run.chip}, ${counted(run.size, 'layer')} on the chip: `
                + `${designLayers(run)} of ${cfg.runSize}`,
        };
        const chipPart = run.chip == null ? '' : `_chip-${run.chip}`;
        const filename = `${fileBase(design)}${chipPart}.${output.format}`;
        yield { file: { filename, content: tableContent(finished, columns, runConditions(cfg, run), output) }, index, total };
        columns = [];
    }
}

function padK(k: number) {
    return k < 10 ? '0' + k : String(k);
}

// A chip's step files go in the chip's own folder.
function placed(run: Run, filename: string, content: string) {
    return run.subdir ? { subdir: run.subdir, filename, content } : { filename, content };
}

// The design name as a file name: the characters Windows refuses become '_'.
function fileBase(design: Design) {
    return String(design.name || '').replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_').trim() || 'process';
}

// "%T" or "T": the quantity letter of the .res column tag.
function valueLabel(quantity: string, output: Output) {
    const q = tagForQuantity(quantity)[0]!;
    return output.scale === 'fraction' ? q : `%${q}`;
}

function plural(n: number, noun: string) {
    return n === 1 ? noun : `${noun}s`;
}

function counted(n: number, noun: string) {
    return `${n} ${plural(n, noun)}`;
}

// The design layers a chip carries: "design layer 3", "design layers 3, 6".
function designLayers(run: Run) {
    return `design ${plural(run.size, 'layer')} ${('designLayers' in run ? run.designLayers : undefined)!.join(', ')}`;
}

// The conditions lines of a table. Every spectrum of a run is lit from the
// front, whichever side is being coated, so the side the importer reads is
// always the front; on the part the side being coated goes in the run
// description, and a chip, grown on bare glass, names its design layers.
function conditionsOf(cfg: Config, run: Run, description: string) {
    const design = cfg.designName || 'design';
    const name = run.chip == null ? design : `${design}, witness chip ${run.chip}`;
    return { name, run: description, aoi: cfg.aoi, pol: cfg.polarization, side: 'front' };
}

function stepConditions(cfg: Config, run: Run) {
    const k = cfg.stepK;
    return conditionsOf(cfg, run, run.chip == null
        ? `Step ${k} of ${run.size}, ${cfg.activeSide} coating`
        : `Step ${k} of ${run.size} on the chip, design layer ${('designLayers' in run ? run.designLayers : undefined)![k - 1]} of ${cfg.runSize}`);
}

function runConditions(cfg: Config, run: Run) {
    return conditionsOf(cfg, run, run.chip == null
        ? `${counted(run.size, 'step')}, ${cfg.activeSide} coating`
        : `${counted(run.size, 'step')} on the chip, ${designLayers(run)} of ${cfg.runSize}`);
}

function tableHeaderLines(cfg: Config, nPoints: number, conditions: Conditions, output: Output) {
    if (output.header === 'layers') return resHeaderLines(cfg, nPoints);
    if (output.header === 'conditions') {
        return spectrumConditionLines({ ...conditions, decimalMark: output.decimalMark });
    }
    return [];
}

function tableContent(cfg: Config, columns: Column[], conditions: Conditions, output: Output) {
    const x = cfg.spectrum.lambda;
    const factor = output.scale === 'fraction' ? 1 : 100;
    return tableToCsv({
        x,
        columns: columns.map(column => ({ name: column.name, values: Array.from(column.values, v => v * factor) })),
    }, {
        delimiter: output.delimiter,
        headerLines: tableHeaderLines(cfg, x.length, conditions, output),
        columnNames: output.header !== 'none',
        decimals: output.decimals,
        decimalMark: output.decimalMark,
    });
}
