// The full check of teen features before the CAD kernel sees them (engine and teen screen):
// each feature's sketch exists and comes before it, every number is sane, the sketch has
// closed shapes that don't cross, and a revolve's shape stays on one side of its axis.
// Messages are plain and name the feature, e.g. "Cut 1: Sketch 2 has loose ends...".
import { len3, unit3, dot } from './sketchGeom';
import {
  axisLine,
  PROFILE_MESSAGES,
  regionsBesideAxis,
  sketchRegions,
  type Region,
} from './sketchProfile';
import { MAX_SKETCH_COORD } from './sketchSolve';
import {
  activeItems,
  canCopy,
  copiedIds,
  isCopyFeature,
  isEditFeature,
  isFeature,
  rolledBackTo,
  teenItems,
} from './teenTree';
import { edgeRefOk, faceRefOk } from './refCheck';
import { movesOf, sourceSurfaces, type SourceSurface } from './partSources';
import { TOWARD, type NamedMove } from './copies';
import type { FeatureTree } from './featureTree';
import { MAX_COPIES } from './teenTypes';
import { isGoodText, MAX_LETTER_MM, MIN_LETTER_MM } from './text';
import type {
  CopyFeature,
  EditFeature,
  FaceRef,
  HoleItem,
  SketchFeature,
  SketchItem,
  SketchPlane,
  TeenFeature,
  TeenItem,
  TextItem,
} from './teenTypes';
import type { FeatureError } from './validate';
import type { TeenProblem } from './teenBasics';
import type { P2 } from './teenTypes';

export const MIN_DEPTH_MM = 0.1;
export const MAX_DEPTH_MM = 2000;

/** A checked feature that is made from a sketch. */
export interface PreparedSketchFeature {
  feature: SketchFeature;
  sketch: SketchItem;
  plane: SketchPlane;
  regions: Region[];
  axis?: { p: P2; d: P2 };
}

/** A checked feature that changes the part's own edges or faces (Milestone 9). */
export interface PreparedEdit {
  feature: EditFeature;
  /** Every surface made by the items before it, to find the picked edges and faces again. */
  sources: SourceSurface[];
}

/** A checked Hole step. */
export interface PreparedHole {
  feature: HoleItem;
  face: FaceRef;
  sources: SourceSurface[];
}

/** A checked Text step. */
export interface PreparedText {
  feature: TextItem;
  on: NonNullable<TextItem['on']>;
  sources: SourceSurface[];
}

/** A checked pattern or mirror. */
export interface PreparedCopy {
  feature: CopyFeature;
  moves: NamedMove[];
  sources: SourceSurface[];
}

export type PreparedFeature =
  PreparedSketchFeature | PreparedEdit | PreparedHole | PreparedText | PreparedCopy;
export const isEdit = (p: PreparedFeature): p is PreparedEdit => isEditFeature(p.feature);
export const isHole = (p: PreparedFeature): p is PreparedHole => p.feature.kind === 'hole';
export const isText = (p: PreparedFeature): p is PreparedText => p.feature.kind === 'text';
export const isCopy = (p: PreparedFeature): p is PreparedCopy => isCopyFeature(p.feature);

const err = (f: TeenFeature, code: TeenProblem, text: string, detail?: string): FeatureError => ({
  featureId: f.id,
  code,
  message: `${f.name}: ${text}`,
  ...(detail ? { detail } : {}),
});

/** A plane with unit, square-on directions, or null when its numbers can't make one. */
export function cleanPlane(pl: SketchPlane): SketchPlane | null {
  if (![...pl.o, ...pl.n, ...pl.x].every(Number.isFinite)) return null;
  if (pl.o.some((v) => Math.abs(v) > 10_000)) return null;
  const n = unit3(pl.n);
  if (!n) return null;
  const xin = pl.x;
  const along = dot(xin, n);
  const x = unit3([xin[0] - along * n[0], xin[1] - along * n[1], xin[2] - along * n[2]]);
  if (!x || len3(xin) < 1e-9) return null;
  return { o: pl.o, n, x };
}

function sketchNumbersOk(sk: SketchItem): boolean {
  for (const p of sk.points) {
    if (!(Math.abs(p.x) <= MAX_SKETCH_COORD && Math.abs(p.y) <= MAX_SKETCH_COORD)) return false;
  }
  for (const e of sk.entities) {
    if (e.t !== 'line' && !(e.r > 0.005 && e.r <= MAX_SKETCH_COORD)) return false;
  }
  return true;
}

type Prepared = { ok: true; prepared: PreparedFeature } | { ok: false; error: FeatureError };

