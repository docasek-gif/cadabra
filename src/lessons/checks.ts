// The checks that tell a lesson step when it is done. A check is plain data (so lessons
// and teacher files can be written as JSON) and is evaluated against the feature tree
// only: "there is a tube", "a hole is inside it", "it is at least 3 in tall".
//
// Checks are forgiving on purpose: a size counts if it is within TOL_MM of the goal
// (so mm mode, which snaps to whole millimeters, can reach "3 in"), shapes may be in any
// order, and a build with extra shapes still passes.
import type { Feature, FeatureTree } from '../model/featureTree';
import { featureBounds, featureContains, featureHeight, featureWidth } from '../model/geometry';
import { TOL_MM, type Check, type CheckContext, type Match } from './checkTypes';

export * from './checkTypes';

function matches(f: Feature, m: Match, ctx: CheckContext): boolean {
  if (m.kind && f.kind !== m.kind) return false;
  if (m.mode && f.mode !== m.mode) return false;
  const w = featureWidth(f);
  const h = featureHeight(f);
  if (m.minWidth !== undefined && w < m.minWidth - TOL_MM) return false;
  if (m.maxWidth !== undefined && w > m.maxWidth + TOL_MM) return false;
  if (m.minHeight !== undefined && h < m.minHeight - TOL_MM) return false;
  if (m.maxHeight !== undefined && h > m.maxHeight + TOL_MM) return false;
  if (m.minSpan !== undefined) {
    const b = featureBounds(f);
    const span = Math.max(b.max.x - b.min.x, b.max.y - b.min.y);
    if (span < m.minSpan - TOL_MM) return false;
  }
  if (m.cube) {
    if (f.kind !== 'box') return false;
    const { x, y, z } = f.size;
    if (Math.max(x, y, z) - Math.min(x, y, z) > 8) return false;
  }
  if (m.overMeasured) {
    if (ctx.measuredMm === undefined) return false;
    const over = w - ctx.measuredMm;
    const { min, max } = m.overMeasured;
    if (min !== undefined && over < min - 0.01) return false;
    if (max !== undefined && over > max + TOL_MM) return false;
  }
  return true;
}

/** Points around the footprint of a shape (its corners, or a ring for round shapes). */
function rim(f: Feature): { x: number; y: number }[] {
  const b = featureBounds(f);
  const cx = (b.min.x + b.max.x) / 2;
  const cy = (b.min.y + b.max.y) / 2;
  const hx = (b.max.x - b.min.x) / 2;
  const hy = (b.max.y - b.min.y) / 2;
  if (f.kind === 'box' || f.kind === 'text') {
    return [
      { x: cx - hx, y: cy - hy },
      { x: cx + hx, y: cy - hy },
      { x: cx - hx, y: cy + hy },
      { x: cx + hx, y: cy + hy },
    ];
  }
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * hx, y: cy + Math.sin(a) * hy });
  }
  return pts;
}

function holeFits(hole: Feature, solid: Feature, c: Extract<Check, { type: 'holeIn' }>): boolean {
  const hb = featureBounds(hole);
  const sb = featureBounds(solid);
  // They must share some height.
  if (!(hb.min.z < sb.max.z - 0.5 && hb.max.z > sb.min.z + 0.5)) return false;
  const z = (Math.max(hb.min.z, sb.min.z) + Math.min(hb.max.z, sb.max.z)) / 2;
  const mid = { x: hole.position.x, y: hole.position.y, z };
  const bmid = {
    x: (hb.min.x + hb.max.x) / 2,
    y: (hb.min.y + hb.max.y) / 2,
    z,
  };
  if (!featureContains(solid, mid, 0.3) && !featureContains(solid, bmid, 0.3)) return false;
  if (c.fit === 'whole') {
    if (!rim(hole).every((p) => featureContains(solid, { ...p, z }, 0.3))) return false;
  }
  if (c.through && !(hb.min.z <= sb.min.z + TOL_MM && hb.max.z >= sb.max.z - TOL_MM)) return false;
  if (c.opensTop && hb.max.z < sb.max.z - TOL_MM) return false;
  if (c.leaveFloor && hb.min.z < sb.min.z + 1.5) return false;
  if (c.dent && !(hb.min.z < sb.max.z - TOL_MM && hb.max.z > sb.max.z + TOL_MM)) return false;
  if (c.maxHoleWidth !== undefined && featureWidth(hole) > c.maxHoleWidth + TOL_MM) return false;
  return true;
}

/** Two solids must share some volume or a face, so the printed model is one piece (touching along a line or at a point is not enough). */
function touching(a: Feature, b: Feature): boolean {
  const ba = featureBounds(a);
  const bb = featureBounds(b);
  if (ba.max.z < bb.min.z - 0.05 || bb.max.z < ba.min.z - 0.05) return false;
  const overlap = 1; // mm
  if (a.kind === 'cylinder' && b.kind === 'cylinder') {
    const d = Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y);
    return d <= (a.diameter + b.diameter) / 2 - overlap;
  }
  return (
    ba.min.x <= bb.max.x - overlap &&
    bb.min.x <= ba.max.x - overlap &&
    ba.min.y <= bb.max.y - overlap &&
    bb.min.y <= ba.max.y - overlap
  );
}

/** Is every solid connected (through touching) to the others? */
function joined(tree: FeatureTree, min: number): boolean {
  const solids = tree.features.filter((f) => f.mode === 'solid');
  if (solids.length < Math.max(1, min)) return false;
  const seen = new Set<number>([0]);
  const queue = [0];
  while (queue.length) {
    const i = queue.pop()!;
    solids.forEach((s, j) => {
      if (!seen.has(j) && touching(solids[i]!, s)) {
        seen.add(j);
        queue.push(j);
      }
    });
  }
  return seen.size === solids.length;
}

/** Is the check satisfied by this build? Manual checks (confirm, measure) never are. */
export function checkPasses(c: Check, tree: FeatureTree, ctx: CheckContext = {}): boolean {
  switch (c.type) {
    case 'confirm':
    case 'measure':
      return false;
    case 'has':
      return tree.features.filter((f) => matches(f, c, ctx)).length >= (c.count ?? 1);
    case 'holeIn': {
      const holes = tree.features.filter(
        (f) => f.mode === 'hole' && (!c.holeKind || f.kind === c.holeKind),
      );
      const solids = tree.features.filter(
        (f) => f.mode === 'solid' && (!c.solidKind || f.kind === c.solidKind),
      );
      const good = holes.filter((h) => solids.some((s) => holeFits(h, s, c)));
      return good.length >= (c.count ?? 1);
    }
    case 'joined':
      return joined(tree, c.min ?? 1);
  }
}
