// Milestone 9b with the CAD kernel: holes, 3D text (9c), and the features that repeat others
// (pattern, circular pattern, mirror). Every hole and every copy is a solid "tool". Tools of one kind go
// into the kernel together: 100 holes one by one take seconds, all at once a fifth of one.
// Every cut must really take something away (a copy that misses the part is an error, not a
// silent nothing), and the result is checked (sound.ts). The part that came in is never touched.
import { cast, draw, getOC, measureVolume, Plane, type Shape3D } from 'replicad';
import { after, movePoint, sameMove, STAY, type Move } from '../model/copies';
import { findFace } from '../model/partRefs';
import { holePlane } from '../model/partSources';
import { cross, dot, scale3, sub3, toWorld } from '../model/sketchGeom';
import type { TeenProblem } from '../model/teenBasics';
import type { FaceRef, HoleItem, SketchPlane, TextItem, V3 } from '../model/teenTypes';
import { readableMove, textPlane, wordFrame, type WordFrame } from '../model/teenText';
import type { PreparedCopy, PreparedHole, PreparedText } from '../model/teenValidate';
import type { FeatureError } from '../model/validate';
import { tidyOutlines, wordOutlines } from './letters';
import { whyUnsound } from './sound';
import { readTopo } from './topo';

/** A solid a feature adds or cuts away, made again whenever a copy of it is needed. */
export interface Maker {
  /** Its place among all of the part's steps: copies are added and cut in that order. */
  order: number;
  cuts: boolean;
  /** Where "through all" is measured from. */
  o: V3;
  /** Letters: mirrored copies of them must still read the right way round. */
  word?: WordFrame;
  make: (reach: number) => Shape3D;
}

/** A maker's solid, moved to where one copy sits. */
export interface Repeatable {
  by: Maker;
  move: Move;
}

export type CopyResult =
  { ok: true; shape: Shape3D; made: Repeatable[] } | { ok: false; error: FeatureError };

/** A problem with words for the teen (everything else thrown is a kernel failure). */
class Refused extends Error {
  readonly code: TeenProblem;
  constructor(code: TeenProblem, message: string) {
    super(message);
    this.code = code;
  }
}

/** Less than this much (mm³) taken away or added is nothing. */
const NOTHING = 1e-6;

/** Far enough from every one of these points to go past every corner of the part. */
export function reachFrom(part: Shape3D, points: V3[]): number {
  const box = part.boundingBox;
  const [min, max] = box.bounds;
  box.delete();
  let far = 0;
  for (const o of points)
    for (const x of [min[0], max[0]])
      for (const y of [min[1], max[1]])
        for (const z of [min[2], max[2]]) far = Math.max(far, Math.hypot(...sub3([x, y, z], o)));
  return far + 10;
}

/** Wrap a kernel shape; the kernel's own handle is let go (it would keep the shape in memory). */
function own(raw: Parameters<typeof cast>[0]): Shape3D {
  try {
    return cast(raw) as Shape3D;
  } finally {
    raw.delete();
  }
}

/** A new solid, moved (also mirrored); `shape` stays as it is. */
function moved(shape: Shape3D, { m, t }: Move): Shape3D {
  const oc = getOC();
  const trsf = new oc.gp_Trsf();
  const [a, b, c] = m;
  trsf.SetValues(a[0], a[1], a[2], t[0], b[0], b[1], b[2], t[1], c[0], c[1], c[2], t[2]);
  const mirrored = dot(cross(a, b), c) < 0;
  const builder = new oc.BRepBuilderAPI_Transform(shape.wrapped, trsf, mirrored);
  try {
    return own(builder.Shape());
  } finally {
    builder.delete();
    trsf.delete();
  }
}

/** Join these solids to the part, or cut them out of it, all in one go. */
function combineAll(part: Shape3D, tools: Shape3D[], cuts: boolean): Shape3D {
  const oc = getOC();
  const op = cuts ? new oc.BRepAlgoAPI_Cut() : new oc.BRepAlgoAPI_Fuse();
  const base = new oc.NCollection_List_TopoDS_Shape();
  const list = new oc.NCollection_List_TopoDS_Shape();
  try {
    // Append hands back its own handle to the shape: kept, it would never leave memory.
    base.Append(part.wrapped).delete();
    tools.forEach((t) => list.Append(t.wrapped).delete());
    op.SetArguments(base);
    op.SetTools(list);
    op.Build();
    op.SimplifyResult(true, true, 1e-3);
    return own(op.Shape());
  } finally {
    op.delete();
    base.delete();
    list.delete();
  }
}