const EDIT_WORDS = {
  fillet: { size: 'the radius', none: 'pick at least one edge to round.' },
  chamfer: { size: 'the size', none: 'pick at least one edge to cut at a slant.' },
  shell: { size: 'the wall thickness', none: 'pick at least one flat face to open.' },
} as const;

/** A fillet's radius, a chamfer's size or a shell's wall thickness (mm). */
export const editSize = (f: EditFeature): number =>
  f.kind === 'fillet' ? f.r : f.kind === 'chamfer' ? f.d : f.t;

/** What was picked for it. */
export const picksOf = (f: EditFeature): readonly unknown[] =>
  f.kind === 'shell' ? f.faces : f.edges;

function prepareEdit(tree: FeatureTree, f: EditFeature): Prepared {
  const words = EDIT_WORDS[f.kind];
  const size: unknown = editSize(f);
  if (typeof size !== 'number' || !Number.isFinite(size))
    return { ok: false, error: err(f, 'teen-number', `${words.size} is not a number.`) };
  if (size < MIN_DEPTH_MM || size > MAX_DEPTH_MM)
    return {
      ok: false,
      error: err(f, 'teen-size', `${words.size} must be between 0.1 mm and 2000 mm.`),
    };
  const picks = picksOf(f);
  if (picks.length === 0) return { ok: false, error: err(f, 'teen-picks', words.none) };
  if (!picks.every(f.kind === 'shell' ? faceRefOk : edgeRefOk))
    return {
      ok: false,
      error: err(f, 'teen-picks', "some of what was picked can't be read. Pick it again."),
    };
  return { ok: true, prepared: { feature: f, sources: sourcesBefore(tree, f.id) } };
}

/** Every surface made by the items before this one. */
function sourcesBefore(tree: FeatureTree, id: string): SourceSurface[] {
  const at = teenItems(tree).findIndex((x) => x.id === id);
  return sourceSurfaces(at < 0 ? tree : rolledBackTo(tree, at));
}

/** What is wrong with a size in mm (or null): `what` starts the sentence. */
function badLength(f: TeenFeature, v: unknown, what: string): FeatureError | null {
  if (typeof v !== 'number' || !Number.isFinite(v))
    return err(f, 'teen-number', `${what} is not a number.`);
  if (v < MIN_DEPTH_MM || v > MAX_DEPTH_MM)
    return err(f, 'teen-size', `${what} must be between 0.1 mm and 2000 mm.`);
  return null;
}

function prepareHole(tree: FeatureTree, f: HoleItem): Prepared {
  const no = (error: FeatureError): Prepared => ({ ok: false, error });
  if (!f.face || f.at.length === 0)
    return no(err(f, 'teen-picks', 'tap a flat face where the hole goes.'));
  if (!faceRefOk(f.face))
    return no(err(f, 'teen-picks', "the face it goes into can't be read. Tap it again."));
  const size =
    badLength(f, f.d, 'the width') ?? (f.through ? null : badLength(f, f.depth, 'the depth'));
  if (size) return no(size);
  for (const s of f.at) {
    if (![s.x, s.y].every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_SKETCH_COORD))
      return no(err(f, 'teen-number', "a hole's place is not a usable number."));
  }
  if (f.top) {
    const { top } = f;
    if (top.t !== 'bore' && top.t !== 'sink')
      return no(err(f, 'teen-number', "the screw head's shape can't be read."));
    const bad =
      badLength(f, top.d, "the screw head's width") ??
      (top.t === 'bore' ? badLength(f, top.h, "the screw head's depth") : null);
    if (bad) return no(bad);
    if (top.d <= f.d)
      return no(err(f, 'teen-size', "the screw head's width must be more than the hole's width."));
    if (!f.through && (top.t === 'bore' ? top.h : (top.d - f.d) / 2) >= f.depth)
      return no(
        err(f, 'teen-size', 'the hole must go deeper than the screw head. Make it deeper.'),
      );
  }
  return {
    ok: true,
    prepared: { feature: f, face: f.face, sources: sourcesBefore(tree, f.id) },
  };
}

function prepareText(tree: FeatureTree, f: TextItem): Prepared {
  const no = (error: FeatureError): Prepared => ({ ok: false, error });
  if (!f.on) return no(err(f, 'teen-picks', 'tap a flat face where the text goes.'));
  if ('face' in f.on && !faceRefOk(f.on.face))
    return no(err(f, 'teen-picks', "the face it is on can't be read. Tap it again."));
  if (!isGoodText(f.text))
    return no(err(f, 'teen-text', "these letters can't be made. Type the text again."));
  if (!Number.isFinite(f.size))
    return no(err(f, 'teen-number', "the letters' height is not a number."));
  if (f.size < MIN_LETTER_MM || f.size > MAX_LETTER_MM)
    return no(
      err(f, 'teen-size', 'the letters must be between 3 mm (0.12 in) and 600 mm (23.6 in) tall.'),
    );
  const bad = badLength(f, f.depth, 'the depth');
  if (bad) return no(bad);
  if (![f.x, f.y].every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_SKETCH_COORD))
    return no(err(f, 'teen-number', "the text's place is not a usable number."));
  if (![0, 90, 180, 270].includes(f.turn ?? 0))
    return no(err(f, 'teen-number', 'the text can only be turned by quarter turns.'));
  return { ok: true, prepared: { feature: f, on: f.on, sources: sourcesBefore(tree, f.id) } };
}

