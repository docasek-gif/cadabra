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
import { activeItems, isFeature, rolledBackTo, teenItems, usesSketch } from './teenTree';
import { edgeRefOk, faceRefOk } from './refCheck';
import { sourceSurfaces, type SourceSurface } from './partSources';
import type { FeatureTree } from './featureTree';
import type { EditFeature, SketchFeature, SketchItem, SketchPlane, TeenFeature } from './teenTypes';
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

export type PreparedFeature = PreparedSketchFeature | PreparedEdit;
export const isEdit = (p: PreparedFeature): p is PreparedEdit => 'sources' in p;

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
  const at = teenItems(tree).findIndex((x) => x.id === f.id);
  const sources = sourceSurfaces(at < 0 ? tree : rolledBackTo(tree, at));
  return { ok: true, prepared: { feature: f, sources } };
}

/** Check one feature against the items before it. */
export function prepareFeature(tree: FeatureTree, f: TeenFeature): Prepared {
  if (!usesSketch(f)) return prepareEdit(tree, f);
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
