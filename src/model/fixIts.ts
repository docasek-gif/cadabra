// Milestone 9c: fix-it hints. A step can't be built: what could be done about it? Two kinds of
// answers: changes to the part, and only ones that were tried and really build ("Use a smaller
// radius: 0.1 in"), and buttons that open the right place to change something ("Edit Sketch 1").
// Pure: the engine is asked through `Ask`, so this can be tested with and without a kernel.
import { holeFace } from './placing';
import { foundPicks, keepPicks, pickCount } from './partPicks';
import { faceHolds, faceTriangles, makeFaceRef, type PartTopo } from './partRefs';
import { sourceSurfaces } from './partSources';
import { BASE_PLANES, dot, toPlane, toWorld } from './sketchGeom';
import { wordCorners, wordFrame } from './teenText';
import {
  canCopy,
  findItem,
  isCopyFeature,
  isEditFeature,
  isFeature,
  makesSolid,
  moveBefore,
  nextName,
  replaceItem,
  rolledBackTo,
  setRollback,
  setSuppressed,
  sketchesBefore,
  teenItems,
  usesSketch,
} from './teenTree';
import {
  AXIS_X,
  AXIS_Y,
  type BasePlane,
  type CircularItem,
  type CutItem,
  type EditFeature,
  type FaceRef,
  type HoleItem,
  type MirrorItem,
  type P2,
  type PatternItem,
  type RevolveItem,
  type SketchPlane,
  type TeenFeature,
  type TeenItem,
  type TextItem,
  type Toward,
} from './teenTypes';
import { MAX_DEPTH_MM, MIN_DEPTH_MM } from './teenValidate';
import { MAX_LETTER_MM, MIN_LETTER_MM } from './text';
import { formatLength } from './units';
import type { Unit } from '../state/settings';
import type { FeatureTree } from './featureTree';
import type { FeatureError } from './validate';

export type Fix = { key: string; label: string } & (
  | /** A change to the part that was tried and builds. */ {
      do: 'change';
      edit: (t: FeatureTree) => FeatureTree;
    }
  | /** Opens this step's panel, to pick or type something else. */ { do: 'open'; id: string }
  | { do: 'sketch'; id: string }
  | /** The trouble is in a shape made in Kid mode. */ { do: 'kid' }
  | { do: 'undo' }
);

export type Tried = { ok: true; empty: boolean } | { ok: false; errors: FeatureError[] };
export interface Ask {
  /** Build this (nothing is shown). */
  try: (t: FeatureTree) => Promise<Tried>;
  /** The edges and faces of this part, or null when it can't be built or is empty. */
  topo: (t: FeatureTree) => Promise<PartTopo | null>;
}
export interface Hints {
  /** What the hints are for: an earlier step, when that one turns out to be broken too. */
  error: FeatureError;
  fixes: Fix[];
}

/** Every try costs the engine a build, so it stops looking at some point. */
const MAX_TRIES = 30;

const MM = [
  0.1, 0.2, 0.3, 0.5, 0.8, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80,
  100, 150, 200, 300, 500, 1000, 2000,
];
const INCH = [
  0.005, 0.01, 0.02, 0.03, 0.05, 0.075, 0.1, 0.125, 0.15, 0.2, 0.25, 0.3, 0.375, 0.5, 0.625, 0.75,
  1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 15, 20, 40, 75,
].map((v) => Math.round(v * 25.4 * 1e6) / 1e6);
/** Sizes a person would type, smallest first (mm). */
export const niceSizes = (unit: Unit): number[] => (unit === 'in' ? INCH : MM);

const list = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

// --- Buttons that open something (nothing to try) ---------------------------------------------

/** What has to be tapped again for this step. */
export function againLabel(f: TeenFeature): string {
  if (f.kind === 'fillet' || f.kind === 'chamfer') return 'Pick the edges again';
  if (f.kind === 'shell') return 'Pick the faces again';
  if (f.kind === 'hole' || f.kind === 'text') return 'Tap its face again';
  if (f.kind === 'circular') return 'Pick what it turns around again';
  return `Edit ${f.name}`;
}

