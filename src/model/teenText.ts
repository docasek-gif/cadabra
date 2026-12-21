// Milestone 9c: where a Text step's word sits, and how its copies are kept readable. Pure
// maths, used by the engine, the screen and the print check alike.
import { after, mirrorMove, moveDir, movePoint, movesDet, STAY, type Move } from './copies';
import {
  facePlaneNow,
  holePlane,
  movesOf,
  sourceSurfaces,
  type SourceSurface,
} from './partSources';
import { faceRefOk } from './refCheck';
import { add3, BASE_PLANES, cross, dot, scale3, sub3, toWorld } from './sketchGeom';
import { activeItems, copiedIds, isCopyFeature, rolledBackTo, teenItems } from './teenTree';
import { textInkBox } from './text';
import type { FeatureTree } from './featureTree';
import type { SketchPlane, TextItem, V3 } from './teenTypes';

/** The middle of the word, and its directions: along the line, up, and out toward the reader. */
export interface WordFrame {
  c: V3;
  x: V3;
  y: V3;
  n: V3;
}

/** The plane the word is written on: across and up like a sketch or a hole there. Seen from the
 * front (the side `n` points to) x always goes right, so words are never mirrored. */
export function textPlane(f: Pick<TextItem, 'on'>, sofar: SourceSurface[]): SketchPlane | null {
  if (!f.on) return null;
  if ('base' in f.on) return BASE_PLANES[f.on.base] ?? null;
  return faceRefOk(f.on.face) ? holePlane(facePlaneNow(f.on.face, sofar)) : null;
}

export function wordFrame(f: Pick<TextItem, 'x' | 'y' | 'turn'>, pl: SketchPlane): WordFrame {
  const up = cross(pl.n, pl.x);
  // Quarter turns exactly, without rounding.
  const [cos, sin] = ({ 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] } as const)[f.turn ?? 0];
  const x = add3(scale3(pl.x, cos), scale3(up, sin));
  return { c: toWorld(pl, [f.x, f.y]), x, y: cross(pl.n, x), n: pl.n };
}

/** The four corners of the box around the word, starting at the lower left. */
export function wordCorners(f: Pick<TextItem, 'text' | 'size'>, w: WordFrame): V3[] {
  const b = textInkBox(f.text, f.size);
  const at = (x: number, y: number) => add3(add3(w.c, scale3(w.x, x)), scale3(w.y, y));
  return [
    at(-b.halfWidth, b.minY),
    at(b.halfWidth, b.minY),
    at(b.halfWidth, b.maxY),
    at(-b.halfWidth, b.maxY),
  ];
}

/**
 * A mirror would turn the letters back to front. So the copy goes to the mirrored place, but the
 * word itself is flipped once more about its own middle, and reads the right way again: about
 * its upright middle line, or, when that would leave it upside down, about its level one.
 */
export function readableMove(k: Move, w: WordFrame): Move {
  if (movesDet(k) > 0) return k;
  const upright = dot(moveDir(k, w.y), w.y) >= -1e-9;
  const axis = upright ? w.x : w.y;
  return after(k, mirrorMove(axis, dot(axis, w.c)).move);
}

export interface PlacedWord {
  item: TextItem;
  frame: WordFrame;
  /** Where this copy of it sits (STAY for the word itself). */
  move: Move;
}

/** Every word of the built part, copies included. For the print check. */
export function placedWords(tree: FeatureTree): PlacedWord[] {
  const items = teenItems(tree);
  const made = new Map<string, PlacedWord[]>();
  for (const x of activeItems(tree)) {
    if (x.kind === 'sketch' || x.suppressed) continue;
    const before = () => sourceSurfaces(rolledBackTo(tree, items.indexOf(x)));
    if (x.kind === 'text') {
      const pl = textPlane(x, x.on && 'face' in x.on ? before() : []);
      if (pl) made.set(x.id, [{ item: x, frame: wordFrame(x, pl), move: STAY }]);
    } else if (isCopyFeature(x) && !(x.kind === 'mirror' && x.whole)) {
      const from = [...copiedIds(items, x.of)].flatMap((id) => made.get(id) ?? []);
      if (from.length === 0) continue;
      made.set(
        x.id,
        (movesOf(x, before()) ?? []).flatMap(({ move }) =>
          from.map((w) => ({ ...w, move: readableMove(after(move, w.move), w.frame) })),
        ),
      );
    }
  }
  return [...made.values()].flat();
}

/** Is this point (mm) in the space a word's letters take up? (Its box, a hair smaller at the
 * bottom of cut letters, so the floor of the cut doesn't count.) */
export function inWord(w: PlacedWord, p: V3): boolean {
  const { item, frame, move } = w;
  const from = sub3(p, movePoint(move, frame.c));
  const b = textInkBox(item.text, item.size);
  const x = dot(from, moveDir(move, frame.x));
  const y = dot(from, moveDir(move, frame.y));
  const z = dot(from, moveDir(move, frame.n));
  const hair = 0.05;
  if (Math.abs(x) > b.halfWidth + hair || y < b.minY - hair || y > b.maxY + hair) return false;
  return item.cut ? z < -hair && z > hair - item.depth : z > hair && z < item.depth + hair;
}
