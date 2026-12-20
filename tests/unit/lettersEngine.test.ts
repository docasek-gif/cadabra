// @vitest-environment node
// Letters and drawn shapes in the real kernel (WASM, inside Node).
import { beforeAll, describe, expect, it } from 'vitest';
import { buildTree, heapBytes, type BuildResult, type BuiltModel } from '../../src/engine/core';
import { fontInstalled } from '../../src/engine/font';
import {
  box,
  outline,
  text,
  type Feature,
  type FeatureTree,
  type OutlineShape,
  type Pt,
  type Seg,
} from '../../src/model/featureTree';
import { MAX_SEGMENTS, flatten, polygonArea } from '../../src/model/outline';
import { FONT_CHARS } from '../../src/model/fontMetrics';
import { MAX_TEXT_LENGTH, isSupportedChar, textWidthMm } from '../../src/model/text';
import { startEngineForTests } from '../helpers/engineSetup';

const tree = (...features: Feature[]): FeatureTree => ({ version: 1, features });
const mustBuild = (t: FeatureTree): BuiltModel => {
  const r = buildTree(t);
  if (!r.ok) throw new Error(`expected a model, got ${JSON.stringify(r.errors)}`);
  return r.model;
};
const poly = (...pts: Pt[]): OutlineShape => ({
  type: 'path',
  start: pts[0]!,
  segs: [...pts.slice(1), pts[0]!].map((to): Seg => ({ t: 'line', to })),
});

beforeAll(async () => {
  await startEngineForTests();
}, 60_000);

