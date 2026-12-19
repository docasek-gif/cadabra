// Remembers that the drawing screen was open, so a reload (or a crash) puts the child
// back in it with their drawing. The drawing itself is saved in the build; this is only
// "which screen to show". Stored per build, in localStorage; any problem = no flag.
const KEY = 'cadabra.drawing.v1';

export interface DrawingFlag {
  projectId: string;
  /** The shape made from the drawing, if it was already closed. */
  createdId: string | null;
}

export function readDrawingFlag(projectId: string): DrawingFlag | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<DrawingFlag> | null;
    if (!raw || raw.projectId !== projectId) return null;
    return { projectId, createdId: typeof raw.createdId === 'string' ? raw.createdId : null };
  } catch {
    return null;
  }
}

export function writeDrawingFlag(flag: DrawingFlag | null): void {
  try {
    if (flag) localStorage.setItem(KEY, JSON.stringify(flag));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage full or blocked: the drawing is still saved with the build.
  }
}
