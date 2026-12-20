// Checks every feature before the CAD kernel sees it. Bad numbers are the most
// common way to crash a kernel, so they are caught here with a plain message.
// Input may come from a damaged file, so nothing here trusts the types.
import { FEATURE_KINDS, TREE_VERSION, type Feature, type FeatureTree } from './featureTree';
import { OUTLINE_MESSAGES, type OutlineProblem } from './outlineBasics';
import { TEEN_MESSAGES, validateTeenLight, type TeenProblem } from './teenBasics';
import { rotIsValid } from './rotationBasics';

export const MIN_SIZE_MM = 0.1;
export const MAX_SIZE_MM = 2000; // about 6½ feet: far bigger than any home printer
export const MAX_DISTANCE_MM = 10_000;

export type ErrorCode =
  | 'not-a-number'
  | 'too-small'
  | 'too-big'
  | 'too-far'
  | 'bad-shape'
  | 'bad-tree'
  | 'kernel-failed'
  | 'bad-text'
  | `outline-${OutlineProblem}`
  | TeenProblem;

export interface FeatureError {
  /** The feature that failed, or '' when the whole tree is the problem. */
  featureId: string;
  code: ErrorCode;
  /** Short and plain, safe to show a child. */
  message: string;
  /** Technical details for the error log and teen mode. Never shown to kids. */
  detail?: string;
}

export const MESSAGES: Record<ErrorCode, string> = {
  'not-a-number': "One of this shape's sizes isn't a number.",
  'too-small': 'This shape is too small to build. Make it bigger.',
  'too-big': 'This shape is too big. Make it smaller.',
  'too-far': 'This shape is too far away. Move it closer.',
  'bad-shape': "This shape is broken and can't be built.",
  'bad-tree': "This project is broken and can't be built.",
  'kernel-failed': "This shape couldn't be built. Try a different size.",
  'bad-text': "These letters can't be built. Type a different word.",
  'outline-open': OUTLINE_MESSAGES.open,
  'outline-crossing': OUTLINE_MESSAGES.crossing,
  'outline-tiny': OUTLINE_MESSAGES.tiny,
  'outline-thin': OUTLINE_MESSAGES.thin,
  'outline-many': OUTLINE_MESSAGES.many,
  'outline-bad': OUTLINE_MESSAGES.bad,
  ...TEEN_MESSAGES,
};

function fail(featureId: string, code: ErrorCode): FeatureError {
  return { featureId, code, message: MESSAGES[code] };
}

type Rec = Record<string, unknown>;
const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function checkSize(v: unknown, allowZero = false): ErrorCode | null {
  if (!isNum(v)) return 'not-a-number';
  if (allowZero ? v < 0 : v < MIN_SIZE_MM) return 'too-small';
  if (v > MAX_SIZE_MM) return 'too-big';
  return null;
}

function checkVec(v: unknown, isSize: boolean): ErrorCode | null {
  if (!isRecord(v)) return 'bad-shape';
  for (const axis of ['x', 'y', 'z'] as const) {
    const n = v[axis];
    if (isSize) {
      const e = checkSize(n);
      if (e) return e;
    } else {
      if (!isNum(n)) return 'not-a-number';
      if (Math.abs(n) > MAX_DISTANCE_MM) return 'too-far';
    }
  }
  return null;
}

function sizeErrors(f: Rec): ErrorCode | null {
  switch (f.kind) {
    case 'box':
      return checkVec(f.size, true);
    case 'cylinder':
      return checkSize(f.diameter) ?? checkSize(f.height);
    case 'sphere':
      return checkSize(f.diameter);
    case 'cone': {
      const e = checkSize(f.bottomDiameter, true) ?? checkSize(f.topDiameter, true);
      if (e) return e;
      const widest = Math.max(f.bottomDiameter as number, f.topDiameter as number);
      if (widest < MIN_SIZE_MM) return 'too-small';
      return checkSize(f.height);
    }
    // Letters and drawings get their full check (letters the font has, crossing lines...) in
    // validateContent.ts, which only the engine loads; here only what the home screen needs.
    case 'text':
      if (typeof f.text !== 'string') return 'bad-text';
      return isNum(f.size) ? checkSize(f.thickness) : 'not-a-number';
    case 'outline':
      return checkSize(f.height) ?? (isRecord(f.shape) ? null : 'outline-bad');
    default:
      return 'bad-shape';
  }
}

/** null = fine. Otherwise the first problem found, with a plain message. */
export function validateFeature(f: unknown): FeatureError | null {
  if (!isRecord(f)) return fail('', 'bad-shape');
  const id = typeof f.id === 'string' ? f.id : '';
  if (!id || !FEATURE_KINDS.includes(f.kind as Feature['kind'])) return fail(id, 'bad-shape');
  if (f.mode !== 'solid' && f.mode !== 'hole') return fail(id, 'bad-shape');
  const pos = checkVec(f.position, false);
  if (pos) return fail(id, pos);
  const size = sizeErrors(f);
  if (size) return fail(id, size);
  // A turn (Polish 1b): missing is fine; otherwise three finite numbers. Read-back files are
  // repaired before this (model/repair.ts), so this only catches damage made in memory.
  if ('rot' in f && f.rot !== undefined && !rotIsValid(f.rot)) return fail(id, 'not-a-number');
  return null;
}

/** Every problem in the tree, one per broken feature. Empty list = all good. */
export function validateTree(tree: FeatureTree): FeatureError[] {
  if (!isRecord(tree) || tree.version !== TREE_VERSION || !Array.isArray(tree.features)) {
    return [fail('', 'bad-tree')];
  }
  const errors: FeatureError[] = [];
  const seen = new Set<string>();
  for (const f of tree.features as unknown[]) {
    const e = validateFeature(f);
    if (e) {
      errors.push(e);
      continue;
    }
    const id = (f as Feature).id;
    if (seen.has(id)) errors.push(fail(id, 'bad-shape'));
    seen.add(id);
  }
  // Teen mode's ordered sketches and features (an older app simply never looks at them).
  errors.push(...validateTeenLight(tree as unknown as Rec, seen));
  // Teen mode's "Turn part" (Polish 1b).
  const turn = (tree as unknown as Rec).turn;
  if (turn !== undefined && !rotIsValid(turn)) errors.push(fail('', 'not-a-number'));
  return errors;
}
