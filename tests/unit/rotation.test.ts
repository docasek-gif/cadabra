// @vitest-environment node
// Turning shapes (Polish 1b): the angle maths, the 15° grid, "Lay it down", repair of
// damaged turns, and the one shared placement rule (turned about the middle, lowest point
// kept where the bottom was) used for bounds, containment, colors and the checks.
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
  featureBounds,
  featureCenter,
  featureContains,
  shapeFrame,
  solidAt,
  stepRow,
  withSize,
} from '../../src/model/geometry';
import {
  cleanRot,
  cosSinDeg,
  formatDeg,
  isRotated,
  layDown,
  mulVec,
  nextQuarter,
  normalizeDeg,
  rotIsValid,
  rotMatrix,
  rotOf,
  snapDeg,
  stepRot,
  straighten,
  turnTree,
  upAfter,
  withRot,
  withoutTurn,
  type Rot,
} from '../../src/model/rotation';
import { textInkBox } from '../../src/model/text';
import { arcThrough } from '../../src/model/outline';
import { repairTree } from '../../src/model/repair';
import { validateTree } from '../../src/model/validate';

describe('angles', () => {
  it('normalizes into (−180, 180] and never gives −0', () => {
    expect(normalizeDeg(0)).toBe(0);
    expect(Object.is(normalizeDeg(-0), 0)).toBe(true);
    expect(Object.is(normalizeDeg(-360), 0)).toBe(true);
    expect(normalizeDeg(180)).toBe(180);
    expect(normalizeDeg(-180)).toBe(180);
    expect(normalizeDeg(195)).toBe(-165);
    expect(normalizeDeg(-195)).toBe(165);
    expect(normalizeDeg(720 + 45)).toBe(45);
  });

  it('snaps to the 15° grid', () => {
    expect(snapDeg(7)).toBe(0);
    expect(snapDeg(8)).toBe(15);
    expect(snapDeg(-22)).toBe(-15);
    expect(snapDeg(-23)).toBe(-30);
    expect(snapDeg(359)).toBe(0);
    expect(snapDeg(-179)).toBe(180);
  });

  it('cos and sin are exact at quarter turns', () => {
    expect(cosSinDeg(90)).toEqual([0, 1]);
    expect(cosSinDeg(-90)).toEqual([0, -1]);
    expect(cosSinDeg(180)).toEqual([-1, 0]);
    expect(cosSinDeg(-180)).toEqual([-1, 0]);
    expect(cosSinDeg(360)).toEqual([1, 0]);
    const [c, s] = cosSinDeg(45);
    expect(c).toBeCloseTo(Math.SQRT1_2, 15);
    expect(s).toBeCloseTo(Math.SQRT1_2, 15);
  });

  it('shows angles simply', () => {
    expect(formatDeg(45)).toBe('45°');
    expect(formatDeg(-90)).toBe('−90°');
    expect(formatDeg(0)).toBe('0°');
  });
});

describe('the turn matrix', () => {
  it('is a proper rotation for every 15° step', () => {
    for (let a = -165; a <= 180; a += 15) {
      for (const r of [
        { x: a, y: 0, z: 0 },
        { x: 0, y: a, z: 0 },
        { x: 0, y: 0, z: a },
        { x: a, y: -a, z: a / 3 },
      ]) {
        const m = rotMatrix(r);
        // Columns are unit length and at right angles; determinant +1.
        const col = (j: number) => ({ x: m[j]!, y: m[3 + j]!, z: m[6 + j]! });
        const d = (u: Vec3, v: Vec3) => u.x * v.x + u.y * v.y + u.z * v.z;
        for (let i = 0; i < 3; i++)
          for (let j = 0; j < 3; j++) expect(d(col(i), col(j))).toBeCloseTo(i === j ? 1 : 0, 12);
        const det =
          m[0] * (m[4] * m[8] - m[5] * m[7]) -
          m[1] * (m[3] * m[8] - m[5] * m[6]) +
          m[2] * (m[3] * m[7] - m[4] * m[6]);
        expect(det).toBeCloseTo(1, 12);
      }
    }
  });

  it('tips the top toward the front (−Y), rolls it right (+X), spins counter-clockwise', () => {
    const up = { x: 0, y: 0, z: 1 };
    expect(mulVec(rotMatrix({ x: 90, y: 0, z: 0 }), up)).toEqual({ x: 0, y: -1, z: 0 });
    expect(mulVec(rotMatrix({ x: 0, y: 90, z: 0 }), up)).toEqual({ x: 1, y: 0, z: 0 });
    const ex = mulVec(rotMatrix({ x: 0, y: 0, z: 90 }), { x: 1, y: 0, z: 0 });
    expect(ex.x).toBeCloseTo(0, 15);
    expect(ex.y).toBe(1);
  });

  it('applies x first, then y, then z', () => {
    // Tip forward 90 (top → −Y), then spin 90 (−Y → +X).
    const u = upAfter({ x: 90, y: 0, z: 90 });
    expect(u.x).toBeCloseTo(1, 12);
    expect(u.y).toBeCloseTo(0, 12);
    expect(u.z).toBeCloseTo(0, 12);
  });
});

