// "Stick to a face" (Polish 1d): where a stuck shape goes and how it is turned, for every
// kind of face (box top and sides, a tube's round side at many angles, a tube top, a cone's
// slanted side, a ball, a turned box), 15° turns with contact always kept (no gap), holes
// pointing into the face, letters, "can't stick to itself", and one undo step per stick.
import { describe, expect, it } from 'vitest';
import {
  box,
  cone,
  cylinder,
  outline,
  sphere,
  text,
  type Feature,
  type FeatureTree,
  type Vec3,
} from '../../src/model/featureTree';
import {
  containsTest,
  featureCenter,
  positionForFrame,
  shapeFrame,
} from '../../src/model/geometry';
import { mulVec, rotOf, withRot, type Rot } from '../../src/model/rotation';
import {
  canStick,
  chooseStickHit,
  gridTurns,
  STICK_MARGIN_MM,
  STICK_NOTES,
  stickShape,
  type StickHit,
} from '../../src/model/stick';
import { letterBoxes } from '../../src/model/text';
import { ProjectEditor, type EditorDeps } from '../../src/project/editor';
import type { Project } from '../../src/project/project';

const IN = 25.4;
const tree = (...features: Feature[]): FeatureTree => ({ version: 1, features });
const len = (v: Vec3) => Math.hypot(v.x, v.y, v.z);
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const deg = (rad: number) => (rad * 180) / Math.PI;

/** A tap on a shape's surface, given in the shape's own frame. */
function hitOn(f: Feature, local: Vec3, normal: Vec3): StickHit {
  const fr = shapeFrame(f);
  const p = mulVec(fr.m, local);
  const n = mulVec(fr.m, normal);
  const l = len(n);
  return {
    point: { x: p.x + fr.t.x, y: p.y + fr.t.y, z: p.z + fr.t.z },
    normal: { x: n.x / l, y: n.y / l, z: n.z / l },
  };
}

function stick(t: FeatureTree, movingId: string, targetId: string, hit: StickHit) {
  const target = t.features.find((f) => f.id === targetId)!;
  const r = stickShape(t, movingId, hit, target, 'in');
  if (!r.ok) throw new Error(`stick failed: ${r.problem}`);
  return r.tree.features.find((f) => f.id === movingId)!;
}

/** Which way the shape's own up points now. */
function upOf(f: Feature): Vec3 {
  const m = shapeFrame(f).m;
  return { x: m[2], y: m[5], z: m[8] };
}
/** The shape's bottom middle, in the world. */
const bottomOf = (f: Feature) => shapeFrame(f).t;

/**
 * Does the solid really reach into the target? Points of the shape's bottom columns (every
 * letter of a word: all 9 of its columns) must have some part inside the target.
 */
function reaches(moving: Feature, target: Feature): boolean {
  const fr = shapeFrame(moving);
  const inTarget = containsTest(target, -0.01);
  const columnTouches = (x: number, y: number) => {
    for (let z = 0.01; z <= 6; z += 0.05) {
      const p = mulVec(fr.m, { x, y, z });
      if (inTarget({ x: p.x + fr.t.x, y: p.y + fr.t.y, z: p.z + fr.t.z })) return true;
    }
    return false;
  };
  if (moving.kind === 'text') {
    return letterBoxes(moving.text, moving.size).every((b) => {
      const w = b.x1 - b.x0;
      const h = b.y1 - b.y0;
      return [0.3, 0.5, 0.7].every((fx) =>
        [0.25, 0.5, 0.75].every((fy) => columnTouches(b.x0 + w * fx, b.y0 + h * fy)),
      );
    });
  }
  return columnTouches(0, 0);
}

describe('15° turns', () => {
  it('lists every turn made of 15° steps once', () => {
    const g = gridTurns();
    expect(g.length).toBeGreaterThan(5000);
    for (const t of g) {
      for (const a of ['x', 'y', 'z'] as const) expect(Math.abs(t.rot[a] % 15)).toBe(0);
    }
  });
});

