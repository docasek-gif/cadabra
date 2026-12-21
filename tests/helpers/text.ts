// Builders for 3D text steps in tests: the face is picked the way the screen does.
import type { FeatureTree } from '../../src/model/featureTree';
import type { PartFace } from '../../src/model/partRefs';
import { insertItem } from '../../src/model/teenTree';
import type { BasePlane, TextItem } from '../../src/model/teenTypes';
import { facingUp, pickFaces } from './edits';

type Where = BasePlane | ((f: PartFace, i: number) => boolean);

/** "Hi", 10 mm tall and 2 mm thick, on the top face (or where it says). */
export const word = (
  t: FeatureTree,
  text: string,
  [x, y]: [number, number],
  more: Partial<TextItem> = {},
  where: Where = facingUp(),
): FeatureTree =>
  insertItem(t, {
    id: 't1',
    kind: 'text',
    name: 'Text 1',
    text,
    size: 10,
    depth: 2,
    on: typeof where === 'string' ? { base: where } : { face: pickFaces(t, where)[0]! },
    x,
    y,
    ...more,
  });
