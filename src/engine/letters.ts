// Words as flat outlines for the kernel, in Fredoka Bold: used by kid mode's Letters (core.ts)
// and teen mode's Text (teenCopies.ts).
import {
  Blueprint,
  Blueprints,
  BlueprintSketcher,
  CompoundBlueprint,
  textBlueprints,
  type Curve2D,
} from 'replicad';
import { FONT_CAP_HEIGHT, FONT_UNITS_PER_EM } from '../model/fontMetrics';
import { fontSizeFor } from '../model/text';
import { advanceWidth, FONT_FAMILY, fontInstalled } from './font';

/** The word's outlines, centered on x = 0 and (capital height) on y = 0. `size` is how tall the
 * capital letters are (mm). */
export function wordOutlines(text: string, size: number): ReturnType<typeof textBlueprints> {
  if (!fontInstalled()) throw new Error('the letters font is not loaded');
  const fontSize = fontSizeFor(size);
  const width = advanceWidth(text, fontSize);
  const capMm = (FONT_CAP_HEIGHT / FONT_UNITS_PER_EM) * fontSize;
  return textBlueprints(text, {
    fontSize,
    fontFamily: FONT_FAMILY,
    startX: width / 2,
    startY: -capMm / 2,
  });
}

type Outlines = ReturnType<typeof textBlueprints>;
type Point = [number, number];

/** A slit is narrower than this at its mouth, and no deeper than SLIT_DEPTH (both times the
 * letters' height). The font's own shapes are far bigger. */
const SLIT_MOUTH = 0.004;
const SLIT_DEPTH = 0.03;
const MAX_SLIT_CURVES = 6;

const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Closes hair-thin slits: where an outline leaves a point and comes back right next to it. */
function closeSlits(outline: Blueprint, size: number): Blueprint {
  const curves = outline.curves;
  const out: Curve2D[] = [];
  let changed = false;
  for (let i = 0; i < curves.length; i++) {
    out.push(curves[i]!);
    const from = curves[i]!.lastPoint;
    let depth = 0;
    let end = 0;
    for (let k = 1; k <= MAX_SLIT_CURVES && i + k < curves.length - 1; k++) {
      const to = curves[i + k]!.lastPoint;
      depth = Math.max(depth, apart(from, to));
      if (depth > SLIT_DEPTH * size) break;
      if (k > 1 && apart(from, to) < SLIT_MOUTH * size) end = k;
    }
    if (end === 0) continue;
    const to = curves[i + end]!.lastPoint;
    if (apart(from, to) > 1e-6) out.push(...new BlueprintSketcher(from).lineTo(to).done().curves);
    i += end;
    changed = true;
  }
  return changed ? new Blueprint(out) : outline;
}

/**
 * Teen parts are checked strictly after every step, and one letter fails that: the outline of
 * the font's "8" has two hair-thin slits at its waist (left by joining its two rings), and two
 * specks beside them. Here the slits are closed and the specks dropped. Kid mode's letters keep
 * the outlines they always had, so older builds stay exactly the same.
 */
export function tidyOutlines(word: Outlines, size: number): Outlines {
  const speck = (b: Blueprint | CompoundBlueprint) =>
    Math.max(b.boundingBox.width, b.boundingBox.height) < SLIT_MOUTH * 2 * size;
  return new Blueprints(
    word.blueprints
      .filter((b) => !speck(b))
      .map((b) =>
        b instanceof CompoundBlueprint
          ? new CompoundBlueprint(b.blueprints.map((x) => closeSlits(x, size)))
          : closeSlits(b, size),
      ),
  );
}