/** The right place to change something by hand. Shown at once, before anything was tried. */
export function openers(tree: FeatureTree, error: FeatureError): Fix[] {
  const x = findItem(tree, error.featureId);
  if (!x) {
    if (error.featureId && tree.features.some((f) => f.id === error.featureId))
      return [{ key: 'kid', label: 'Fix it in Kid mode', do: 'kid' }];
    return [{ key: 'undo', label: 'Undo the last change', do: 'undo' }];
  }
  if (!isFeature(x)) return [{ key: 'sketch', label: `Edit ${x.name}`, do: 'sketch', id: x.id }];
  const out: Fix[] = [];
  if (error.code === 'teen-lost' || error.code === 'teen-picks')
    out.push({ key: 'again', label: againLabel(x), do: 'open', id: x.id });
  const drawn = ['teen-profile', 'teen-axis', 'teen-cut-missed', 'teen-kernel', 'teen-number'];
  const sk = usesSketch(x) ? findItem(tree, x.sketch) : null;
  if (sk?.kind === 'sketch' && drawn.includes(error.code))
    out.push({ key: 'sketch', label: `Edit ${sk.name}`, do: 'sketch', id: sk.id });
  return out;
}

// --- Changes to try -----------------------------------------------------------------------

/** One idea. `empty` says that a part with nothing left is fine. */
interface Idea {
  key: string;
  label: string;
  edit: (t: FeatureTree) => FeatureTree;
  empty?: boolean;
}
/** Ideas for one hint, best first; the first one that builds is used. Null: nothing there. */
type Look = () => Promise<Idea | null>;

class Enough extends Error {}

class Finder {
  private tries = 0;
  private topoOnce: Promise<PartTopo | null> | null = null;
  readonly tree: FeatureTree;
  readonly at: number;
  private readonly unit: Unit;
  private readonly ask: Ask;
  private readonly stop: () => boolean;

  constructor(tree: FeatureTree, at: number, unit: Unit, ask: Ask, stop: () => boolean) {
    this.tree = tree;
    this.at = at;
    this.unit = unit;
    this.ask = ask;
    this.stop = stop;
  }

  fmt = (mm: number) => formatLength(mm, this.unit, 'teen');
  sizes = () => niceSizes(this.unit);

  /** The part just before the step, to find faces and edges in. */
  topo(): Promise<PartTopo | null> {
    this.topoOnce ??= this.ask.topo(rolledBackTo(this.tree, this.at));
    return this.topoOnce;
  }

  /** Does the part build, up to and including this step? */
  async works(idea: Idea): Promise<boolean> {
    if (this.stop() || this.tries >= MAX_TRIES) throw new Enough();
    const next = idea.edit(this.tree);
    if (next === this.tree) return false;
    this.tries++;
    const r = await this.ask.try(rolledBackTo(next, this.at + 1));
    return r.ok && (!r.empty || idea.empty === true);
  }

  first =
    (...ideas: (Idea | null)[]): Look =>
    async () => {
      for (const i of ideas) if (i && (await this.works(i))) return i;
      return null;
    };

