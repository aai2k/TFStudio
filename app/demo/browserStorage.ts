const prefix = "tfstudio:browser-demo:";
const store = "values";
const memory = new Map<string, unknown>();
let opened: Promise<IDBDatabase | null> | undefined;

function database() {
  opened ??= new Promise(resolve => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    const request = indexedDB.open("tfstudio-browser", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        opened = undefined;
      };
      resolve(db);
    };
    request.onerror = () => resolve(null);
  });
  return opened;
}

function local<T>(key: string, fallback: () => T): T {
  const previous = localStorage.getItem(prefix + key);
  return previous === null ? fallback() : JSON.parse(previous) as T;
}

type Use<T, R> = (value: T, put: (value: T) => void) => R;

async function access<T, R>(key: string, fallback: () => T, mode: IDBTransactionMode, use: Use<T, R>): Promise<R> {
  const db = await database();
  if (!db) {
    const previous = memory.has(key) ? structuredClone(memory.get(key)) as T : local(key, fallback);
    return use(previous, value => memory.set(key, structuredClone(value)));
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const records = tx.objectStore(store);
    const entry = records.get(key);
    let result: R;
    entry.onsuccess = () => {
      try {
        const previous = entry.result === undefined ? local(key, fallback) : entry.result as T;
        result = use(previous, value => { records.put(value, key); });
      } catch (error) {
        tx.abort();
        reject(error);
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error ?? new Error("Could not store browser data."));
  });
}

export function read<T>(key: string, fallback: () => T) {
  return access(key, fallback, "readonly", value => value);
}

export function write<T>(key: string, value: T) {
  return access(key, () => value, "readwrite", (_, put) => put(value));
}

export function change<T, R>(key: string, fallback: () => T, edit: (value: T) => R) {
  return access(key, fallback, "readwrite", (value, put) => {
    const result = edit(value);
    put(value);
    return result;
  });
}

export const keyed = <T>(source: Record<string, T>): Record<string, T> => Object.setPrototypeOf(source, null);

export const errors = (error: unknown) => ({ success: false, error: error instanceof Error ? error.message : String(error) });
