/**
 * macleodDesign.js: Essential Macleod design (.dds) reader.
 *
 * A .dds file is XML with the root <EssentialMacleodDesign>. The parts that
 * describe the coating:
 *   <Parameters>
 *     <ReferenceWavelength>, <ThicknessType> O (full-wave optical) or P (physical),
 *     <IncidentAngle>, <Unit Name="Wavelength"><ScaleFactor> (1E-9 for nm)
 *   <Medium>, <Substrate>          material names; a bare number is a constant index
 *   <Layers><Layer LayerNumber="i">
 *     <Material>, <Thickness>, <PackingDensity>, <VoidMaterial>, <VoidDensity>, <Link>, <Lock>
 *   <Formula><Formula>text</Formula><Symbols>…   the stack formula, if any
 *   <Notes>
 * Targets, refinement settings, plot contexts and the like describe the
 * session and are skipped.
 *
 * Conventions (Essential Macleod manual, Conventions, p. 19 to 21, and The
 * Essential Macleod Structure, p. 30 to 31):
 *   layer 1 is next to the incident medium;
 *   an optical thickness is in full waves at the reference wavelength, so
 *   the physical thickness is d = T λ0 / n(λ0) with n the index the layer
 *   actually has, packing density included;
 *   the substrate is the emergent medium, so the design has no exit medium
 *   and the substrate is semi-infinite.
 *
 * A layer with a packing density other than 1 is the program's variable-index
 * mechanism: a rugate is modeled as a set of layers whose packing density
 * varies (manual, Modeling a Rugate, p. 102). TFStudio has no graded or
 * packed layer, so a design that uses one is refused.
 *
 * A design names its materials the way the program's own database does, and
 * that database is one folder on the machine, not the design's folder. The
 * caller hands its files over (opts.siblings, each { name, ext, text }, with
 * the folder's units.tfp as opts.unitsText); every name the database holds
 * becomes an `embedded` entry, read by the material importer under the
 * database's wavelength unit, so the design carries the definitions it was
 * computed with. A name the database does not hold is left for the catalogs,
 * and so is Air, which is the built-in Air throughout the import.
 *
 * Output is the neutral imported-design description shared with the TFCalc
 * reader, with layers in TFStudio front storage order (incident medium
 * first). Optical thicknesses stay as full-wave values here; they become
 * nanometres once the materials are resolved.
 */

import { parseMacleodFile, parseMacleodUnits } from '../../materials/macleodParser.js';
type Sibling = { name: string; ext: string; text: string };
type Options = { siblings?: Sibling[]; unitsText?: string; databaseDir?: string };
type Note = { code: string; count?: number; dir?: string };
type Entry = ReturnType<typeof parseMacleodFile> & { name?: string };