  /** The biggest of these (smallest first) that builds: halving, not one by one. */
  biggest =
    (values: number[], idea: (v: number) => Idea): Look =>
    async () => {
      let lo = 0;
      let hi = values.length - 1;
      let best: Idea | null = null;
      while (lo <= hi) {
        // Close to the top first: it is mostly just a bit too big.
        const mid = best ? (lo + hi) >> 1 : Math.max(lo, hi - ((hi - lo) >> 2));
        const i = idea(values[mid]!);
        if (await this.works(i)) {
          best = i;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      return best;
    };
}

const set =
  (item: TeenItem) =>
  (t: FeatureTree): FeatureTree =>
    replaceItem(t, item);

const TO_WORD: Record<Toward, string> = {
  left: 'the left',
  right: 'the right',
  front: 'the front',
  back: 'the back',
  up: 'the top',
  down: 'the bottom',
};
const OPPOSITE: Record<Toward, Toward> = {
  left: 'right',
  right: 'left',
  front: 'back',
  back: 'front',
  up: 'down',
  down: 'up',
};
const PLANE_NAME: Record<BasePlane, string> = { top: 'Top', front: 'Front', right: 'Right' };

/** Steps above that are switched off: maybe this one needs them. */
function switchOn(s: Finder, x: TeenFeature): Look {
  const off = teenItems(s.tree)
    .slice(0, s.at)
    .filter((y): y is TeenFeature => isFeature(y) && y.suppressed === true)
    .reverse();
  const needed = isCopyFeature(x) ? off.filter((y) => x.of.includes(y.id)) : [];
  // Only what could matter: what it copies, or what makes the part.
  const rank = (y: TeenFeature) => (needed.includes(y) ? 0 : makesSolid(y) ? 1 : 2);
  return s.first(
    needed.length > 1
      ? {
          key: 'on',
          label: `Switch ${list(needed.map((y) => y.name).reverse())} back on`,
          edit: (t) => needed.reduce((u, y) => setSuppressed(u, y.id, false), t),
        }
      : null,
    ...off
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, 4)
      .map((y) => ({
        key: 'on',
        label: `Switch ${y.name} back on`,
        edit: (t: FeatureTree) => setSuppressed(t, y.id, false),
      })),
  );
}

/** A number that is far too small, far too big or no number at all: the nearest good one. */
function numbers(s: Finder, f: TeenFeature): Idea | null {
  const inch = s.sizes() === INCH;
  const small = inch ? 1.27 : 1;
  const good = (v: unknown, min: number, max: number, usual: number): number | null => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return usual;
    return v < min ? Math.max(small, min) : v > max ? max : null;
  };
  const length = (
    what: string,
    v: unknown,
    put: (v: number) => TeenFeature,
    min = MIN_DEPTH_MM,
    max = MAX_DEPTH_MM,
  ): Idea | null => {
    const to = good(v, min, max, inch ? 6.35 : 5);
    return to === null
      ? null
      : { key: 'size', label: `Make ${what} ${s.fmt(to)}`, edit: set(put(to)) };
  };
  const angle = (v: unknown, put: (v: number) => TeenFeature): Idea | null =>
    good(v, 1, 360, 360) === null
      ? null
      : { key: 'size', label: 'Make the angle 360°', edit: set(put(360)) };
  switch (f.kind) {
    case 'extrude':
      return length('the depth', f.depth, (depth) => ({ ...f, depth }));
    case 'cut':
      return f.through ? null : length('the depth', f.depth, (depth) => ({ ...f, depth }));
    case 'revolve':
      return angle(f.angle, (v) => ({ ...f, angle: v }));
    case 'fillet':
      return length('the radius', f.r, (r) => ({ ...f, r }));
    case 'chamfer':
      return length('the size', f.d, (d) => ({ ...f, d }));
    case 'shell':
      return length('the walls', f.t, (t) => ({ ...f, t }));
    case 'pattern':
      return (
        length('the space', f.a.gap, (gap) => ({ ...f, a: { ...f.a, gap } })) ??
        (f.b ? length('the second space', f.b.gap, (gap) => ({ ...f, b: { ...f.b!, gap } })) : null)
      );
    case 'circular':
      return angle(f.angle, (v) => ({ ...f, angle: v }));
    case 'mirror':
      return null;
    case 'text':
      return (
        length('the letters', f.size, (size) => ({ ...f, size }), MIN_LETTER_MM, MAX_LETTER_MM) ??
        length(f.cut ? 'the depth' : 'the thickness', f.depth, (depth) => ({ ...f, depth }))
      );
    case 'hole': {
      const wide = length('the hole', f.d, (d) => ({ ...f, d }));
      if (wide) return { ...wide, label: `${wide.label} wide` };
      const deep = f.through ? null : length('the depth', f.depth, (depth) => ({ ...f, depth }));
      if (deep || !f.top) return deep;
      const { top } = f;
      const head =
        top.d > f.d ? length('the head', top.d, (d) => ({ ...f, top: { ...top, d } })) : null;
      if (head) return head;
      if (!(top.d > f.d))
        return {
          key: 'head',
          label: `Make the screw head ${s.fmt(f.d * 2)} wide`,
          edit: set({ ...f, top: { ...top, d: f.d * 2 } }),
        };
      if (top.t === 'bore') {
        const h = length('the head depth', top.h, (v) => ({ ...f, top: { ...top, h: v } }));
        if (h) return h;
      }
      const head2 = top.t === 'bore' ? top.h : (top.d - f.d) / 2;
      const deeper = s.sizes().find((v) => v >= head2 + f.d / 2) ?? head2 * 2;
      return {
        key: 'deeper',
        label: `Make the hole deeper: ${s.fmt(deeper)}`,
        edit: set({ ...f, depth: deeper }),
      };
    }
  }
}

