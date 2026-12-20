// Moving through a lesson (or a teacher's instructions): which step is current, when it
// is done, "Start this step over". Everything here is pure: it takes a guide and a tree
// and returns a new guide. The workspace saves the result with the build.
import type { FeatureTree } from '../model/featureTree';
import { checkPasses, isManual } from './checks';
import { MAX_MEASURE_MM } from './guideData';
import { lessonById } from './lessons';
import type { Guide, Step } from './types';

export * from './guideData';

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
