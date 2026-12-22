// Teen work in kid mode (Milestone 10): everything made in Cadabra Teen is one locked block.
// It is shown, printed and cut by kid holes like any solid, but the kid tools can't change it.
// Nothing here is saved: the block is simply the teen steps that are in the build.
import type { FeatureTree } from './featureTree';
import { teenItems } from './teenTree';

/** Stands for the locked block where the kid screen uses a shape's id (never a real id). */
export const TEEN_BLOCK = 'teen-block';

export const hasTeenWork = (tree: FeatureTree): boolean => teenItems(tree).length > 0;

const teenPart = (t: FeatureTree) =>
  JSON.stringify([teenItems(t), t.rollback ?? null, t.turn ?? null]);

/** Is everything a teen made (steps, rollback bar, turn for printing) the same in both? */
export const sameTeenWork = (a: FeatureTree, b: FeatureTree): boolean =>
  teenPart(a) === teenPart(b);
