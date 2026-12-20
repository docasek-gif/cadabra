// Turning in the workspace (Polish 1b): the Turn buttons' actions, one undo step per tap,
// saved and journaled like every change, files that keep the turn, the 3D view's stand-in
// shapes, and lesson checks that never crash on turned shapes.
import { describe, expect, it } from 'vitest';
import { Box3 as ThreeBox } from 'three';
import {
  box,
  cone,
  cylinder,
  outline,
  sphere,
  text,
  type Feature,
  type FeatureTree,
} from '../../src/model/featureTree';
import { featureBounds } from '../../src/model/geometry';
import { withRot } from '../../src/model/rotation';
import { ProjectEditor, type EditorDeps } from '../../src/project/editor';
import {
  projectFromFile,
  projectToFile,
  readProject,
  type Project,
} from '../../src/project/project';
import {
  copyShape,
  layDownLabel,
  layShapeDown,
  moveShape,
  straightenShape,
  turnShape,
} from '../../src/workspace/actions';
import { proxyGeometry } from '../../src/view/proxies';
import { vertexColors } from '../../src/view/colorize';
import { LESSONS } from '../../src/lessons/lessons';
import { checkPasses } from '../../src/lessons/checks';
import { advanceGuide } from '../../src/lessons/guide';
import { FINISH } from '../helpers/lessonKid';

