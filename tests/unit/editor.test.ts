import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { box, emptyTree, type FeatureTree } from '../../src/model/featureTree';
import { ProjectEditor, type EditorDeps } from '../../src/project/editor';
import { newProject, readProject, type Project } from '../../src/project/project';

const tree = (n: number): FeatureTree => ({
  version: 1,
  features: Array.from({ length: n }, (_, i) => box({ id: `b${i}` })),
});

/** An in-memory database and journal, with switches to make saving fail or hang. */
function fakes() {
  const db = new Map<string, Project>();
  let journal: unknown = null;
  const state = { failPuts: false, puts: 0, logs: [] as unknown[], clock: 1000 };
  const gates: (() => void)[] = [];
  let holdPuts = false;
  const deps: EditorDeps = {
    put: async (p) => {
      state.puts++;
      if (holdPuts) await new Promise<void>((r) => gates.push(r));
      if (state.failPuts) throw new Error('disk full');
      db.set(p.id, structuredClone(p));
    },
    get: async (id) => db.get(id) ?? null,
    writeJournal: (p) => {
      journal = JSON.parse(JSON.stringify(p));
      return true;
    },
    readJournal: () => journal,
    log: (r) => state.logs.push(r),
    now: () => ++state.clock,
    retryMs: 50,
  };
  return {
    db,
    deps,
    state,
    journal: () => journal as Project | null,
    setJournal: (j: unknown) => (journal = j),
    hold: () => (holdPuts = true),
    release: () => {
      holdPuts = false;
      gates.splice(0).forEach((g) => g());
    },
  };
}

