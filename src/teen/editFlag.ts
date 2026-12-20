// Which sketch was open for editing, so a reload (or a crash) puts the teen back into it.
const KEY = 'cadabra.teenedit.v1';

export interface TeenEditFlag {
  projectId: string;
  sketchId: string;
}

export function readTeenEdit(projectId: string): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<TeenEditFlag>;
    return v.projectId === projectId && typeof v.sketchId === 'string' ? v.sketchId : null;
  } catch {
    return null;
  }
}

export function writeTeenEdit(flag: TeenEditFlag | null): void {
  try {
    if (flag) localStorage.setItem(KEY, JSON.stringify(flag));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the sketch is still saved, it just won't reopen in sketch mode.
  }
}
