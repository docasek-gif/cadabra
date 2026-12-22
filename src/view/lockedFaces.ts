// Which parts of the shown model belong to the locked block (Milestone 10)? The engine gives
// one joined mesh, so every kernel face is given to a kid shape if it lies in or on one (a
// teen's cut through a kid box leaves box), and to the locked block otherwise.
import type { Bounds, MeshData } from '../engine/core';
import type { FeatureTree } from '../model/featureTree';
import { solidAt } from '../model/geometry';

export interface LockedFaces {
  /** For each triangle: 1 = the locked block's. */
  triangles: Uint8Array;
  /** The box around them; null when there are none (teen steps only changed kid shapes). */
  bounds: Bounds | null;
}

/** How near a kid shape's surface a point may be and still be on it (like the colors). */
const NEAR = 0.2;

export function lockedFaces(mesh: MeshData, tree: FeatureTree): LockedFaces {
  const v = mesh.vertices;
  const t = mesh.triangles;
  const out = new Uint8Array(t.length / 3);
  const kid = tree.features.some((f) => f.mode === 'solid');
  const groups = mesh.faces?.length ? mesh.faces : Uint32Array.from([0, t.length]);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let g = 0; g < groups.length; g += 2) {
    const from = groups[g]!;
    const to = from + groups[g + 1]!;
    // By area: a sliver at the join must not decide for the whole face.
    let mine = 0;
    let all = 0;
    for (let i = from; kid && i < to; i += 3) {
      const [a, b, c] = [t[i]! * 3, t[i + 1]! * 3, t[i + 2]! * 3];
      const at = (k: number) => (v[a + k]! + v[b + k]! + v[c + k]!) / 3;
      const u = [0, 1, 2].map((k) => v[b + k]! - v[a + k]!) as [number, number, number];
      const w = [0, 1, 2].map((k) => v[c + k]! - v[a + k]!) as [number, number, number];
      const n = {
        x: u[1] * w[2] - u[2] * w[1],
        y: u[2] * w[0] - u[0] * w[2],
        z: u[0] * w[1] - u[1] * w[0],
      };
      const area = Math.hypot(n.x, n.y, n.z);
      if (area === 0) continue;
      const unit = { x: n.x / area, y: n.y / area, z: n.z / area };
      all += area;
      if (solidAt(tree, { x: at(0), y: at(1), z: at(2) }, NEAR, unit) === null) mine += area;
    }
    if (kid && !(mine > all / 2)) continue;
    out.fill(1, from / 3, to / 3);
    for (let i = from; i < to; i++) {
      for (let k = 0; k < 3; k++) {
        const x = v[t[i]! * 3 + k]!;
        min[k] = Math.min(min[k]!, x);
        max[k] = Math.max(max[k]!, x);
      }
    }
  }
  return { triangles: out, bounds: min[0] === Infinity ? null : { min, max } };
}
