import { beforeEach, describe, expect, it } from 'vitest';
import {
  lessonGuide,
  readGuide,
  readTeacher,
  teacherGuide,
  MAX_STEP_TEXT,
  MAX_TEACHER_STEPS,
} from '../../src/lessons/guide';
import { LESSONS } from '../../src/lessons/lessons';
import { readProgress, setProgress } from '../../src/lessons/progress';
import { readUsedDraw, writeUsedDraw } from '../../src/lessons/drawUnlock';
import { box, emptyTree } from '../../src/model/featureTree';
import {
  INSTRUCTIONS_DAMAGED,
  INSTRUCTIONS_PARTLY,
  newProject,
  projectFromFile,
  projectToFile,
  readProject,
} from '../../src/project/project';

const good = {
  title: 'Name tag',
  steps: [
    { text: 'Make the box 2 in wide.', check: { type: 'has', kind: 'box', minWidth: 50.8 } },
    { text: 'Add your name.' },
  ],
};

function teacherFile(teacher: unknown, extra: object = {}) {
  const p = newProject({ name: 'Starter', tree: { version: 1, features: [box()] } });
  const raw = JSON.parse(projectToFile(p)) as Record<string, unknown>;
  return JSON.stringify({ ...raw, teacher, ...extra });
}

describe('teacher instructions in a .cadabra file', () => {
  it('are read, and start at the first step', () => {
    const r = projectFromFile(teacherFile(good));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.notice).toBeUndefined();
    const g = r.project.guide!;
    expect(g.kind).toBe('teacher');
    expect(g.title).toBe('Name tag');
    expect(g.steps).toHaveLength(2);
    expect(g.steps![0]!.check).toEqual({ type: 'has', kind: 'box', minWidth: 50.8 });
    // A step without a check is a plain "I did it" step.
    expect(g.steps![1]!.check).toEqual({ type: 'confirm' });
    expect(g.step).toBe(0);
    expect(g.stepStart).toEqual(r.project.tree);
  });

  it('round-trip: a guided build saved as a file reads back with its steps (not its progress)', () => {
    const p = newProject({ name: 'Starter', tree: { version: 1, features: [box()] } });
    const t = readTeacher(good);
    if (!t.ok) throw new Error('teacher');
    const guided = { ...p, guide: { ...teacherGuide(t.teacher, p.tree), step: 1 } };
    const r = projectFromFile(projectToFile(guided));
    expect(r.ok && r.project.guide?.steps).toHaveLength(2);
    expect(r.ok && r.project.guide?.step).toBe(0);
  });

  it('are left out of the file for a free build or a lesson, and a file without them opens as before', () => {
    const p = newProject();
    expect(JSON.parse(projectToFile(p))).not.toHaveProperty('teacher');
    const lesson = { ...p, guide: lessonGuide(LESSONS[0]!, p.tree) };
    expect(JSON.parse(projectToFile(lesson))).not.toHaveProperty('teacher');
    const r = projectFromFile(projectToFile(p));
    expect(r.ok && r.project.guide).toBeUndefined();
    expect(r.ok && r.notice).toBeFalsy();
  });

  it('are ignored by code that does not know them (the same file as an older app sees it)', () => {
    const raw = JSON.parse(teacherFile(good)) as Record<string, unknown>;
    const r = readProject(raw);
    expect(r.ok).toBe(true);
    expect(r.ok && r.project.guide).toBeUndefined();
    expect(PROJECT_FORMAT_IS_ONE(raw)).toBe(true);
  });

  it('are text only: no markup, controls or length', () => {
    const r = readTeacher({
      title: '<img src=x onerror=alert(1)> ' + 'T'.repeat(200),
      steps: [{ text: 'Line one\n\u0000Line two ' + 'x'.repeat(500), title: 'A\tB', icon: 'nope' }],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.teacher.title.length).toBeLessThanOrEqual(40);
    expect(r.teacher.steps[0]!.text.length).toBeLessThanOrEqual(MAX_STEP_TEXT);
    expect([...r.teacher.steps[0]!.text].some((c) => c.charCodeAt(0) < 32)).toBe(false);
    expect(r.teacher.steps[0]!.title).toBe('A B');
    expect(r.teacher.steps[0]!.icon).toBeUndefined();
    // The "<" is kept as plain text: the app only ever shows it as text, never as markup.
    expect(r.teacher.title.startsWith('<img')).toBe(true);
  });

  it('a huge list of steps is cut to the limit', () => {
    const r = readTeacher({
      steps: Array.from({ length: 500 }, (_, i) => ({ text: `Step ${i}` })),
    });
    expect(r.ok && r.teacher.steps).toHaveLength(MAX_TEACHER_STEPS);
    expect(r.ok && r.dropped).toBeGreaterThan(0);
  });

  it('damaged instructions are dropped with a friendly note, the build still opens', () => {
    for (const bad of [
      'hello',
      42,
      null,
      [],
      { steps: 'no' },
      { steps: [] },
      { steps: [1, 2, {}] },
    ]) {
      const r = projectFromFile(teacherFile(bad));
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.project.guide).toBeUndefined();
      expect(r.project.tree.features).toHaveLength(1);
      expect(r.notice).toBe(INSTRUCTIONS_DAMAGED);
    }
  });

  it('some bad steps: the good ones stay and the child is told', () => {
    const r = projectFromFile(
      teacherFile({ title: 'T', steps: [{ text: 'Fine' }, 7, { text: '' }] }),
    );
    expect(r.ok && r.project.guide?.steps).toHaveLength(1);
    expect(r.ok && r.notice).toBe(INSTRUCTIONS_PARTLY);
  });

  it('an unreadable check turns into an "I did it" step; a file cannot bring its own progress', () => {
    const r = projectFromFile(
      teacherFile(
        { title: 'T', steps: [{ text: 'Do it', check: { type: 'run', js: 'alert(1)' } }] },
        { guide: { kind: 'lesson', lessonId: 'pencil-cup', step: 5, done: true } },
      ),
    );
    expect(r.ok && r.project.guide?.kind).toBe('teacher');
    expect(r.ok && r.project.guide?.steps?.[0]?.check).toEqual({ type: 'confirm' });
  });
});

