// The crash journal: a copy of the open project, written to localStorage the
// instant anything changes. localStorage writes finish before the tap does, so
// even if the app is closed or crashes before the database save completes, the
// change survives. On reopening, whichever copy has the higher `rev` wins.
import type { Project } from './project';

export const JOURNAL_KEY = 'cadabra.journal.v1';

/** Write the open project. Returns false if the device wouldn't store it. */
export function writeJournal(p: Project): boolean {
  try {
    localStorage.setItem(JOURNAL_KEY, JSON.stringify(p));
    return true;
  } catch {
    // Too big for localStorage: keep at least the newest version, without undo steps.
    try {
      localStorage.setItem(JOURNAL_KEY, JSON.stringify({ ...p, past: [], future: [] }));
      return true;
    } catch {
      return false;
    }
  }
}

/** Whatever the journal holds, still unchecked (pass it to readProject). */
export function readJournal(): unknown {
  try {
    const raw = localStorage.getItem(JOURNAL_KEY);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function clearJournal(): void {
  try {
    localStorage.removeItem(JOURNAL_KEY);
  } catch {
    // Nothing to do.
  }
}
