import { legacyItems } from "./legacyStorage.js";
import { change, read, keyed, write, errors } from "./browserStorage.js";

type Preset = { name: string; description?: string; key?: string; qualifiers?: unknown[]; operands?: unknown[]; [key: string]: unknown };
type Presets = Record<string, Preset>;
type Summary = { name: string; file: string; description: string; count?: number; record?: Preset };
type Columns = "qualifiers" | "operands";

let migration: Promise<void> | undefined;
function loadLegacy() {
  migration ??= importPresets().catch(error => {
    migration = undefined;
    throw error;
  });
  return migration;
}

async function importPresets() {
  if (await read("legacy-presets-v1", () => false)) return;
  const presets = await legacyItems<{ kind: string; name: string; preset: Preset }>("presets").catch(() => []);
  if (presets.length === 0) return;
  for (const row of presets) {
    const kind = row.kind === "report" ? "reports" : row.kind;
    if (!["meritFunctions", "qualifiers", "reports", "integrals"].includes(kind) || !row.preset) continue;
    const key = "presets:" + kind;
    await change(key, empty, current => {
      const rows = keyed(current);
      if (!Object.hasOwn(rows, row.name)) rows[row.name] = row.preset;
    });
  }
  await write("legacy-presets-v1", true);
}

const empty = (): Presets => ({});

function summaries(rows: Presets, kind: string, ext: string, countIn?: Columns): Summary[] | Preset[] {
  if (kind === "integrals") return Object.values(rows);
  return Object.entries(rows).map(([name, record]) => {
    const entry: Summary = { name, file: name + ext, description: record.description ?? "" };
    if (countIn) entry.count = record[countIn]?.length ?? 0;
    if (kind === "coatings") entry.record = record;
    return entry;
  });
}

function writePreset(rows: Presets, preset: Preset, name: string | undefined, ext: string, overwrite: boolean) {
  if (!name?.trim()) throw new Error("Enter a preset name.");
  if (!overwrite && Object.hasOwn(rows, name)) {
    return { success: false, error: "exists", existingName: rows[name]?.name ?? name };
  }
  rows[name] = preset;
  return { file: name + ext };
}

function presetStore(kind: string, ext: string, countIn?: "qualifiers" | "operands") {
  const key = "presets:" + kind;
  const basename = (name: string) => ext && name.toLowerCase().endsWith(ext) ? name.slice(0, -ext.length) : name;
  const fromStore = (edit: (rows: Presets) => object, save = false) => {
    const use = (rows: Presets) => ({ success: true, ...edit(keyed(rows)) });
    return loadLegacy().then(async () => save
      ? change(key, empty, use)
      : use(await read(key, empty))).catch(errors);
  };
  return {
    list: () => fromStore(rows => ({ presets: summaries(rows, kind, ext, countIn) })),
    load: (name: string) => fromStore(rows => {
      const key = basename(name);
      if (!Object.hasOwn(rows, key)) throw new Error("Preset not found.");
      return { preset: rows[key] };
    }),
    save: (preset: Preset, options?: { overwrite?: boolean }) => fromStore(rows => {
      const id = kind === "integrals" ? preset.key : preset.name;
      const guarded = !!countIn || kind === "coatings";
      return writePreset(rows, preset, id, ext, !guarded || !!options?.overwrite);
    }, true),
    remove: (name: string) => fromStore(rows => {
      delete rows[basename(name)];
      return {};
    }, true),
  };
}

const merit = presetStore("meritFunctions", ".tfsm", "operands");
const qualifiers = presetStore("qualifiers", ".tfsq", "qualifiers");
const report = presetStore("reports", ".tfsr");
const integrals = presetStore("integrals", "");
const coatings = presetStore("coatings", ".tfsc");

export const presetStorage = {
  listMFPresets: merit.list, loadMFPreset: merit.load, saveMFPreset: merit.save, deleteMFPreset: merit.remove,
  listQualifierPresets: qualifiers.list, loadQualifierPreset: qualifiers.load, saveQualifierPreset: qualifiers.save, deleteQualifierPreset: qualifiers.remove,
  listReportPresets: report.list, loadReportPreset: report.load, saveReportPreset: report.save, deleteReportPreset: report.remove,
  loadIntegralPresets: integrals.list, saveIntegralPreset: integrals.save, deleteIntegralPreset: integrals.remove,
  listCoatings: coatings.list, loadCoating: coatings.load, saveCoating: coatings.save, deleteCoating: coatings.remove,
};