/** The middle of a flat face, as measured on it. */
function middleOf(topo: PartTopo, face: number, pl: SketchPlane): P2 {
  const surf = topo.faces[face]!.surf;
  const [start, count] = faceTriangles(topo, face);
  const { triangles, vertices: v } = topo.mesh;
  const lo: P2 = [Infinity, Infinity];
  const hi: P2 = [-Infinity, -Infinity];
  let biggest = 0;
  let inside: P2 = [0, 0];
  for (let t = start; t < start + count; t++) {
    const p = [0, 1, 2].map((k) => {
      const i = triangles[t * 3 + k]! * 3;
      return toPlane(pl, [v[i]!, v[i + 1]!, v[i + 2]!]);
    }) as [P2, P2, P2];
    for (const q of p)
      for (const c of [0, 1] as const) {
        lo[c] = Math.min(lo[c], q[c]);
        hi[c] = Math.max(hi[c], q[c]);
      }
    const [a, b, c] = p;
    const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]));
    if (area > biggest) {
      biggest = area;
      inside = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
    }
  }
  const mid: P2 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
  const on = surf.t === 'plane' && faceHolds(topo, face, toWorld(pl, mid), surf.n);
  return (on ? mid : inside).map((x) => Math.round(x * 100) / 100) as P2;
}

/** Its face is gone: the closest one that looks the same way. */
async function nextFace(s: Finder, ref: FaceRef): Promise<FaceRef | null> {
  const topo = await s.topo();
  if (!topo) return null;
  const far = (d: number) => Math.abs(d - dot(ref.n, ref.p));
  const like = topo.faces.flatMap((f, i) =>
    f.surf.t === 'plane' && dot(f.surf.n, ref.n) > 1 - 1e-6 ? [{ i, d: far(f.surf.d) }] : [],
  );
  const best = like.sort((a, b) => a.d - b.d)[0];
  return best ? makeFaceRef(topo, best.i, sourceSurfaces(rolledBackTo(s.tree, s.at))) : null;
}

function editLooks(s: Finder, f: EditFeature, code: string): Look[] {
  const gone: Look = async () => {
    const topo = await s.topo();
    if (!topo) return null;
    const found = foundPicks(f, topo, sourceSurfaces(rolledBackTo(s.tree, s.at)));
    const left = keepPicks(f, (i) => found[i]?.ok === true);
    const lost = pickCount(f) - pickCount(left);
    if (lost === 0 || pickCount(left) === 0) return null;
    const thing = f.kind === 'shell' ? 'face' : 'edge';
    return s.first({
      key: 'drop',
      label:
        lost === 1 ? `Leave out the ${thing} that is gone` : `Leave out the ${lost} that are gone`,
      edit: set(left),
    })();
  };
  if (code === 'teen-lost') return [gone, switchOn(s, f)];
  const now = f.kind === 'fillet' ? f.r : f.kind === 'chamfer' ? f.d : f.t;
  const smaller = s.sizes().filter((v) => v < now * 0.999);
  const word =
    f.kind === 'fillet'
      ? 'Use a smaller radius'
      : f.kind === 'chamfer'
        ? 'Use a smaller size'
        : 'Use thinner walls';
  const size = s.biggest(smaller, (v) => ({
    key: 'smaller',
    label: `${word}: ${s.fmt(v)}`,
    edit: set(
      f.kind === 'fillet' ? { ...f, r: v } : f.kind === 'chamfer' ? { ...f, d: v } : { ...f, t: v },
    ),
  }));
  const rounded = teenItems(s.tree)
    .slice(0, s.at)
    .find((x) => (x.kind === 'fillet' || x.kind === 'chamfer') && !x.suppressed);
  const order: Look =
    f.kind === 'shell' && rounded
      ? s.first({
          key: 'order',
          label: `Move ${f.name} before ${rounded.name}`,
          edit: (t) => moveBefore(t, f.id, rounded.id),
        })
      : async () => null;
  // One edge that doesn't fit among several that do.
  const one: Look = async () => {
    const n = pickCount(f);
    if (n < 2 || n > 6) return null;
    return s.first(
      ...Array.from({ length: n }, (_, k) => ({
        key: 'one-less',
        label: `Leave out the ${f.kind === 'shell' ? 'face' : 'edge'} that doesn't fit`,
        edit: set(keepPicks(f, (i) => i !== k)),
      })),
    )();
  };
  return [size, order, one];
}

