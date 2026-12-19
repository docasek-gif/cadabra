// Ready-made models used by the tests and the ?dev page.
import { cylinder, type FeatureTree } from './featureTree';
import { MM_PER_INCH } from './units';

const IN = MM_PER_INCH;

/** Pencil cup sizes, in millimeters. */
export const PENCIL_CUP = {
  outerDiameter: 3 * IN, // 3 in wide
  height: 4 * IN, // 4 in tall
  innerDiameter: 2.5 * IN, // walls ¼ in thick
  floor: 0.25 * IN, // ¼ in floor
} as const;

/**
 * A tube with a smaller tube hole inside, raised by the floor thickness.
 * The hole pokes ¼ in out of the top so the cut is clean (no paper-thin skin).
 */
export function pencilCup(): FeatureTree {
  const { outerDiameter, height, innerDiameter, floor } = PENCIL_CUP;
  return {
    version: 1,
    features: [
      cylinder({ name: 'Cup', diameter: outerDiameter, height }),
      cylinder({
        name: 'Inside',
        mode: 'hole',
        diameter: innerDiameter,
        height, // starts at the floor, so its top is ¼ in above the cup's rim
        position: { x: 0, y: 0, z: floor },
      }),
    ],
  };
}

/** What the pencil cup's volume should be, worked out by hand (mm³). */
export function pencilCupVolume(): number {
  const { outerDiameter, height, innerDiameter, floor } = PENCIL_CUP;
  const outer = Math.PI * (outerDiameter / 2) ** 2 * height;
  const inner = Math.PI * (innerDiameter / 2) ** 2 * (height - floor);
  return outer - inner;
}