/** The first text above this step: a mirrored copy of the whole part would turn it around. */
function textAbove(items: TeenItem[], id: string): TeenItem | undefined {
  const at = items.findIndex((x) => x.id === id);
  return items.slice(0, at < 0 ? items.length : at).find((x) => x.kind === 'text' && !x.suppressed);
}

/** Letters one pattern or mirror may make: each has dozens of little sides, so they take the
 * kernel much longer than holes do. */
export const MAX_COPY_LETTERS = 60;
const lettersIn = (items: TeenItem[], ids: string[]): number =>
  shapesIn(items, ids, (x) => (x.kind === 'text' ? [...x.text.replace(/ /g, '')].length : 0));

/** How many shapes these items give a pattern to copy (three holes in one step are three). */
function shapesIn(
  items: TeenItem[],
  ids: string[],
  each: (x: TeenFeature) => number = (x) => (x.kind === 'hole' ? x.at.length : 1),
): number {
  // Down the list, each item only counting ones above it (so a damaged file can't loop).
  const own = new Map<string, number>();
  const sum = (from: string[]) =>
    [...copiedIds(items, from)].reduce((n, id) => n + (own.get(id) ?? 0), 0);
  for (const x of items) {
    if (isCopyFeature(x)) own.set(x.id, copyCount(x) * sum(x.of));
    else if (isFeature(x)) own.set(x.id, each(x));
  }
  return sum(ids);
}

/** How many copies it makes, not counting the one that is there already. */
export function copyCount(f: CopyFeature): number {
  if (f.kind === 'mirror') return 1;
  return (f.kind === 'circular' ? f.n : f.a.n * (f.b?.n ?? 1)) - 1;
}

const COPY_WORDS = {
  pattern: 'pick what to repeat.',
  circular: 'pick what to repeat.',
  mirror: 'pick what to mirror.',
} as const;

function prepareCopy(tree: FeatureTree, f: CopyFeature): Prepared {
  const no = (code: TeenProblem, text: string): Prepared => ({
    ok: false,
    error: err(f, code, text),
  });
  const items = teenItems(tree);
  const whole = f.kind === 'mirror' && f.whole === true;
  if (!whole) {
    if (f.of.length === 0) return no('teen-picks', COPY_WORDS[f.kind]);
    const at = items.findIndex((x) => x.id === f.id);
    for (const id of f.of) {
      const i = items.findIndex((x) => x.id === id);
      const x = items[i];
      if (!x || !isFeature(x) || (at >= 0 && i >= at))
        return no(
          'teen-no-source',
          'something it copies is missing or comes after it in the list. Pick what to copy again.',
        );
      if (!canCopy(x))
        return no('teen-no-source', `${x.name} can't be copied. Pick something else.`);
      if (x.suppressed)
        return no(
          'teen-no-source',
          `it copies ${x.name}, which is switched off. Switch that on, or pick something else.`,
        );
    }
  }
  const word = whole ? textAbove(items, f.id) : undefined;
  if (word)
    return no(
      'teen-backwards',
      `the copy of ${word.name} would read backwards. Mirror some steps instead, or put this step before ${word.name}.`,
    );
  const count = (n: unknown): Prepared | null =>
    Number.isInteger(n) && (n as number) >= 2
      ? null
      : no('teen-count', 'the count must be a whole number, 2 or more.');
  if (f.kind === 'pattern') {
    for (const r of [f.a, ...(f.b ? [f.b] : [])]) {
      if (!(r.to in TOWARD)) return no('teen-number', "its direction can't be read.");
      const bad = count(r.n);
      if (bad) return bad;
      const gap = badLength(f, r.gap, 'the space');
      if (gap) return { ok: false, error: gap };
    }
  }
  if (f.kind === 'circular') {
    const bad = count(f.n);
    if (bad) return bad;
    if (!(Number.isFinite(f.angle) && f.angle >= 1 && f.angle <= 360))
      return no('teen-size', 'the angle must be from 1° to 360°.');
    if (!unit3(f.axis.x) || f.axis.o.some((v) => Math.abs(v) > MAX_SKETCH_COORD))
      return no('teen-axis', "the line it turns around can't be used. Pick it again.");
  }
  if (f.kind === 'mirror' && 'face' in f.plane && !faceRefOk(f.plane.face))
    return no('teen-picks', "the face it mirrors across can't be read. Pick it again.");
  // Shapes, not just places: three holes copied 40 times are 120 cuts.
  const total = copyCount(f) * (whole ? 1 : shapesIn(items, f.of));
  if (total > MAX_COPIES)
    return no(
      'teen-count',
      `that makes ${total} copies. One step can make ${MAX_COPIES} at most. Use a smaller count.`,
    );
  const letters = whole ? 0 : copyCount(f) * lettersIn(items, f.of);
  if (letters > MAX_COPY_LETTERS)
    return no(
      'teen-count',
      `that makes ${letters} letters to copy. One step can copy ${MAX_COPY_LETTERS} letters at most. Use a smaller count.`,
    );
  const sources = sourcesBefore(tree, f.id);
  const moves = movesOf(f, sources);
  if (!moves)
    return no(
      'teen-lost',
      "the round side it turns around isn't there any more, because an earlier step changed. Pick it again.",
    );
  return { ok: true, prepared: { feature: f, moves, sources } };
}

