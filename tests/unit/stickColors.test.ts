// Polish 1d: colors where a stuck (turned) shape sinks into a tube. The tube's own surface
// along the join is inside the stuck box, but it must keep the tube's color (it used to take
// the box's color and smear it up the tube's side). Shapes that are not turned keep the old
// rule, so earlier builds look exactly as before.
import { describe, expect, it } from 'vitest';
import { box, cylinder, type Feature, type FeatureTree } from '../../src/model/featureTree';
import { PALETTE } from '../../src/model/colors';
import { stickShape } from '../../src/model/stick';
import { vertexColors, type Rgb } from '../../src/view/colorize';

const IN = 25.4;
const tree = (...features: Feature[]): FeatureTree => ({ version: 1, features });
const toRgb = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];
function colorAt(t: FeatureTree, p: number[], n: number[]): string {
  const c = vertexColors(new Float32Array(p), t, toRgb, new Float32Array(n));
  return Array.from(c, (v) => Math.round(v * 255))
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('');
}
const hex = (rgb: string) => rgb.slice(1).toLowerCase();
const GREEN = PALETTE.find((c) => c.id === 'green')!.hex;
const ORANGE = PALETTE.find((c) => c.id === 'orange')!.hex;

describe('colors where a stuck box sinks into a tube', () => {
  const R = 0.75 * IN;
  const tube = cylinder({ id: 't', diameter: 2 * R, height: 2 * IN, color: 'green' });
  const cube = box({
    id: 'b',
    size: { x: IN, y: IN, z: IN },
    color: 'orange',
    position: { x: 3 * IN, y: 0, z: 0 },
  });
  const r = stickShape(
    tree(tube, cube),
    'b',
    { point: { x: R, y: 0, z: IN }, normal: { x: 1, y: 0, z: 0 } },
    tube,
    'in',
  );
  if (!r.ok) throw new Error('stick failed');
  const t = r.tree;
  const stuck = t.features.find((f) => f.id === 'b')!;

  it('the box is turned and sunk a little into the tube', () => {
    expect(stuck.rot).toBeDefined();
  });

  it("the tube's side inside the box keeps the tube's color", () => {
    // On the round side, 10° round from the tapped spot, at the tapped height: inside the box
    // (the box is 1 in wide and sinks into the curve), facing outwards like the tube.
    const a = (10 * Math.PI) / 180;
    const p = [R * Math.cos(a), R * Math.sin(a), IN];
    const n = [Math.cos(a), Math.sin(a), 0];
    expect(colorAt(t, p, n)).toBe(hex(GREEN));
  });

  it("the box's own outer face keeps the box's color", () => {
    // The box's outside face, facing +x.
    const sz = stuck.kind === 'box' ? stuck.size.z : 0;
    const out = colorAt(t, [R + sz - 1, 0, IN], [1, 0, 0]);
    expect(out).toBe(hex(ORANGE));
  });

  it('shapes that are not turned keep the old rule (the last solid that reaches the point)', () => {
    const a = box({ id: 'a', size: { x: 2 * IN, y: 2 * IN, z: IN }, color: 'green' });
    const b = box({
      id: 'c',
      size: { x: IN, y: IN, z: IN },
      color: 'orange',
      position: { x: 0, y: 0, z: 0.5 * IN },
    });
    // A point of a's top face, inside b, facing up: b's color, as before.
    expect(colorAt(tree(a, b), [0, 0, IN], [0, 0, 1])).toBe(hex(ORANGE));
  });
});