describe('letters', () => {
  it('the font is loaded', () => expect(fontInstalled()).toBe(true));

  it('a word builds with volume, standing on the floor', () => {
    const m = mustBuild(tree(text({ text: 'Hello', size: 25.4, thickness: 6.35 })));
    expect(m.volume).toBeGreaterThan(500);
    expect(m.bounds!.min[2]).toBeCloseTo(0, 5);
    expect(m.bounds!.max[2]).toBeCloseTo(6.35, 5);
  });

  it('is centered on its position and as wide as the width table says (within kerning)', () => {
    for (const word of ['Hello', 'WAVE', 'iiii', 'Cadabra', 'A B']) {
      const m = mustBuild(
        tree(text({ text: word, size: 25.4, position: { x: 100, y: -50, z: 3 } })),
      );
      const [x0, y0, z0] = m.bounds!.min;
      const [x1, y1] = m.bounds!.max;
      const width = x1 - x0;
      const estimate = textWidthMm(word, 25.4);
      // The word's advance width is a little wider than the ink (side gaps); kerning is small.
      expect(width).toBeLessThan(estimate * 1.02);
      expect(width).toBeGreaterThan(estimate * 0.8);
      expect((x0 + x1) / 2).toBeCloseTo(100, -1);
      expect(z0).toBeCloseTo(3, 5);
      // The capital letters sit in the middle of y (descenders reach below).
      expect(y1).toBeLessThan(-50 + 25.4 / 2 + 3);
      expect(y0).toBeGreaterThan(-50 - 25.4);
    }
  });

  it('bigger letters mean more volume; thickness scales volume exactly', () => {
    const a = mustBuild(tree(text({ text: 'Hi', size: 25.4, thickness: 5 }))).volume;
    const b = mustBuild(tree(text({ text: 'Hi', size: 25.4, thickness: 10 }))).volume;
    const c = mustBuild(tree(text({ text: 'Hi', size: 50.8, thickness: 5 }))).volume;
    expect(b / a).toBeCloseTo(2, 4);
    expect(c / a).toBeCloseTo(4, 2);
  });

  it('as a hole it cuts a box', () => {
    const slab = box({ size: { x: 100, y: 50, z: 10 }, position: { x: 0, y: 0, z: 0 } });
    const solid = mustBuild(tree(slab)).volume;
    const cut = mustBuild(
      tree(
        slab,
        text({
          text: 'Go',
          size: 25.4,
          thickness: 5,
          mode: 'hole',
          position: { x: 0, y: 0, z: 5 },
        }),
      ),
    ).volume;
    const letters = mustBuild(tree(text({ text: 'Go', size: 25.4, thickness: 5 }))).volume;
    expect(cut).toBeCloseTo(solid - letters, 0);
  });

  it('letters sitting on a box fuse with it', () => {
    const slab = box({ size: { x: 100, y: 50, z: 10 } });
    const t = text({ text: 'Go', thickness: 5, position: { x: 0, y: 0, z: 10 } });
    const m = mustBuild(tree(slab, t));
    expect(m.volume).toBeCloseTo(mustBuild(tree(slab)).volume + mustBuild(tree(t)).volume, 0);
  });

  it('the longest word at the biggest size, and the smallest letters, still build', () => {
    const long = 'M'.repeat(MAX_TEXT_LENGTH);
    expect(mustBuild(tree(text({ text: long, size: 600, thickness: 50 }))).volume).toBeGreaterThan(
      0,
    );
    expect(mustBuild(tree(text({ text: '.', size: 3, thickness: 0.5 }))).volume).toBeGreaterThan(0);
    expect(mustBuild(tree(text({ text: 'i', size: 3, thickness: 0.2 }))).volume).toBeGreaterThan(0);
  });

  it('every supported kind of character builds (letters, digits, punctuation, accents)', () => {
    for (const word of [
      'abcdefghijklm',
      'nopqrstuvwxyz',
      'ABCDEFGHIJKLM',
      'NOPQRSTUVWXYZ',
      '0123456789',
      '!?.,;:\'"-_',
      '()[]{}<>/\\|',
      '@#$%^&*=~`',
      'ÀÉÎÕÜ àéîõü',
      'ñÑ ß ÿ',
      'a b  c',
    ]) {
      const clean = word.replace(/ +/g, ' ');
      const r = buildTree(tree(text({ text: clean, size: 20, thickness: 4 })));
      expect(r.ok, word).toBe(true);
    }
  }, 60_000);

  it('every single character the app accepts builds on its own', async () => {
    const failed: string[] = [];
    let n = 0;
    for (const c of FONT_CHARS) {
      if (!buildTree(tree(text({ text: c, size: 20, thickness: 4 }))).ok) failed.push(c);
      if (++n % 40 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    expect(failed).toEqual([]);
  }, 60_000);

  it('the few characters whose outlines overlap are not accepted', () => {
    for (const c of ['+', 'Ç', 'ç', 'ø']) {
      expect(isSupportedChar(c)).toBe(false);
      expect(buildTree(tree(text({ text: c }))).ok).toBe(false);
    }
  });

  it('bad text is refused with a friendly message, never a crash', () => {
    for (const bad of [
      '',
      '   ',
      '😀',
      'Hi 😀',
      'x'.repeat(40),
      ' Hi',
      'Hi ',
      'a\u0000b',
      '日本語',
    ]) {
      const r = buildTree(tree(text({ text: bad })));
      expect(r.ok, JSON.stringify(bad)).toBe(false);
      if (!r.ok) expect(r.errors[0]!.code).toBe('bad-text');
    }
    const r = buildTree(tree(text({ text: 'Hi', size: 0.5 })));
    expect(r.ok).toBe(false);
    expect(buildTree(tree(text({ text: 'Hi', size: 5000 }))).ok).toBe(false);
    expect(buildTree(tree(text({ text: 'Hi', thickness: 0 }))).ok).toBe(false);
    expect(buildTree(tree(text({ text: 'Hi', size: NaN }))).ok).toBe(false);
    expect(buildTree(tree({ ...text(), text: 5 as unknown as string })).ok).toBe(false);
  });

  it('a build with bad letters fails as a whole and names the shape', () => {
    const t = text({ text: '😀' });
    const r = buildTree(tree(box(), t));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.featureId)).toEqual([t.id]);
  });
});

