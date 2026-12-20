// Moving through a lesson (or a teacher's instructions): which step is current, when it
// is done, "Start this step over". Everything here is pure: it takes a guide and a tree
// and returns a new guide. The workspace saves the result with the build.
import type { FeatureTree } from '../model/featureTree';
import { formatLength, MM_PER_INCH } from '../model/units';
import type { Unit } from '../state/settings';
import { checkPasses, cleanCheck, isManual } from './checks';
import { lessonById } from './lessons';
import { ICON_IDS, type Guide, type IconId, type Lesson, type Step, type Teacher } from './types';

export const MAX_TEACHER_STEPS = 12;
export const MAX_TEACHER_TITLE = 40;
export const MAX_STEP_TEXT = 140;
export const MAX_STEP_TITLE = 40;
/** Largest measurement a child can enter (mm). */
export const MAX_MEASURE_MM = 500;

// --- Starting -------------------------------------------------------------------

export function lessonGuide(lesson: Lesson, tree: FeatureTree): Guide {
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

export function stepsOf(g: Guide): Step[] {
  if (g.kind === 'lesson') return (g.lessonId && lessonById(g.lessonId)?.steps) || [];
  return g.steps ?? [];
}

export function guideTitle(g: Guide): string {
  if (g.kind === 'lesson') return (g.lessonId && lessonById(g.lessonId)?.title) || 'Lesson';
  return g.title ?? 'Steps';
}

export function currentStep(g: Guide): Step | null {
  return stepsOf(g)[g.step] ?? null;
}

// --- Moving ----------------------------------------------------------------------

function moveTo(g: Guide, step: number, tree: FeatureTree): Guide {
  const total = stepsOf(g).length;
  return step >= total
    ? { ...g, step: total, done: true, stepStart: tree }
    : { ...g, step, stepStart: tree };
}

/**
 * Check the current step against the build. If it is done, move on (and on again if the
 * next step is already done too). `passed` = how many steps were finished.
 */
export function advanceGuide(g: Guide, tree: FeatureTree): { guide: Guide; passed: number } {
  let guide = g;
  let passed = 0;
  while (!guide.done) {
    const step = currentStep(guide);
    if (!step || isManual(step.check)) break;
    if (!checkPasses(step.check, tree, { measuredMm: guide.measuredMm })) break;
    guide = moveTo(guide, guide.step + 1, tree);
    passed++;
  }
  return { guide, passed };
}

/** The child tapped "I did it" (or set a measurement) on a manual step. */
export function confirmStep(
  g: Guide,
  tree: FeatureTree,
  measuredMm?: number,
): { guide: Guide; passed: number } {
  const step = currentStep(g);
  if (g.done || !step || !isManual(step.check)) return { guide: g, passed: 0 };
  let next: Guide = g;
  if (step.check.type === 'measure') {
    if (measuredMm === undefined || !(measuredMm > 0)) return { guide: g, passed: 0 };
    next = { ...g, measuredMm: Math.min(measuredMm, MAX_MEASURE_MM) };
  }
  const r = advanceGuide(moveTo(next, g.step + 1, tree), tree);
  return { guide: r.guide, passed: r.passed + 1 };
}

/** "Skip": move on without finishing. Never from the last step (that one must be earned). */
export function skipStep(g: Guide, tree: FeatureTree): { guide: Guide; passed: number } {
  if (g.done || g.step >= stepsOf(g).length - 1) return { guide: g, passed: 0 };
  const r = advanceGuide(moveTo(g, g.step + 1, tree), tree);
  return { guide: r.guide, passed: r.passed };
}

/** "Start this step over": the build as it was when this step began, or null if unknown. */
export function startOverTree(g: Guide): FeatureTree | null {
  return g.done ? null : g.stepStart;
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
    if (typeof r.lessonId !== 'string' || !lessonById(r.lessonId)) return null;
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
  const total = stepsOf(base).length;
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
