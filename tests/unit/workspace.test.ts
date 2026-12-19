import { describe, expect, it } from 'vitest';
import { DEFAULT_COLOR, colorIdOf, hexOf, isColorId } from '../../src/model/colors';
import { box, cone, cylinder, emptyTree, sphere } from '../../src/model/featureTree';
import {
  featureBounds,
  featureContains,
  findFreeSpot,
  sizeRows,
  snapLength,
  solidAt,
  stepRow,
  stepValue,
  withSize,
} from '../../src/model/geometry';
import { repairTree } from '../../src/model/repair';
import { MM_PER_INCH, QUARTER_INCH_MM } from '../../src/model/units';
import { validateTree } from '../../src/model/validate';
import { newProject, readProject } from '../../src/project/project';
import {
  addShape,
  copyShape,
  moveShape,
  removeShape,
  setColor,
  setMode,
  uniqueName,
} from '../../src/workspace/actions';
import { dragHandle, handleAnchors } from '../../src/workspace/Handles';
import { friendlyDate } from '../../src/home/dates';
import { closestOnLine, heightOnVerticalLine, rayHitsPlaneZ } from '../../src/view/dragMath';
import { chooseTap } from '../../src/view/Interaction';
import { vertexColors } from '../../src/view/colorize';

const IN = MM_PER_INCH;

describe('snapping and steps', () => {
  it('snaps to quarter inches or whole mm', () => {
    expect(snapLength(10, 'in')).toBeCloseTo(QUARTER_INCH_MM * 2, 6); // 10 mm ≈ 1.57 quarters → 2
    expect(snapLength(0.2, 'in')).toBe(0);
    expect(snapLength(12.4, 'mm')).toBe(12);
    expect(Object.is(snapLength(-0.1, 'mm'), -0)).toBe(false);
  });

  it('steps by a quarter inch, and off-grid values go to the next grid line', () => {
    expect(stepValue(IN, 1, 'in')).toBeCloseTo(1.25 * IN, 9);
    expect(stepValue(IN, -1, 'in')).toBeCloseTo(0.75 * IN, 9);
    expect(stepValue(1.1 * IN, 1, 'in')).toBeCloseTo(1.25 * IN, 9);
    expect(stepValue(1.1 * IN, -1, 'in')).toBeCloseTo(1 * IN, 9);
    expect(stepValue(10, 1, 'mm')).toBe(11);
    expect(stepValue(10.5, -1, 'mm')).toBe(10);
  });

  it('+ / − on a row respects limits', () => {
    let b = box({ size: { x: QUARTER_INCH_MM, y: IN, z: IN } });
    b = stepRow(b, 'wide', -1, 'in') as typeof b;
    expect(b.size.x).toBeCloseTo(QUARTER_INCH_MM, 9); // can't go smaller
    const up = stepRow(cylinder(), 'up', -1, 'in');
    expect(up.position.z).toBe(0); // solids can't go below the floor
    const hole = stepRow(cylinder({ mode: 'hole' }), 'up', -1, 'in');
    expect(hole.position.z).toBeCloseTo(-QUARTER_INCH_MM, 9);
  });

  it('every shape has rows, and withSize changes the right field', () => {
    expect(sizeRows(box()).map((r) => r.key)).toEqual(['wide', 'deep', 'tall', 'up']);
    expect(sizeRows(sphere()).map((r) => r.key)).toEqual(['size', 'up']);
    const c = withSize(cone(), 'top', 12.7);
    expect(c.kind === 'cone' && c.topDiameter).toBe(12.7);
    const s = withSize(sphere(), 'size', 50.8);
    expect(s.kind === 'sphere' && s.diameter).toBe(50.8);
    const huge = withSize(box(), 'wide', 99999);
    expect(validateTree({ version: 1, features: [huge] })).toEqual([]);
  });
});