const volumeOf = (s: Shape3D) => (s.faces.length === 0 ? 0 : measureVolume(s));

function sharedVolume(a: Shape3D, b: Shape3D): number {
  const both = a.intersect(b);
  try {
    return volumeOf(both);
  } finally {
    both.delete();
  }
}

/** Do these two solids fill the very same space? */
function sameSolid(a: Shape3D, b: Shape3D): boolean {
  const v = measureVolume(a);
  const near = (w: number) => Math.abs(w - v) <= 1e-4 * v;
  return near(measureVolume(b)) && near(sharedVolume(a, b));
}

/**
 * Apply these to the part, in the order of the steps they came from. `there`: copies that are
 * in the part already (a copy that lands exactly on one of those changes nothing and is fine).
 * `missed` gets how many cuts took nothing away and gives the words for it.
 */
function applyAll(
  part: Shape3D,
  news: Repeatable[],
  there: Repeatable[],
  missed: (n: number) => string,
  nothing: string,
): Shape3D {
  const points = [...news, ...there].map((r) => movePoint(r.move, r.by.o));
  const reach = reachFrom(part, points);
  const bases = new Map<Maker, Shape3D>();
  const place = (r: Repeatable): Shape3D => {
    let base = bases.get(r.by);
    if (!base) {
      base = r.by.make(reach);
      bases.set(r.by, base);
      if (!(measureVolume(base) > 0)) throw new Error('the tool has no volume');
    }
    return moved(base, r.move);
  };
  let acc = part;
  let tools: Shape3D[] = [];
  let changed = false;
  try {
    const list = [...news].sort((a, b) => a.by.order - b.by.order);
    while (list.length > 0) {
      const cuts = list[0]!.by.cuts;
      const until = list.findIndex((r) => r.by.cuts !== cuts);
      const run = list.splice(0, until < 0 ? list.length : until);
      for (const r of run) tools.push(place(r));
      const before = volumeOf(acc);
      let most = 0;
      let sum = 0;
      // One word: what it takes away is simply measured after the cut (its many small sides
      // make the overlap measured below as slow as the cut itself).
      const alone = cuts && run.length === 1 && run[0]!.by.word !== undefined;
      if (alone) sum = measureVolume(tools[0]!);
      else if (cuts) {
        const lost: number[] = [];
        tools.forEach((t, i) => {
          const v = sharedVolume(acc, t);
          most = Math.max(most, v);
          sum += v;
          if (v <= NOTHING) lost.push(i);
        });
        const others = (i: number) => [...there, ...run.slice(0, i)];
        const misses = lost.filter(
          (i) =>
            !others(i).some((o) => {
              if (o.by !== run[i]!.by) return false;
              const other = place(o);
              try {
                return sameSolid(other, tools[i]!);
              } finally {
                other.delete();
              }
            }),
        );
        if (misses.length > 0) throw new Refused('teen-cut-missed', missed(misses.length));
      } else tools.forEach((t) => (sum += measureVolume(t)));

      const good = (s: Shape3D): boolean => {
        const by = Math.abs(volumeOf(s) - before);
        const slack = NOTHING + 1e-6 * before;
        return by >= most - slack && by <= sum + slack;
      };
      let next = combineAll(acc, tools, cuts);
      if (!good(next)) {
        // All at once went wrong: one by one is slower but gives the kernel an easier job.
        next.delete();
        next = acc.clone();
        for (const t of tools) {
          const one = cuts ? next.cut(t) : next.fuse(t);
          next.delete();
          next = one;
        }
      }
      if (acc !== part) acc.delete();
      acc = next;
      if (!good(next)) throw new Error('the kernel took away or added the wrong amount');
      const by = Math.abs(volumeOf(next) - before);
      if (alone && by <= NOTHING + 1e-6 * before) throw new Refused('teen-cut-missed', missed(1));
      if (by > NOTHING + 1e-6 * before) changed = true;
      tools.forEach((t) => t.delete());
      tools = [];
    }
    if (!changed) throw new Refused('teen-cut-missed', nothing);
    const wrong = volumeOf(acc) === 0 ? null : whyUnsound(acc);
    if (wrong) throw new Error(wrong);
    return acc;
  } catch (e) {
    if (acc !== part) acc.delete();
    throw e;
  } finally {
    tools.forEach((t) => t.delete());
    bases.forEach((b) => b.delete());
  }
}