function cutLooks(s: Finder, f: CutItem, code: string): Look[] {
  if (code === 'teen-nothing-to-cut') {
    const name = /^Cut \d+$/.test(f.name) ? nextName(s.tree, 'extrude') : f.name;
    return [
      switchOn(s, f),
      s.first({
        key: 'extrude',
        label: 'Make it an Extrude instead',
        edit: set({
          id: f.id,
          kind: 'extrude',
          name,
          sketch: f.sketch,
          depth: f.depth,
          ...(f.flip ? { flip: true } : {}),
        }),
      }),
    ];
  }
  if (f.through) return [];
  const turned: CutItem = { ...f };
  if (f.flip) delete turned.flip;
  else turned.flip = true;
  return [
    s.first({ key: 'flip', label: 'Cut the other way', edit: set(turned) }),
    s.first({ key: 'through', label: 'Cut through all', edit: set({ ...f, through: true }) }),
  ];
}

function revolveLooks(s: Finder, f: RevolveItem): Look[] {
  const sk = findItem(s.tree, f.sketch);
  const lines = sk?.kind === 'sketch' ? sk.entities.filter((e) => e.t === 'line') : [];
  const around = (axis: string, label: string): Idea | null =>
    axis === f.axis ? null : { key: 'axis', label, edit: set({ ...f, axis }) };
  return [
    s.first(
      around(AXIS_Y, "Spin around the sketch's up/down axis"),
      around(AXIS_X, "Spin around the sketch's across axis"),
      ...lines.slice(0, 8).map((l) => around(l.id, 'Spin around one of its own lines')),
    ),
  ];
}

function holeLooks(s: Finder, f: HoleItem, code: string): Look[] {
  if (code === 'teen-lost')
    return [
      async () => {
        const face = f.face && (await nextFace(s, f.face));
        return s.first(
          face
            ? {
                key: 'face',
                label: 'Put it on the closest face that looks the same way',
                edit: set({ ...f, face }),
              }
            : null,
        )();
      },
      switchOn(s, f),
    ];
  const middle: Look = async () => {
    const topo = await s.topo();
    const on = topo && holeFace(f, topo, sourceSurfaces(rolledBackTo(s.tree, s.at)));
    if (!topo || !on || f.at.length !== 1) return null;
    const [x, y] = middleOf(topo, on.face, on.plane);
    return s.first({
      key: 'middle',
      label: 'Move it to the middle of the face',
      edit: set({ ...f, at: [{ ...f.at[0]!, x, y }] }),
    })();
  };
  const some: Look = async () => {
    if (f.at.length < 2 || f.at.length > 12) return null;
    const good: HoleItem['at'] = [];
    for (const spot of f.at)
      if (await s.works({ key: '', label: '', edit: set({ ...f, at: [spot] }) })) good.push(spot);
    const n = f.at.length - good.length;
    if (n === 0 || good.length === 0) return null;
    return s.first({
      key: 'leave',
      label: n === 1 ? 'Leave out the hole that misses' : `Leave out the ${n} holes that miss`,
      edit: set({ ...f, at: good }),
    })();
  };
  return [some, middle];
}

function textLooks(s: Finder, f: TextItem, code: string): Look[] {
  const src = sourceSurfaces(rolledBackTo(s.tree, s.at));
  if (code === 'teen-lost')
    return [
      async () => {
        const face = f.on && 'face' in f.on && (await nextFace(s, f.on.face));
        return s.first(
          face
            ? {
                key: 'face',
                label: 'Put it on the closest face that looks the same way',
                edit: set({ ...f, on: { face } }),
              }
            : null,
        )();
      },
      switchOn(s, f),
    ];
  const raised: TextItem = { ...f };
  delete raised.cut;
  const raise = s.first(
    f.cut ? { key: 'raise', label: 'Raise the letters instead', edit: set(raised) } : null,
  );
  if (code === 'teen-no-part') return [raise, switchOn(s, f)];

  /** The biggest nice size (at most today's) at which the whole word lies on its face. */
  const fitting = async (
    centered: boolean,
  ): Promise<{ x: number; y: number; size: number } | null> => {
    const topo = await s.topo();
    if (!topo || !f.on) return null;
    let on: { face: number; plane: SketchPlane } | null = null;
    if ('face' in f.on) on = holeFace(f.on, topo, src);
    else {
      const pl = BASE_PLANES[f.on.base];
      const flat = topo.faces.findIndex(
        (x) =>
          x.surf.t === 'plane' &&
          Math.abs(Math.abs(dot(x.surf.n, pl.n)) - 1) < 1e-6 &&
          Math.abs(x.surf.d) < 0.01,
      );
      if (flat >= 0) on = { face: flat, plane: pl };
    }
    if (!on) return null;
    const { face, plane } = on;
    const n = (topo.faces[face]!.surf as { n: SketchPlane['n'] }).n;
    const [x, y] = centered ? middleOf(topo, face, plane) : [f.x, f.y];
    const sizes = [...s.sizes().filter((v) => v >= MIN_LETTER_MM && v < f.size * 0.999), f.size];
    for (const size of sizes.reverse()) {
      const box = wordCorners({ text: f.text, size }, wordFrame({ ...f, x, y }, plane));
      if (box.every((p) => faceHolds(topo, face, p, n))) return { x, y, size };
    }
    return null;
  };
  const smaller: Look = async () => {
    const to = await fitting(false);
    if (!to || to.size === f.size) return null;
    return s.first({
      key: 'smaller',
      label: `Make the letters smaller: ${s.fmt(to.size)}`,
      edit: set({ ...f, size: to.size }),
    })();
  };
  const middle: Look = async () => {
    const to = await fitting(true);
    if (!to) return null;
    const same = to.size === f.size;
    return s.first({
      key: 'middle',
      label: `Move it to the middle of the face${same ? '' : `, ${s.fmt(to.size)} tall`}`,
      edit: set({ ...f, ...to }),
    })();
  };
  const shallow = s.biggest(
    s.sizes().filter((v) => v < f.depth * 0.999),
    (v) => ({ key: 'shallow', label: `Cut less deep: ${s.fmt(v)}`, edit: set({ ...f, depth: v }) }),
  );
  if (code === 'teen-loose' && f.cut) return [shallow, raise];
  return [middle, smaller, ...(code === 'teen-kernel' ? [nudge(s, f)] : [])];
}

