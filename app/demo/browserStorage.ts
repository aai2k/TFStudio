const prefix = "tfstudio:browser-demo:";
const store = "values";
let opened: Promise<IDBDatabase | null> | undefined;

function database() {
  opened ??= new Promise(resolve => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open("tfstudio-browser", 1);
    } catch {
      resolve(null);
      return;
    }
    let unavailable = false;
    const fail = () => {
      unavailable = true;
      resolve(null);
    };
    request.onupgradeneeded = () => {
      if (unavailable) request.transaction?.abort();
      else request.result.createObjectStore(store);
    };
    request.onsuccess = () => {
      const db = request.result;
      if (unavailable) {
        db.close();
        return;
      }
      db.onversionchange = () => {
        db.close();
        opened = undefined;
      };
      resolve(db);
    };
    request.onerror = fail;
    request.onblocked = fail;
  });
  return opened;
}

function local<T>(key: string, fallback: () => T): T {
  let previous: string | null;
  try { previous = localStorage.getItem(prefix + key); }
  catch { return fallback(); }
  return previous === null ? fallback() : JSON.parse(previous) as T;
}

function writeLocal(key: string, value: unknown) {
  // An inaccessible database may contain existing work. Do not fork it in another store.
  if (typeof indexedDB !== "undefined") throw new Error("The browser database is unavailable. Reopen the demo and try again.");
  try {
    localStorage.setItem(prefix + key, JSON.stringify(value));
  } catch {
    throw new Error("The browser could not save this data. Check that site storage is enabled and has space.");
  }
}

type Use<T, R> = (value: T, put: (value: T) => void) => R;

async function access<T, R>(key: string, fallback: () => T, mode: IDBTransactionMode, use: Use<T, R>): Promise<R> {
  const db = await database();
  if (!db) return use(local(key, fallback), value => writeLocal(key, value));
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