describe('shape geometry', () => {
  it('bounds use the bottom-center position', () => {
    const b = featureBounds(
      cylinder({ position: { x: 10, y: 20, z: 5 }, diameter: 20, height: 30 }),
    );
    expect(b.min).toEqual({ x: 0, y: 10, z: 5 });
    expect(b.max).toEqual({ x: 20, y: 30, z: 35 });
  });

  it('contains works for every kind', () => {
    expect(featureContains(box(), { x: 12, y: 0, z: 12 })).toBe(true);
    expect(featureContains(box(), { x: 13, y: 0, z: 12 })).toBe(false);
    expect(featureContains(cylinder(), { x: 12.7, y: 0, z: 25.4 })).toBe(true);
    expect(featureContains(cylinder(), { x: 12.7, y: 0, z: 26 })).toBe(false);
    expect(featureContains(sphere(), { x: 0, y: 0, z: 12.7 })).toBe(true);
    expect(featureContains(sphere(), { x: 12, y: 12, z: 12.7 })).toBe(false);
    const k = cone({ topDiameter: 0 });
    expect(featureContains(k, { x: 12, y: 0, z: 0 })).toBe(true);
    expect(featureContains(k, { x: 12, y: 0, z: 20 })).toBe(false);
  });

  it('the last solid wins a point; holes never do', () => {
    const a = cylinder({ id: 'a' });
    const b = cylinder({ id: 'b', color: 'orange' });
    const h = cylinder({ id: 'h', mode: 'hole' });
    const tree = { version: 1 as const, features: [a, b, h] };
    expect(solidAt(tree, { x: 0, y: 0, z: 5 })?.id).toBe('b');
    expect(solidAt({ ...tree, features: [h] }, { x: 0, y: 0, z: 5 })).toBeNull();
  });

  it('finds free floor spots that do not overlap', () => {
    const t0 = emptyTree();
    expect(findFreeSpot(t0, IN, 'in')).toEqual({ x: 0, y: 0, z: 0 });
    const t1 = { ...t0, features: [box()] };
    const s1 = findFreeSpot(t1, IN, 'in');
    expect(Math.hypot(s1.x, s1.y)).toBeGreaterThanOrEqual(IN);
    // fill several and keep finding room
    let t = t0;
    for (let i = 0; i < 12; i++) t = addShape(t, 'box', 'in').tree;
    const boxes = t.features.map(featureBounds);
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1)) {
        const overlap =
          a.min.x < b.max.x - 1e-6 &&
          a.max.x > b.min.x + 1e-6 &&
          a.min.y < b.max.y - 1e-6 &&
          a.max.y > b.min.y + 1e-6;
        expect(overlap).toBe(false);
      }
  });
});

describe('workspace actions', () => {
  it('adds, names, copies, removes', () => {
    let t = emptyTree();
    const a = addShape(t, 'cylinder', 'in');
    t = a.tree;
    expect(t.features[0]?.name).toBe('Tube');
    t = addShape(t, 'cylinder', 'in').tree;
    expect(t.features[1]?.name).toBe('Tube 2');
    expect(uniqueName(t, 'Tube 2')).toBe('Tube 3');
    const c = copyShape(t, a.id, 'in')!;
    expect(c.tree.features).toHaveLength(3);
    expect(c.tree.features[2]?.id).not.toBe(a.id);
    expect(c.tree.features[2]?.name).toBe('Tube 3');
    expect(removeShape(c.tree, c.id).features).toHaveLength(2);
    expect(copyShape(t, 'nope', 'in')).toBeNull();
  });

  it('mode, color and move', () => {
    const { tree, id } = addShape(emptyTree(), 'box', 'in');
    expect(setMode(tree, id, 'hole').features[0]?.mode).toBe('hole');
    expect(setMode(tree, id, 'solid')).toBe(tree); // nothing changed, same object
    expect(setColor(tree, id, 'pink').features[0]?.color).toBe('pink');
    const moved = moveShape(tree, id, 20.3, -7, 'in');
    const p = moved.features[0]!.position;
    expect(p.x).toBeCloseTo(3 * QUARTER_INCH_MM, 6);
    expect(p.y).toBeCloseTo(-QUARTER_INCH_MM, 6);
    expect(moveShape(tree, id, 1e9, 0, 'in').features[0]!.position.x).toBe(2000);
  });
});

describe('colors', () => {
  it('knows its palette and repairs the rest', () => {
    expect(isColorId('green')).toBe(true);
    expect(isColorId('#ff0000')).toBe(false);
    expect(colorIdOf({})).toBe(DEFAULT_COLOR);
    expect(colorIdOf({ color: 'pink' })).toBe('pink');
    expect(hexOf({ color: 'nonsense' })).toBe(hexOf({}));
  });

  it('repairTree drops unknown colors and bad names, keeps good ones', () => {
    const t = {
      version: 1 as const,
      features: [
        { ...box(), color: 'javascript:alert(1)', name: 'x'.repeat(100) },
        { ...box(), color: 'blue', name: 42 as unknown as string },
      ],
    };
    repairTree(t);
    expect(t.features[0]).not.toHaveProperty('color');
    expect(t.features[0]?.name?.length).toBe(30);
    expect(t.features[1]?.color).toBe('blue');
    expect(t.features[1]).not.toHaveProperty('name');
  });

  it('old projects without colors still open; bad colors are repaired, not rejected', () => {
    const p = newProject({ tree: { version: 1, features: [box(), cylinder({ color: 'blue' })] } });
    const raw = JSON.parse(JSON.stringify(p));
    raw.tree.features[0].color = 12345;
    raw.past = [{ version: 1, features: [{ ...raw.tree.features[1], color: 'zzz' }] }];
    const r = readProject(raw, { keepId: true });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.project.tree.features[0]).not.toHaveProperty('color');
      expect(r.project.tree.features[1]?.color).toBe('blue');
      expect(r.project.past[0]?.features[0]).not.toHaveProperty('color');
    }
    expect(validateTree(p.tree)).toEqual([]);
  });

  it('colors mesh points by the solid that reaches them', () => {
    const tree = {
      version: 1 as const,
      features: [
        box({ color: 'orange', size: { x: 10, y: 10, z: 10 } }),
        box({ color: 'blue', position: { x: 100, y: 0, z: 0 }, size: { x: 10, y: 10, z: 10 } }),
      ],
    };
    const v = new Float32Array([0, 0, 5, 100, 0, 5, 500, 0, 0]);
    const out = vertexColors(v, tree, (hex) => [hex === hexOf({ color: 'orange' }) ? 1 : 0, 0, 0]);
    expect(out[0]).toBe(1); // orange box
    expect(out[3]).toBe(0); // blue box
    expect(out[6]).toBe(0); // nobody: default green
  });
});

