import { describe, expect, it } from 'vitest';
import { FINISH } from '../helpers/lessonKid';
import { checkPasses, cleanCheck, TOL_MM, type Check } from '../../src/lessons/checks';
import { drawAccess } from '../../src/lessons/drawUnlock';
import {
  advanceGuide,
  confirmStep,
  fillUnits,
  lessonGuide,
  skipStep,
  startOverTree,
  stepsOf,
} from '../../src/lessons/guide';
import { LESSON_LIST, lessonInfo } from '../../src/lessons/lessonList';
import { LESSONS } from '../../src/lessons/lessons';
import {
  box,
  cylinder,
  emptyTree,
  outline,
  sphere,
  type FeatureTree,
} from '../../src/model/featureTree';
import { MM_PER_INCH } from '../../src/model/units';
import { addShape, replaceFeature } from '../../src/workspace/actions';

const IN = MM_PER_INCH;

describe('every lesson can be finished with the same taps a child makes', () => {
  it('has 5 lessons of 3 to 8 steps, each with a sentence and a check', () => {
    expect(LESSONS.map((l) => l.id)).toEqual([
      'pencil-cup',
      'wall-hook',
      'game-die',
      'spinner',
      'fit-a-cap',
    ]);
    for (const l of LESSONS) {
      expect(l.steps.length).toBeGreaterThanOrEqual(3);
      expect(l.steps.length).toBeLessThanOrEqual(8);
      for (const s of l.steps) {
        expect(s.text.length).toBeGreaterThan(5);
        expect(s.text.length).toBeLessThanOrEqual(80);
        expect(s.icon).toBeTruthy();
        // Every check in lesson data is one the reader accepts as it is.
        expect(cleanCheck(s.check)).toEqual(s.check);
      }
    }
  });

  for (const unit of ['in', 'mm'] as const) {
    for (const [i, lesson] of LESSONS.entries()) {
      it(`${lesson.title} (${unit})`, () => {
        const k = FINISH[i]!(unit);
        expect(k.guide.done).toBe(true);
        expect(k.guide.step).toBe(lesson.steps.length);
      });
    }
  }
});