/** Where a picked flat face is in the part now. */
function faceNow(
  part: Shape3D,
  ref: FaceRef,
  p: PreparedHole | PreparedText | PreparedCopy,
  uses: string,
): { n: V3; d: number } {
  const k = readTopo(part);
  k.free(); // only the numbers are needed
  const found = findFace(ref, k.topo, p.sources);
  const surf = found.ok ? k.topo.faces[found.at[0]!]!.surf : null;
  if (surf?.t === 'plane') return { n: surf.n, d: surf.d };
  throw new Refused(
    'teen-lost',
    !found.ok && found.why === 'unsure'
      ? `an earlier step changed the part, and now it isn't clear which face ${uses}. Pick it again.`
      : `the face ${uses} isn't there any more, because an earlier step changed. Pick it again.`,
  );
}

/** Half of the hole's outline (across from its middle, down from the face), spun around. */
function holeSolid(f: HoleItem, c: V3, pl: SketchPlane, reach: number): Shape3D {
  const r = f.d / 2;
  const deep = f.through ? reach : f.depth;
  let pen = draw([0, 0]);
  if (f.top?.t === 'bore') {
    const w = f.top.d / 2;
    pen = pen.lineTo([w, 0]).lineTo([w, -f.top.h]).lineTo([r, -f.top.h]);
  } else if (f.top) {
    const w = f.top.d / 2;
    pen = pen.lineTo([w, 0]).lineTo([r, r - w]);
  } else pen = pen.lineTo([r, 0]);
  const half = pen.lineTo([r, -deep]).lineTo([0, -deep]).close();
  // Standing up on the face: across = the face's across, up = out of the face.
  const standing = new Plane(c, pl.x, scale3(cross(pl.n, pl.x), -1));
  try {
    return (
      half.sketchOnPlane(standing) as unknown as {
        revolve(axis: V3, opts: { origin: V3 }): Shape3D;
      }
    ).revolve(pl.n, { origin: c });
  } finally {
    standing.delete();
  }
}

type Describe = (e: unknown) => string;

function attempt(name: string, id: string, describe: Describe, run: () => CopyResult): CopyResult {
  const error = (code: TeenProblem, text: string, detail?: string): CopyResult => ({
    ok: false,
    error: { featureId: id, code, message: `${name}: ${text}`, ...(detail ? { detail } : {}) },
  });
  try {
    return run();
  } catch (e) {
    if (e instanceof Refused) return error(e.code, e.message);
    return error(
      'teen-kernel',
      "the CAD kernel couldn't build this. Try a slightly different size or place.",
      describe(e),
    );
  }
}

const noPart = () => new Refused('teen-no-part', 'there is no part yet. Add an Extrude before it.');

/** Never throws. `part` stays the caller's; the new shape is the caller's too. */
export function applyHole(
  part: Shape3D | null,
  p: PreparedHole,
  order: number,
  describe: Describe,
): CopyResult {
  const f = p.feature;
  return attempt(f.name, f.id, describe, () => {
    if (!part || part.faces.length === 0) throw noPart();
    const pl = holePlane(faceNow(part, p.face, p, 'it goes into'));
    if (!pl) throw new Error('no plane on the face');
    const made = f.at.map((s): Repeatable => {
      const c = toWorld(pl, [s.x, s.y]);
      const by = { order, cuts: true, o: c, make: (reach: number) => holeSolid(f, c, pl, reach) };
      return { by, move: STAY };
    });
    const n = made.length;
    const missed = (k: number) =>
      (n === 1
        ? 'the hole misses the part'
        : `${k} of its ${n} holes ${k === 1 ? 'misses' : 'miss'} the part`) +
      ', or sits where something is cut away already. Move it, or check the distances.';
    return { ok: true, shape: applyAll(part, made, [], missed, missed(n)), made };
  });
}

/** The letters standing out of the face, or the space cut into it. Both read from the front. */
function wordSolid(f: TextItem, w: WordFrame): Shape3D {
  const at = f.cut ? sub3(w.c, scale3(w.n, f.depth)) : w.c;
  const plane = new Plane(at, w.x, w.n);
  try {
    return tidyOutlines(wordOutlines(f.text, f.size), f.size)
      .sketchOnPlane(plane)
      .extrude(f.depth) as Shape3D;
  } finally {
    plane.delete();
  }
}

function countSolids(s: Shape3D): number {
  const all = s.solids;
  all.forEach((x) => x.delete());
  return all.length;
}

/** Letters (or dots of an i) that cut nothing out of the part. */
function lettersOff(part: Shape3D, word: Shape3D): number {
  const all = word.solids;
  try {
    return all.filter((s) => sharedVolume(part, s) <= NOTHING).length;
  } finally {
    all.forEach((s) => s.delete());
  }
}

