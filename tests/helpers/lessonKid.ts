// A tiny pretend child that taps through the same actions the screens use, to prove every
// lesson can be finished. Used by the lesson unit tests (and the print check of each result).
import { expect } from 'vitest';
import { checkPasses, TOL_MM } from '../../src/lessons/checks';
import { advanceGuide, confirmStep, currentStep, lessonGuide } from '../../src/lessons/guide';
import { LESSONS } from '../../src/lessons/lessons';
import type { Guide } from '../../src/lessons/types';
import { emptyTree, type FeatureTree } from '../../src/model/featureTree';
import { sizeRows, stepRow, type SizeKey } from '../../src/model/geometry';
import type { Unit } from '../../src/state/settings';
import {
  addShape,
  copyShape,
  moveShape,
  setMode,
  type TrayKind,
} from '../../src/workspace/actions';
import { tapDraw } from '../../src/workspace/drawActions';

export class Kid {
  tree: FeatureTree = emptyTree();
  guide: Guide;
  constructor(
    readonly lessonIndex: number,
    readonly unit: Unit = 'in',
  ) {
    this.guide = lessonGuide(LESSONS[lessonIndex]!, this.tree);
  }
  /** Run the guide on the current tree (the workspace does this after every change). */
  settle() {
    this.guide = advanceGuide(this.guide, this.tree).guide;
  }
  set(t: FeatureTree) {
    this.tree = t;
    this.settle();
  }
  get last() {
    return this.tree.features.at(-1)!;
  }
  add(kind: TrayKind) {
    this.set(addShape(this.tree, kind, this.unit).tree);
    return this.last.id;
  }
  taps(id: string, key: SizeKey, dir: 1 | -1, n: number) {
    for (let i = 0; i < n; i++) {
      const f = this.tree.features.find((x) => x.id === id)!;
      this.set({
        ...this.tree,
        features: this.tree.features.map((x) =>
          x.id === id ? stepRow(f, key, dir, this.unit) : x,
        ),
      });
    }
  }
  /** Tap + or − until a row reaches a size (about, within a millimeter). */
  reach(id: string, key: SizeKey, mm: number) {
    for (let i = 0; i < 300; i++) {
      const f = this.tree.features.find((x) => x.id === id)!;
      const cur = sizeRows(f).find((r) => r.key === key)!.mm;
      if (Math.abs(cur - mm) <= TOL_MM) return;
      this.taps(id, key, cur < mm ? 1 : -1, 1);
    }
    throw new Error('never reached the size');
  }
  hole(id: string) {
    this.set(setMode(this.tree, id, 'hole'));
  }
  move(id: string, x: number, y: number) {
    this.set(moveShape(this.tree, id, x, y, this.unit));
  }
  copy(id: string) {
    this.set(copyShape(this.tree, id, this.unit)!.tree);
    return this.last.id;
  }
  /** Draw a closed shape from dots (mm). */
  draw(points: [number, number][]) {
    let t = this.tree;
    for (const p of points) t = tapDraw(t, p, 'line', this.unit, 4).tree;
    t = tapDraw(t, points[0]!, 'line', this.unit, 4).tree;
    this.set(t);
  }
  expectStep(n: number) {
    expect(this.guide.step).toBe(n);
  }
}

const IN = 25.4;

