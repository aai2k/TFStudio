import { exampleDesigns } from "./examples.js";
import type { SavedDesign } from "../src/utils/io/newDesign.js";

type Item = { id: string; name: string; design: SavedDesign; mtime: number };
type Folder = { id: string; name: string; expanded: boolean; items: Item[] };
const KEY = "tfstudio:browser-demo:projects:v1";
const newFolder = (id: string): Folder => ({ id, name: id.split("/").at(-1)!, expanded: true, items: [] });
const row = (design: SavedDesign, mtime: number): Item => ({
  id: design.id, name: design.name!, design, mtime,
});
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

function readFolders(): Folder[] {
  const json = localStorage.getItem(KEY);
  if (json !== null) {
    const folders = JSON.parse(json) as Folder[];
    if (!Array.isArray(folders)) throw new Error("The stored project list is invalid.");
    return folders;
  }
  const folders = [
    { ...newFolder("Examples"), items: exampleDesigns.map(design => row(design, 0)) },
    newFolder("My Designs"),
  ];
  localStorage.setItem(KEY, JSON.stringify(folders));
  return folders;
}

async function change(edit: (folders: Folder[]) => object | void) {
  try {
    const folders = readFolders();
    const data = edit(folders);
    localStorage.setItem(KEY, JSON.stringify(folders));
    return { success: true, ...data };
  } catch (error) {
    return { success: false, error: errorText(error) };
  }
}

function folderAt(folders: Folder[], id: string) {
  const folder = folders.find(folder => folder.id === id);
  if (!folder) throw new Error("Folder not found.");
  return folder;
}

function itemAt(folder: Folder, id: string) {
  const item = folder.items.find(item => item.id === id);
  if (!item) throw new Error("Design not found.");
  return item;
}

function requireFreeName(folder: Folder, name: string, id: string) {
  if (folder.items.some(item => item.name === name && item.id !== id)) {
    throw new Error("A design with that name already exists.");
  }
}

function requireCurrent(item: Item | undefined, expectedMtime?: number) {
  if (expectedMtime != null && item?.mtime !== expectedMtime) throw new Error("changed-on-disk");
}

function stamp(item?: Item) {
  return Math.max(Date.now(), (item?.mtime ?? 0) + 1);
}

const inside = (candidate: string, folder: string) => candidate === folder || candidate.startsWith(`${folder}/`);

export const projects = {
  async loadFolders() {
    try {
      return { success: true, folders: readFolders(), unreadable: 0 };
    } catch (error) {
      return { success: false, error: errorText(error) };
    }
  },
  saveDesign: (folderId: string, design: SavedDesign, expectedMtime?: number) => change(folders => {
    const folder = folderAt(folders, folderId);
    const old = folder.items.find(item => item.id === design.id);
    requireCurrent(old, expectedMtime);
    if (!design.name?.trim()) throw new Error("Enter a design name.");
    requireFreeName(folder, design.name, design.id);
    const mtime = stamp(old);
    folder.items = [...folder.items.filter(item => item.id !== design.id), row(design, mtime)];
    return { mtime };
  }),
  renameItem: (folderId: string, _oldName: string, name: string, id: string, expectedMtime?: number) => change(folders => {
    const folder = folderAt(folders, folderId);
    const item = itemAt(folder, id);
    requireCurrent(item, expectedMtime);
    requireFreeName(folder, name, id);
    item.name = name;
    item.design.name = name;
    item.mtime = stamp(item);
    return { mtime: item.mtime };
  }),
  moveItem: (from: string, to: string, _name: string, id: string) => change(folders => {
    const source = folderAt(folders, from);
    const target = folderAt(folders, to);
    const item = itemAt(source, id);
    if (source === target) return;
    requireFreeName(target, item.name, id);
    source.items = source.items.filter(item => item.id !== id);
    target.items.push(item);
  }),
  deleteItem: (folderId: string, _name: string, id: string, options?: { expectedMtime?: number }) => change(folders => {
    const folder = folderAt(folders, folderId);
    requireCurrent(itemAt(folder, id), options?.expectedMtime);
    folder.items = folder.items.filter(item => item.id !== id);
  }),
  createFolder: (id: string) => change(folders => {
    if (!folders.some(folder => folder.id === id)) folders.push(newFolder(id));
  }),
  renameFolder: (oldId: string, newId: string) => change(folders => {
    folderAt(folders, oldId);
    if (oldId === newId) return;
    if (inside(newId, oldId) || folders.some(folder => inside(folder.id, newId))) {
      throw new Error("A folder with that name already exists.");
    }
    for (const folder of folders.filter(folder => inside(folder.id, oldId))) {
      const id = newId + folder.id.slice(oldId.length);
      Object.assign(folder, { id, name: id.split("/").at(-1) });
    }
  }),
  deleteFolder: (id: string) => change(folders => {
    for (let i = folders.length - 1; i >= 0; i--) {
      if (inside(folders[i]!.id, id)) folders.splice(i, 1);
    }
  }),
};