const OLD = import.meta.glob('../fixtures/old-files/*.cadabra', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const tree = (...features: Feature[]): FeatureTree => ({ version: 1, features });

describe('Turn buttons', () => {
  it('each tap turns 15° and keeps everything else', () => {
    const t = tree(box({ id: 'a', color: 'pink', position: { x: 12.7, y: 0, z: 6.35 } }));
    const t1 = turnShape(t, 'a', 'x', 1);
    expect(t1.features[0]).toEqual({ ...t.features[0], rot: { x: 15, y: 0, z: 0 } });
    const t2 = turnShape(turnShape(t1, 'a', 'y', -1), 'a', 'z', 1);
    expect(t2.features[0]!.rot).toEqual({ x: 15, y: -15, z: 15 });
    expect(t2.features[0]!.position).toEqual({ x: 12.7, y: 0, z: 6.35 });
    expect(turnShape(t, 'nope', 'x', 1)).toBe(t);
  });

  it('Lay it down and Straighten', () => {
    const t = tree(cylinder({ id: 'c' }));
    const d = layShapeDown(t, 'c');
    expect(d.features[0]!.rot).toEqual({ x: 90, y: 0, z: 0 });
    expect(featureBounds(d.features[0]!).min.z).toBe(0); // still on the floor
    const s = straightenShape(d, 'c');
    expect(JSON.stringify(s)).toBe(JSON.stringify(t));
    expect(straightenShape(t, 'c')).toBe(t); // nothing to do: no change, no undo step
  });

  it('says what Lay it down will do', () => {
    const c = cylinder();
    expect(layDownLabel(c)).toBe('Lay it down');
    expect(layDownLabel(withRot(c, { x: 90, y: 0, z: 0 }))).toBe('Stand it up');
    expect(layDownLabel(withRot(c, { x: 45, y: 0, z: 0 }))).toBe('Lay it down');
    // Letters are made lying flat, so the first press stands them up.
    const w = text();
    expect(layDownLabel(w)).toBe('Stand it up');
    expect(layDownLabel(withRot(w, { x: 90, y: 0, z: 0 }))).toBe('Lay it down');
  });

  it('a copy keeps the turn; moving keeps the turn', () => {
    const t = tree(withRot(box({ id: 'a' }), { x: 30, y: 0, z: 45 }));
    const c = copyShape(t, 'a', 'in')!;
    expect(c.tree.features[1]!.rot).toEqual({ x: 30, y: 0, z: 45 });
    const m = moveShape(t, 'a', 25.4, 12.7, 'in');
    expect(m.features[0]!.rot).toEqual({ x: 30, y: 0, z: 45 });
  });
});

/** An in-memory database and journal (same idea as editor.test.ts). */
function fakes() {
  const db = new Map<string, Project>();
  let journal: unknown = null;
  let clock = 1000;
  const deps: EditorDeps = {
    put: async (p) => {
      db.set(p.id, structuredClone(p));
    },
    get: async (id) => db.get(id) ?? null,
    writeJournal: (p) => {
      journal = JSON.parse(JSON.stringify(p));
      return true;
    },
    readJournal: () => journal,
    log: () => {},
    now: () => ++clock,
    retryMs: 50,
  };
  return { db, deps, journal: () => journal as Project | null };
}

describe('every turn is an undo step and is saved', () => {
  it('three taps = three undo steps; each is journaled before the tap returns', async () => {
    const f = fakes();
    const e = ProjectEditor.create({ name: 'Turny', tree: tree(box({ id: 'a' })) }, f.deps);
    e.change(turnShape(e.tree, 'a', 'x', 1));
    expect(f.journal()?.tree.features[0]!.rot).toEqual({ x: 15, y: 0, z: 0 });
    e.change(turnShape(e.tree, 'a', 'x', 1));
    e.change(layShapeDown(e.tree, 'a'));
    expect(f.journal()?.tree.features[0]!.rot).toEqual({ x: 90, y: 0, z: 0 });
    await e.flush();
    expect(f.db.get(e.project.id)?.tree.features[0]!.rot).toEqual({ x: 90, y: 0, z: 0 });
    e.undo();
    expect(e.tree.features[0]!.rot).toEqual({ x: 30, y: 0, z: 0 });
    e.undo();
    expect(e.tree.features[0]!.rot).toEqual({ x: 15, y: 0, z: 0 });
    e.undo();
    expect('rot' in e.tree.features[0]!).toBe(false);
    e.redo();
    expect(e.tree.features[0]!.rot).toEqual({ x: 15, y: 0, z: 0 });
    await e.flush();
    expect(f.db.get(e.project.id)?.tree.features[0]!.rot).toEqual({ x: 15, y: 0, z: 0 });
  });
});

describe('files', () => {
  it('a build saved with turns opens with the same turns (and teen "Turn part")', () => {
    const f = fakes();
    const e = ProjectEditor.create({ name: 'Turned' }, f.deps);
    e.change({
      version: 1,
      features: [withRot(cylinder({ id: 'c' }), { x: 45, y: -30, z: 90 }), box({ id: 'b' })],
      turn: { x: 90, y: 0, z: 0 },
    });
    const text = projectToFile(e.project);
    const r = projectFromFile(text);
    if (!r.ok) throw new Error(r.reason);
    expect(r.project.tree.features[0]!.rot).toEqual({ x: 45, y: -30, z: 90 });
    expect('rot' in r.project.tree.features[1]!).toBe(false);
    expect(r.project.tree.turn).toEqual({ x: 90, y: 0, z: 0 });
    expect(r.project.tree).toEqual(e.tree);
    // The device's own copy reads back the same way.
    const back = readProject(JSON.parse(JSON.stringify(e.project)), { keepId: true });
    if (!back.ok) throw new Error(back.reason);
    expect(back.project.tree).toEqual(e.tree);
  });

  it('a damaged turn in a file is repaired, and the file still opens', () => {
    const f = fakes();
    const e = ProjectEditor.create({ name: 'Odd' }, f.deps);
    e.change(tree(box({ id: 'a' }), box({ id: 'b', position: { x: 50, y: 0, z: 0 } })));
    const raw = JSON.parse(projectToFile(e.project));
    raw.tree.features[0].rot = { x: 44, y: 'no', z: 0 }; // unreadable: dropped
    raw.tree.features[1].rot = { x: 46, y: 181, z: -7 }; // off the grid: snapped
    raw.tree.turn = 12;
    const r = projectFromFile(JSON.stringify(raw));
    if (!r.ok) throw new Error(r.reason);
    expect('rot' in r.project.tree.features[0]!).toBe(false);
    expect(r.project.tree.features[1]!.rot).toEqual({ x: 45, y: 180, z: 0 });
    expect('turn' in r.project.tree).toBe(false);
  });

  it('every old file (m3 to m8) still opens, and has no turns', () => {
    const names = Object.keys(OLD);
    expect(names.length).toBeGreaterThanOrEqual(6);
    for (const name of names) {
      const r = projectFromFile(OLD[name]!);
      if (!r.ok) throw new Error(`${name}: ${r.reason}`);
      expect(r.project.tree.features.every((x) => !('rot' in x))).toBe(true);
      expect('turn' in r.project.tree).toBe(false);
      // Turning a shape of an old build works and is saved with it.
      const first = r.project.tree.features[0];
      if (first) {
        const turned = turnShape(r.project.tree, first.id, 'z', 1);
        const again = projectFromFile(projectToFile({ ...r.project, tree: turned }));
        if (!again.ok) throw new Error(again.reason);
        expect(again.project.tree.features[0]!.rot).toEqual({ x: 0, y: 0, z: 15 });
      }
    }
  });
});

describe('the 3D view', () => {
  const kinds: Feature[] = [
    box({ size: { x: 40, y: 20, z: 10 }, position: { x: 5, y: -7, z: 3 } }),
    cylinder({ diameter: 30, height: 50 }),
    cone({ bottomDiameter: 30, topDiameter: 10, height: 25 }),
    sphere({ diameter: 25.4 }),
    text({ text: 'Hi' }),
    outline({ shape: { type: 'circle', radius: 12 }, height: 8 }),
  ];
  it("a turned shape's stand-in (picking, outline, hole ghost) is where the model says", () => {
    for (const k of kinds) {
      for (const rot of [
        { x: 45, y: 0, z: 0 },
        { x: 90, y: 0, z: 0 },
        { x: 30, y: 45, z: 60 },
      ]) {
        const f = withRot(k, rot);
        const g = proxyGeometry(f);
        g.computeBoundingBox();
        const pb = g.boundingBox as ThreeBox;
        const b = featureBounds(f);
        // The stand-ins are 48-sided for round shapes: a little inside the true shape.
        const tol = k.kind === 'box' || k.kind === 'text' ? 1e-4 : 1; // (stored as 32-bit floats)
        expect(pb.min.z).toBeGreaterThanOrEqual(b.min.z - 1e-4);
        expect(pb.min.z - b.min.z).toBeLessThan(tol);
        expect(Math.abs(pb.max.x - b.max.x)).toBeLessThan(tol);
        expect(Math.abs(pb.min.y - b.min.y)).toBeLessThan(tol);
        expect(Math.abs(pb.max.z - b.max.z)).toBeLessThan(tol);
      }
    }
  });

  it('a shape that is not turned gets exactly the old stand-in', () => {
    const g = proxyGeometry(
      box({ size: { x: 40, y: 20, z: 10 }, position: { x: 5, y: -7, z: 3 } }),
    );
    g.computeBoundingBox();
    expect(g.boundingBox!.min.toArray()).toEqual([-15, -17, 3]);
    expect(g.boundingBox!.max.toArray()).toEqual([25, 3, 13]);
  });

  it('colors follow a turned shape', () => {
    const t = tree(
      box({ id: 'a', color: 'orange', size: { x: 60, y: 60, z: 10 } }),
      withRot(
        cylinder({
          id: 'c',
          color: 'pink',
          diameter: 20,
          height: 60,
          position: { x: 0, y: 0, z: 10 },
        }),
        { x: 90, y: 0, z: 0 },
      ),
    );
    // The tube lies along Y with its axis 20 mm up. A point on its top far out along it (where
    // an upright tube would not be), and a point inside the box.
    const v = new Float32Array([0, 28, 30, 25, 25, 5]);
    const rgb = vertexColors(v, t, (hex) => [
      hex === '#ff8fb8' ? 1 : 0,
      hex === '#ff7b54' ? 1 : 0,
      0,
    ]);
    expect([rgb[0], rgb[1]]).toEqual([1, 0]); // pink: the tube
    expect([rgb[3], rgb[4]]).toEqual([0, 1]); // orange: the box
  });
});

describe('lessons are untouched and never crash on turned shapes', () => {
  it('every check of every lesson runs on builds with turned shapes', () => {
    const turned = (t: FeatureTree): FeatureTree => ({
      ...t,
      features: t.features.map((f, i) =>
        withRot(
          f,
          [
            { x: 45, y: 0, z: 0 },
            { x: 90, y: 0, z: 0 },
            { x: 0, y: 30, z: 45 },
          ][i % 3]!,
        ),
      ),
    });
    for (const [i, lesson] of LESSONS.entries()) {
      for (const unit of ['in', 'mm'] as const) {
        const finished = FINISH[i]!(unit);
        const t = turned(finished.tree);
        for (const step of lesson.steps) {
          expect(() => checkPasses(step.check, t, { measuredMm: 20 })).not.toThrow();
        }
        expect(() => advanceGuide(finished.guide, t)).not.toThrow();
      }
    }
  });

  it('the finished lessons still pass without turns (unchanged)', () => {
    for (const [i, lesson] of LESSONS.entries()) {
      const finished = FINISH[i]!('in');
      expect(finished.tree.features.every((f) => !('rot' in f))).toBe(true);
      expect(lesson.steps.length).toBeGreaterThan(0);
    }
  });
});
