// Lesson and teacher-instruction data: starting a guide, reading it back safely, showing
// its sentences. No tree maths here (see guide.ts), so the Home screen can use it cheaply.
import type { FeatureTree } from '../model/featureTree';
import { formatLength, MM_PER_INCH } from '../model/units';
import type { Unit } from '../state/settings';
import { cleanCheck } from './checkTypes';
import { lessonInfo } from './lessonList';
import { ICON_IDS, type Guide, type IconId, type Step, type Teacher } from './types';

export const MAX_TEACHER_STEPS = 12;
export const MAX_TEACHER_TITLE = 40;
export const MAX_STEP_TEXT = 140;
export const MAX_STEP_TITLE = 40;
/** Largest measurement a child can enter (mm). */
export const MAX_MEASURE_MM = 500;

// --- Starting -------------------------------------------------------------------

export function lessonGuide(lesson: { id: string }, tree: FeatureTree): Guide {
  return { kind: 'lesson', lessonId: lesson.id, step: 0, done: false, stepStart: tree };
}

export function teacherGuide(t: Teacher, tree: FeatureTree): Guide {
  return {
    kind: 'teacher',
    title: t.title,
    steps: t.steps,
    step: 0,
    done: false,
    stepStart: tree,
  };
}

// --- Reading ---------------------------------------------------------------------

/** How many steps this guide has. */
export function stepTotal(g: Guide): number {
  if (g.kind === 'teacher') return g.steps?.length ?? 0;
  return (g.lessonId ? lessonInfo(g.lessonId)?.stepCount : 0) ?? 0;
}

// --- Showing ---------------------------------------------------------------------

/** Replace `{1.5 in}` with the length in the child's unit ("1 ½ in" or "38 mm"). */
export function fillUnits(text: string, unit: Unit): string {
  return text.replace(/\{(\d+(?:\.\d+)?) in\}/g, (_m, n: string) =>
    formatLength(Number(n) * MM_PER_INCH, unit, 'kid'),
  );
}

// --- Reading from untrusted data ---------------------------------------------------

// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u001f\u007f]+/g;

/** Plain text only: no control characters, one line, limited length. */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v.replace(CONTROLS, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

export type StepsRead = { steps: Step[]; dropped: number };

/** Clean a list of steps. Steps that are not usable are dropped (and counted). */
export function readSteps(raw: unknown): StepsRead | null {
  if (!Array.isArray(raw)) return null;
  const steps: Step[] = [];
  let dropped = 0;
  for (const item of raw.slice(0, MAX_TEACHER_STEPS + 20)) {
    if (steps.length >= MAX_TEACHER_STEPS) {
      dropped++;
      continue;
    }
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      dropped++;
      continue;
    }
    const r = item as Record<string, unknown>;
    const text = cleanText(r.text, MAX_STEP_TEXT);
    if (!text) {
      dropped++;
      continue;
    }
    const title = cleanText(r.title, MAX_STEP_TITLE);
    const icon = ICON_IDS.includes(r.icon as IconId) ? (r.icon as IconId) : undefined;
    // A check that can't be read becomes a plain "I did it" step.
    const check = (r.check === undefined ? null : cleanCheck(r.check)) ?? {
      type: 'confirm' as const,
    };
    steps.push({
      ...(title ? { title } : {}),
      text,
      ...(icon ? { icon } : {}),
      check,
    });
  }
  if (raw.length > steps.length + dropped) dropped = raw.length - steps.length;
  return { steps, dropped };
}

export type TeacherRead = { ok: true; teacher: Teacher; dropped: number } | { ok: false };

/** Teacher instructions from a file. Anything unusable is dropped, never trusted. */
export function readTeacher(raw: unknown): TeacherRead {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false };
  const r = raw as Record<string, unknown>;
  const steps = readSteps(r.steps);
  if (!steps || steps.steps.length === 0) return { ok: false };
  const title = cleanText(r.title, MAX_TEACHER_TITLE) || 'Steps';
  return { ok: true, teacher: { title, steps: steps.steps }, dropped: steps.dropped };
}

/** What goes into a .cadabra file for a build that has teacher instructions. */
export function teacherOf(g: Guide | undefined): Teacher | null {
  return g && g.kind === 'teacher' && g.steps
    ? { title: g.title ?? 'Steps', steps: g.steps }
    : null;
}

/**
 * A guide read back from this device's own storage (a project in the database or journal).
 * `isTree` says whether a tree is usable. Anything odd gives null: the build opens without
 * a guide rather than not at all.
 */
export function readGuide(raw: unknown, isTree: (t: unknown) => boolean): Guide | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  let base: Guide;
  if (r.kind === 'lesson') {
    if (typeof r.lessonId !== 'string' || !lessonInfo(r.lessonId)) return null;
    base = { kind: 'lesson', lessonId: r.lessonId, step: 0, done: false, stepStart: null };
  } else if (r.kind === 'teacher') {
    const t = readTeacher({ title: r.title, steps: r.steps });
    if (!t.ok) return null;
    base = {
      kind: 'teacher',
      title: t.teacher.title,
      steps: t.teacher.steps,
      step: 0,
      done: false,
      stepStart: null,
    };
  } else return null;
  const total = stepTotal(base);
  const done = r.done === true;
  const stepNum =
    typeof r.step === 'number' && Number.isInteger(r.step) && r.step >= 0 ? r.step : 0;
  const m = r.measuredMm;
  return {
    ...base,
    done: done || stepNum >= total,
    step: done ? total : Math.min(stepNum, total),
    stepStart: isTree(r.stepStart) ? (r.stepStart as FeatureTree) : null,
    ...(typeof m === 'number' && Number.isFinite(m) && m > 0 && m <= MAX_MEASURE_MM
      ? { measuredMm: m }
      : {}),
  };
}
