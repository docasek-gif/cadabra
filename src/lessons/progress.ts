// Lesson progress on this device: which lessons are done, and which build and step each
// one is at. Kept in localStorage (written synchronously, so a crash can't lose it) and
// read back defensively. The build itself also carries its step (project.guide), so this
// is only the index the Home screen needs.
import { lessonById } from './lessons';

const KEY = 'cadabra.lessons.v1';

export interface LessonProgress {
  projectId: string;
  step: number;
  done: boolean;
}
export type ProgressMap = Record<string, LessonProgress>;

export function readProgress(): ProgressMap {
  const out: ProgressMap = {};
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;
    if (typeof raw !== 'object' || raw === null) return out;
    const lessons = (raw as { lessons?: unknown }).lessons;
    if (typeof lessons !== 'object' || lessons === null) return out;
    for (const [id, v] of Object.entries(lessons)) {
      const lesson = lessonById(id);
      if (!lesson || typeof v !== 'object' || v === null) continue;
      const p = v as Record<string, unknown>;
      if (typeof p.projectId !== 'string' || !p.projectId || p.projectId.length > 100) continue;
      const total = lesson.steps.length;
      const done = p.done === true;
      const step =
        typeof p.step === 'number' && Number.isInteger(p.step) && p.step >= 0
          ? Math.min(p.step, total)
          : 0;
      out[id] = { projectId: p.projectId, step: done ? total : step, done };
    }
  } catch {
    // Damaged or blocked storage: no progress, the app still works.
  }
  return out;
}

export function setProgress(lessonId: string, p: LessonProgress): void {
  try {
    const all = readProgress();
    all[lessonId] = p;
    localStorage.setItem(KEY, JSON.stringify({ v: 1, lessons: all }));
  } catch {
    // Storage full or blocked: the build still has its own step.
  }
}

export function lessonDone(map: ProgressMap, id: string): boolean {
  return map[id]?.done === true;
}
