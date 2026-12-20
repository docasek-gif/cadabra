// Per-shape colors on the combined engine mesh. The engine gives one mesh for all
// shapes joined together, so each point of it is given the color of the (last) solid
// shape that reaches it. Points that no shape claims keep the default color.
import type { FeatureTree } from '../model/featureTree';
import { hexOf, DEFAULT_COLOR, PALETTE } from '../model/colors';
import { solidAt } from '../model/geometry';

export type Rgb = [number, number, number];

/** One RGB triple (0–1) for each point in `vertices` (x, y, z, x, y, z, ...). */
export function vertexColors(
  vertices: Float32Array,
  tree: FeatureTree | null,
  toRgb: (hex: string) => Rgb,
  /** Which way each point faces (x, y, z each): settles points where two shapes touch. */
  normals?: Float32Array,
): Float32Array {
  const defaultHex = PALETTE.find((c) => c.id === DEFAULT_COLOR)!.hex;
  const out = new Float32Array(vertices.length);
  const cache = new Map<string, Rgb>();
  const rgb = (hex: string): Rgb => {
    let c = cache.get(hex);
    if (!c) cache.set(hex, (c = toRgb(hex)));
    return c;
  };
  for (let i = 0; i < vertices.length; i += 3) {
    const hit = tree
      ? solidAt(
          tree,
          { x: vertices[i]!, y: vertices[i + 1]!, z: vertices[i + 2]! },
          0.2,
          normals && normals.length === vertices.length
            ? { x: normals[i]!, y: normals[i + 1]!, z: normals[i + 2]! }
            : undefined,
        )
      : null;
    const [r, g, b] = rgb(hit ? hexOf(hit) : defaultHex);
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
  }
  return out;
}