function patternLooks(s: Finder, f: PatternItem, code: string): Look[] {
  const rows = (['a', 'b'] as const).flatMap((k) => (f[k] ? [{ k, r: f[k] }] : []));
  const put = (k: 'a' | 'b', r: Partial<PatternItem['a']>) =>
    set({ ...f, [k]: { ...f[k]!, ...r } });
  const counts = rows.map(({ k, r }): Look => {
    if (!Number.isInteger(r.n) || r.n < 2)
      return s.first({ key: `n-${k}`, label: 'Make 2 of them', edit: put(k, { n: 2 }) });
    const fewer = Array.from({ length: Math.min(r.n - 2, 400) }, (_, i) => i + 2);
    return s.biggest(fewer, (n) => ({
      key: `n-${k}`,
      label: rows.length > 1 ? `Make ${n} toward ${TO_WORD[r.to]}` : `Make ${n} of them`,
      edit: put(k, { n }),
    }));
  });
  if (code === 'teen-count') return counts;
  const turns = rows.map(({ k, r }) =>
    s.first({
      key: `to-${k}`,
      label: `Go toward ${TO_WORD[OPPOSITE[r.to]]} instead`,
      edit: put(k, { to: OPPOSITE[r.to] }),
    }),
  );
  const gaps = rows.map(({ k, r }) =>
    s.biggest(
      s.sizes().filter((v) => v >= 1 && v < r.gap * 0.999),
      (gap) => ({
        key: `gap-${k}`,
        label: `Put them closer together: ${s.fmt(gap)}`,
        edit: put(k, { gap }),
      }),
    ),
  );
  return [...turns, ...gaps, ...counts];
}

function circularLooks(s: Finder, f: CircularItem, code: string): Look[] {
  const fewer = (k: number) =>
    s.biggest(
      Array.from({ length: Math.max(0, Math.min(f.n - 2, k)) }, (_, i) => i + 2),
      (n) => ({ key: 'n', label: `Make ${n} of them`, edit: set({ ...f, n }) }),
    );
  if (code === 'teen-count')
    return [
      Number.isInteger(f.n) && f.n >= 2
        ? fewer(400)
        : s.first({ key: 'n', label: 'Make 2 of them', edit: set({ ...f, n: 2 }) }),
    ];
  if (code === 'teen-lost')
    return [
      s.first({
        key: 'line',
        label: 'Turn around the same line as before',
        edit: set({ ...f, axis: { o: f.axis.o, x: f.axis.x } }),
      }),
      switchOn(s, f),
    ];
  const middle: Look = async () => {
    const topo = await s.topo();
    if (!topo) return null;
    const v = topo.mesh.vertices;
    const o = [0, 1, 2].map((c) => {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = c; i < v.length; i += 3) {
        lo = Math.min(lo, v[i]!);
        hi = Math.max(hi, v[i]!);
      }
      return Math.round((lo + hi) * 5000) / 10000;
    }) as CircularItem['axis']['o'];
    return s.first({
      key: 'around',
      label: 'Turn around the middle of the part',
      edit: set({ ...f, axis: { o, x: code === 'teen-axis' ? [0, 0, 1] : f.axis.x } }),
    })();
  };
  return code === 'teen-axis' ? [middle] : [middle, fewer(400)];
}