function unescapeXml(s: string) {
    return s.replace(/&(amp|lt|gt|quot|apos|#(\d+));/g, (_m, e, d) =>
        e === 'amp' ? '&' : e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'quot' ? '"' : e === 'apos' ? "'" : String.fromCharCode(+d));
}

// Text of the first <name> element inside `text`, trimmed; null when absent.
function textOf(text: string, name: string) {
    const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(text);
    return m ? unescapeXml(m[1]!).trim() : null;
}

// Inner text of the first <name> element, null when absent. Attributes on the
// tag are allowed.
function innerOf(text: string, name: string) {
    const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(text);
    return m ? m[1]! : null;
}

// Inner text of the first <name attr="value"> element. The block may hold a
// child element of the same name (a <Unit Name="…"> block has a <Unit> child
// naming the unit), so the closing tag is found by depth, not by the first
// </name>.
function blockNamed(text: string, name: string, attrValue: string) {
    const open = new RegExp(`<${name}\\s+Name="${attrValue}"[^>]*>`).exec(text);
    if (!open) return null;
    const start = open.index + open[0].length;
    const tags = new RegExp(`<(/?)${name}(?=[\\s>/])[^>]*>`, 'g');
    tags.lastIndex = start;
    let depth = 1;
    for (let m = tags.exec(text); m; m = tags.exec(text)) {
        if (m[0].endsWith('/>')) continue;
        depth += m[1] ? -1 : 1;
        if (depth === 0) return text.slice(start, m.index);
    }
    return null;
}

const num = (v: unknown) => (v == null || v === '') ? NaN : Number(v);

// Names Essential Macleod accepts as a constant refractive index.
export function isConstantIndexName(name: string) {
    return /^\s*\d*\.?\d+\s*$/.test(name || '');
}

// A scale factor this close to a power of ten is that power. Single precision
// rounds to within 2^-24 (6e-8) of the value; the margin covers the decimal
// text the file writes on top of that, and no wavelength unit sits this close
// to a decade without being one.
const DECADE_TOLERANCE = 1e-6;

// Nanometres per unit from the unit's size in metres. Some files carry the
// factor as a single-precision value widened to double (9.99999971718069E-10
// is float32(1e-9)); the program treats such a unit as the exact nanometre,
// and reading it literally would shrink every optical thickness by the same
// 2.8e-8 and shift the whole spectrum with it.
function nmPerUnit(metresPerUnit: number) {
    const exponent = Math.round(Math.log10(metresPerUnit));
    if (Math.abs(metresPerUnit / 10 ** exponent - 1) < DECADE_TOLERANCE) return 10 ** (exponent + 9);
    return metresPerUnit * 1e9;
}

// Nanometres per wavelength unit of the file. Essential Macleod's default
// unit is the nanometre; a file that names no unit is read that way and says
// so in its notes, unless its reference wavelength cannot be nanometres.
function wavelengthScale(params: string, fileName: string, notes: Note[]) {
    const unit = blockNamed(params, 'Unit', 'Wavelength');
    if (!unit) {
        if (!(num(textOf(params, 'ReferenceWavelength')) >= 100)) {
            throw new Error(`"${fileName}" names no wavelength unit and its reference wavelength is not in nanometres`);
        }
        notes.push({ code: 'unitAssumed' });
        return 1;
    }
    const factor = num(textOf(unit, 'ScaleFactor'));
    if (!(factor > 0)) throw new Error(`"${fileName}": the wavelength unit has no scale factor`);
    return nmPerUnit(factor);
}

function readLayer(inner: string, index: string, thicknessType: string, toNm: (value: number) => number, fileName: string) {
    const material = textOf(inner, 'Material');
    const thickness = num(textOf(inner, 'Thickness'));
    if (!material || !Number.isFinite(thickness)) {
        throw new Error(`"${fileName}": layer ${index} has no material or thickness`);
    }
    const density = textOf(inner, 'PackingDensity');
    const p = density == null ? 1 : num(density);
    if (Number.isFinite(p) && p !== 1) {
        throw new Error(`"${fileName}" uses packing density (layer ${index}), the program's rugate and variable-index mechanism, which TFStudio does not model`);
    }
    const link = num(textOf(inner, 'Link') ?? '0');
    return {
        material,
        thicknessNm: thicknessType === 'P' ? toNm(thickness) : null,
        optical: thicknessType === 'P' ? null : { kind: 'fwot', value: thickness },
        locked: /^yes$/i.test(textOf(inner, 'Lock') || ''),
        link: link > 0 ? link : 0,
    };
}

// Parsed databases by the file array the caller handed over. The main
// process gives every design of a pick the same array, so a batch parses
// its database once however many designs it holds.
const parsedDatabases = new WeakMap<Sibling[], { unitsText?: string; byName: Map<string, Entry> }>();

// The database's materials by name, lower-cased, each read under the
// database's wavelength unit; the first file of a repeated name wins. An eV
// or GHz database cannot be read as nanometres and yields nothing, as does a
// file the material importer refuses.
function databaseMaterials(opts: Options) {
    const siblings = opts.siblings || [];
    if (!siblings.length) return new Map();
    const cached = parsedDatabases.get(siblings);
    if (cached && cached.unitsText === opts.unitsText) return cached.byName;
    const byName = new Map<string, Entry>();
    const unit = parseMacleodUnits(opts.unitsText);
    if (unit !== 'unsupported') {
        for (const file of siblings) {
            try {
                const entry = parseMacleodFile(file.text, `${file.name}.${file.ext || 'tfx'}`, { wavelengthUnit: unit || 'nm' }) as Entry;
                const key = String(entry.name || file.name).trim().toLowerCase();
                if (!byName.has(key)) byName.set(key, entry);
            } catch (_) { /* not a material the importer can read */ }
        }
    }
    parsedDatabases.set(siblings, { unitsText: opts.unitsText, byName });
    return byName;
}

/**
 * @param {string} text      file content
 * @param {string} fileName  used for the design name and messages
 * @param {{ siblings?: Array<{ name, ext, text }>, unitsText?: string, databaseDir?: string }} [opts]
 *        the program's material database, when the caller found it
 * @returns {object} imported-design description (see designFileImport.js)
 */
export function parseMacleodDesign(text: string, fileName: string, opts: Options = {}) {
    if (!/<EssentialMacleodDesign[\s>]/.test(text)) throw new Error(`"${fileName}" is not an Essential Macleod design file`);
    const params = innerOf(text, 'Parameters') || '';
    const notes: Note[] = [];
    const nmPerUnit = wavelengthScale(params, fileName, notes);
    const toNm = (w: number) => w * nmPerUnit;

    const referenceWavelengthNm = toNm(num(textOf(params, 'ReferenceWavelength')));
    if (!(referenceWavelengthNm > 0)) throw new Error(`"${fileName}" has no reference wavelength`);
    const thicknessType = (textOf(params, 'ThicknessType') || 'O').toUpperCase();
    if (thicknessType !== 'O' && thicknessType !== 'P') {
        throw new Error(`"${fileName}" uses thickness type ${thicknessType}, which this reader does not know`);
    }
    const angleDeg = num(textOf(params, 'IncidentAngle'));

    const incidentMedium = textOf(text, 'Medium');
    const substrate = textOf(text, 'Substrate');
    if (!incidentMedium || !substrate) throw new Error(`"${fileName}" names no medium or substrate`);

    const layersBlock = innerOf(text, 'Layers');
    const layerMatches = layersBlock ? [...layersBlock.matchAll(/<Layer\s+LayerNumber="(\d+)"[^>]*>([\s\S]*?)<\/Layer>/g)] : [];
    const front = layerMatches
        .map(m => ({ index: Number(m[1]), layer: readLayer(m[2]!, m[1]!, thicknessType, toNm, fileName) }))
        .sort((a, b) => a.index - b.index)
        .map(x => x.layer);
    if (front.length === 0) throw new Error(`"${fileName}" has no layers`);

    const constants: Record<string, number> = Object.create(null);
    const embedded: Record<string, Entry> = Object.create(null);
    const database = databaseMaterials(opts);
    for (const name of [incidentMedium, substrate, ...front.map(l => l.material)]) {
        if (isConstantIndexName(name)) { constants[name] = Number(name); continue; }
        const key = name.trim().toLowerCase();
        // Air stays the built-in Air; a database entry for it would only carry
        // a table of ones into the design.
        if (key === 'air' || Object.hasOwn(embedded, name)) continue;
        const found = database.get(key);
        if (found) embedded[name] = found;
    }
    const fromDatabase = Object.keys(embedded).length;
    if (!(opts.siblings || []).length) notes.push({ code: 'noDatabase' });
    else if (fromDatabase) notes.push({ code: 'materialsFromDatabase', count: fromDatabase, dir: opts.databaseDir || '' });
    else notes.push({ code: 'databaseUnused', dir: opts.databaseDir || '' });

    const formulaBlock = /<Formula>\s*<Formula>([\s\S]*?)<\/Formula>/.exec(text);
    const formula = formulaBlock ? unescapeXml(formulaBlock[1]!).trim() || null : null;
    const symbols: Record<string, string> = {};
    const symbolsBlock = innerOf(text, 'Symbols');
    if (symbolsBlock) {
        for (const m of symbolsBlock.matchAll(/<Symbol\s[^>]*>([\s\S]*?)<\/Symbol>/g)) {
            const name = textOf(m[1]!, 'Name'), material = textOf(m[1]!, 'Material');
            if (name && material) symbols[name] = material;
        }
    }

    const links = new Set(front.map(l => l.link).filter(Boolean));
    if (links.size > 0) notes.push({ code: 'linkedLayers', count: links.size });
    const targets = (text.match(/<Target\s[^>]*>/g) || []).length;
    if (targets > 0) notes.push({ code: 'targets', count: targets });
    const comments = [textOf(text, 'Notes')].filter(Boolean);

    const horizontal = blockNamed(text, 'HorizontalParameters', 'Wavelength');
    const lo = horizontal ? toNm(num(textOf(horizontal, 'Min'))) : NaN;
    const hi = horizontal ? toNm(num(textOf(horizontal, 'Max'))) : NaN;

    return {
        name: fileName.replace(/\.[^.]*$/, ''),
        program: 'macleod',
        file: fileName,
        referenceWavelengthNm,
        incidentMedium,
        substrate,
        substrateThicknessMm: null,
        exitMedium: null,
        backSurface: false,
        front,
        back: [],
        angleDeg: Number.isFinite(angleDeg) ? angleDeg : 0,
        matchAngleDeg: 0,
        matchMedium: 1,
        formula,
        symbols,
        constants,
        embedded,
        comments,
        notes,
        spectrum: lo > 0 && hi > lo ? { fromNm: lo, toNm: hi } : null,
    };
}
