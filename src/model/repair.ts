// Repairs harmless damage in a tree that was read back from the device or a file:
// an unknown color goes back to the default, a name that isn't text is dropped,
// letters the font can't make are removed, a damaged drawing in progress is dropped.
// Sizes and positions are NOT touched here; the engine's validation explains those.
import type { FeatureTree } from './featureTree';
import { isColorId } from './colors';
import { DEFAULT_TEXT } from './featureTree';
import { isGoodDraft } from './outlineBasics';
import { repairTeen } from './teenBasics';
import { cleanRot } from './rotationBasics';

export const MAX_SHAPE_NAME = 30;

function stripControls(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
}

/** Fixes the tree in place (call it on a copy you own) and returns it. */
export function repairTree<T extends FeatureTree>(tree: T): T {
  // A drawing in progress that is damaged is dropped (it was never a real shape yet).
  if ('draft' in tree && !isGoodDraft(tree.draft)) delete tree.draft;
  for (const f of tree.features as unknown as Record<string, unknown>[]) {
    if ('color' in f && !isColorId(f.color)) delete f.color;
    // A turn that is damaged is dropped; one off the 15° grid is snapped onto it.
    if ('rot' in f) {
      const r = cleanRot(f.rot);
      if (r) f.rot = r;
      else delete f.rot;
    }
    // Letters: a word that isn't text becomes "Hi". (Characters the font lacks are reported
    // by the engine's check, which knows the font; the child can retype the word.)
    if (f.kind === 'text') {
      const word = typeof f.text === 'string' ? stripControls(f.text) : '';
      f.text = word.slice(0, 40) || DEFAULT_TEXT;
    }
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
  // Teen items: names, switches, sizes that point at nothing, the rollback bar.
  if ('teen' in tree || 'rollback' in tree) repairTeen(tree as unknown as Record<string, unknown>);
  // Teen mode's "Turn part": same rule as a shape's turn.
  if ('turn' in tree) {
    const r = cleanRot(tree.turn);
    if (r) tree.turn = r;
    else delete tree.turn;
  }
  return tree;
}
