// What a child may type for 3D letters, and how wide the word will be. Plain maths
// (no font parser, so the home screen and the 3D view never load one): the width
// table in fontMetrics.ts was read from the same Fredoka Bold file the engine uses.
import {
  FONT_ADVANCES,
  FONT_INK_BOTTOM,
  FONT_INK_TOP,
  FONT_CAP_HEIGHT,
  FONT_CHARS,
  FONT_SPACE_ADVANCE,
  FONT_UNITS_PER_EM,
} from './fontMetrics';

export const MAX_TEXT_LENGTH = 14;
/** Letters of this height or smaller are too small to build. */
export const MIN_LETTER_MM = 3;
export const MAX_LETTER_MM = 600;

const ADVANCE = new Map<string, number>();
const INK = new Map<string, [number, number]>();
[...FONT_CHARS].forEach((c, i) => {
  ADVANCE.set(c, FONT_ADVANCES[i]!);
  INK.set(c, [FONT_INK_BOTTOM[i]!, FONT_INK_TOP[i]!]);
});
ADVANCE.set(' ', FONT_SPACE_ADVANCE);

export function isSupportedChar(c: string): boolean {
  return ADVANCE.has(c);
}

export interface CleanedText {
  text: string;
  /** Some characters were dropped because the font doesn't have them (emoji, other scripts...). */
  droppedSymbols: boolean;
  /** The word was cut to MAX_TEXT_LENGTH. */
  tooLong: boolean;
}

/**
 * Turns whatever was typed into text the font can make: characters it doesn't have are
 * dropped, runs of spaces become one, the ends are trimmed, and it is cut to 14 characters.
 * An empty result means there is nothing to build.
 */
export function cleanText(raw: unknown): CleanedText {
  if (typeof raw !== 'string') return { text: '', droppedSymbols: false, tooLong: false };
  let dropped = false;
  let out = '';
  // Whole characters, not UTF-16 halves: an emoji is one character.
  for (const c of raw.normalize('NFC')) {
    if (/\s/u.test(c)) {
      if (!out.endsWith(' ')) out += ' ';
    } else if (isSupportedChar(c)) {
      out += c;
    } else {
      dropped = true;
    }
  }
  out = out.trim();
  const chars = [...out];
  const tooLong = chars.length > MAX_TEXT_LENGTH;
  if (tooLong) out = chars.slice(0, MAX_TEXT_LENGTH).join('').trim();
  return { text: out, droppedSymbols: dropped, tooLong };
}

/** Is this text exactly what cleanText would keep (and not empty)? */
export function isGoodText(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const c = cleanText(raw);
  return c.text !== '' && c.text === raw;
}

/** Font size (mm) that makes capital letters `capMm` tall. */
export function fontSizeFor(capMm: number): number {
  return (capMm * FONT_UNITS_PER_EM) / FONT_CAP_HEIGHT;
}

/** The width of the word in mm, from the letters' widths (kerning, a few %, is left out). */
export function textWidthMm(text: string, capMm: number): number {
  let units = 0;
  for (const c of text) units += ADVANCE.get(c) ?? FONT_SPACE_ADVANCE;
  return (units * fontSizeFor(capMm)) / FONT_UNITS_PER_EM;
}

/**
 * The box around the word's ink, relative to the letters' position (x: middle of the word,
 * y: middle of the capital letters). Letters like g, y, d and round ones go a little above and
 * below the capitals, so this is a bit taller than the capital height.
 */
export function textInkBox(
  text: string,
  capMm: number,
): { halfWidth: number; minY: number; maxY: number } {
  let bottom = 0;
  let top = FONT_CAP_HEIGHT;
  for (const c of text) {
    const ink = INK.get(c);
    if (!ink) continue;
    bottom = Math.min(bottom, ink[0]);
    top = Math.max(top, ink[1]);
  }
  const perUnit = capMm / FONT_CAP_HEIGHT; // mm per font unit
  return {
    halfWidth: textWidthMm(text, capMm) / 2 + 0.03 * capMm,
    minY: -capMm / 2 + bottom * perUnit,
    maxY: -capMm / 2 + top * perUnit,
  };
}

/**
 * Every letter's box (spaces left out), relative to the letters' position like textInkBox:
 * x is the letter's width cell (its advance; kerning left out), y its ink from bottom to top.
 * Used to check that every letter of a word stuck to a curved face touches it (Polish 1d).
 */
export function letterBoxes(
  text: string,
  capMm: number,
): { x0: number; x1: number; y0: number; y1: number }[] {
  const scale = fontSizeFor(capMm) / FONT_UNITS_PER_EM; // mm per font unit (x)
  const perUnit = capMm / FONT_CAP_HEIGHT; // mm per font unit (y)
  let x = -textWidthMm(text, capMm) / 2;
  const out: { x0: number; x1: number; y0: number; y1: number }[] = [];
  for (const c of text) {
    const w = (ADVANCE.get(c) ?? FONT_SPACE_ADVANCE) * scale;
    const ink = INK.get(c);
    if (c !== ' ' && ink) {
      out.push({
        x0: x,
        x1: x + w,
        y0: -capMm / 2 + ink[0] * perUnit,
        y1: -capMm / 2 + ink[1] * perUnit,
      });
    }
    x += w;
  }
  return out;
}

/**
 * The thinnest stroke of the font, as a share of the capital height (measured from the
 * underscore and the hyphen: 0.21). Used to tell when letters are too small to print.
 */
export const LETTER_STROKE_RATIO = 0.21;
