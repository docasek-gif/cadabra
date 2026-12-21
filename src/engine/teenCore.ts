// Teen features with the CAD kernel, strictly in list order: a prepared (already checked)
// extrude, cut or revolve turns its sketch's closed shapes into a solid "tool" on the sketch
// plane, then joins it to the part or cuts it away; a fillet, chamfer or shell changes the
// part itself (teenEdits.ts); holes, patterns and mirrors use and repeat such tools
// (teenCopies.ts). Never throws; a failure names its feature and hands back the part as it
// was just before it.
import { draw, drawCircle, measureVolume, Plane, type Drawing, type Shape3D } from 'replicad';
import { add3, scale3, sub3, toWorld } from '../model/sketchGeom';
import { loopPolygon, type Loop, type Region } from '../model/sketchProfile';
import { polygonArea } from '../model/outline';
import {
  isCopy,
  isEdit,
  isHole,
  isText,
  type PreparedFeature,
  type PreparedSketchFeature,
} from '../model/teenValidate';
import type { SketchPlane, V3 } from '../model/teenTypes';
import type { FeatureError } from '../model/validate';
import { STAY } from '../model/copies';
import { applyCopy, applyHole, applyText, reachFrom, type Repeatable } from './teenCopies';
import { applyEdit } from './teenEdits';

/** Kernel failure text for the log: set by core.ts (it knows how to read kernel exceptions). */
export type Describe = (e: unknown) => string;

/** A loop running counter-clockwise (the kernel wants outsides that way; holes are cut). */
function ccw(l: Loop): Loop {
  if (l.kind === 'circle') return l;
  if (polygonArea(loopPolygon(l)) >= 0) return l;
  const nodes = [l.start, ...l.segs.map((s) => s.to)];
  const segs = [];
  for (let k = l.segs.length; k >= 1; k--) {
    const s = l.segs[k - 1]!;
    const to = nodes[k - 1]!;
    segs.push(s.t === 'arc' ? { t: 'arc' as const, to, mid: s.mid } : { t: 'line' as const, to });
  }
  return { kind: 'path', start: l.start, segs };
}

function loopDrawing(loop: Loop): Drawing {
  const l = ccw(loop);
  if (l.kind === 'circle') return drawCircle(l.r).translate(l.c[0], l.c[1]);
  let pen = draw(l.start);
  const last = l.segs.length - 1;
  l.segs.forEach((s, i) => {
    if (i === last) {
      // The last side ends where it started; close() joins it (an arc still needs drawing).
      if (s.t === 'arc') pen = pen.threePointsArcTo(s.to, s.mid);
      return;
    }
    pen = s.t === 'arc' ? pen.threePointsArcTo(s.to, s.mid) : pen.lineTo(s.to);
  });
  return pen.close();
}

function regionDrawing(r: Region): Drawing {
  let d = loopDrawing(r.outer);
  for (const h of r.holes) d = d.cut(loopDrawing(h));
  return d;
}

interface SketchLike {
  extrude(distance: number, opts?: { extrusionDirection?: V3 }): Shape3D;
  revolve(axis?: V3, opts?: { origin?: V3; angle?: number }): Shape3D;
}

/** Put a region on a plane (shifted by `offset` along its normal). */
function onPlane(r: Region, pl: SketchPlane, offset = 0): SketchLike {
  const plane = new Plane(add3(pl.o, scale3(pl.n, offset)), pl.x, pl.n);
  try {
    return regionDrawing(r).sketchOnPlane(plane) as unknown as SketchLike;
  } finally {
    plane.delete(); // replicad keeps its own copy
  }
}

function fuseAll(parts: Shape3D[]): Shape3D {
  let acc = parts[0]!;
  for (const p of parts.slice(1)) {
    const next = acc.fuse(p);
    acc.delete();
    p.delete();
    acc = next;
  }
  return acc;
}

/** The solid a feature adds or removes. `reach`: how far "through all" goes, both ways. */
function makeTool(p: PreparedSketchFeature, reach: number): Shape3D {
  const f = p.feature;
  const pl = p.plane;
  const neg = scale3(pl.n, -1);
  const tools: Shape3D[] = [];
  try {
    for (const r of p.regions) {
      let s: Shape3D;
      if (f.kind === 'extrude') {
        if (f.both) s = onPlane(r, pl, -f.depth / 2).extrude(f.depth, { extrusionDirection: pl.n });
        else s = onPlane(r, pl).extrude(f.depth, { extrusionDirection: f.flip ? neg : pl.n });
      } else if (f.kind === 'cut') {
        if (f.through) {
          s = onPlane(r, pl, -reach).extrude(2 * reach, { extrusionDirection: pl.n });
        } else {
          s = onPlane(r, pl).extrude(f.depth, { extrusionDirection: f.flip ? pl.n : neg });
        }
      } else {
        const ax = p.axis!;
        const origin = toWorld(pl, ax.p);
        const tip = toWorld(pl, [ax.p[0] + ax.d[0], ax.p[1] + ax.d[1]]);
        s = onPlane(r, pl).revolve(sub3(tip, origin), { origin, angle: f.angle });
      }
      tools.push(s);
    }
    return fuseAll(tools.splice(0));
  } catch (e) {
    tools.forEach((t) => t.delete());
    throw e;
  }
}

