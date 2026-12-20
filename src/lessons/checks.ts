// The checks that tell a lesson step when it is done. A check is plain data (so lessons
// and teacher files can be written as JSON) and is evaluated against the feature tree
// only: "there is a tube", "a hole is inside it", "it is at least 3 in tall".
//
// Checks are forgiving on purpose: a size counts if it is within TOL_MM of the goal
// (so mm mode, which snaps to whole millimeters, can reach "3 in"), shapes may be in any
// order, and a build with extra shapes still passes.
import type { Feature, FeatureKind, FeatureTree } from '../model/featureTree';
import { featureBounds, featureContains, featureHeight, featureWidth } from '../model/geometry';

/** Sizes may be this far (mm) short of a goal and still count. */
export const TOL_MM = 1;

export const CHECK_KINDS: readonly FeatureKind[] = [
  'box',
  'cylinder',
  'sphere',
  'cone',
  'text',
  'outline',
];

/** A shape that matches a description. Every key is optional; all given keys must hold. */
export interface Match {
  kind?: FeatureKind;
  mode?: 'solid' | 'hole';
  /** At least this many shapes match (default 1). */
  count?: number;
  /** Sizes in mm. Width = left to right (letters: the word), height = how far it stands up. */
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  maxHeight?: number;
  /** The longer side of the shape seen from above. */
  minSpan?: number;
  /** A box whose three sides are (nearly) the same. */
  cube?: boolean;
  /** Width must be this much over the child's measurement (mm), e.g. 0.5..10 = a little bigger. */
  overMeasured?: { min?: number; max?: number };
}

export type Check =
  /** The child taps "I did it". */
  | { type: 'confirm' }
  /** The child enters a measurement; later checks can use it (`overMeasured`). */
  | { type: 'measure' }
  /** There is a shape (or `count` shapes) like this. */
  | ({ type: 'has' } & Match)
  /** A hole sits in a solid. */
  | {
      type: 'holeIn';
      holeKind?: FeatureKind;
      solidKind?: FeatureKind;
      /** 'whole': the whole hole is inside the solid's footprint. 'center': its middle is. */
      fit: 'center' | 'whole';
      /** The hole goes right through the solid. */
      through?: boolean;
      /** The hole reaches the solid's top (a cup is open). */
      opensTop?: boolean;
      /** The hole starts a little above the solid's bottom (a cup has a floor). */
      leaveFloor?: boolean;
      /** The hole crosses the solid's top face (a dent). */
      dent?: boolean;
      maxHoleWidth?: number;
      /** At least this many holes (default 1). */
      count?: number;
    }
  /** All solids touch each other, so the model is one piece. */
  | { type: 'joined'; min?: number };

export interface CheckContext {
  /** What the child measured (mm), if the lesson asked. */
  measuredMm?: number;
}

export const CHECK_TYPES = ['confirm', 'measure', 'has', 'holeIn', 'joined'] as const;

/** Does a step with this check need the child to tap (instead of watching the build)? */
export const isManual = (c: Check) => c.type === 'confirm' || c.type === 'measure';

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

function touching(a: Feature, b: Feature): boolean {
  const ba = featureBounds(a);
  const bb = featureBounds(b);
  const e = 0.5;
  if (ba.max.z < bb.min.z - e || bb.max.z < ba.min.z - e) return false;
  if (a.kind === 'cylinder' && b.kind === 'cylinder') {
    const d = Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y);
    return d <= (a.diameter + b.diameter) / 2 + e;
  }
  return (
    ba.min.x <= bb.max.x + e &&
    bb.min.x <= ba.max.x + e &&
    ba.min.y <= bb.max.y + e &&
    bb.min.y <= ba.max.y + e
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

// --- Reading a check from untrusted data (teacher files) -----------------------

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const MAX_MM = 2000;

function num(v: unknown): number | undefined | null {
  if (v === undefined) return undefined;
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_MM) return v;
  return null; // present but not usable
}

function kindOf(v: unknown): FeatureKind | undefined | null {
  if (v === undefined) return undefined;
  return CHECK_KINDS.includes(v as FeatureKind) ? (v as FeatureKind) : null;
}

/** A check from untrusted data, or null when it isn't a usable check. */
export function cleanCheck(raw: unknown): Check | null {
  if (!isRec(raw)) return null;
  const optBool = (k: string) => (raw[k] === true ? true : undefined);
  const out = (o: Rec): Rec =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  switch (raw.type) {
    case 'confirm':
      return { type: 'confirm' };
    case 'measure':
      return { type: 'measure' };
    case 'joined': {
      const min = num(raw.min);
      if (min === null) return null;
      return out({ type: 'joined', min }) as Check;
    }
    case 'has': {
      const fields = ['minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'minSpan'] as const;
      const vals: Rec = {};
      for (const k of fields) {
        const v = num(raw[k]);
        if (v === null) return null;
        vals[k] = v;
      }
      const kind = kindOf(raw.kind);
      const count = num(raw.count);
      if (kind === null || count === null) return null;
      if (raw.mode !== undefined && raw.mode !== 'solid' && raw.mode !== 'hole') return null;
      let overMeasured: { min?: number; max?: number } | undefined;
      if (raw.overMeasured !== undefined) {
        if (!isRec(raw.overMeasured)) return null;
        const min = num(raw.overMeasured.min);
        const max = num(raw.overMeasured.max);
        if (min === null || max === null) return null;
        overMeasured = out({ min, max }) as { min?: number; max?: number };
      }
      return out({
        type: 'has',
        kind,
        mode: raw.mode,
        count: count === undefined ? undefined : Math.min(50, Math.round(count)),
        ...vals,
        cube: optBool('cube'),
        overMeasured,
      }) as Check;
    }
    case 'holeIn': {
      if (raw.fit !== 'center' && raw.fit !== 'whole') return null;
      const holeKind = kindOf(raw.holeKind);
      const solidKind = kindOf(raw.solidKind);
      const maxHoleWidth = num(raw.maxHoleWidth);
      const count = num(raw.count);
      if (holeKind === null || solidKind === null || maxHoleWidth === null || count === null) {
        return null;
      }
      return out({
        type: 'holeIn',
        holeKind,
        solidKind,
        fit: raw.fit,
        through: optBool('through'),
        opensTop: optBool('opensTop'),
        leaveFloor: optBool('leaveFloor'),
        dent: optBool('dent'),
        maxHoleWidth,
        count: count === undefined ? undefined : Math.min(50, Math.round(count)),
      }) as Check;
    }
    default:
      return null;
  }
}