describe('a box on a box', () => {
  const base = box({ id: 'base', size: { x: 2 * IN, y: 2 * IN, z: 2 * IN } });
  const cube = box({ id: 'cube', position: { x: 80, y: 0, z: 0 } });

  it('top: sits flush on the top, snapped to the ¼ in grid, not turned', () => {
    const t = tree(base, cube);
    const f = stick(
      t,
      'cube',
      'base',
      hitOn(base, { x: 7, y: 3, z: 2 * IN }, { x: 0, y: 0, z: 1 }),
    );
    expect(rotOf(f)).toBeNull();
    expect(f.position).toEqual({ x: IN / 4, y: 0, z: 2 * IN });
  });

  it('side: turned to face out, flush against the side, middle on the snapped spot', () => {
    const t = tree(base, cube);
    const f = stick(t, 'cube', 'base', hitOn(base, { x: IN, y: 3, z: 20 }, { x: 1, y: 0, z: 0 }));
    const up = upOf(f);
    expect(up.x).toBeCloseTo(1, 9);
    expect(bottomOf(f).x).toBeCloseTo(IN, 9);
    expect(bottomOf(f).y).toBeCloseTo(0, 9);
    expect(bottomOf(f).z).toBeCloseTo((3 * IN) / 4, 9);
    // Its back points up (letters on a wall read the right way up).
    const m = shapeFrame(f).m;
    expect(m[7]).toBeCloseTo(1, 9);
    // It overlaps nothing but touches the side all over.
    expect(featureCenter(f).x).toBeCloseTo(IN + IN / 2, 9);
  });

  it('every side of a turned box: exact and flush', () => {
    const turned = withRot(base, { x: 30, y: 0, z: 15 });
    const t = tree(turned, cube);
    const faces: [Vec3, Vec3][] = [
      [
        { x: IN, y: 0, z: IN },
        { x: 1, y: 0, z: 0 },
      ],
      [
        { x: -IN, y: 0, z: IN },
        { x: -1, y: 0, z: 0 },
      ],
      [
        { x: 0, y: IN, z: IN },
        { x: 0, y: 1, z: 0 },
      ],
      [
        { x: 0, y: -IN, z: IN },
        { x: 0, y: -1, z: 0 },
      ],
      [
        { x: 0, y: 0, z: 2 * IN },
        { x: 0, y: 0, z: 1 },
      ],
    ];
    for (const [p, n] of faces) {
      const hit = hitOn(turned, p, n);
      const f = stick(t, 'cube', 'base', hit);
      expect(dot(upOf(f), hit.normal)).toBeCloseTo(1, 9);
      expect(len(sub(bottomOf(f), hit.point))).toBeLessThan(1e-6);
    }
  });
});

describe('the round side of a tube', () => {
  const tube = cylinder({ id: 'tube', diameter: IN, height: 2 * IN });
  const cube = box({ id: 'cube', position: { x: 80, y: 0, z: 0 } });

  it('at many angles: the spot snaps to 15° around, up = the side normal there, a small sink', () => {
    const t = tree(tube, cube);
    for (let a = -180; a < 180; a += 7) {
      const rad = (a * Math.PI) / 180;
      const hit = hitOn(
        tube,
        { x: (IN / 2) * Math.cos(rad), y: (IN / 2) * Math.sin(rad), z: 30 },
        { x: Math.cos(rad), y: Math.sin(rad), z: 0 },
      );
      const f = stick(t, 'cube', 'tube', hit);
      const snapped = (Math.round(a / 15) * 15 * Math.PI) / 180;
      const want = { x: Math.cos(snapped), y: Math.sin(snapped), z: 0 };
      expect(dot(upOf(f), want)).toBeCloseTo(1, 9);
      // The contact spot on the tube, and the cube sunk in by the margin (plus a hair).
      const spot = { x: (IN / 2) * want.x, y: (IN / 2) * want.y, z: (5 * IN) / 4 };
      const depth = dot(sub(spot, bottomOf(f)), want);
      expect(depth).toBeGreaterThanOrEqual(STICK_MARGIN_MM - 1e-9);
      expect(depth).toBeLessThan(STICK_MARGIN_MM + 0.1);
      expect(reaches(f, tube)).toBe(true);
    }
  });

  it('the top of a tube: flush, not turned', () => {
    const t = tree(tube, cube);
    const f = stick(
      t,
      'cube',
      'tube',
      hitOn(tube, { x: 1, y: -2, z: 2 * IN }, { x: 0, y: 0, z: 1 }),
    );
    expect(rotOf(f)).toBeNull();
    expect(f.position).toEqual({ x: 0, y: 0, z: 2 * IN });
  });

  it('a tube lying down: still on its round side', () => {
    const lying = withRot(tube, { x: 90, y: 0, z: 0 });
    const t = tree(lying, cube);
    const hit = hitOn(lying, { x: IN / 2, y: 0, z: IN }, { x: 1, y: 0, z: 0 });
    const f = stick(t, 'cube', 'tube', hit);
    expect(dot(upOf(f), hit.normal)).toBeCloseTo(1, 9);
    expect(reaches(f, lying)).toBe(true);
  });
});