describe('storing a turn', () => {
  it('missing means not turned; all zero removes the field', () => {
    const b = box();
    expect('rot' in b).toBe(false);
    expect(isRotated(b)).toBe(false);
    const t = withRot(b, { x: 45, y: 0, z: 0 });
    expect(t.rot).toEqual({ x: 45, y: 0, z: 0 });
    const back = withRot(t, { x: 0, y: 0, z: 0 });
    expect('rot' in back).toBe(false);
    expect(JSON.stringify(back)).toBe(JSON.stringify(b));
  });

  it('each tap is 15°, and it goes round past 180', () => {
    let f: Feature = box();
    for (let i = 0; i < 12; i++) f = stepRot(f, 'x', 1);
    expect(f.rot).toEqual({ x: 180, y: 0, z: 0 });
    f = stepRot(f, 'x', 1);
    expect(f.rot).toEqual({ x: -165, y: 0, z: 0 });
    for (let i = 0; i < 11; i++) f = stepRot(f, 'x', 1);
    expect('rot' in f).toBe(false);
    f = stepRot(box(), 'z', -1);
    expect(f.rot).toEqual({ x: 0, y: 0, z: -15 });
    // Off the grid (a hand-edited file): the next grid line.
    expect(stepRot(box({ rot: { x: 10, y: 0, z: 0 } }), 'x', 1).rot?.x).toBe(15);
    expect('rot' in stepRot(box({ rot: { x: 10, y: 0, z: 0 } }), 'x', -1)).toBe(false);
  });

  it('"Lay it down" goes to the next quarter turn, four times round', () => {
    expect(nextQuarter(0)).toBe(90);
    expect(nextQuarter(45)).toBe(90);
    expect(nextQuarter(90)).toBe(180);
    expect(nextQuarter(180)).toBe(-90);
    expect(nextQuarter(-90)).toBe(0);
    expect(nextQuarter(-135)).toBe(-90);
    let f: Feature = cylinder({ rot: { x: 0, y: 0, z: 30 } });
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      f = layDown(f);
      seen.push(rotOf(f)?.x ?? 0);
    }
    expect(seen).toEqual([90, 180, -90, 0]);
    expect(f.rot).toEqual({ x: 0, y: 0, z: 30 }); // the spin is kept
  });

  it('Straighten removes the turn', () => {
    expect('rot' in straighten(box({ rot: { x: 30, y: 45, z: 60 } }))).toBe(false);
  });

  it('a damaged turn is repaired: dropped or snapped, never refused', () => {
    expect(cleanRot(null)).toBeNull();
    expect(cleanRot('45')).toBeNull();
    expect(cleanRot([45, 0, 0])).toBeNull();
    expect(cleanRot({ x: NaN, y: 0, z: 0 })).toBeNull();
    expect(cleanRot({ x: '45', y: 0, z: 0 })).toBeNull();
    expect(cleanRot({ x: 0, y: 0, z: 0 })).toBeNull();
    expect(cleanRot({ x: 44 })).toEqual({ x: 45, y: 0, z: 0 });
    expect(cleanRot({ x: 1e9, y: -200, z: 7.4 })).toEqual({ x: -75, y: 165, z: 0 });
    const tree = {
      version: 1,
      features: [
        box({ id: 'a', rot: { x: 44, y: 0, z: 0 } }),
        { ...box({ id: 'b' }), rot: { x: 'no' } },
        { ...box({ id: 'c' }), rot: { x: 0, y: 0, z: 0 } },
      ],
      turn: { x: 91, y: 0, z: 0 },
    } as unknown as FeatureTree;
    const r = repairTree(structuredClone(tree));
    expect(r.features[0]!.rot).toEqual({ x: 45, y: 0, z: 0 });
    expect('rot' in r.features[1]!).toBe(false);
    expect('rot' in r.features[2]!).toBe(false);
    expect(r.turn).toEqual({ x: 90, y: 0, z: 0 });
    const bad = repairTree({ version: 1, features: [], turn: 'x' } as unknown as FeatureTree);
    expect('turn' in bad).toBe(false);
  });

  it('validation checks a turn like every other number', () => {
    expect(rotIsValid({ x: 0, y: 15, z: -30 })).toBe(true);
    expect(rotIsValid({ x: 0, y: 15 })).toBe(false);
    expect(rotIsValid({ x: Infinity, y: 0, z: 0 })).toBe(false);
    expect(rotIsValid({ x: 400, y: 0, z: 0 })).toBe(false);
    const ok: FeatureTree = {
      version: 1,
      features: [box({ id: 'a', rot: { x: 45, y: 0, z: 0 } })],
    };
    expect(validateTree(ok)).toEqual([]);
    const bad = {
      version: 1,
      features: [{ ...box({ id: 'a' }), rot: { x: 'q', y: 0, z: 0 } }],
    } as unknown as FeatureTree;
    const e = validateTree(bad);
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ featureId: 'a', code: 'not-a-number' });
    // Still a usable tree (the file opens and the turn is repaired), not a broken shape.
    expect(e[0]!.code).not.toBe('bad-shape');
    const badTurn = { version: 1, features: [], turn: { x: NaN } } as unknown as FeatureTree;
    expect(validateTree(badTurn)[0]).toMatchObject({ featureId: '', code: 'not-a-number' });
  });

  it('teen "Turn part" uses the same steps on the tree', () => {
    const t: FeatureTree = { version: 1, features: [] };
    const a = turnTree(t, (v) => stepRot(v, 'y', 1));
    expect(a.turn).toEqual({ x: 0, y: 15, z: 0 });
    const b = turnTree(a, layDown);
    expect(b.turn).toEqual({ x: 90, y: 15, z: 0 });
    const c = turnTree(b, straighten);
    expect('turn' in c).toBe(false);
    expect(withoutTurn(t)).toBe(t); // nothing to take away: the same object
    expect('turn' in withoutTurn(b)).toBe(false);
  });
});