function mirrorLooks(s: Finder, f: MirrorItem, code: string): Look[] {
  const above = teenItems(s.tree).slice(0, s.at);
  const steps: MirrorItem = { ...f };
  delete steps.whole;
  if (code === 'teen-backwards') {
    const word = above.find((x) => x.kind === 'text' && !x.suppressed);
    const known = f.of.filter((id) => above.some((x) => x.id === id && canCopy(x)));
    const of = known.length > 0 ? known : word ? [word.id] : [];
    return [
      s.first(
        word
          ? {
              key: 'order',
              label: `Move ${f.name} before ${word.name}`,
              edit: (t) => moveBefore(t, f.id, word.id),
            }
          : null,
      ),
      s.first({
        key: 'steps',
        label: `Mirror only ${list(of.map((id) => findItem(s.tree, id)!.name))}`,
        edit: set({ ...steps, of }),
      }),
    ];
  }
  const planes = (['right', 'front', 'top'] as const)
    .filter((b) => !('base' in f.plane && f.plane.base === b))
    .map((base) =>
      s.first({
        key: `plane-${base}`,
        label: `Mirror across the ${PLANE_NAME[base]} plane`,
        edit: set({ ...f, plane: { base } }),
      }),
    );
  if (code === 'teen-lost')
    return [
      async () => {
        const face = 'face' in f.plane ? await nextFace(s, f.plane.face) : null;
        return s.first(
          face
            ? {
                key: 'face',
                label: 'Use the closest face that looks the same way',
                edit: set({ ...f, plane: { face } }),
              }
            : null,
        )();
      },
      ...planes,
    ];
  return [
    ...planes,
    s.first(
      f.whole
        ? null
        : { key: 'whole', label: 'Mirror the whole part', edit: set({ ...f, whole: true }) },
    ),
  ];
}

/** What it copies is gone, switched off, or comes later. */
function sourceLooks(s: Finder, f: PatternItem | CircularItem | MirrorItem): Look[] {
  const above = teenItems(s.tree).slice(0, s.at);
  const of = f.of.filter((id) =>
    above.some((x) => x.id === id && canCopy(x) && !(isFeature(x) && x.suppressed)),
  );
  const left = f.of.filter((id) => !of.includes(id)).map((id) => findItem(s.tree, id)?.name);
  const last = above.filter((x) => canCopy(x) && !(isFeature(x) && x.suppressed)).at(-1);
  return [
    switchOn(s, f),
    s.first(
      of.length > 0
        ? {
            key: 'without',
            label: left.every(Boolean)
              ? `Leave out ${list(left as string[])}`
              : 'Leave out what is gone',
            edit: set({ ...f, of }),
          }
        : last
          ? { key: 'other', label: `Copy ${last.name} instead`, edit: set({ ...f, of: [last.id] }) }
          : null,
    ),
  ];
}

/** The kernel gave up: a slightly different size often goes through. */
function nudge(s: Finder, f: TeenFeature): Look {
  const by = (mm: number, k: number) => Math.round(mm * k * 100) / 100;
  const near = (what: string, mm: number, put: (v: number) => TeenFeature): (Idea | null)[] =>
    [0.98, 1.02, 0.9, 1.1].map((k) => ({
      key: 'nudge',
      label: `Make ${what} ${s.fmt(by(mm, k))}`,
      edit: set(put(by(mm, k))),
    }));
  if (f.kind === 'extrude' || (f.kind === 'cut' && !f.through))
    return s.first(...near('the depth', f.depth, (depth) => ({ ...f, depth })));
  if (f.kind === 'hole') return s.first(...near('the hole', f.d, (d) => ({ ...f, d })));
  if (f.kind === 'text') return s.first(...near('the letters', f.size, (size) => ({ ...f, size })));
  return async () => null;
}

