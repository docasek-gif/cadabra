// A tiny IndexedDB helper for the error log (no library needed).
const DB_NAME = 'cadabra-log';
const STORE = 'errors';

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Add an entry, then delete the oldest ones so at most `max` remain. */
export async function addAndTrim<T extends object>(entry: T, max: number): Promise<void> {
  const db = await open();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  store.add(entry);
  const countReq = store.count();
  countReq.onsuccess = () => {
    let extra = countReq.result - max;
    if (extra <= 0) return;
    const cursorReq = store.openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor && extra > 0) {
        cursor.delete();
        extra--;
        cursor.continue();
      }
    };
  };
  await done(tx);
}

export async function readAll<T>(): Promise<T[]> {
  const db = await open();
  const tx = db.transaction(STORE, 'readonly');
  const req = tx.objectStore(STORE).getAll();
  await done(tx);
  return req.result as T[];
}

export async function clearAll(): Promise<void> {
  const db = await open();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).clear();
  await done(tx);
}
