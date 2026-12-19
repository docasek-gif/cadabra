// Projects on this device, in IndexedDB. Kept apart from the error log's database,
// so a problem with one can never touch the other.
//
// Two stores, always written together in one transaction (all or nothing):
// - projects:  the whole project, with its undo history
// - summaries: just name and date, so the list of builds opens fast
import { readProject, summarize, type Project, type ProjectSummary } from './project';

export const DB_NAME = 'cadabra-projects';
const PROJECTS = 'projects';
const SUMMARIES = 'summaries';

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PROJECTS))
        db.createObjectStore(PROJECTS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(SUMMARIES)) {
        db.createObjectStore(SUMMARIES, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // If the browser closes the connection, or a newer app version needs the
      // database, let go so the next call opens a fresh connection.
      const forget = () => {
        db.close();
        dbPromise = null;
      };
      db.onversionchange = forget;
      db.onclose = () => (dbPromise = null);
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Project database is blocked by another tab'));
  }).catch((e: unknown) => {
    dbPromise = null;
    throw e;
  });
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Project database error'));
    tx.onabort = () => reject(tx.error ?? new Error('Project database write was cancelled'));
  });
}

/**
 * Run one transaction. Safari sometimes loses its database connection; if the
 * first try fails, open a fresh connection and try once more.
 */
async function run<T>(
  stores: string[],
  mode: IDBTransactionMode,
  body: (tx: IDBTransaction) => () => T,
): Promise<T> {
  const attempt = async () => {
    const db = await open();
    const tx = db.transaction(stores, mode);
    const result = body(tx);
    await done(tx);
    return result();
  };
  try {
    return await attempt();
  } catch {
    dbPromise = null;
    return attempt();
  }
}

/** Save a project (and its summary) in one go. */
export function putProject(p: Project): Promise<void> {
  return run([PROJECTS, SUMMARIES], 'readwrite', (tx) => {
    tx.objectStore(PROJECTS).put(p);
    tx.objectStore(SUMMARIES).put(summarize(p));
    return () => undefined;
  });
}

/** The project with this id, checked and repaired, or null if there is none. */
export async function getProject(id: string): Promise<Project | null> {
  const raw = await run([PROJECTS], 'readonly', (tx) => {
    const req = tx.objectStore(PROJECTS).get(id);
    return () => req.result as unknown;
  });
  if (raw === undefined) return null;
  const r = readProject(raw, { keepId: true });
  if (!r.ok) throw new Error(`Saved project ${id} can't be read: ${r.reason}`);
  return r.project;
}

/** All builds, newest first. */
export async function listProjects(): Promise<ProjectSummary[]> {
  const all = await run([SUMMARIES], 'readonly', (tx) => {
    const req = tx.objectStore(SUMMARIES).getAll();
    return () => req.result as ProjectSummary[];
  });
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function deleteProject(id: string): Promise<void> {
  return run([PROJECTS, SUMMARIES], 'readwrite', (tx) => {
    tx.objectStore(PROJECTS).delete(id);
    tx.objectStore(SUMMARIES).delete(id);
    return () => undefined;
  });
}

/**
 * Ask the browser to keep this app's data even when the device runs low on space.
 * Installed apps usually get this without a question. Asked once per launch.
 */
let askedToPersist = false;
export function askToKeepData(): void {
  if (askedToPersist) return;
  askedToPersist = true;
  try {
    void navigator.storage?.persist?.().catch(() => undefined);
  } catch {
    // Not supported: nothing to do.
  }
}

/** For tests: drop the connection so the next call opens afresh. */
export function _resetConnection(): void {
  void dbPromise?.then((db) => db.close()).catch(() => undefined);
  dbPromise = null;
}