// --- Placement ------------------------------------------------------------------------

/** Points on the surface of the unturned shape, in its own frame (bottom middle at 0). */
function localPoints(f: Feature): Vec3[] {
  const pts: Vec3[] = [];
  const ring = (r: number, z: number, n = 720) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push({ x: r * Math.cos(a), y: r * Math.sin(a), z });
    }
  };
  switch (f.kind) {
    case 'box':
      for (const x of [-1, 1])
        for (const y of [-1, 1])
          for (const z of [0, 1])
            pts.push({ x: (x * f.size.x) / 2, y: (y * f.size.y) / 2, z: z * f.size.z });
      break;
    case 'cylinder':
      ring(f.diameter / 2, 0);
      ring(f.diameter / 2, f.height);
      break;
    case 'cone':
      ring(f.bottomDiameter / 2, 0);
      if (f.topDiameter > 0) ring(f.topDiameter / 2, f.height);
      else pts.push({ x: 0, y: 0, z: f.height });
      break;
    case 'sphere': {
      const r = f.diameter / 2;
      for (let i = 0; i < 4000; i++) {
        const z = 1 - (2 * (i + 0.5)) / 4000;
        const rr = Math.sqrt(1 - z * z);
        const a = i * 2.399963229728653;
        pts.push({ x: r * rr * Math.cos(a), y: r * rr * Math.sin(a), z: r + r * z });
      }
      break;
    }
    case 'text': {
      const ink = textInkBox(f.text, f.size);
      for (const x of [-ink.halfWidth, ink.halfWidth])
        for (const y of [ink.minY, ink.maxY])
          for (const z of [0, f.thickness]) pts.push({ x, y, z });
      break;
    }
    case 'outline': {
      // The outline itself: its corners, and points every 0.25° along each arc.
      const flat: [number, number][] = [];
      if (f.shape.type === 'circle') {
        for (let i = 0; i < 1440; i++) {
          const a = (i / 1440) * Math.PI * 2;
          flat.push([f.shape.radius * Math.cos(a), f.shape.radius * Math.sin(a)]);
        }
      } else {
        let from = f.shape.start;
        flat.push(from);
        for (const seg of f.shape.segs) {
          const arc = seg.t === 'curve' ? arcThrough(from, seg.via, seg.to) : null;
          if (arc) {
            const n = Math.ceil((Math.abs(arc.sweep) * 180) / Math.PI / 0.25);
            for (let i = 1; i < n; i++) {
              const a = arc.a0 + (arc.sweep * i) / n;
              flat.push([arc.cx + arc.r * Math.cos(a), arc.cy + arc.r * Math.sin(a)]);
            }
          }
          flat.push(seg.to);
          from = seg.to;
        }
      }
      for (const [x, y] of flat) for (const z of [0, f.height]) pts.push({ x, y, z });
      break;
    }
  }
  return pts;
}

