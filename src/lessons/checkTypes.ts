// What a check looks like, and how to read one from untrusted data (teacher files).
// No geometry here, so the Home screen can read lesson data without loading the maths.
import type { FeatureKind } from '../model/featureTree';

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