/** Never throws. `part` stays the caller's; the new shape is the caller's too. */
export function applyText(
  part: Shape3D | null,
  p: PreparedText,
  order: number,
  describe: Describe,
): CopyResult {
  const f = p.feature;
  return attempt(f.name, f.id, describe, () => {
    const empty = !part || part.faces.length === 0;
    const onFace = 'face' in p.on;
    if (empty && (onFace || f.cut)) throw noPart();
    if (part && 'face' in p.on) faceNow(part, p.on.face, p, 'the text is on');
    const pl = textPlane(f, p.sources);
    if (!pl) throw new Error('no plane for the text');
    const word = wordFrame(f, pl);
    const by: Maker = {
      order,
      cuts: f.cut === true,
      o: word.c,
      word,
      make: () => wordSolid(f, word),
    };
    const made: Repeatable[] = [{ by, move: STAY }];
    if (empty) {
      const alone = by.make(0);
      const wrong = whyUnsound(alone);
      if (!wrong) return { ok: true, shape: alone, made };
      alone.delete();
      throw new Error(wrong);
    }
    const missed = () =>
      'the text misses the part, or sits where something is cut away already. Move it, or check the distances.';
    const shape = applyAll(part, made, [], missed, missed());
    try {
      if (f.cut) {
        const tool = by.make(0);
        try {
          const all = measureVolume(tool);
          const off = volumeOf(part) - volumeOf(shape) < all * 0.999 ? lettersOff(part, tool) : 0;
          if (off > 0)
            throw new Refused(
              'teen-cut-missed',
              'some of its letters miss the part. Make them smaller, or move the text.',
            );
        } finally {
          tool.delete();
        }
      }
      // A word on a plane may stand on its own; one on a face is meant to be part of the part.
      if (onFace && countSolids(shape) > countSolids(part))
        throw new Refused(
          'teen-loose',
          f.cut
            ? 'it is cut so deep that pieces fall out of the part. Make it less deep.'
            : "some of its letters hang next to the part, so they aren't joined to it. Make them smaller, or move the text.",
        );
      return { ok: true, shape, made };
    } catch (e) {
      shape.delete();
      throw e;
    }
  });
}

const TRY = {
  pattern: 'Try fewer copies, or a different space or direction.',
  circular: 'Check what it turns around, or try fewer copies.',
  mirror: 'Try another plane.',
};

/** Never throws. `part` stays the caller's; the new shape is the caller's too. */
export function applyCopy(
  part: Shape3D | null,
  p: PreparedCopy,
  earlier: ReadonlyMap<string, Repeatable[]>,
  order: number,
  describe: Describe,
): CopyResult {
  const f = p.feature;
  return attempt(f.name, f.id, describe, () => {
    if (!part || part.faces.length === 0) throw noPart();
    if (f.kind === 'mirror' && 'face' in f.plane)
      faceNow(part, f.plane.face, p, 'it mirrors across');
    const onTop = `the ${f.kind === 'mirror' ? 'copy lands' : 'copies land'} right on what is there already, so nothing changes. ${TRY[f.kind]}`;
    const missed = (k: number) => {
      const n = p.moves.length;
      const who = n === 1 ? 'the copy misses' : k === 1 ? 'a copy misses' : `${k} copies miss`;
      return `${who} the part, or ${k === 1 ? 'lands' : 'land'} where something is cut away already. ${TRY[f.kind]}`;
    };
    if (f.kind === 'mirror' && f.whole) {
      const by: Maker = { order, cuts: false, o: [0, 0, 0], make: () => part.clone() };
      const copy = p.moves.map(({ move }): Repeatable => ({ by, move }));
      return { ok: true, shape: applyAll(part, copy, [], missed, onTop), made: [] };
    }
    const there: Repeatable[] = [];
    const add = (list: Repeatable[], r: Repeatable) => {
      if (![...there, ...list].some((o) => o.by === r.by && sameMove(o.move, r.move))) list.push(r);
    };
    for (const id of f.of) for (const r of earlier.get(id) ?? []) add(there, r);
    const news: Repeatable[] = [];
    for (const { move } of p.moves)
      for (const r of there) {
        const to = after(move, r.move);
        add(news, { by: r.by, move: r.by.word ? readableMove(to, r.by.word) : to });
      }
    if (news.length === 0) throw new Refused('teen-cut-missed', onTop);
    // What a pattern made includes what it copied: repeating a row repeats all of it.
    return {
      ok: true,
      shape: applyAll(part, news, there, missed, onTop),
      made: [...there, ...news],
    };
  });
}