describe('project editor', () => {
  let f: ReturnType<typeof fakes>;
  beforeEach(() => (f = fakes()));
  afterEach(() => vi.useRealTimers());

  it('a new build is saved right away', async () => {
    const e = ProjectEditor.create({ name: 'Cup' }, f.deps);
    await e.flush();
    expect(f.db.get(e.project.id)?.name).toBe('Cup');
    expect(e.snapshot.saveStatus).toBe('saved');
  });

  it('every change is journaled before change() returns', () => {
    const e = ProjectEditor.create({}, f.deps);
    e.change(tree(1));
    expect(f.journal()?.tree).toEqual(tree(1));
    expect(f.journal()?.rev).toBe(1);
  });

  it('autosaves every change, with the undo history', async () => {
    const e = ProjectEditor.create({}, f.deps);
    e.change(tree(1));
    e.change(tree(2));
    await e.flush();
    const saved = f.db.get(e.project.id)!;
    expect(saved.tree).toEqual(tree(2));
    expect(saved.past).toEqual([emptyTree(), tree(1)]);
    expect(saved.rev).toBe(2);
  });

  it('a burst of changes during a slow save ends with the newest saved', async () => {
    const e = ProjectEditor.create({}, f.deps);
    await e.flush();
    f.hold();
    for (let i = 1; i <= 10; i++) e.change(tree(i));
    expect(e.snapshot.saveStatus).toBe('saving');
    f.release();
    await e.flush();
    expect(f.db.get(e.project.id)?.tree).toEqual(tree(10));
    // Not one save per change: the waiting ones are merged.
    expect(f.state.puts).toBeLessThan(5);
  });

  it('undo and redo survive closing and reopening', async () => {
    const e = ProjectEditor.create({}, f.deps);
    e.change(tree(1));
    e.change(tree(2));
    e.undo();
    await e.close();

    const r = await ProjectEditor.open(e.project.id, f.deps);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const again = r.editor;
    expect(again.tree).toEqual(tree(1));
    expect(again.snapshot.canRedo).toBe(true);
    again.redo();
    expect(again.tree).toEqual(tree(2));
    again.undo();
    again.undo();
    expect(again.tree).toEqual(emptyTree());
    expect(again.snapshot.canUndo).toBe(false);
  });

  it('undo with nothing to undo changes nothing', async () => {
    const e = ProjectEditor.create({}, f.deps);
    await e.flush();
    const rev = e.project.rev;
    e.undo();
    e.redo();
    e.change(emptyTree());
    expect(e.project.rev).toBe(rev);
  });

  it('tells listeners about changes', () => {
    const e = ProjectEditor.create({}, f.deps);
    const seen: number[] = [];
    e.subscribe((s) => seen.push(s.project.tree.features.length));
    e.change(tree(1));
    e.undo();
    expect(seen).toContain(1);
    expect(seen.at(-1)).toBe(0);
  });

  it('renames, with clean names', async () => {
    const e = ProjectEditor.create({}, f.deps);
    e.rename('  Robot\nbox ');
    await e.flush();
    expect(f.db.get(e.project.id)?.name).toBe('Robot box');
  });

  it('opens the journal copy when the app closed before the save finished', async () => {
    const e = ProjectEditor.create({}, f.deps);
    await e.flush();
    f.hold(); // the database save never completes...
    e.change(tree(3)); // ...but the journal has it
    // The app is killed here. Next launch:
    const g = fakes();
    g.db.set(e.project.id, f.db.get(e.project.id)!);
    g.setJournal(f.journal());
    const r = await ProjectEditor.open(e.project.id, g.deps);
    expect(r.ok && r.recovered).toBe(true);
    if (!r.ok) return;
    expect(r.editor.tree).toEqual(tree(3));
    expect(r.editor.snapshot.canUndo).toBe(true);
    await r.editor.flush();
    expect(g.db.get(e.project.id)?.tree).toEqual(tree(3)); // and now it is saved
  });

  it('ignores an older journal copy, and a journal for another build', async () => {
    const e = ProjectEditor.create({}, f.deps);
    e.change(tree(1));
    const old = f.journal();
    e.change(tree(2));
    await e.flush();
    f.setJournal(old);
    let r = await ProjectEditor.open(e.project.id, f.deps);
    expect(r.ok && r.editor.tree).toEqual(tree(2));

    f.setJournal({ ...newProject({ tree: tree(5) }), rev: 99 });
    r = await ProjectEditor.open(e.project.id, f.deps);
    expect(r.ok && r.editor.tree).toEqual(tree(2));
  });

  it('recovers a build that only ever reached the journal', async () => {
    const p = { ...newProject({ tree: tree(2) }), rev: 4 };
    f.setJournal(JSON.parse(JSON.stringify(p)));
    const r = await ProjectEditor.open(p.id, f.deps);
    expect(r.ok && r.editor.tree).toEqual(tree(2));
    await (r.ok && r.editor.flush());
    expect(f.db.has(p.id)).toBe(true);
  });

  it('reports a missing build, and a damaged one, without throwing', async () => {
    expect(await ProjectEditor.open('nope', f.deps)).toEqual({ ok: false, reason: 'missing' });
    f.deps.get = () => Promise.reject(new Error('cannot read'));
    expect(await ProjectEditor.open('nope', f.deps)).toEqual({ ok: false, reason: 'damaged' });
    expect(f.state.logs).toHaveLength(1);
  });

  it('a damaged saved copy is rescued by a good journal copy', async () => {
    const p = newProject({ tree: tree(1) });
    f.setJournal(JSON.parse(JSON.stringify(p)));
    f.deps.get = () => Promise.reject(new Error('cannot read'));
    const r = await ProjectEditor.open(p.id, f.deps);
    expect(r.ok && r.editor.tree).toEqual(tree(1));
  });

  it('a failed save is shown, logged once, and retried until it works', async () => {
    const e = ProjectEditor.create({}, f.deps);
    await e.flush();
    f.state.failPuts = true;
    e.change(tree(1));
    await e.flush();
    expect(e.snapshot.saveStatus).toBe('failed');
    e.change(tree(2)); // still failing
    await e.flush();
    expect(f.state.logs).toHaveLength(1);

    f.state.failPuts = false;
    await vi.waitFor(() => expect(e.snapshot.saveStatus).toBe('saved'), { timeout: 2000 });
    expect(f.db.get(e.project.id)?.tree).toEqual(tree(2));
  });

  it('after close, changes are ignored and nothing retries', async () => {
    const e = ProjectEditor.create({}, f.deps);
    await e.close();
    const puts = f.state.puts;
    e.change(tree(1));
    expect(e.tree).toEqual(emptyTree());
    expect(f.state.puts).toBe(puts);
  });

  it('the saved copy reads back cleanly', async () => {
    const e = ProjectEditor.create({ name: 'X' }, f.deps);
    e.change(tree(2));
    await e.flush();
    const r = readProject(JSON.parse(JSON.stringify(f.db.get(e.project.id))), { keepId: true });
    expect(r).toEqual({ ok: true, project: e.project });
  });
});
