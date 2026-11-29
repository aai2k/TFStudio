const NAME = "tfstudio-demo";

export function legacyItems<T>(store: string): Promise<T[]> {
  if (typeof indexedDB === "undefined") return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME);
    request.onupgradeneeded = () => {
      request.transaction?.abort();
      resolve([]);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("The previous demo database is busy."));
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(store)) {
        db.close();
        resolve([]);
        return;
      }
      const tx = db.transaction(store, "readonly");
      const read = tx.objectStore(store).getAll();
      read.onsuccess = () => resolve(read.result as T[]);
      read.onerror = () => reject(read.error);
      db.close();
    };
  });
}
