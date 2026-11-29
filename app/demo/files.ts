import init, { decode_text, material_yaml, read_design } from "./generated/tf_app_lib.js";
import { engineModule } from "./engine.js";

let initialized: Promise<unknown> | undefined;

async function initialize() {
  initialized ??= engineModule().then(module => init({ module_or_path: module })).catch(error => {
    initialized = undefined;
    throw error;
  });
  await initialized;
}

function pick(accept: string, multiple = false): Promise<File[]> {
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.hidden = true;
    document.body.append(input);
    const finish = (files: File[]) => {
      input.remove();
      resolve(files);
    };
    input.addEventListener("change", () => finish(Array.from(input.files ?? [])), { once: true });
    input.addEventListener("cancel", () => finish([]), { once: true });
    input.click();
  });
}

const canceled = { success: false, canceled: true } as const;
function failure(error: unknown) {
  return { success: false, error: error instanceof Error ? error.message : String(error) };
}

async function fileText(file: File) {
  await initialize();
  return decode_text(new Uint8Array(await file.arrayBuffer()));
}

async function readFile(file: File) {
  return { success: true, fileName: file.name, text: await fileText(file) };
}

async function pickText(accept: string, multiple = false) {
  try {
    const files = await pick(accept, multiple);
    if (files.length === 0) return canceled;
    const rows = await Promise.all(files.map(readFile));
    return multiple ? { success: true, files: rows } : { success: true, ...rows[0] };
  } catch (error) {
    return failure(error);
  }
}

async function importTfs() {
  try {
    const [file] = await pick(".tfs");
    if (!file) return canceled;
    await initialize();
    const design = JSON.parse(read_design(new Uint8Array(await file.arrayBuffer()))) as unknown;
    return { success: true, design, fileName: file.name.replace(/\.tfs$/i, "") };
  } catch (error) {
    return failure(error);
  }
}

function save(text: string, name: string, type: string) {
  try {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    return Promise.resolve({ success: true, filePath: name });
  } catch (error) {
    return Promise.resolve(failure(error));
  }
}

async function riiFetchYaml(url: string) {
  try {
    const source = new URL(url);
    if (source.origin !== "https://raw.githubusercontent.com"
      || !source.pathname.startsWith("/polyanskiy/refractiveindex.info-database/main/database/")) {
      throw new Error("The material file must be from the refractiveindex.info database.");
    }
    const response = await fetch(source, { credentials: "omit", redirect: "error" });
    if (!response.ok) throw new Error("Could not read the material file (HTTP " + response.status + ").");
    const text = await response.text();
    await initialize();
    return { success: true, data: JSON.parse(material_yaml(text)) as unknown, text };
  } catch (error) {
    return failure(error);
  }
}

export const files = {
  riiFetchYaml,
  importTfs,
  spectrumPickFile: (multiple = false) => pickText(".csv,.txt,.asc,.prn,.dx,.jdx,.dat,.tsv,.spe,.vea,.ell", multiple),
  spectrumSaveFile: (text: string, name: string) => save(text, name, "text/csv;charset=utf-8"),
  zemaxPickCoatingFile: () => pickText(".dat"),
  zemaxSaveCoatingFile: (text: string, name: string) => save(text, name, "text/plain;charset=utf-8"),
  codevPickCoatingFile: () => pickText(".seq,.mul"),
  codevSaveCoatingFile: (text: string, name: string) => save(text, name, "text/plain;charset=utf-8"),
  saveReportHtml: (html: string, name: string) => save(html, name, "text/html;charset=utf-8"),
  async openScriptFile() {
    const result = await pickText(".js,.py");
    return { ...result, filePath: null };
  },
  saveScriptFile: (text: string, name: string) => save(text, name, "text/plain;charset=utf-8"),
};
