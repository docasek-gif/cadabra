// @vitest-environment node
// Milestone 9b: what a tap on the part does for a hole, a circular pattern and a mirror (the
// part's faces come from the real kernel).
import { beforeAll, describe, expect, test } from 'vitest';
import type { FeatureTree } from '../../src/model/featureTree';
import { sourceSurfaces } from '../../src/model/partSources';
import {
  axisOfFace,
  CURVED_HOLE_NOTE,
  mirrorAcross,
  OTHER_FACE_NOTE,
  startGap,
  tapHole,
} from '../../src/model/placing';
import type { HoleItem, MirrorItem, V3 } from '../../src/model/teenTypes';
import { block, hole } from '../helpers/copies';
import { facing, facingUp, topoOf } from '../helpers/edits';
import { startEngineForTests } from '../helpers/engineSetup';

beforeAll(startEngineForTests, 60_000);

const empty: HoleItem = {
  id: 'n',
  kind: 'hole',
  name: 'Hole',
  at: [],
  d: 4,
  depth: 5,
  through: true,
};
const on = (t: FeatureTree) => {
  const topo = topoOf(t);
  const src = sourceSurfaces(t);
  return {
    topo,
    src,
    face: (want: Parameters<typeof topo.faces.findIndex>[0]) => topo.faces.findIndex(want),
    tap: (f: HoleItem, face: number, p: V3, step = 1) => tapHole(f, face, p, topo, src, step),
  };
};

describe('hole taps', () => {
  test('first one, more on the same face, picking one, and other faces', () => {
    const b = on(block());
    const top = b.face(facingUp());
    const front = b.face(facing([0, -1, 0]));
    const one = b.tap(empty, top, [10.3, 9.6, 10]);
    if (!one.ok) throw new Error(one.note);
    expect(one.draft.at).toEqual([{ id: '1', x: 10, y: 10 }]);
    // A single hole moves to the other face.
    const moved = b.tap(one.draft, front, [20, 0, 5]);
    expect(moved.ok && moved.draft.at).toEqual([{ id: '2', x: 20, y: 5 }]);
    const two = b.tap(one.draft, top, [30, 20, 10]);
    if (!two.ok) throw new Error(two.note);
    expect(two.draft.at.map((s) => s.id)).toEqual(['1', '2']);
    const pick = b.tap(two.draft, top, [11, 10, 10]);
    expect(pick).toEqual({ ok: true, draft: two.draft, spot: '1' });
    expect(b.tap(two.draft, front, [20, 0, 5])).toEqual({ ok: false, note: OTHER_FACE_NOTE });
  });

  test('a face smaller than the grid takes the hole where it was tapped', () => {
    const b = on(block(1.4, 1.4, 5));
    const r = b.tap(empty, b.face(facingUp()), [0.8, 0.7, 5], 3.175);
    // The nearest grid point is the corner, on the very edge: either way it must stay on the face.
    if (!r.ok) throw new Error(r.note);
    const { x, y } = r.draft.at[0]!;
    expect(x >= 0 && x <= 1.4 && y >= 0 && y <= 1.4).toBe(true);
  });

  test('a curved face is refused; a lost face is replaced and the distances stay', () => {
    const t = hole(block(), [[20, 15]]);
    const b = on(t);
    const wall = b.face((f) => f.surf.t === 'tube');
    expect(b.tap(empty, wall, [22, 15, 5])).toEqual({ ok: false, note: CURVED_HOLE_NOTE });
    const lost: HoleItem = {
      ...empty,
      face: { p: [5, 5, 99], n: [0, 0, 1], s: [{ i: 'gone', p: 'end', o: 1 }] },
      at: [
        { id: '1', x: 3, y: 4 },
        { id: '2', x: 9, y: 4 },
      ],
    };
    const r = b.tap(lost, b.face(facingUp()), [30, 25, 10]);
    expect(r.ok && r.draft.at).toEqual(lost.at);
    expect(r.ok && r.draft.face?.p[2]).toBeCloseTo(10, 6);
  });
});

test('axis of a round side; a flat face has none', () => {
  const b = on(hole(block(), [[20, 15]]));
  const a = axisOfFace(
    b.topo,
    b.face((f) => f.surf.t === 'tube'),
    b.src,
  );
  expect(a).toMatchObject({ o: [20, 15, 0], x: [0, 0, 1] });
  expect(a?.s?.length).toBeGreaterThan(0);
  expect(axisOfFace(b.topo, b.face(facingUp()), b.src)).toBeNull();
});

test('mirror face, and a first space wider than what is copied', () => {
  const t = hole(block(), [[20, 15]]);
  const b = on(t);
  const m: MirrorItem = { id: 'm', kind: 'mirror', name: 'M', of: ['h1'], plane: { base: 'top' } };
  const r = mirrorAcross(m, b.face(facing([1, 0, 0])), b.topo, b.src);
  expect(r.ok && 'face' in r.draft.plane && r.draft.plane.face.p[0]).toBeCloseTo(40, 6);
  expect(
    mirrorAcross(
      m,
      b.face((f) => f.surf.t === 'tube'),
      b.topo,
      b.src,
    ).ok,
  ).toBe(false);
  expect(startGap(t, ['h1'], 'right', 1)).toBe(6);
  expect(startGap(t, ['x1'], 'back', 1)).toBe(45);
  expect(startGap(t, [], 'back', 1)).toBe(1);
});