/** Play each lesson to the end like a child would. Every `expectStep` is a milestone on the way. */
export const FINISH: ((unit: Unit) => Kid)[] = [
  (unit) => {
    const k = new Kid(0, unit);
    const tube = k.add('cylinder');
    k.expectStep(1);
    k.reach(tube, 'tall', 3 * IN);
    k.expectStep(2);
    k.reach(tube, 'wide', 2 * IN);
    k.expectStep(3);
    const inner = k.add('cylinder');
    k.expectStep(4);
    k.hole(inner);
    k.expectStep(5);
    k.move(inner, 0, 0);
    k.expectStep(6);
    k.taps(inner, 'up', 1, unit === 'in' ? 1 : 7);
    k.expectStep(6); // not yet: it must also open at the top
    k.reach(inner, 'tall', 3 * IN);
    expect(k.guide.done).toBe(true);
    return k;
  },
  (unit) => {
    const k = new Kid(1, unit);
    // A hook-ish shape, 2 in tall, with an arm.
    k.draw([
      [0, 0],
      [12.7, 0],
      [12.7, 50.8],
      [-12.7, 50.8],
      [-12.7, 25.4],
      [0, 25.4],
    ]);
    k.expectStep(1);
    const o = k.last;
    expect(o.kind).toBe('outline');
    k.reach(o.id, 'thick', 0.75 * IN);
    k.expectStep(2);
    const tube = k.add('cylinder');
    k.expectStep(3);
    k.hole(tube);
    k.expectStep(4);
    k.reach(tube, 'wide', 0.5 * IN);
    k.expectStep(5);
    k.move(tube, 0, 38.1);
    expect(k.guide.done).toBe(true);
    return k;
  },
  (unit) => {
    const k = new Kid(2, unit);
    const b = k.add('box');
    k.expectStep(1);
    k.reach(b, 'wide', 2 * IN);
    k.reach(b, 'deep', 2 * IN);
    k.expectStep(1); // not a cube yet
    k.reach(b, 'tall', 2 * IN);
    k.expectStep(2);
    const dot = k.add('sphere');
    k.expectStep(3);
    k.hole(dot);
    k.expectStep(4);
    k.reach(dot, 'size', 0.5 * IN);
    k.expectStep(5);
    k.reach(dot, 'up', 1.75 * IN); // crosses the top at 2 in
    k.move(dot, 0, 0);
    k.expectStep(6);
    const d2 = k.copy(dot);
    k.move(d2, 12.7, 12.7);
    k.expectStep(6);
    const d3 = k.copy(dot);
    k.move(d3, -12.7, -12.7);
    expect(k.guide.done).toBe(true);
    return k;
  },
  (unit) => {
    const k = new Kid(3, unit);
    const c = k.add('cylinder');
    k.expectStep(1);
    k.reach(c, 'tall', 0.5 * IN);
    k.expectStep(2);
    k.reach(c, 'wide', 2 * IN);
    k.expectStep(3);
    const arms = [k.copy(c), k.copy(c), k.copy(c)];
    k.expectStep(4);
    k.move(arms[0]!, 44.45, 0);
    k.move(arms[1]!, -44.45, 0);
    k.expectStep(4);
    k.move(arms[2]!, 0, 44.45);
    k.expectStep(5);
    const h = k.add('cylinder');
    k.expectStep(5); // a solid tube, not a hole yet
    k.hole(h);
    k.expectStep(6);
    k.move(h, 0, 0);
    expect(k.guide.done).toBe(true);
    return k;
  },
  (unit) => {
    const k = new Kid(4, unit);
    k.expectStep(0);
    expect(checkPasses(currentStep(k.guide)!.check, k.tree)).toBe(false);
    const marker = unit === 'in' ? IN : 25; // a 1 in thing
    k.guide = confirmStep(k.guide, k.tree, marker).guide;
    k.expectStep(1);
    expect(k.guide.measuredMm).toBe(marker);
    const cap = k.add('cylinder');
    k.expectStep(2);
    k.reach(cap, 'wide', marker + 0.5 * IN);
    k.expectStep(3);
    const pocket = k.add('cylinder');
    k.expectStep(4);
    k.hole(pocket);
    // As wide as the thing itself is too tight, so the build waits here.
    k.expectStep(5);
    k.taps(pocket, 'wide', 1, 1); // one step bigger
    k.expectStep(6);
    k.move(pocket, 0, 0);
    k.expectStep(6);
    k.taps(pocket, 'up', 1, unit === 'in' ? 1 : 2);
    k.taps(pocket, 'tall', 1, 3);
    expect(k.guide.done).toBe(true);
    return k;
  },
];