function worldPoints(f: Feature): Vec3[] {
  const { m, t } = shapeFrame(f);
  return localPoints(f).map((q) => {
    const w = mulVec(m, q);
    return { x: w.x + t.x, y: w.y + t.y, z: w.z + t.z };
  });
}

const SHAPES: Feature[] = [
  box({ size: { x: 40, y: 20, z: 10 }, position: { x: 5, y: -7, z: 0 } }),
  cylinder({ diameter: 30, height: 50, position: { x: -12, y: 3, z: 6.35 } }),
  cone({ bottomDiameter: 30, topDiameter: 10, height: 25, position: { x: 0, y: 0, z: 0 } }),
  cone({ bottomDiameter: 20, topDiameter: 0, height: 40, position: { x: 0, y: 0, z: 0 } }),
  cone({ bottomDiameter: 0, topDiameter: 22, height: 15, position: { x: 2, y: 2, z: 0 } }),
  sphere({ diameter: 25.4, position: { x: 0, y: 30, z: 12.7 } }),
  text({ text: 'Hi', size: 25.4, thickness: 6.35, position: { x: 1, y: 2, z: 0 } }),
  outline({ shape: { type: 'circle', radius: 12 }, height: 8, position: { x: 3, y: 0, z: 0 } }),
  outline({
    height: 12.7,
    shape: {
      type: 'path',
      start: [-20, -10],
      segs: [
        { t: 'line', to: [20, -10] },
        { t: 'curve', to: [20, 10], via: [30, 0] },
        { t: 'line', to: [-20, 10] },
        { t: 'curve', to: [-20, -10], via: [-24, 0] },
      ],
    },
  }),
];

/** A fixed spread of 15° turns: the axes alone, quarter turns, and mixed ones. */
function turns(): Rot[] {
  const out: Rot[] = [];
  for (let a = -165; a <= 180; a += 15) {
    out.push({ x: a, y: 0, z: 0 }, { x: 0, y: a, z: 0 }, { x: 0, y: 0, z: a });
  }
  let s = 12345;
  const rnd = () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return normalizeDeg((s % 24) * 15);
  };
  for (let i = 0; i < 60; i++) out.push({ x: rnd(), y: rnd(), z: rnd() });
  return out.filter((r) => r.x !== 0 || r.y !== 0 || r.z !== 0);
}

