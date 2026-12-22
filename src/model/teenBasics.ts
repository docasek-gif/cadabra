// The light checks for teen items that every reader needs (the home screen too): is the
// structure readable, are the numbers numbers. Deeper checks (closed shapes, crossing lines,
// references) are in teenValidate.ts, which only the engine and the teen workspace load.
import type { FeatureError } from './validate';
import { MAX_COPIES, MAX_PICKS, MAX_TEEN_ITEMS, TEEN_KINDS } from './teenTypes';

// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u001f\u007f]+/g;

export type TeenProblem =
  | 'teen-number'
  | 'teen-size'
  | 'teen-sketch'
  | 'teen-no-sketch'
  | 'teen-profile'
  | 'teen-axis'
  | 'teen-nothing-to-cut'
  | 'teen-cut-missed'
  | 'teen-kernel'
  | 'teen-no-part'
  | 'teen-picks'
  | 'teen-lost'
  | 'teen-wont-fit'
  | 'teen-no-source'
  | 'teen-count'
  | 'teen-text'
  | 'teen-loose'
  | 'teen-backwards';

/** Generic wording; teen messages usually name the feature and are made where the problem is found. */
export const TEEN_MESSAGES: Record<TeenProblem, string> = {
  'teen-number': 'A size in this feature is not a usable number.',
  'teen-size': 'A size in this feature is too small or too big.',
  'teen-sketch': "This sketch can't be read.",
  'teen-no-sketch': 'The sketch this feature uses is missing.',
  'teen-profile': "This feature's sketch has no usable closed shape.",
  'teen-axis': "This revolve's axis can't be used.",
  'teen-nothing-to-cut': 'There is nothing to cut yet.',
  'teen-cut-missed': "This cut doesn't touch the part.",
  'teen-kernel': "The CAD kernel couldn't build this feature.",
  'teen-no-part': 'There is no part to change yet.',
  'teen-picks': 'Nothing is picked for this feature.',
  'teen-lost': "Something this feature uses isn't there any more.",
  'teen-wont-fit': "This size doesn't fit here.",
  'teen-no-source': "What this feature copies isn't there any more.",
  'teen-count': "This feature can't make that many copies.",
  'teen-text': "These letters can't be made.",
  'teen-loose': "Some letters aren't joined to the part.",
  'teen-backwards': 'The copied letters would read backwards.',
};

type Rec = Record<string, unknown>;
const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isV3 = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(isNum);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 64;

function sketchShapeOk(s: Rec): boolean {
  const pl = s.plane;
  if (!isRecord(pl) || !isV3(pl.o) || !isV3(pl.n) || !isV3(pl.x)) return false;
  if (!Array.isArray(s.points) || !Array.isArray(s.entities)) return false;
  if (!Array.isArray(s.cons) || !Array.isArray(s.dims)) return false;
  const ids = new Set<string>(['O']);
  for (const p of s.points as unknown[]) {
    if (!isRecord(p) || !isStr(p.id) || !isNum(p.x) || !isNum(p.y) || ids.has(p.id)) return false;
    ids.add(p.id);
  }
  const has = (v: unknown) => typeof v === 'string' && ids.has(v);
  const ents = new Set<string>();
  for (const e of s.entities as unknown[]) {
    if (!isRecord(e) || !isStr(e.id) || ents.has(e.id) || ids.has(e.id)) return false;
    ents.add(e.id);
    if (e.t === 'line') {
      if (!has(e.a) || !has(e.b)) return false;
    } else if (e.t === 'arc') {
      if (!has(e.a) || !has(e.b) || !isNum(e.r)) return false;
      if (typeof e.ccw !== 'boolean' || typeof e.big !== 'boolean') return false;
    } else if (e.t === 'circle') {
      if (!has(e.c) || !isNum(e.r)) return false;
    } else return false;
  }
  return true;
}

/** Is this one teen item readable? (Bad numbers in features are reported separately.) */
export function teenItemReadable(x: unknown): boolean {
  if (!isRecord(x) || !isStr(x.id) || !TEEN_KINDS.includes(x.kind as never)) return false;
  if (x.kind === 'sketch') return sketchShapeOk(x);
  // Picked edges and faces: only that there is a sane list (each one is checked by the engine).
  if (x.kind === 'fillet' || x.kind === 'chamfer' || x.kind === 'shell') {
    const picks = x.kind === 'shell' ? x.faces : x.edges;
    return Array.isArray(picks) && picks.length <= MAX_PICKS;
  }
  if (x.kind === 'hole') {
    if (x.face !== undefined && !isRecord(x.face)) return false;
    if (x.top !== undefined && !isRecord(x.top)) return false;
    if (!Array.isArray(x.at) || x.at.length > MAX_COPIES) return false;
    const spots = x.at as unknown[];
    const ids = new Set(spots.map((s) => (isRecord(s) && isStr(s.id) ? s.id : null)));
    return !ids.has(null) && ids.size === spots.length;
  }
  if (x.kind === 'text') {
    if (typeof x.text !== 'string' || x.text.length > 200) return false;
    if (x.on === undefined) return true;
    if (!isRecord(x.on)) return false;
    return PLANE_REFS.includes(x.on.base as string) || isRecord(x.on.face);
  }
  if (x.kind === 'pattern' || x.kind === 'circular' || x.kind === 'mirror') {
    if (!Array.isArray(x.of) || x.of.length > MAX_TEEN_ITEMS || !x.of.every(isStr)) return false;
    if (x.kind === 'pattern') return isRecord(x.a) && (x.b === undefined || isRecord(x.b));
    if (x.kind === 'circular') return isRecord(x.axis) && isV3(x.axis.o) && isV3(x.axis.x);
    if (!isRecord(x.plane)) return false;
    return PLANE_REFS.includes(x.plane.base as string) || isRecord(x.plane.face);
  }
  if (!isStr(x.sketch)) return false;
  if (x.kind === 'revolve') return isStr(x.axis);
  return true;
}

