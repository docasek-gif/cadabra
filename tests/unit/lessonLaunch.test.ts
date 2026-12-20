import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { advanceGuide, startOverTree } from '../../src/lessons/guide';
import { readProgress, setProgress } from '../../src/lessons/progress';
import { emptyTree } from '../../src/model/featureTree';
import { closeBuild, openBuild, startLesson } from '../../src/project/launch';
import { addShape } from '../../src/workspace/actions';

describe('opening a lesson', () => {
  beforeEach(() => localStorage.clear());

  it('makes a new build named after the lesson, at step 1', async () => {
    const e = await startLesson('wall-hook');
    expect(e?.project.name).toBe('Wall hook');
    expect(e?.project.guide).toMatchObject({ kind: 'lesson', lessonId: 'wall-hook', step: 0 });
    expect(readProgress()['wall-hook']).toMatchObject({ projectId: e!.project.id, step: 0 });
  });

  it('opening it again continues the same build at the same step, even after a reload', async () => {
    const e = (await startLesson('pencil-cup'))!;
    const t = addShape(emptyTree(), 'cylinder', 'in').tree;
    e.change(t);
    e.setGuide(advanceGuide(e.project.guide!, t).guide);
    setProgress('pencil-cup', {
      projectId: e.project.id,
      step: e.project.guide!.step,
      done: false,
    });
    await closeBuild(e);

    const again = (await startLesson('pencil-cup'))!;
    expect(again.project.id).toBe(e.project.id);
    expect(again.project.guide?.step).toBe(1);
    expect(again.tree).toEqual(t);
    await closeBuild(again);

    // The build opened from "My builds" has the lesson too.
    const viaTile = (await openBuild(e.project.id))!;
    expect(viaTile.project.guide?.lessonId).toBe('pencil-cup');
  });

  it('starts the lesson again if its build is gone', async () => {
    setProgress('game-die', { projectId: 'missing', step: 4, done: false });
    const e = await startLesson('game-die');
    expect(e?.project.id).not.toBe('missing');
    expect(e?.project.guide?.step).toBe(0);
    expect(readProgress()['game-die']!.step).toBe(0);
  });

  it('an unknown lesson gives nothing', async () => {
    expect(await startLesson('nope')).toBeNull();
  });

  it('"Start this step over" is one undo step and can be undone', async () => {
    const e = (await startLesson('pencil-cup'))!;
    const t1 = addShape(emptyTree(), 'cylinder', 'in').tree;
    e.change(t1);
    e.setGuide(advanceGuide(e.project.guide!, t1).guide); // step 2 begins with the tube
    // The child makes a mess in step 2 ...
    const messy = addShape(addShape(t1, 'box', 'in').tree, 'sphere', 'in').tree;
    e.change(messy);
    e.change(addShape(messy, 'cone', 'in').tree);
    // ... and starts the step over.
    e.change(startOverTree(e.project.guide!)!);
    expect(e.tree).toEqual(t1);
    e.undo(); // one tap on Undo brings everything back
    expect(e.tree.features).toHaveLength(4);
  });
});
