import type { SavedDesign } from "../src/utils/io/newDesign.js";
import { uniqueDesignName } from "../src/utils/io/designNaming.js";
import { legacyItems } from "./legacyStorage.js";
import type { Folder } from "./projects.js";

function findOrCreate(folders: Folder[], id: string): Folder {
  const found = folders.find(folder => folder.id === id);
  if (found) return found;
  const parent = id.lastIndexOf("/");
  if (parent > 0) findOrCreate(folders, id.slice(0, parent));
  const folder = { id, name: id.split("/").at(-1)!, expanded: true, items: [] };
  folders.push(folder);
  return folder;
}

export async function readLegacyProjects() {
  const [oldFolders, oldDesigns] = await Promise.all([
    legacyItems<{ name: string; expanded: boolean }>("folders"),
    legacyItems<{ folder: string; name: string; design: SavedDesign; mtime?: number }>("designs"),
  ]);
  return { oldFolders, oldDesigns };
}

export function mergeLegacyProjects(folders: Folder[], { oldFolders, oldDesigns }: Awaited<ReturnType<typeof readLegacyProjects>>) {
  for (const { name, expanded } of oldFolders) findOrCreate(folders, name).expanded = expanded;
  const existing = new Map(folders.flatMap(folder =>
    folder.items.map(item => [item.id, { item, folder }] as const)));
  for (const { folder: id, name, design, mtime } of oldDesigns) {
    if (!design?.id) continue;
    const entry = existing.get(design.id);
    if (entry?.item.mtime) continue;
    // A factory example with this ID may have been edited in the previous demo.
    if (entry) entry.folder.items.splice(entry.folder.items.indexOf(entry.item), 1);
    const folder = findOrCreate(folders, id);
    const label = uniqueDesignName(name, folder.items.map(item => item.name), (base, copy) => base + " (" + copy + ")");
    const item = { id: design.id, name: label, design: { ...design, name: label }, mtime: mtime ?? 0 };
    folder.items.push(item);
    existing.set(design.id, { item, folder });
  }
  return folders;
}