const fail = (
  featureId: string,
  code: 'bad-shape' | 'bad-tree',
  message: string,
): FeatureError => ({
  featureId,
  code,
  message,
});

/** Structure problems in the teen list (an unreadable item makes the tree unusable). */
export function validateTeenLight(tree: Rec, kidIds: Set<string>): FeatureError[] {
  if (tree.teen === undefined) return [];
  if (!Array.isArray(tree.teen) || tree.teen.length > MAX_TEEN_ITEMS) {
    return [fail('', 'bad-tree', "This part's feature list can't be read.")];
  }
  const errors: FeatureError[] = [];
  const seen = new Set(kidIds);
  for (const x of tree.teen as unknown[]) {
    const id = isRecord(x) && typeof x.id === 'string' ? x.id : '';
    if (!teenItemReadable(x) || seen.has(id)) {
      errors.push(fail(id, 'bad-shape', TEEN_MESSAGES['teen-sketch']));
    }
    seen.add(id);
  }
  return errors;
}

const BASE_NAME: Record<string, string> = {
  sketch: 'Sketch',
  extrude: 'Extrude',
  cut: 'Cut',
  revolve: 'Revolve',
  fillet: 'Fillet',
  chamfer: 'Chamfer',
  shell: 'Shell',
  hole: 'Hole',
  text: 'Text',
  pattern: 'Pattern',
  circular: 'Circular pattern',
  mirror: 'Mirror',
};
const CON_KINDS = ['h', 'v', 'par', 'perp', 'eq', 'ang'];
const PLANE_REFS = ['top', 'front', 'right'];
const FACE_REFS = ['top', 'bottom', 'front', 'back', 'left', 'right', 'slanted'];

function cleanName(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback;
  const c = v.replace(CONTROLS, ' ').trim().replace(/\s+/g, ' ');
  return c.slice(0, 30).trim() || fallback;
}

/**
 * Repairs harmless damage in readable teen items (call on a copy you own): names, what a
 * sketch sits on, on/off switches, sizes and constraints that point at nothing, and a
 * rollback bar out of range. Geometry numbers are not touched; the engine explains those.
 */
export function repairTeen(tree: Rec): void {
  if (!Array.isArray(tree.teen)) {
    delete tree.teen;
    delete tree.rollback;
    return;
  }
  const items = tree.teen as Rec[];
  if (items.length === 0) delete tree.teen;
  const r = tree.rollback;
  if (
    r !== undefined &&
    !(Number.isInteger(r) && (r as number) >= 0 && (r as number) < items.length)
  )
    delete tree.rollback;
  const counts: Record<string, number> = {};
  for (const x of items) {
    const kind = String(x.kind);
    counts[kind] = (counts[kind] ?? 0) + 1;
    x.name = cleanName(x.name, `${BASE_NAME[kind] ?? 'Item'} ${counts[kind]}`);
    for (const k of ['both', 'flip', 'suppressed', 'through', 'whole', 'cut']) {
      if (k in x && typeof x[k] !== 'boolean') delete x[k];
    }
    if ((x.kind === 'cut' || x.kind === 'hole') && typeof x.through !== 'boolean')
      x.through = false;
    if (x.kind !== 'sketch') continue;
    const on = x.on as Rec | undefined;
    const okOn =
      isRecord(on) &&
      ((typeof on.base === 'string' && PLANE_REFS.includes(on.base)) ||
        (typeof on.face === 'string' && FACE_REFS.includes(on.face)));
    if (!okOn) x.on = { base: 'top' };
    const pts = new Set(['O', ...(x.points as Rec[]).map((p) => p.id as string)]);
    const ents = new Map((x.entities as Rec[]).map((e) => [e.id as string, e.t as string]));
    x.cons = (x.cons as unknown[]).filter(
      (c): c is Rec =>
        isRecord(c) &&
        isStr(c.id) &&
        typeof c.t === 'string' &&
        // Known kinds must point at real lines; other (newer) kinds are kept untouched.
        (!CON_KINDS.includes(c.t) || ents.get(c.e as string) === 'line') &&
        (!['par', 'perp', 'eq'].includes(c.t) || ents.get(c.f as string) === 'line') &&
        (c.t !== 'ang' ||
          (isNum(c.v) &&
            c.v > 0 &&
            c.v < 180 &&
            (c.f === undefined || ents.get(c.f as string) === 'line'))),
    );
    x.dims = (x.dims as unknown[]).filter((d): d is Rec => {
      if (!isRecord(d) || !isStr(d.id) || !isNum(d.v) || !(d.v > 0)) return false;
      if (d.t === 'len') return ents.get(d.e as string) === 'line';
      if (d.t === 'r') {
        const t = ents.get(d.e as string);
        return t === 'arc' || t === 'circle';
      }
      if (d.t === 'dx' || d.t === 'dy') return pts.has(d.a as string) && pts.has(d.b as string);
      return false;
    });
  }
}
