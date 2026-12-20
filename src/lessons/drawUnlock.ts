// When is "Draw and pull up" available? (SPEC: it unlocks after the first lessons.)
//  - a grown-up switched it on in Settings (for good), or
//  - the Pencil cup lesson is done, or
//  - the child already has a build with a drawn shape (nobody who used Draw loses it), or
//  - the open build is the Wall hook lesson (which is about drawing).
import type { ProgressMap } from './progress';
import { lessonDone } from './progress';

export type DrawAccess = 'grown-up' | 'lesson' | 'used' | 'wall-hook' | null;

const USED_KEY = 'cadabra.drawused.v1';

export interface DrawFacts {
  grownUpSwitch: boolean;
  progress: ProgressMap;
  /** The child has made a drawn shape before. */
  usedDraw: boolean;
  /** The lesson of the open build, if any. */
  openLessonId?: string;
}

/** Why Draw is open, or null while it is locked. */
export function drawAccess(f: DrawFacts): DrawAccess {
  if (f.grownUpSwitch) return 'grown-up';
  if (lessonDone(f.progress, 'pencil-cup')) return 'lesson';
  if (f.usedDraw) return 'used';
  if (f.openLessonId === 'wall-hook') return 'wall-hook';
  return null;
}

export const DRAW_LOCKED_TEXT = 'Finish the Pencil cup lesson to unlock Draw.';

/** null = not looked at yet. */
export function readUsedDraw(): boolean | null {
  try {
    const v = localStorage.getItem(USED_KEY);
    return v === '1' ? true : v === '0' ? false : null;
  } catch {
    return null;
  }
}

export function writeUsedDraw(used: boolean): void {
  try {
    // Once true, always true.
    if (used || readUsedDraw() === null) localStorage.setItem(USED_KEY, used ? '1' : '0');
  } catch {
    // Blocked storage: Draw simply stays as it was.
  }
}
