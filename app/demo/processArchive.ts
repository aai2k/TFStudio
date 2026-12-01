import { strToU8, zipSync } from "fflate";

type ExportFile = { subdir?: string; filename: string; content: string };

export function processArchive(files: ExportFile[]) {
  if (!files.length) throw new Error("There are no files to download.");
  const entries = new Map<string, Uint8Array>();
  for (const { subdir, filename, content } of files) {
    const path = subdir ? subdir + "/" + filename : filename;
    if (path.split("/").some(part => !part || part === "." || part === ".." || /[\\:\0]/.test(part))) {
      throw new Error("Invalid export path: " + path);
    }
    if (entries.has(path)) throw new Error("Two export files have the same path: " + path);
    entries.set(path, strToU8(content));
  }
  return zipSync(Object.fromEntries(entries), { level: 1 });
}