describe('drawn outlines', () => {
  it('a square, a triangle and a circle have the exact volume', () => {
    expect(
      mustBuild(tree(outline({ shape: poly([0, 0], [20, 0], [20, 20], [0, 20]), height: 5 })))
        .volume,
    ).toBeCloseTo(2000, 3);
    expect(
      mustBuild(tree(outline({ shape: poly([0, 0], [20, 0], [0, 20]), height: 5 }))).volume,
    ).toBeCloseTo(1000, 3);
    expect(
      mustBuild(tree(outline({ shape: { type: 'circle', radius: 10 }, height: 5 }))).volume,
    ).toBeCloseTo(Math.PI * 100 * 5, 3);
  });

  it('clockwise and counter-clockwise drawings build the same', () => {
    const cw = mustBuild(
      tree(outline({ shape: poly([0, 0], [0, 20], [20, 20], [20, 0]), height: 4 })),
    ).volume;
    const ccw = mustBuild(
      tree(outline({ shape: poly([0, 0], [20, 0], [20, 20], [0, 20]), height: 4 })),
    ).volume;
    expect(cw).toBeCloseTo(ccw, 6);
    expect(cw).toBeGreaterThan(0);
  });

  it('curves are exact arcs', () => {
    const half: OutlineShape = {
      type: 'path',
      start: [0, 0],
      segs: [
        { t: 'line', to: [20, 0] },
        { t: 'curve', to: [0, 0], via: [10, 10] },
      ],
    };
    expect(mustBuild(tree(outline({ shape: half, height: 5 }))).volume).toBeCloseTo(
      (Math.PI * 100 * 5) / 2,
      3,
    );
    // bulging the other way
    const other: OutlineShape = {
      type: 'path',
      start: [0, 0],
      segs: [
        { t: 'curve', to: [20, 0], via: [10, -10] },
        { t: 'line', to: [0, 0] },
      ],
    };
    expect(mustBuild(tree(outline({ shape: other, height: 5 }))).volume).toBeCloseTo(
      (Math.PI * 100 * 5) / 2,
      3,
    );
    // two arcs make a lens
    const lens: OutlineShape = {
      type: 'path',
      start: [0, 0],
      segs: [
        { t: 'curve', to: [20, 0], via: [10, 6] },
        { t: 'curve', to: [0, 0], via: [10, -6] },
      ],
    };
    expect(mustBuild(tree(outline({ shape: lens, height: 5 }))).volume).toBeGreaterThan(100);
  });

  it('is placed by its position and its bounds are right', () => {
    const m = mustBuild(
      tree(
        outline({
          shape: poly([-10, -5], [10, -5], [10, 5], [-10, 5]),
          height: 7,
          position: { x: 30, y: 40, z: 2 },
        }),
      ),
    );
    expect(m.bounds!.min).toEqual([
      expect.closeTo(20, 5),
      expect.closeTo(35, 5),
      expect.closeTo(2, 5),
    ]);
    expect(m.bounds!.max).toEqual([
      expect.closeTo(40, 5),
      expect.closeTo(45, 5),
      expect.closeTo(9, 5),
    ]);
  });

  it('a drawn hole cuts a box (also through a drawn solid)', () => {
    const slab = box({ size: { x: 100, y: 100, z: 20 } });
    const hole = outline({
      shape: { type: 'circle', radius: 10 },
      height: 30,
      mode: 'hole',
      position: { x: 0, y: 0, z: -5 },
    });
    expect(mustBuild(tree(slab, hole)).volume).toBeCloseTo(100 * 100 * 20 - Math.PI * 100 * 20, 2);
    const star = outline({
      shape: poly([-20, -20], [0, -10], [20, -20], [10, 0], [20, 20], [0, 10], [-20, 20], [-10, 0]),
      height: 30,
      mode: 'hole',
      position: { x: 0, y: 0, z: -5 },
    });
    const area = Math.abs(polygonArea(flatten(star.shape)));
    expect(mustBuild(tree(slab, star)).volume).toBeCloseTo(100 * 100 * 20 - area * 20, 2);
    // a solid drawn shape on top of a drawn hole: the hole still cuts everything
    const post = outline({ shape: { type: 'circle', radius: 20 }, height: 25, color: 'blue' });
    expect(mustBuild(tree(post, hole)).volume).toBeCloseTo(
      Math.PI * 400 * 25 - Math.PI * 100 * 25,
      2,
    );
  });

  it('extremes: thin, tiny, large, many sides', () => {
    // thin strip (just over the limit) and tiny square (just over the limit)
    expect(
      mustBuild(tree(outline({ shape: poly([0, 0], [100, 0], [100, 2.5], [0, 2.5]), height: 5 })))
        .volume,
    ).toBeCloseTo(1250, 3);
    expect(
      mustBuild(tree(outline({ shape: poly([0, 0], [2.1, 0], [2.1, 2.1], [0, 2.1]), height: 0.1 })))
        .volume,
    ).toBeGreaterThan(0);
    expect(
      mustBuild(tree(outline({ shape: { type: 'circle', radius: 1.01 }, height: 0.1 }))).volume,
    ).toBeGreaterThan(0);
    expect(
      mustBuild(
        tree(
          outline({
            shape: poly([-900, -900], [900, -900], [900, 900], [-900, 900]),
            height: 1000,
          }),
        ),
      ).volume,
    ).toBeGreaterThan(0);
    // MAX_SEGMENTS sides: a many-sided "circle"
    const pts: Pt[] = [];
    for (let i = 0; i < MAX_SEGMENTS; i++) {
      const a = (i / MAX_SEGMENTS) * Math.PI * 2;
      pts.push([50 * Math.cos(a), 50 * Math.sin(a)]);
    }
    expect(mustBuild(tree(outline({ shape: poly(...pts), height: 5 }))).volume).toBeGreaterThan(
      Math.PI * 2500 * 5 * 0.98,
    );
    // all curves: a flower of arcs
    const petals: Seg[] = [];
    const ring: Pt[] = Array.from({ length: 12 }, (_, i) => [
      40 * Math.cos((i / 12) * Math.PI * 2),
      40 * Math.sin((i / 12) * Math.PI * 2),
    ]);
    ring.forEach((p, i) => {
      const next = ring[(i + 1) % ring.length]!;
      const mid: Pt = [((p[0] + next[0]) / 2) * 1.25, ((p[1] + next[1]) / 2) * 1.25];
      petals.push({ t: 'curve', to: next, via: mid });
    });
    expect(
      mustBuild(
        tree(outline({ shape: { type: 'path', start: ring[0]!, segs: petals }, height: 5 })),
      ).volume,
    ).toBeGreaterThan(1000);
  });

  it('bad outlines are refused with a friendly message and the right code', () => {
    const cases: [OutlineShape, string][] = [
      [poly([0, 0], [20, 20], [20, 0], [0, 20]), 'outline-crossing'],
      [
        {
          type: 'path',
          start: [0, 0],
          segs: [
            { t: 'line', to: [10, 0] },
            { t: 'line', to: [10, 10] },
          ],
        },
        'outline-open',
      ],
      [poly([0, 0], [1, 0], [1, 1], [0, 1]), 'outline-tiny'],
      [poly([0, 0], [10, 0], [20, 0]), 'outline-tiny'],
      [{ type: 'circle', radius: -3 }, 'outline-tiny'],
      [poly([0, 0], [NaN, 0], [5, 5]), 'outline-bad'],
    ];
    for (const [shape, code] of cases) {
      const r = buildTree(tree(outline({ shape, height: 5 })));
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.errors[0]!.code).toBe(code);
        expect(r.errors[0]!.message).not.toMatch(/undefined|Exception|TopoDS/);
      }
    }
    expect(buildTree(tree(outline({ shape: poly([0, 0], [20, 0], [0, 20]), height: 0 }))).ok).toBe(
      false,
    );
    expect(buildTree(tree({ ...outline(), shape: undefined } as unknown as Feature)).ok).toBe(
      false,
    );
  });
});

