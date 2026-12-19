// Where the child left off: which build was open. On the next launch the app
// reopens it ("crash recovery: the app reopens exactly where the kid left off").
//
// Guard against getting stuck: if opening a build crashes the app twice in a row,
// the next launch goes to the home screen instead of trying a third time.
export const SESSION_KEY = 'cadabra.session.v1';
export const MAX_FAILED_OPENS = 2;

export interface Session {
  openProjectId: string | null;
  /** Launches that started opening this build and never finished. */
  failedOpens: number;
}

const EMPTY: Session = { openProjectId: null, failedOpens: 0 };

export function readSession(): Session {
  try {
    const raw = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Partial<Session> | null;
    if (!raw || typeof raw !== 'object') return { ...EMPTY };
    const id =
      typeof raw.openProjectId === 'string' && raw.openProjectId ? raw.openProjectId : null;
    const n = raw.failedOpens;
    const failedOpens = typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : 0;
    return { openProjectId: id, failedOpens: id ? failedOpens : 0 };
  } catch {
    return { ...EMPTY };
  }
}

function write(s: Session): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  } catch {
    // Storage blocked: the app just won't reopen the build by itself.
  }
}

export type ReopenDecision =
  | { action: 'home' }
  | { action: 'reopen'; projectId: string }
  | { action: 'gave-up'; projectId: string };

/** At launch: reopen the last build, unless opening it keeps crashing. */
export function decideReopen(s: Session = readSession()): ReopenDecision {
  if (!s.openProjectId) return { action: 'home' };
  if (s.failedOpens >= MAX_FAILED_OPENS) return { action: 'gave-up', projectId: s.openProjectId };
  return { action: 'reopen', projectId: s.openProjectId };
}

/** Call just before opening a build. Counts as a failed open until settled. */
export function noteOpening(projectId: string): void {
  const s = readSession();
  const failedOpens = s.openProjectId === projectId ? s.failedOpens + 1 : 1;
  write({ openProjectId: projectId, failedOpens });
}

/** The build opened and showed fine. */
export function noteSettled(): void {
  const s = readSession();
  if (s.openProjectId && s.failedOpens !== 0) write({ ...s, failedOpens: 0 });
}

/** The child went back home: nothing to reopen next time. */
export function noteClosed(): void {
  write({ ...EMPTY });
}
