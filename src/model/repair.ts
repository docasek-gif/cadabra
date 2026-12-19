// Repairs harmless damage in a tree that was read back from the device or a file:
// an unknown color goes back to the default, a name that isn't text is dropped.
// Sizes and positions are NOT touched here; the engine's validation explains those.
import type { FeatureTree } from './featureTree';
import { isColorId } from './colors';

export const MAX_SHAPE_NAME = 30;

/** Fixes the tree in place (call it on a copy you own) and returns it. */
export function repairTree<T extends FeatureTree>(tree: T): T {
  for (const f of tree.features as unknown as Record<string, unknown>[]) {
    if ('color' in f && !isColorId(f.color)) delete f.color;
    if ('name' in f) {
      if (typeof f.name !== 'string') delete f.name;
      else {
        // eslint-disable-next-line no-control-regex
        const clean = f.name.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
        if (clean) f.name = clean.slice(0, MAX_SHAPE_NAME);
        else delete f.name;
      }
    }
  }
  return tree;
}
