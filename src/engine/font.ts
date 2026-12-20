// The letters font (Fredoka Bold, SIL OFL) for the kernel. replicad reads TrueType/OpenType
// files (not woff2), so the engine uses its own TTF copy of the same font. The bytes are
// given to `installFont`: the worker downloads them (they are saved for offline with the
// rest of the app), the Node tests read them from disk.
import { loadFont } from 'replicad';

export const FONT_FAMILY = 'fredoka-bold';

type OpentypeFont = Awaited<ReturnType<typeof loadFont>>;
let font: OpentypeFont | null = null;

export async function installFont(data: ArrayBuffer): Promise<void> {
  font = await loadFont(data, FONT_FAMILY, true);
}

export function fontInstalled(): boolean {
  return font !== null;
}

/** The width of a word in mm, as the font lays it out (with kerning). */
export function advanceWidth(text: string, fontSize: number): number {
  if (!font) throw new Error('the letters font is not loaded');
  return font.getAdvanceWidth(text, fontSize);
}
