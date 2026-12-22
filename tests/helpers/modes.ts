// Builds with both kid shapes and teen steps, for the Milestone 10 tests.
import { box, cylinder, type FeatureTree } from '../../src/model/featureTree';
import type { SketchPlane } from '../../src/model/teenTypes';
import { circleSketch, cut, extrude, rectSketch, teenTree } from './teen';

export const IN = 25.4;

/** A teen's 3 × 2 × 1 in block, one corner on the origin, with a 1 in hole through it. */
export const teenBlock = (): FeatureTree => {
  const top = { o: [0, 0, IN], n: [0, 0, 1], x: [1, 0, 0] } as SketchPlane;
  return teenTree(
    rectSketch('s1', 3 * IN, 2 * IN),
    extrude('x1', 's1', IN),
    circleSketch('s2', IN, IN, IN / 2, top, { face: 'top' }),
    cut('c1', 's2'),
  );
};

/** The teen block with a kid's orange tower half on its right end, and a kid's hole. */
export const mixedBuild = (): FeatureTree => ({
  ...teenBlock(),
  features: [
    box({
      id: 'tower',
      name: 'Tower',
      color: 'orange',
      size: { x: IN, y: IN, z: 2 * IN },
      position: { x: 3 * IN, y: IN, z: 0 },
    }),
    cylinder({
      id: 'dowel',
      name: 'Dowel',
      mode: 'hole',
      diameter: IN / 2,
      height: 2 * IN,
      position: { x: 2 * IN, y: IN / 2, z: -IN / 2 },
    }),
  ],
});

/** A teen's cut through a kid's box that isn't under it any more: the cut can't be built. */
export const brokenBuild = (): FeatureTree => {
  const t = mixedBuild();
  return {
    ...t,
    teen: t.teen!.map((x) =>
      x.id === 's2'
        ? circleSketch('s2', 9 * IN, 9 * IN, IN / 2, (x as { plane: SketchPlane }).plane, {
            face: 'top',
          })
        : x,
    ),
  };
};