describe('forgiving checks', () => {
  const tallTube = (h: number) => ({ version: 1 as const, features: [cylinder({ height: h })] });
  const need: Check = { type: 'has', kind: 'cylinder', minHeight: 3 * IN };

  it('accepts a size a hair short (mm mode snaps to whole mm)', () => {
    expect(checkPasses(need, tallTube(76))).toBe(true);
    expect(checkPasses(need, tallTube(76.2 - TOL_MM - 0.5))).toBe(false);
  });
  it('ignores order and extra shapes', () => {
    const t: FeatureTree = { version: 1, features: [sphere(), box(), cylinder({ height: 100 })] };
    expect(checkPasses(need, t)).toBe(true);
  });
  it('counts shapes', () => {
    const t: FeatureTree = { version: 1, features: [cylinder(), cylinder()] };
    expect(checkPasses({ type: 'has', kind: 'cylinder', count: 2 }, t)).toBe(true);
    expect(checkPasses({ type: 'has', kind: 'cylinder', count: 3 }, t)).toBe(false);
    expect(checkPasses({ type: 'has', kind: 'cylinder', mode: 'hole' }, t)).toBe(false);
  });
  it('cube allows a little difference', () => {
    const near: FeatureTree = {
      version: 1,
      features: [box({ size: { x: 38.1, y: 38.1, z: 44.45 } })],
    };
    const far: FeatureTree = {
      version: 1,
      features: [box({ size: { x: 38.1, y: 38.1, z: 63.5 } })],
    };
    const c: Check = { type: 'has', kind: 'box', cube: true };
    expect(checkPasses(c, near)).toBe(true);
    expect(checkPasses(c, far)).toBe(false);
  });
  it('a hole must really be inside; touching a cup from outside is not enough', () => {
    const cup = cylinder({ diameter: 50.8, height: 76.2 });
    const inside = cylinder({
      mode: 'hole',
      diameter: 25.4,
      height: 76.2,
      position: { x: 5, y: 0, z: 6.35 },
    });
    const edge = cylinder({
      mode: 'hole',
      diameter: 25.4,
      height: 76.2,
      position: { x: 20, y: 0, z: 6.35 },
    });
    const c: Check = { type: 'holeIn', fit: 'whole', opensTop: true, leaveFloor: true };
    expect(checkPasses(c, { version: 1, features: [cup, inside] })).toBe(true);
    expect(checkPasses(c, { version: 1, features: [cup, edge] })).toBe(false);
    expect(checkPasses({ ...c, fit: 'center' }, { version: 1, features: [cup, edge] })).toBe(true);
    // No floor: starts on the ground.
    const noFloor = { ...inside, position: { x: 5, y: 0, z: 0 } };
    expect(checkPasses(c, { version: 1, features: [cup, noFloor] })).toBe(false);
  });
  it('joined needs every solid to touch', () => {
    const a = cylinder({ diameter: 50.8 });
    const b = cylinder({ diameter: 50.8, position: { x: 44.45, y: 0, z: 0 } });
    const tangent = cylinder({ diameter: 50.8, position: { x: 50.8, y: 0, z: 0 } });
    const far = cylinder({ diameter: 50.8, position: { x: 120, y: 0, z: 0 } });
    expect(checkPasses({ type: 'joined', min: 2 }, { version: 1, features: [a, b] })).toBe(true);
    expect(checkPasses({ type: 'joined', min: 2 }, { version: 1, features: [a, b, far] })).toBe(
      false,
    );
    expect(checkPasses({ type: 'joined', min: 2 }, { version: 1, features: [a] })).toBe(false);
    // Just kissing at one line would print as two pieces, so it does not count.
    expect(checkPasses({ type: 'joined', min: 2 }, { version: 1, features: [a, tangent] })).toBe(
      false,
    );
  });
  it('overMeasured needs a measurement', () => {
    const c: Check = { type: 'has', kind: 'cylinder', overMeasured: { min: 0.5, max: 8 } };
    const t = { version: 1 as const, features: [cylinder({ diameter: 26 })] };
    expect(checkPasses(c, t)).toBe(false);
    expect(checkPasses(c, t, { measuredMm: 19 })).toBe(true);
    expect(checkPasses(c, t, { measuredMm: 26 })).toBe(false); // as wide as the thing: too tight
    expect(checkPasses(c, t, { measuredMm: 10 })).toBe(false); // way too loose
  });
  it('an outline is found by span and thickness', () => {
    const o = outline({ shape: { type: 'circle', radius: 20 }, height: 19.05 });
    expect(
      checkPasses(
        { type: 'has', kind: 'outline', minSpan: IN, minHeight: 0.75 * IN },
        { version: 1, features: [o] },
      ),
    ).toBe(true);
  });
});

