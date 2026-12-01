import init, { decode_text, material_yaml, read_design } from "./generated/tf_app_lib.js";
import { engineModule } from "./engine.js";
import { processArchive } from "./processArchive.js";
import { MATERIAL_FILE_EXTENSIONS } from "../src/utils/materials/materialFileImport.js";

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
  return { success: false, error: error instanceof Error ? error.message : String(error) } as const;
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

async function importCatalogAgf() {
  try {
    const [file] = await pick(".agf");
    if (!file) return canceled;
    return {
      success: true,
      sourceFile: file.name,
      text: await fileText(file),
      size: file.size,
      mtimeMs: file.lastModified,
    };
  } catch (error) {
    return failure(error);
  }
}

async function importMaterialFiles() {
  try {
    const files = await pick(MATERIAL_FILE_EXTENSIONS.map(ext => "." + ext).join(","), true);
    if (!files.length) return canceled;
    const material = async (file: File) => ({
      name: file.name.replace(/\.[^.]*$/, ""),
      ext: file.name.split(".").at(-1)?.toLowerCase() ?? "",
      text: await fileText(file),
    });
    return { success: true, files: await Promise.all(files.map(material)) };
  } catch (error) {
    return failure(error);
  }
}

async function loadReportLogo() {
  try {
    const [file] = await pick(".png,.jpg,.jpeg,.gif,.webp,.svg");
    if (!file) return canceled;
    if (!/^image\/(png|jpeg|gif|webp|svg\+xml)$/.test(file.type)) throw new Error("Select an image file.");
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    return { success: true, dataUrl };
  } catch (error) {
    return failure(error);
  }
}

async function save(content: BlobPart, name: string, type: string) {
  let url: string | undefined;
  try {
    url = URL.createObjectURL(new Blob([content], { type }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.hidden = true;
    document.body.append(anchor);
    try { anchor.click(); } finally { anchor.remove(); }
    return { success: true, filePath: name } as const;
  } catch (error) {
    return failure(error);
  } finally {
    if (url) setTimeout(URL.revokeObjectURL, 0, url);
  }
}

const archiveName = "TFStudio-export.zip";
async function saveProcessFiles(files: Parameters<typeof processArchive>[0]) {
  try {
    const result = await save(processArchive(files), archiveName, "application/zip");
    return result.success ? { success: true, dir: archiveName } : result;
  } catch (error) {
    return failure(error);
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
  importCatalogAgf,
  importMaterialFiles,
  importVscodeTheme: () => pickText(".json,.jsonc"),
  loadReportLogo,
  pickProcessSaveDir: async () => ({ success: true, dir: archiveName }),
  saveProcessFiles,
  spectrumPickFile: (multiple = false) => pickText(".csv,.txt,.asc,.prn,.dx,.jdx,.dat,.tsv,.spe,.vea,.ell", multiple),
  spectrumSaveFile: (text: string, name: string) => save(text, name, "text/csv;charset=utf-8"),
  zemaxPickCoatingFile: () => pickText(".dat"),
  zemaxSaveCoatingFile: (text: string, name: string) => save(text, name, "text/plain;charset=utf-8"),
  codevPickCoatingFile: () => pickText(".seq,.mul"),
  codevSaveCoatingFile: (text: string, name: string) => save(text, name, "text/plain;charset=utf-8"),
  async saveReportHtml(html: string, path: string) {
    const result = await save(html, path, "text/html;charset=utf-8");
    return result.success ? { success: true, path } : result;
  },
  async openScriptFile() {
    const result = await pickText(".js,.py");
    return { ...result, filePath: null };
  },
  saveScriptFile: (text: string, name: string) => save(text, name, "text/plain;charset=utf-8"),
};