describe('picking and dragging maths', () => {
  it('a tap takes the nearest shape, then the one behind', () => {
    const hits = [{ id: 'a' }, { id: 'a' }, { id: 'b' }];
    expect(chooseTap([], null)).toBeNull();
    expect(chooseTap(hits, null)).toBe('a');
    expect(chooseTap(hits, 'a')).toBe('b');
    expect(chooseTap(hits, 'b')).toBe('a');
    expect(chooseTap([{ id: 'a' }], 'a')).toBe('a');
  });

  it('ray meets the floor and lines', () => {
    const ray = { origin: { x: 0, y: -100, z: 100 }, dir: { x: 0, y: 1, z: -1 } };
    expect(rayHitsPlaneZ(ray, 0)).toEqual({ x: 0, y: 0, z: 0 });
    expect(rayHitsPlaneZ({ ...ray, dir: { x: 0, y: 1, z: 1 } }, 0)).toBeNull();
    // the ray passes through (0,0,0): closest point on the vertical line there is z = 0
    expect(heightOnVerticalLine(ray, 0, 0)).toBeCloseTo(0, 6);
    expect(heightOnVerticalLine(ray, 0, -50)).toBeCloseTo(50, 6);
    expect(closestOnLine(ray, { x: 0, y: 0, z: 0 }, ray.dir)).toBeNull();
  });

  it('dragging the top handle sets the height on the grid, without a jump', () => {
    const f = cylinder({ diameter: IN, height: IN });
    const anchor = handleAnchors(f).top;
    // a camera looking from the front along +y at height z
    const rayAt = (z: number) => ({ origin: { x: 0, y: -500, z }, dir: { x: 0, y: 1, z: 0 } });
    // grabbed exactly on the handle: offset 0; pull up to 2 in
    const up = dragHandle(f, 'top', rayAt(2 * IN), 0, 'in');
    expect(up?.kind === 'cylinder' && up.height).toBeCloseTo(2 * IN, 6);
    // grabbed 3 mm above the handle, same pointer position as the handle: no change
    const same = dragHandle(f, 'top', rayAt(anchor.z + 3), 3, 'in');
    expect(same?.kind === 'cylinder' && same.height).toBeCloseTo(IN, 6);
    // pulled far below: the minimum, never zero or negative
    const low = dragHandle(f, 'top', rayAt(-500), 0, 'in');
    expect(low?.kind === 'cylinder' && low.height).toBeCloseTo(QUARTER_INCH_MM, 6);
    // lift handle moves the shape up
    const lifted = dragHandle(f, 'lift', rayAt(IN), 0, 'in');
    expect(lifted?.position.z).toBeCloseTo(IN, 6);
    // side handle widens
    const wide = dragHandle(
      f,
      'side',
      { origin: { x: IN * 1.5, y: -500, z: anchor.z / 2 }, dir: { x: 0, y: 1, z: 0 } },
      0,
      'in',
    );
    expect(wide?.kind === 'cylinder' && wide.diameter).toBeCloseTo(3 * IN, 6);
  });
});

describe('home dates', () => {
  const noon = new Date(2026, 5, 15, 12).getTime();
  it('says Today, Yesterday, N days ago', () => {
    expect(friendlyDate(noon, noon)).toBe('Today');
    expect(friendlyDate(new Date(2026, 5, 15, 0, 5).getTime(), noon)).toBe('Today');
    expect(friendlyDate(new Date(2026, 5, 14, 23, 59).getTime(), noon)).toBe('Yesterday');
    expect(friendlyDate(new Date(2026, 5, 12, 9).getTime(), noon)).toBe('3 days ago');
    expect(friendlyDate(new Date(2026, 4, 1).getTime(), noon)).toMatch(/\w/);
    expect(friendlyDate(noon + 5000, noon)).toBe('Today'); // a clock set a bit wrong
  });
});