describe('a turned shape stays on its floor', () => {
  for (const base of SHAPES) {
    it(`${base.kind} ${base.kind === 'cone' ? `${base.bottomDiameter}/${base.topDiameter}` : ''}: lowest point at "Up", bounds hold every point`, () => {
      for (const r of turns()) {
        const f = withRot(base, r);
        const pts = worldPoints(f);
        const minZ = Math.min(...pts.map((p) => p.z));
        // Never below its "Up" height, and touching it (sampled rings: within a hair).
        expect(minZ).toBeGreaterThanOrEqual(f.position.z - 1e-9);
        expect(minZ - f.position.z).toBeLessThan(base.kind === 'sphere' ? 0.01 : 2e-4);
        const b = featureBounds(f);
        // Every point inside the bounds, and the bounds tight (the points reach them).
        const span = (k: 'x' | 'y' | 'z') => {
          let lo = Infinity;
          let hi = -Infinity;
          for (const p of pts) {
            lo = Math.min(lo, p[k]);
            hi = Math.max(hi, p[k]);
          }
          return [lo, hi] as const;
        };
        const [x0, x1] = span('x');
        const [y0, y1] = span('y');
        const [, z1] = span('z');
        const tol = base.kind === 'sphere' ? 0.02 : 1e-3;
        expect(x0 - b.min.x).toBeGreaterThanOrEqual(-1e-9);
        expect(x0 - b.min.x).toBeLessThan(tol);
        expect(b.max.x - x1).toBeGreaterThanOrEqual(-1e-9);
        expect(b.max.x - x1).toBeLessThan(tol);
        expect(y0 - b.min.y).toBeGreaterThanOrEqual(-1e-9);
        expect(y0 - b.min.y).toBeLessThan(tol);
        expect(b.max.y - y1).toBeGreaterThanOrEqual(-1e-9);
        expect(b.max.y - y1).toBeLessThan(tol);
        expect(b.max.z - z1).toBeGreaterThanOrEqual(-1e-9);
        expect(b.max.z - z1).toBeLessThan(tol);
        // Its own surface counts as inside it (drawn arcs are tested as 10° straight pieces: up to ~0.06 mm off here).
        const eps = base.kind === 'outline' ? 0.1 : 1e-6;
        const step = Math.max(1, Math.floor(pts.length / 40));
        let outside = 0;
        for (let i = 0; i < pts.length; i += step) if (!featureContains(f, pts[i]!, eps)) outside++;
        expect(outside).toBe(0);
      }
    }, 60_000);
  }

  it('the middle stays put sideways; the shape turns about it', () => {
    const f = box({ size: { x: 40, y: 20, z: 10 }, position: { x: 5, y: -7, z: 0 } });
    for (const r of turns()) {
      const c = featureCenter(withRot(f, r));
      expect(c.x).toBeCloseTo(5, 9);
      expect(c.y).toBeCloseTo(-7, 9);
    }
    expect(featureCenter(f)).toEqual({ x: 5, y: -7, z: 5 });
  });

  it('a box laid down is the same box on its side, sitting on the floor', () => {
    const f = layDown(box({ size: { x: 40, y: 20, z: 10 }, position: { x: 0, y: 0, z: 0 } }));
    expect(featureBounds(f)).toEqual({
      min: { x: -20, y: -5, z: 0 },
      max: { x: 20, y: 5, z: 20 },
    });
    const tipped = withRot(box({ size: { x: 20, y: 20, z: 20 } }), { x: 45, y: 0, z: 0 });
    const b = featureBounds(tipped);
    expect(b.min.z).toBe(0);
    expect(b.max.z).toBeCloseTo(20 * Math.SQRT2, 9);
    expect(b.max.y - b.min.y).toBeCloseTo(20 * Math.SQRT2, 9);
  });

  it('changing a size or "Up" of a turned shape keeps its lowest point at "Up"', () => {
    let f: Feature = withRot(cylinder({ diameter: 20, height: 40 }), { x: 30, y: 45, z: 0 });
    f = stepRow(f, 'tall', 1, 'in');
    f = withSize(f, 'wide', 50);
    f = withSize(f, 'up', 12.7);
    const pts = worldPoints(f);
    expect(Math.min(...pts.map((p) => p.z))).toBeCloseTo(12.7, 3);
    expect(featureBounds(f).min.z).toBe(12.7);
  });

  it('a shape that is not turned keeps exactly the old numbers', () => {
    const f = cylinder({ diameter: 30, height: 50, position: { x: -12, y: 3, z: 6.35 } });
    expect(featureBounds(f)).toEqual({
      min: { x: -27, y: -12, z: 6.35 },
      max: { x: 3, y: 18, z: 56.35 },
    });
    expect(shapeFrame(f).t).toEqual(f.position);
  });
});

describe('colors and picks on turned shapes', () => {
  it('solidAt finds a turned shape, and not the space it left', () => {
    const lying = layDown(cylinder({ id: 'c', diameter: 20, height: 60 }));
    const tree: FeatureTree = { version: 1, features: [lying] };
    // Lying along −Y/+Y at height 10: its middle is at (0, 0, 10).
    expect(solidAt(tree, { x: 0, y: 25, z: 10 })?.id).toBe('c');
    expect(solidAt(tree, { x: 0, y: -25, z: 10 })?.id).toBe('c');
    // Where its top used to be (straight up), there is nothing now.
    expect(solidAt(tree, { x: 0, y: 0, z: 55 })).toBeNull();
  });

  it("the touch rule uses the shape's own bottom and top", () => {
    // b is a cube tipped forward 90°: its own top now faces −Y (at y = −10) and its own
    // bottom faces +Y (at y = +10). a is the same cube, not turned, in the same place.
    const a = box({ id: 'a', size: { x: 20, y: 20, z: 20 } });
    const b = layDown(box({ id: 'b', size: { x: 20, y: 20, z: 20 } }));
    const tree: FeatureTree = { version: 1, features: [a, b] };
    // A point on b's own top face, facing out of it: b's surface.
    expect(solidAt(tree, { x: 0, y: -10, z: 10 }, 0.05, { x: 0, y: -1, z: 0 })?.id).toBe('b');
    // A point on b's own bottom plane facing into b (like a shape it stands on): not b's.
    expect(solidAt(tree, { x: 0, y: 10, z: 10 }, 0.05, { x: 0, y: -1, z: 0 })?.id).toBe('a');
  });
});