export type TeenResult =
  { ok: true; shape: Shape3D | null } | { ok: false; error: FeatureError; partial: Shape3D | null };

/**
 * Parts as they were right after a Text step. Letters are slow for the kernel (a second for a
 * long word), so a change to a later step starts from here instead of doing them again.
 */
const kept: { key: string; shape: Shape3D; made: Map<string, Repeatable[]> }[] = [];
const MAX_KEPT = 3;

function keep(key: string, shape: Shape3D, made: Map<string, Repeatable[]>) {
  kept.unshift({ key, shape: shape.clone(), made: new Map(made) });
  kept.splice(MAX_KEPT).forEach((k) => k.shape.delete());
}

/**
 * Apply features in order, starting from `start` (the joined kid solids, or null). The
 * caller hands over `start` and owns whatever shape comes back (also `partial`).
 * `keyOf`: everything the part is made of up to and including this step, as one string.
 */
export function applyTeen(
  start: Shape3D | null,
  features: PreparedFeature[],
  describe: Describe,
  keyOf?: (id: string) => string,
): TeenResult {
  let acc = start;
  // The shapes each step added or cut away, for the patterns and mirrors after it.
  let made = new Map<string, Repeatable[]>();
  let from = 0;
  for (let i = features.length - 1; i >= 0 && keyOf; i--) {
    if (!isText(features[i]!)) continue;
    const key = keyOf(features[i]!.feature.id);
    const hit = kept.find((k) => k.key === key);
    if (!hit) continue;
    acc?.delete();
    acc = hit.shape.clone();
    made = new Map(hit.made);
    from = i + 1;
    break;
  }
  for (const p of features.slice(from)) {
    if (isEdit(p)) {
      const r = applyEdit(acc, p, describe);
      if (!r.ok) return { ok: false, error: r.error, partial: acc };
      acc?.delete();
      acc = r.shape;
      continue;
    }
    if (isHole(p) || isText(p) || isCopy(p)) {
      const r = isHole(p)
        ? applyHole(acc, p, made.size, describe)
        : isText(p)
          ? applyText(acc, p, made.size, describe)
          : applyCopy(acc, p, made, made.size, describe);
      if (!r.ok) return { ok: false, error: r.error, partial: acc };
      acc?.delete();
      acc = r.shape;
      made.set(p.feature.id, r.made);
      if (isText(p) && keyOf) keep(keyOf(p.feature.id), acc, made);
      continue;
    }
    const f = p.feature;
    const by = {
      order: made.size,
      cuts: f.kind === 'cut',
      o: p.plane.o,
      make: (reach: number) => makeTool(p, reach),
    };
    made.set(f.id, [{ by, move: STAY }]);
    let tool: Shape3D | null = null;
    try {
      if (f.kind === 'cut' && !acc) {
        return {
          ok: false,
          error: {
            featureId: f.id,
            code: 'teen-nothing-to-cut',
            message: `${f.name}: there is nothing to cut yet. Add an Extrude before it.`,
          },
          partial: acc,
        };
      }
      tool = makeTool(p, acc ? reachFrom(acc, [p.plane.o]) : 10);
      if (!(measureVolume(tool) > 0)) throw new Error('the feature has no volume');
      if (!acc) {
        acc = tool;
        tool = null;
        continue;
      }
      const before = measureVolume(acc);
      const next = f.kind === 'cut' ? acc.cut(tool) : acc.fuse(tool);
      tool.delete();
      tool = null;
      if (f.kind === 'cut') {
        const after = next.faces.length === 0 ? 0 : measureVolume(next);
        if (Math.abs(before - after) <= 1e-6 * Math.max(1, before)) {
          next.delete();
          return {
            ok: false,
            error: {
              featureId: f.id,
              code: 'teen-cut-missed',
              message: `${f.name}: the cut doesn't touch the part. Check its sketch, depth and direction.`,
            },
            partial: acc,
          };
        }
      }
      acc.delete();
      acc = next;
    } catch (e) {
      tool?.delete();
      return {
        ok: false,
        error: {
          featureId: f.id,
          code: 'teen-kernel',
          message: `${f.name}: the CAD kernel couldn't build this. Try a different size or shape.`,
          detail: describe(e),
        },
        partial: acc,
      };
    }
  }
  return { ok: true, shape: acc };
}