describe('a cone, a ball and drawn shapes', () => {
  const cube = box({ id: 'cube', position: { x: 80, y: 0, z: 0 } });

  it("a cone's slanted side: the nearest 15° turn, and still touching (no gap)", () => {
    const c = cone({ id: 'cone', bottomDiameter: 2 * IN, topDiameter: 0.5 * IN, height: 2 * IN });
    const t = tree(c, cube);
    for (let a = 0; a < 360; a += 20) {
      const rad = (a * Math.PI) / 180;
      const z = 25;
      const r = IN + ((0.25 * IN - IN) * z) / (2 * IN);
      const n = { x: 2 * IN * Math.cos(rad), y: 2 * IN * Math.sin(rad), z: IN - 0.25 * IN };
      const hit = hitOn(c, { x: r * Math.cos(rad), y: r * Math.sin(rad), z }, n);
      const f = stick(t, 'cube', 'cone', hit);
      const err = deg(Math.acos(Math.min(1, dot(upOf(f), hit.normal))));
      expect(err).toBeLessThan(10);
      expect(reaches(f, c)).toBe(true);
    }
  });

  it('a ball: the stuck shape points straight out from the middle and touches', () => {
    const ball = sphere({ id: 'ball', diameter: 2 * IN });
    const t = tree(ball, cube);
    for (const [x, y, z] of [
      [1, 0.3, 0.2],
      [-0.4, 0.7, 0.5],
      [0, 0, 1],
      [0.2, -0.9, -0.3],
    ] as const) {
      const l = Math.hypot(x, y, z);
      const n = { x: x / l, y: y / l, z: z / l };
      const hit = hitOn(ball, { x: n.x * IN, y: n.y * IN, z: IN + n.z * IN }, n);
      const f = stick(t, 'cube', 'ball', hit);
      const up = upOf(f);
      // The bottom middle is on the line from the ball's middle along the shape's up.
      const fromMiddle = sub(bottomOf(f), { x: 0, y: 0, z: IN });
      expect(len(fromMiddle)).toBeCloseTo(IN - STICK_MARGIN_MM, 1);
      expect(dot(fromMiddle, up) / len(fromMiddle)).toBeCloseTo(1, 9);
      expect(reaches(f, ball)).toBe(true);
    }
  });

  it("a drawn shape's top", () => {
    const d = outline({ id: 'd', shape: { type: 'circle', radius: 30 }, height: 10 });
    const t = tree(d, cube);
    const f = stick(t, 'cube', 'd', hitOn(d, { x: 5, y: 5, z: 10 }, { x: 0, y: 0, z: 1 }));
    expect(f.position).toEqual({ x: 6.35, y: 6.35, z: 10 });
  });

  it('a ball stuck onto a box sinks in a little (a single point would not join)', () => {
    const b = box({ id: 'b', size: { x: 50, y: 50, z: 20 } });
    const ball = sphere({ id: 'ball', position: { x: 90, y: 0, z: 0 } });
    const t = tree(b, ball);
    const f = stick(t, 'ball', 'b', hitOn(b, { x: 0, y: 0, z: 20 }, { x: 0, y: 0, z: 1 }));
    expect(f.position.z).toBeCloseTo(20 - STICK_MARGIN_MM, 1);
  });
});

