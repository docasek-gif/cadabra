// Fix pass 1 (a): which finished sketches the teen view draws. A finished sketch used to be
// invisible until something was made from it. Now a sketch stays drawn (and tappable) after
// "Finish sketch", like in real CAD, until a feature uses it: then the part shows it instead.
import type { FeatureTree } from './featureTree';
import { entityPolyline, pointMap, toWorld } from './sketchGeom';
import { rollbackOf, teenItems, usesSketch } from './teenTree';
import type { SketchItem, V3 } from './teenTypes';

/** The box (world mm) around these sketches' lines, or null when there is nothing. */
export function sketchesBox(sketches: SketchItem[]): { min: V3; max: V3 } | null {
  let min: V3 | null = null;
  let max: V3 | null = null;
  for (const sk of sketches) {
    const pts = pointMap(sk);
    for (const e of sk.entities) {
      for (const p of entityPolyline(e, pts)) {
        const w = toWorld(sk.plane, p);
        min = min ? [Math.min(min[0], w[0]), Math.min(min[1], w[1]), Math.min(min[2], w[2])] : w;
        max = max ? [Math.max(max[0], w[0]), Math.max(max[1], w[1]), Math.max(max[2], w[2])] : w;
      }
    }
  }
  return min && max ? { min, max } : null;
}

/**
 * Finished sketches to draw: built (above the rollback bar), with something in them, and not
 * used by a feature that is built, switched on and not failing (`failed` = ids of features
 * that couldn't be built; a sketch whose only feature fails stays visible).
 */
export function shownSketches(
  tree: FeatureTree,
  failed: ReadonlySet<string> = new Set(),
): SketchItem[] {
  const built = teenItems(tree).slice(0, rollbackOf(tree));
  const used = new Set<string>();
  for (const it of built) {
    if (usesSketch(it) && !it.suppressed && !failed.has(it.id)) used.add(it.sketch);
  }
  return built.filter(
    (x): x is SketchItem => x.kind === 'sketch' && x.entities.length > 0 && !used.has(x.id),
  );
}