/** A small deterministic random generator, so a failure can be repeated. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('fuzz: whatever is drawn either builds or is refused, never a crash', () => {
  it('600 random outlines', () => {
    const rand = rng(20260101);
    const snap = (v: number) => Math.round(v / 6.35) * 6.35;
    let built = 0;
    let refused = 0;
    let curves = 0;
    for (let n = 0; n < 600; n++) {
      const count = 3 + Math.floor(rand() * 10);
      const pts: Pt[] = [];
      for (let i = 0; i < count; i++)
        pts.push([snap((rand() - 0.5) * 160), snap((rand() - 0.5) * 160)]);
      const segs: Seg[] = pts.slice(1).map((to, i) => {
        if (rand() < 0.3) {
          curves++;
          const from = pts[i]!;
          return {
            t: 'curve',
            to,
            via: [
              snap((from[0] + to[0]) / 2 + (rand() - 0.5) * 60),
              snap((from[1] + to[1]) / 2 + (rand() - 0.5) * 60),
            ],
          };
        }
        return { t: 'line', to };
      });
      segs.push(
        rand() < 0.2
          ? {
              t: 'curve',
              to: pts[0]!,
              via: [snap((rand() - 0.5) * 120), snap((rand() - 0.5) * 120)],
            }
          : { t: 'line', to: pts[0]! },
      );
      const shape: OutlineShape = { type: 'path', start: pts[0]!, segs };
      const f = outline({ shape, height: 1 + rand() * 30, mode: rand() < 0.2 ? 'hole' : 'solid' });
      let r!: BuildResult;
      expect(
        () => (r = buildTree(tree(box({ size: { x: 120, y: 120, z: 10 } }), f))),
      ).not.toThrow();
      if (r.ok) {
        built++;
        expect(r.model.volume).toBeGreaterThan(0);
      } else {
        refused++;
        expect(r.errors.length).toBeGreaterThan(0);
        for (const e of r.errors) expect(e.message.length).toBeGreaterThan(5);
      }
    }
    // The fuzz really did both things, and the accepted ones are the majority of the plain ones.
    expect(built).toBeGreaterThan(50);
    expect(refused).toBeGreaterThan(50);
    expect(curves).toBeGreaterThan(100);
  }, 180_000);

  it('every random outline that passes the check builds, with the volume the maths gives', () => {
    const rand = rng(7);
    let checked = 0;
    for (let n = 0; n < 400; n++) {
      const count = 3 + Math.floor(rand() * 6);
      const pts: Pt[] = Array.from({ length: count }, () => [
        Math.round((rand() - 0.5) * 60),
        Math.round((rand() - 0.5) * 60),
      ]);
      const shape = poly(...pts);
      const f = outline({ shape, height: 5 });
      const r = buildTree(tree(f));
      if (!r.ok) continue; // refused by the check: fine
      checked++;
      const area = Math.abs(polygonArea(flatten(shape)));
      expect(r.model.volume).toBeCloseTo(area * 5, 1);
    }
    expect(checked).toBeGreaterThan(20);
  }, 120_000);

  it('garbage in every field never throws', () => {
    const junk: unknown[] = [
      null,
      undefined,
      NaN,
      Infinity,
      -Infinity,
      1e300,
      -1e300,
      0,
      -1,
      '',
      'x',
      [],
      {},
      [NaN, NaN],
      { type: 'path' },
      { type: 'circle' },
      { type: 'circle', radius: Infinity },
      { type: 'path', start: [0, 0], segs: [{ t: 'curve' }] },
      { type: 'path', start: [0, 0], segs: 'no' },
    ];
    for (const a of junk) {
      for (const b of junk) {
        const o = { ...outline(), shape: a, height: b } as unknown as Feature;
        const t = { ...text(), text: a, size: b } as unknown as Feature;
        expect(() => buildTree(tree(o))).not.toThrow();
        expect(() => buildTree(tree(t))).not.toThrow();
        expect(buildTree(tree(o)).ok).toBe(false);
        expect(buildTree(tree(t)).ok).toBe(false);
      }
    }
  });

  it('memory stays flat over many letter and drawing builds', async () => {
    const rand = rng(99);
    let after = 0;
    for (let i = 0; i < 160; i++) {
      const words = ['Hi', 'Cadabra', 'Hello you', 'ABC 123'];
      const f1 = text({ text: words[i % words.length]!, size: 15 + (i % 5) * 5, thickness: 4 });
      const f2 = outline({
        shape: poly([0, 0], [30 + (i % 7), 0], [10, 20 + (i % 5)]),
        height: 5,
        position: { x: rand() * 10, y: 40, z: 0 },
      });
      const f3 = outline({
        shape: { type: 'circle', radius: 8 },
        height: 20,
        mode: 'hole',
        position: { x: 5, y: 40, z: -2 },
      });
      const r = buildTree(tree(f1, f2, f3));
      expect(r.ok).toBe(true);
      // replicad frees the letters' pieces when the garbage collector runs, which needs the
      // event loop to turn (the worker gets a turn between every two builds).
      await new Promise((resolve) => setTimeout(resolve, 2));
      if (i === 59) after = heapBytes();
    }
    expect(after).toBeGreaterThan(0);
    expect(heapBytes() - after).toBeLessThanOrEqual(16 * 1024 * 1024);
  }, 120_000);
});