function looksFor(s: Finder, f: TeenFeature, code: string): Look[] {
  if (code === 'teen-number' || code === 'teen-size') return [s.first(numbers(s, f))];
  if (code === 'teen-no-sketch' && usesSketch(f))
    return [
      s.first(
        ...sketchesBefore(s.tree, s.at)
          .reverse()
          .slice(0, 5)
          .map((sk) => ({
            key: 'use',
            label: `Use ${sk.name}`,
            edit: set({ ...f, sketch: sk.id }),
          })),
      ),
    ];
  if (code === 'teen-profile' || code === 'teen-picks' || code === 'teen-text') return [];
  if (code === 'teen-no-source' && isCopyFeature(f)) return sourceLooks(s, f);
  if (code === 'teen-no-part' && f.kind !== 'text') return [switchOn(s, f)];
  if (isEditFeature(f)) return editLooks(s, f, code);
  switch (f.kind) {
    case 'cut':
      return code === 'teen-kernel' ? [nudge(s, f)] : cutLooks(s, f, code);
    case 'extrude':
      return [nudge(s, f)];
    case 'revolve':
      return code === 'teen-axis' ? revolveLooks(s, f) : [];
    case 'hole':
      return code === 'teen-kernel' ? [nudge(s, f)] : holeLooks(s, f, code);
    case 'text':
      return textLooks(s, f, code);
    case 'pattern':
      return patternLooks(s, f, code);
    case 'circular':
      return circularLooks(s, f, code);
    case 'mirror':
      return mirrorLooks(s, f, code);
  }
}

// --- The way out ----------------------------------------------------------------------------

/** Switched off together: this step, and the patterns and mirrors that copy it. */
export function offWith(tree: FeatureTree, id: string): string[] {
  const off = new Set([id]);
  for (const x of teenItems(tree))
    if (
      isCopyFeature(x) &&
      !x.suppressed &&
      !(x.kind === 'mirror' && x.whole) &&
      x.of.some((s) => off.has(s))
    )
      off.add(x.id);
  return [...off];
}

function switchOff(tree: FeatureTree, id: string): Idea {
  const ids = offWith(tree, id);
  const names = ids.map((x) => findItem(tree, x)!.name);
  return {
    key: 'off',
    label:
      names.length > 3
        ? `Switch off ${names[0]} and the ${names.length - 1} steps that copy it`
        : `Switch off ${list(names)}`,
    edit: (t) => ids.reduce((u, x) => setSuppressed(u, x, true), t),
    empty: true,
  };
}

const change = (i: Idea): Fix => ({ key: i.key, label: i.label, do: 'change', edit: i.edit });

/**
 * Look for changes that make this step build. At most `max` of them, best first, then
 * (`wayOut`) one that always leads out of the trouble: switching the step off, or else going
 * back to just before it. Every one was tried. Never throws; `stop` ends it early.
 */
export async function findFixes(
  tree: FeatureTree,
  error: FeatureError,
  unit: Unit,
  ask: Ask,
  {
    max = 2,
    wayOut = true,
    stop = () => false,
  }: { max?: number; wayOut?: boolean; stop?: () => boolean } = {},
): Promise<Hints> {
  const at = teenItems(tree).findIndex((x) => x.id === error.featureId);
  const f = teenItems(tree)[at];
  const fixes: Fix[] = [];
  if (!f || !isFeature(f)) return { error, fixes };
  const s = new Finder(tree, at, unit, ask, stop);
  let out: Fix | null = null;
  try {
    // A plain mistake in this step is reported before the kernel has built the steps above it.
    const before = await ask.try(rolledBackTo(tree, at));
    const first = before.ok ? null : before.errors.find((e) => findItem(tree, e.featureId));
    if (first && first.featureId !== f.id)
      return findFixes(tree, first, unit, ask, { max, wayOut, stop });
    if (!before.ok) return { error, fixes };
    if (wayOut) {
      const off = switchOff(tree, f.id);
      out = (await s.works(off))
        ? change(off)
        : {
            key: 'back',
            label: `Go back to just before ${f.name}`,
            do: 'change',
            edit: (t) => setRollback(t, at),
          };
    }
    for (const look of looksFor(s, f, error.code)) {
      if (fixes.length >= max) break;
      const idea = await look();
      if (idea && !fixes.some((x) => x.label === idea.label)) fixes.push(change(idea));
    }
  } catch (e) {
    // Looked long enough, or the engine had to restart: what was found so far still holds.
    if (!(e instanceof Enough) && fixes.length === 0 && !out) return { error, fixes };
  }
  return { error, fixes: out ? [...fixes, out] : fixes };
}