/** Check one feature against the items before it. */
export function prepareFeature(tree: FeatureTree, f: TeenFeature): Prepared {
  if (f.kind === 'hole') return prepareHole(tree, f);
  if (f.kind === 'text') return prepareText(tree, f);
  if (isCopyFeature(f)) return prepareCopy(tree, f);
  if (isEditFeature(f)) return prepareEdit(tree, f);
  const items = teenItems(tree);
  const at = items.findIndex((x) => x.id === f.id);
  const sk = items.find((x) => x.id === f.sketch);
  const skAt = items.findIndex((x) => x.id === f.sketch);
  if (!sk || sk.kind !== 'sketch' || (at >= 0 && skAt > at)) {
    return {
      ok: false,
      error: err(f, 'teen-no-sketch', 'its sketch is missing or comes after it in the list.'),
    };
  }
  const named = (text: string) => text.replace('{s}', sk.name);
  if (f.kind === 'revolve') {
    if (!(Number.isFinite(f.angle) && f.angle >= 1 && f.angle <= 360))
      return { ok: false, error: err(f, 'teen-size', 'the angle must be from 1° to 360°.') };
  } else if (!(f.kind === 'cut' && f.through)) {
    if (!Number.isFinite(f.depth))
      return { ok: false, error: err(f, 'teen-number', 'the depth is not a number.') };
    if (f.depth < MIN_DEPTH_MM || f.depth > MAX_DEPTH_MM)
      return {
        ok: false,
        error: err(f, 'teen-size', 'the depth must be between 0.1 mm and 2000 mm.'),
      };
  }
  const plane = cleanPlane(sk.plane);
  if (!plane || !sketchNumbersOk(sk)) {
    return {
      ok: false,
      error: err(f, 'teen-number', named('{s} has a size that is out of range.')),
    };
  }
  const prof = sketchRegions(sk, f.kind === 'revolve' ? f.axis : undefined);
  if (!prof.ok) {
    return {
      ok: false,
      error: err(
        f,
        'teen-profile',
        named(PROFILE_MESSAGES[prof.problem]),
        `profile: ${prof.problem}`,
      ),
    };
  }
  if (f.kind === 'revolve') {
    const axis = axisLine(sk, f.axis);
    if (!axis) {
      return {
        ok: false,
        error: err(f, 'teen-axis', 'pick a line or a sketch axis to spin around.'),
      };
    }
    if (!regionsBesideAxis(prof.regions, axis)) {
      return {
        ok: false,
        error: err(f, 'teen-axis', named(PROFILE_MESSAGES.axis), 'profile crosses the axis'),
      };
    }
    return { ok: true, prepared: { feature: f, sketch: sk, plane, regions: prof.regions, axis } };
  }
  return { ok: true, prepared: { feature: f, sketch: sk, plane, regions: prof.regions } };
}

/** Every built (above the rollback bar, not switched off) feature, checked. */
export function validateTeenFull(tree: FeatureTree): {
  errors: FeatureError[];
  prepared: PreparedFeature[];
} {
  const errors: FeatureError[] = [];
  const prepared: PreparedFeature[] = [];
  for (const x of activeItems(tree)) {
    if (!isFeature(x) || x.suppressed) continue;
    const r = prepareFeature(tree, x);
    if (r.ok) prepared.push(r.prepared);
    else errors.push(r.error);
  }
  return { errors, prepared };
}