describe('moving through a guide', () => {
  const lesson = LESSONS[0]!;
  it('"Start this step over" gives back how the build was when the step began', () => {
    const t0 = emptyTree();
    let g = lessonGuide(lesson, t0);
    const t1 = addShape(t0, 'cylinder', 'in').tree;
    g = advanceGuide(g, t1).guide;
    expect(g.step).toBe(1);
    expect(startOverTree(g)).toEqual(t1); // step 2 began with the tube
    const messy = replaceFeature(t1, { ...t1.features[0]!, name: 'x' });
    expect(messy).not.toEqual(t1);
    expect(startOverTree(g)).toEqual(t1);
  });
  it('chains through steps that are already done', () => {
    const f = [cylinder({ height: 100, diameter: 60 })];
    const r = advanceGuide(lessonGuide(lesson, emptyTree()), { version: 1, features: f });
    expect(r.passed).toBe(3);
    expect(r.guide.step).toBe(3);
  });
  it('skip moves on but never past the last step', () => {
    let g = lessonGuide(lesson, emptyTree());
    for (let i = 0; i < 20; i++) g = skipStep(g, emptyTree()).guide;
    expect(g.step).toBe(stepsOf(g).length - 1);
    expect(g.done).toBe(false);
  });
  it('confirm does nothing on a step that watches the build', () => {
    const g = lessonGuide(lesson, emptyTree());
    expect(confirmStep(g, emptyTree()).passed).toBe(0);
  });
  it('measure needs a real number', () => {
    const g = lessonGuide(LESSONS[4]!, emptyTree());
    expect(confirmStep(g, emptyTree(), undefined).passed).toBe(0);
    expect(confirmStep(g, emptyTree(), -3).passed).toBe(0);
    expect(confirmStep(g, emptyTree(), 19).guide.measuredMm).toBe(19);
  });
  it('shows lengths in the child unit', () => {
    expect(fillUnits('Make it {3 in} tall.', 'in')).toBe('Make it 3 in tall.');
    expect(fillUnits('Make it {1.5 in} tall.', 'in')).toBe('Make it 1 ½ in tall.');
    expect(fillUnits('Make it {3 in} tall.', 'mm')).toBe('Make it 76.2 mm tall.');
  });
});

describe('cleanCheck', () => {
  it('drops unknown or odd checks', () => {
    expect(cleanCheck({ type: 'run', code: 'x' })).toBeNull();
    expect(cleanCheck({ type: 'has', minWidth: 'big' })).toBeNull();
    expect(cleanCheck({ type: 'has', kind: 'dragon' })).toBeNull();
    expect(cleanCheck({ type: 'has', minWidth: 1e9 })).toBeNull();
    expect(cleanCheck({ type: 'holeIn' })).toBeNull();
    expect(cleanCheck('has')).toBeNull();
    expect(cleanCheck(null)).toBeNull();
  });
  it('keeps only known keys', () => {
    expect(cleanCheck({ type: 'has', kind: 'box', evil: '<b>', minWidth: 10 })).toEqual({
      type: 'has',
      kind: 'box',
      minWidth: 10,
    });
  });
});

describe('Draw unlock rules', () => {
  const none = { grownUpSwitch: false, progress: {}, usedDraw: false };
  const cupDone = { 'pencil-cup': { projectId: 'p', step: 7, done: true } };
  it('is locked at first', () => {
    expect(drawAccess(none)).toBeNull();
  });
  it('opens with the grown-up switch', () => {
    expect(drawAccess({ ...none, grownUpSwitch: true })).toBe('grown-up');
  });
  it('opens when the pencil cup lesson is done, not when another is', () => {
    expect(drawAccess({ ...none, progress: cupDone })).toBe('lesson');
    expect(
      drawAccess({ ...none, progress: { 'game-die': { projectId: 'p', step: 7, done: true } } }),
    ).toBeNull();
    expect(
      drawAccess({ ...none, progress: { 'pencil-cup': { projectId: 'p', step: 3, done: false } } }),
    ).toBeNull();
  });
  it('stays open for anyone who already drew a shape', () => {
    expect(drawAccess({ ...none, usedDraw: true })).toBe('used');
  });
  it('is open inside the wall hook lesson only', () => {
    expect(drawAccess({ ...none, openLessonId: 'wall-hook' })).toBe('wall-hook');
    expect(drawAccess({ ...none, openLessonId: 'game-die' })).toBeNull();
  });
});

describe('lesson list for the Home screen', () => {
  it('knows how many steps each lesson really has', () => {
    for (const l of LESSONS) expect(lessonInfo(l.id)?.stepCount).toBe(l.steps.length);
    expect(LESSON_LIST.map((l) => l.id)).toEqual(LESSONS.map((l) => l.id));
  });
});
