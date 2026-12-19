import { describe, expect, it } from 'vitest';
import { box, emptyTree } from '../../src/model/featureTree';
import { pencilCup } from '../../src/model/samples';
import { MAX_UNDO } from '../../src/project/history';
import {
  DEFAULT_NAME,
  MAX_NAME_LENGTH,
  cleanName,
  fileNameFor,
  newProject,
  projectFromFile,
  projectToFile,
  readProject,
  summarize,
} from '../../src/project/project';

const cup = () => newProject({ name: 'Pencil cup', tree: pencilCup(), now: 1000 });

describe('project', () => {
  it('starts empty with a friendly name', () => {
    const p = newProject();
    expect(p.name).toBe(DEFAULT_NAME);
    expect(p.tree).toEqual(emptyTree());
    expect(p.rev).toBe(0);
    expect(p.past).toEqual([]);
  });

  it('cleans names', () => {
    expect(cleanName('  Robot\n box  ')).toBe('Robot box');
    expect(cleanName('')).toBe(DEFAULT_NAME);
    expect(cleanName(42)).toBe(DEFAULT_NAME);
    expect(cleanName('x'.repeat(100))).toHaveLength(MAX_NAME_LENGTH);
  });

  it('summarizes for a list', () => {
    expect(summarize(cup())).toMatchObject({ name: 'Pencil cup', updatedAt: 1000, shapeCount: 2 });
  });

  it('reads back its own saved copy unchanged', () => {
    const p = cup();
    p.past = [emptyTree()];
    const r = readProject(JSON.parse(JSON.stringify(p)), { keepId: true });
    expect(r).toEqual({ ok: true, project: p });
  });

  it('refuses things that are not projects', () => {
    for (const raw of [null, 'hi', 3, [], {}, { format: 'x' }, { format: 0 }]) {
      expect(readProject(raw)).toEqual({ ok: false, reason: 'not-a-project' });
    }
  });

  it('refuses projects from a newer app', () => {
    expect(readProject({ ...cup(), format: 99 })).toEqual({ ok: false, reason: 'too-new' });
  });

  it('refuses a damaged project with nothing good to fall back to', () => {
    expect(readProject({ ...cup(), tree: { version: 1, features: 'nope' } })).toEqual({
      ok: false,
      reason: 'damaged',
    });
    expect(readProject({ ...cup(), tree: { version: 1, features: [{ kind: 'dragon' }] } })).toEqual(
      {
        ok: false,
        reason: 'damaged',
      },
    );
  });

  it('falls back to the newest good undo step when the newest version is damaged', () => {
    const good = pencilCup();
    const r = readProject({
      ...cup(),
      tree: null,
      past: [emptyTree(), good],
      future: [emptyTree()],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project.tree).toEqual(good);
    expect(r.project.past).toEqual([emptyTree()]);
    expect(r.project.future).toEqual([]);
  });

  it('keeps a shape with a bad size so the child can fix or undo it', () => {
    const tree = { version: 1, features: [box({ size: { x: 0, y: 10, z: 10 } })] };
    const r = readProject({ ...cup(), tree });
    expect(r.ok && r.project.tree).toEqual(tree);
  });

  it('repairs missing or silly details', () => {
    const r = readProject(
      {
        format: 1,
        tree: pencilCup(),
        name: '',
        createdAt: -5,
        rev: 1.5,
        past: [null, 7, emptyTree()],
      },
      { now: 777 },
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project).toMatchObject({ name: DEFAULT_NAME, createdAt: 777, updatedAt: 777, rev: 0 });
    expect(r.project.past).toEqual([emptyTree()]);
    expect(r.project.future).toEqual([]);
    expect(r.project.id).toMatch(/\w+/);
  });

  it('trims an oversized history', () => {
    const many = Array.from({ length: MAX_UNDO + 10 }, () => emptyTree());
    const r = readProject({ ...cup(), past: many, future: many });
    expect(r.ok && r.project.past.length).toBe(MAX_UNDO);
    expect(r.ok && r.project.future.length).toBe(MAX_UNDO);
  });

  it('does not share objects with what it read', () => {
    const raw = JSON.parse(JSON.stringify(cup()));
    const r = readProject(raw, { keepId: true });
    raw.tree.features[0].position.x = 999;
    expect(r.ok && r.project.tree.features[0]?.position.x).toBe(0);
  });
});

describe('project files', () => {
  it('round-trips through a file as a new project', () => {
    const p = cup();
    p.past = [emptyTree()];
    const text = projectToFile(p);
    expect(text).not.toContain(p.id);
    const r = projectFromFile(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project.id).not.toBe(p.id);
    expect({ ...r.project, id: p.id }).toEqual(p);
  });

  it('refuses text that is not a Cadabra file', () => {
    expect(projectFromFile('not json {')).toEqual({ ok: false, reason: 'not-a-project' });
    expect(projectFromFile('{"format":1}')).toEqual({ ok: false, reason: 'not-a-project' });
    expect(projectFromFile('[1,2]')).toEqual({ ok: false, reason: 'not-a-project' });
  });

  it('makes safe file names', () => {
    expect(fileNameFor({ ...cup(), name: 'Robot/box: v2?' })).toBe('Robotbox v2.cadabra');
    expect(fileNameFor({ ...cup(), name: '???' })).toBe('build.cadabra');
    expect(fileNameFor({ ...cup(), name: 'Mañana' })).toBe('Mañana.cadabra');
  });
});
