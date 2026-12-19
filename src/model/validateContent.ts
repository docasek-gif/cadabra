// The deeper checks for letters and drawn shapes, run by the engine before it builds
// (and by tests). Kept out of validate.ts so the home screen doesn't load the font table
// and the drawing maths just to open the list of builds.
import type { FeatureTree } from './featureTree';
import { checkOutline } from './outline';
import { MAX_LETTER_MM, MIN_LETTER_MM, isGoodText } from './text';
import { MESSAGES, validateTree, type ErrorCode, type FeatureError } from './validate';

function problem(f: Record<string, unknown>): ErrorCode | null {
  if (f.kind === 'text') {
    if (!isGoodText(f.text)) return 'bad-text';
    const size = f.size as number;
    if (size < MIN_LETTER_MM) return 'too-small';
    if (size > MAX_LETTER_MM) return 'too-big';
    return null;
  }
  if (f.kind === 'outline') {
    const p = checkOutline(f.shape);
    return p ? (`outline-${p}` as const) : null;
  }
  return null;
}

/** Everything validateTree checks, plus letters and outlines. One error per broken shape. */
export function validateTreeFull(tree: FeatureTree): FeatureError[] {
  const errors = validateTree(tree);
  if (errors.some((e) => e.code === 'bad-tree')) return errors;
  const bad = new Set(errors.map((e) => e.featureId));
  for (const f of tree.features as unknown as Record<string, unknown>[]) {
    if (typeof f !== 'object' || f === null) continue; // already reported
    const id = typeof f.id === 'string' ? f.id : '';
    if (bad.has(id)) continue;
    const code = problem(f);
    if (code) errors.push({ featureId: id, code, message: MESSAGES[code] });
  }
  return errors;
}