describe('letters', () => {
  it('a word on a 3 in tube reads around the tube, and every letter reaches it', () => {
    const tube = cylinder({ id: 'tube', diameter: 3 * IN, height: 2 * IN });
    const word = text({ id: 'w', text: 'Hi', position: { x: 120, y: 0, z: 0 } });
    const t = tree(tube, word);
    const hit = hitOn(tube, { x: 0, y: -1.5 * IN, z: IN }, { x: 0, y: -1, z: 0 });
    const f = stick(t, 'w', 'tube', hit);
    const m = shapeFrame(f).m;
    expect(m[7]).toBeCloseTo(1, 9); // the letters' up is up
    expect(dot(upOf(f), { x: 0, y: -1, z: 0 })).toBeCloseTo(1, 9);
    expect(reaches(f, tube)).toBe(true);
  });

  it('on a thin tube the word turns to run along the tube, and still reaches it', () => {
    const tube = cylinder({ id: 'tube', diameter: IN, height: 3 * IN });
    const word = text({ id: 'w', text: 'Hi', position: { x: 120, y: 0, z: 0 } });
    const t = tree(tube, word);
    const hit = hitOn(tube, { x: 0, y: -IN / 2, z: 1.5 * IN }, { x: 0, y: -1, z: 0 });
    const f = stick(t, 'w', 'tube', hit);
    const m = shapeFrame(f).m;
    expect(Math.abs(m[6])).toBeCloseTo(1, 9); // reads along the tube (up or down)
    expect(reaches(f, tube)).toBe(true);
  });

  it("a long word doesn't fit on a small ball: a kind note, nothing changes", () => {
    const ball = sphere({ id: 'ball', diameter: IN });
    const word = text({ id: 'w', text: 'Wonderful', position: { x: 120, y: 0, z: 0 } });
    const t = tree(ball, word);
    const r = stickShape(
      t,
      'w',
      hitOn(ball, { x: 0, y: 0, z: IN }, { x: 0, y: 0, z: 1 }),
      ball,
      'in',
    );
    expect(r).toEqual({ ok: false, problem: 'no-fit' });
    expect(STICK_NOTES['no-fit']).toMatch(/doesn't fit/);
  });

  it('a word on a box top lies flat on it', () => {
    const b = box({ id: 'b', size: { x: 4 * IN, y: 2 * IN, z: IN / 2 } });
    const word = text({ id: 'w', text: 'Hi', position: { x: 160, y: 0, z: 0 } });
    const t = tree(b, word);
    const f = stick(t, 'w', 'b', hitOn(b, { x: 0, y: 0, z: IN / 2 }, { x: 0, y: 0, z: 1 }));
    expect(rotOf(f)).toBeNull();
    expect(f.position).toEqual({ x: 0, y: 0, z: IN / 2 });
  });
});

describe('holes', () => {
  it('a hole stuck to a tube side points into the tube and starts just outside it', () => {
    const tube = cylinder({ id: 'tube', diameter: 2 * IN, height: 2 * IN });
    const h = cylinder({
      id: 'h',
      mode: 'hole',
      diameter: IN / 2,
      height: IN / 2,
      position: { x: 90, y: 0, z: 0 },
    });
    const t = tree(tube, h);
    const hit = hitOn(tube, { x: IN, y: 0, z: IN }, { x: 1, y: 0, z: 0 });
    const f = stick(t, 'h', 'tube', hit);
    expect(dot(upOf(f), { x: -1, y: 0, z: 0 })).toBeCloseTo(1, 9);
    expect(bottomOf(f).x).toBeCloseTo(IN + STICK_MARGIN_MM, 1);
    // It reaches into the tube: its far end is inside.
    const far = { x: bottomOf(f).x - IN / 2, y: 0, z: IN };
    expect(containsTest(tube, -0.1)(far)).toBe(true);
  });

  it('a hole on a box top points down into it', () => {
    const b = box({ id: 'b', size: { x: 2 * IN, y: 2 * IN, z: IN } });
    const h = cylinder({
      id: 'h',
      mode: 'hole',
      diameter: IN / 2,
      height: IN / 2,
      position: { x: 90, y: 0, z: 0 },
    });
    const f = stick(tree(b, h), 'h', 'b', hitOn(b, { x: 0, y: 0, z: IN }, { x: 0, y: 0, z: 1 }));
    expect(upOf(f).z).toBeCloseTo(-1, 9);
    // Its lowest point is its far end, half an inch less the margin below the top.
    expect(f.position.z).toBeCloseTo(IN + STICK_MARGIN_MM - IN / 2, 6);
  });

  it('a ball hole makes a dent: its middle on the face', () => {
    const b = box({ id: 'b', size: { x: 2 * IN, y: 2 * IN, z: IN } });
    const h = sphere({ id: 'h', mode: 'hole', diameter: IN / 2, position: { x: 90, y: 0, z: 0 } });
    const f = stick(tree(b, h), 'h', 'b', hitOn(b, { x: 0, y: 0, z: IN }, { x: 0, y: 0, z: 1 }));
    expect(featureCenter(f).z).toBeCloseTo(IN, 6);
  });
});

describe('which tap counts', () => {
  const tube = cylinder({ id: 'tube', diameter: IN, height: IN });
  const cube = box({ id: 'cube', position: { x: 60, y: 0, z: 0 } });

  it("can't stick to itself; the tap goes to the shape behind it", () => {
    const t = tree(tube, cube);
    const onCube = { point: { x: 60 - IN / 2, y: 0, z: 10 }, normal: { x: -1, y: 0, z: 0 } };
    expect(chooseStickHit(t, 'cube', [onCube])).toBe('self');
    const onTube = { point: { x: IN / 2, y: 0, z: 10 }, normal: { x: 1, y: 0, z: 0 } };
    const r = chooseStickHit(t, 'cube', [onCube, onTube]);
    expect(r !== null && typeof r === 'object' && r.target.id).toBe('tube');
    expect(stickShape(t, 'cube', onTube, cube, 'in')).toEqual({ ok: false, problem: 'self' });
    expect(chooseStickHit(t, 'cube', [])).toBeNull();
  });

  it('only one shape: nothing to stick to', () => {
    expect(canStick(tree(cube), 'cube')).toBe(false);
    expect(canStick(tree(cube, { ...tube, mode: 'hole' }), 'cube')).toBe(false);
    expect(canStick(tree(cube, tube), 'cube')).toBe(true);
    expect(STICK_NOTES['only-one']).toMatch(/another shape/);
  });

  it('a stick only changes position and turn', () => {
    const t = tree(tube, { ...cube, color: 'pink', name: 'Cubey' });
    const f = stick(t, 'cube', 'tube', {
      point: { x: IN / 2, y: 0, z: 10 },
      normal: { x: 1, y: 0, z: 0 },
    });
    const { position, rot, ...rest } = f as Feature & { rot?: Rot };
    const { position: p0, ...rest0 } = t.features[1]!;
    expect(rest).toEqual(rest0);
    expect(position).not.toEqual(p0);
    expect(rot).toBeDefined();
  });

  it('positionForFrame is the opposite of shapeFrame', () => {
    for (const f of [
      box({ rot: { x: 30, y: 45, z: 15 } }),
      text({ rot: { x: 90, y: 0, z: 60 } }),
      cone({ rot: { x: -75, y: 0, z: 0 } }),
    ]) {
      const t = { x: 3, y: -4, z: 5 };
      const g = { ...f, position: positionForFrame(f, t) };
      expect(len(sub(shapeFrame(g).t, t))).toBeLessThan(1e-9);
    }
  });
});

describe('one undo step, saved', () => {
  it('a stick is one change; Undo puts the shape back', async () => {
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
    const tube = cylinder({ id: 'tube', diameter: IN, height: IN });
    const cube = box({ id: 'cube', position: { x: 60, y: 0, z: 0 } });
    const e = ProjectEditor.create({ name: 'Sticky', tree: tree(tube, cube) }, deps);
    const hit = { point: { x: IN / 2, y: 0, z: 10 }, normal: { x: 1, y: 0, z: 0 } };
    const r = stickShape(e.tree, 'cube', hit, tube, 'in');
    if (!r.ok) throw new Error(r.problem);
    e.change(r.tree);
    const stuck = e.tree.features[1]!;
    expect((journal as Project).tree.features[1]).toEqual(stuck);
    await e.flush();
    expect(db.get(e.project.id)?.tree.features[1]).toEqual(stuck);
    e.undo();
    expect(e.tree.features[1]).toEqual(cube);
    expect(e.snapshot.canUndo).toBe(false);
    e.redo();
    expect(e.tree.features[1]).toEqual(stuck);
  });
});
