import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { pencilCup } from '../../src/model/samples';
import { newProject } from '../../src/project/project';
import {
  DB_NAME,
  _resetConnection,
  deleteProject,
  getProject,
  listProjects,
  putProject,
} from '../../src/project/projectDb';

async function wipe() {
  _resetConnection();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

describe('project database', () => {
  beforeEach(wipe);

  it('saves and loads a project with its history', async () => {
    const p = newProject({ name: 'Cup', tree: pencilCup() });
    p.past = [{ version: 1, features: [] }];
    await putProject(p);
    expect(await getProject(p.id)).toEqual(p);
  });

  it('returns null for a project that is not there', async () => {
    expect(await getProject('nope')).toBeNull();
  });

  it('lists builds newest first, without loading whole projects', async () => {
    await putProject(newProject({ name: 'Old', now: 1000 }));
    await putProject(newProject({ name: 'New', now: 3000, tree: pencilCup() }));
    await putProject(newProject({ name: 'Middle', now: 2000 }));
    const list = await listProjects();
    expect(list.map((s) => s.name)).toEqual(['New', 'Middle', 'Old']);
    expect(list[0]).toEqual({
      id: expect.any(String),
      name: 'New',
      updatedAt: 3000,
      shapeCount: 2,
    });
  });

  it('saving again replaces the old copy and its summary', async () => {
    const p = newProject({ name: 'A' });
    await putProject(p);
    await putProject({ ...p, name: 'B', rev: 1 });
    expect((await getProject(p.id))?.name).toBe('B');
    expect((await listProjects()).map((s) => s.name)).toEqual(['B']);
  });

  it('deletes a project and its summary', async () => {
    const p = newProject();
    await putProject(p);
    await deleteProject(p.id);
    expect(await getProject(p.id)).toBeNull();
    expect(await listProjects()).toEqual([]);
  });

  it('refuses to hand back a damaged saved project', async () => {
    const p = newProject();
    await putProject(p);
    // Damage the stored copy behind the app's back.
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME);
      req.onsuccess = () => {
        const tx = req.result.transaction('projects', 'readwrite');
        tx.objectStore('projects').put({ ...p, tree: 'garbage' });
        tx.oncomplete = () => {
          req.result.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
    await expect(getProject(p.id)).rejects.toThrow(/can't be read/);
  });

  it('reconnects if the connection was lost', async () => {
    const p = newProject();
    await putProject(p);
    _resetConnection();
    expect(await getProject(p.id)).toEqual(p);
  });
});
