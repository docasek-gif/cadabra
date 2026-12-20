// Words for where a teen sketch sits (Polish 1c): the plane choices offered when a sketch is
// started, and the short tag shown after a sketch's name in the feature tree. Words only:
// the planes themselves are `BASE_PLANES` / `planeOnFace` in sketchGeom.ts.
import type { BasePlane, PlaneRef } from './teenTypes';

export interface PlaneChoice {
  plane: BasePlane;
  title: string;
  hint: string;
}

/** The three base planes, in the order they are offered. */
export const PLANE_CHOICES: readonly PlaneChoice[] = [
  { plane: 'top', title: 'Top', hint: 'flat, like the floor · seen from above' },
  { plane: 'front', title: 'Front', hint: 'standing up, facing you' },
  { plane: 'right', title: 'Right', hint: 'standing up, facing right' },
];

const BASE_TAG: Record<BasePlane, string> = { top: 'Top', front: 'Front', right: 'Right' };

/** The short tag after a sketch's name in the tree: "Top", "Front", "Right" or "top face". */
export function planeTag(on: PlaneRef): string {
  if ('base' in on) return BASE_TAG[on.base] ?? 'plane';
  return on.face === 'slanted' ? 'slanted face' : `${on.face} face`;
}

/** What to say when the tapped face is curved. */
export const CURVED_FACE_NOTE =
  'That face is curved, so it can’t hold a sketch. Tap a flat face, or pick Top, Front or Right.';