function PROJECT_FORMAT_IS_ONE(raw: Record<string, unknown>) {
  return raw.format === 1;
}

describe('a guide saved with the build', () => {
  const isTree = () => true;
  it('survives being read back from the device', () => {
    const p = newProject();
    const g = { ...lessonGuide(LESSONS[2]!, p.tree), step: 3, measuredMm: 19 };
    const r = readProject(JSON.parse(JSON.stringify({ ...p, guide: g })), { keepId: true });
    expect(r.ok && r.project.guide).toEqual(g);
  });
  it('a damaged guide is dropped and the build opens without it', () => {
    const p = newProject();
    for (const bad of [
      'x',
      { kind: 'lesson', lessonId: 'nope' },
      { kind: 'wizard' },
      { kind: 'teacher', steps: 'no' },
    ]) {
      expect(readGuide(bad, isTree)).toBeNull();
      const r = readProject(JSON.parse(JSON.stringify({ ...p, guide: bad })), { keepId: true });
      expect(r.ok && r.project.guide).toBeUndefined();
    }
  });
  it('odd numbers are repaired', () => {
    const g = readGuide(
      {
        kind: 'lesson',
        lessonId: 'pencil-cup',
        step: -4,
        done: 'yes',
        measuredMm: 'wide',
        stepStart: 5,
      },
      () => false,
    )!;
    expect(g.step).toBe(0);
    expect(g.done).toBe(false);
    expect(g.measuredMm).toBeUndefined();
    expect(g.stepStart).toBeNull();
    const far = readGuide({ kind: 'lesson', lessonId: 'pencil-cup', step: 999 }, isTree)!;
    expect(far.step).toBe(LESSONS[0]!.steps.length);
    expect(far.done).toBe(true);
  });
  it('a rev, name and tree are untouched by the guide', () => {
    const p = newProject({ tree: { version: 1, features: [box()] } });
    const r = readProject(JSON.parse(JSON.stringify(p)), { keepId: true });
    expect(r.ok && r.project.tree).toEqual(p.tree);
    expect(emptyTree().features).toHaveLength(0);
  });
});

describe('lesson progress on the device', () => {
  beforeEach(() => localStorage.clear());
  it('starts empty and remembers', () => {
    expect(readProgress()).toEqual({});
    setProgress('pencil-cup', { projectId: 'abc', step: 3, done: false });
    setProgress('game-die', { projectId: 'def', step: 7, done: true });
    const p = readProgress();
    expect(p['pencil-cup']).toEqual({ projectId: 'abc', step: 3, done: false });
    expect(p['game-die']!.done).toBe(true);
  });
  it('survives damaged storage', () => {
    for (const junk of [
      '{',
      'null',
      '[]',
      '{"lessons":5}',
      '{"lessons":{"pencil-cup":"x","nope":{"projectId":"a"}}}',
    ]) {
      localStorage.setItem('cadabra.lessons.v1', junk);
      expect(readProgress()).toEqual({});
    }
    localStorage.setItem(
      'cadabra.lessons.v1',
      JSON.stringify({ lessons: { 'pencil-cup': { projectId: 'p', step: 9999, done: false } } }),
    );
    expect(readProgress()['pencil-cup']!.step).toBe(LESSONS[0]!.steps.length);
  });
  it('remembers that a child has drawn (and never forgets)', () => {
    expect(readUsedDraw()).toBeNull();
    writeUsedDraw(false);
    expect(readUsedDraw()).toBe(false);
    writeUsedDraw(true);
    writeUsedDraw(false);
    expect(readUsedDraw()).toBe(true);
  });
});
