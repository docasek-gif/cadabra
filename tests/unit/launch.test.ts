import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { pencilCup } from '../../src/model/samples';
import { FILE_MESSAGES, readProjectFile } from '../../src/project/fileIO';
import {
  closeBuild,
  openBuild,
  reopenLastBuild,
  startImportedBuild,
  startNewBuild,
} from '../../src/project/launch';
import { MAX_FILE_BYTES, newProject, projectToFile } from '../../src/project/project';
import { getProject } from '../../src/project/projectDb';
import { noteOpening, noteSettled, readSession } from '../../src/project/session';

describe('opening builds', () => {
  beforeEach(() => localStorage.clear());

  it('reopens the build that was open at the last launch', async () => {
    const cup = pencilCup();
    const e = startNewBuild({ name: 'Cup', tree: cup });
    noteSettled();
    await e.flush();
    const again = await reopenLastBuild();
    expect(again?.project.name).toBe('Cup');
    expect(again?.tree).toEqual(cup);
  });

  it('goes home after the build was closed', async () => {
    const e = startNewBuild();
    await closeBuild(e);
    expect(await reopenLastBuild()).toBeNull();
  });

  it('stops reopening a build that keeps crashing on open', async () => {
    const e = startNewBuild();
    await e.flush();
    noteOpening(e.project.id); // two launches that crashed while opening it
    expect(await reopenLastBuild()).toBeNull();
    expect(readSession().openProjectId).toBeNull();
    // It is still there to open by hand.
    expect(await getProject(e.project.id)).not.toBeNull();
  });

  it('a build that is gone opens nothing and goes home', async () => {
    expect(await openBuild('missing-id')).toBeNull();
    expect(readSession().openProjectId).toBeNull();
  });

  it('an imported build is saved as a new build', async () => {
    const p = newProject({ name: 'From teacher', tree: pencilCup() });
    const e = startImportedBuild(p);
    await e.flush();
    expect((await getProject(e.project.id))?.name).toBe('From teacher');
    expect(readSession().openProjectId).toBe(e.project.id);
  });
});

describe('reading project files', () => {
  it('reads a good file', async () => {
    const p = newProject({ name: 'Cup', tree: pencilCup() });
    const r = await readProjectFile(new Blob([projectToFile(p)]));
    expect(r.ok && r.project.tree).toEqual(p.tree);
  });

  it('refuses huge files without reading them', async () => {
    const huge = { size: MAX_FILE_BYTES + 1, text: () => Promise.reject(new Error('no')) };
    expect(await readProjectFile(huge as unknown as Blob)).toEqual({
      ok: false,
      reason: 'too-big',
    });
  });

  it('refuses a file that cannot be read', async () => {
    const bad = { size: 10, text: () => Promise.reject(new Error('gone')) };
    expect(await readProjectFile(bad as unknown as Blob)).toEqual({
      ok: false,
      reason: 'unreadable',
    });
  });

  it('has a child-safe message for every failure', () => {
    for (const m of Object.values(FILE_MESSAGES)) expect(m).toMatch(/^[A-Z].*\.$/);
  });
});
