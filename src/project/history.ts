// Undo and redo, as plain data. Every change is one step back; the steps are
// saved with the project, so undo still works after the app is closed.
//
// `mergeKey` joins a burst of changes into one step (for example, the many small
// moves of one drag). Two changes in a row with the same key are one undo step.
import type { FeatureTree } from '../model/featureTree';

/** How many steps back a project remembers. */
export const MAX_UNDO = 100;

export interface UndoState {
  past: FeatureTree[];
  present: FeatureTree;
  future: FeatureTree[];
  /** The key of the last change, or null. Not saved: a fresh start never merges. */
  mergeKey: string | null;
}

export function startHistory(
  present: FeatureTree,
  past: FeatureTree[] = [],
  future: FeatureTree[] = [],
): UndoState {
  return {
    past: past.slice(-MAX_UNDO),
    present,
    future: future.slice(0, MAX_UNDO),
    mergeKey: null,
  };
}

const same = (a: FeatureTree, b: FeatureTree) => JSON.stringify(a) === JSON.stringify(b);

/** Make a change. A change that changes nothing is not a step. */
export function commit(s: UndoState, next: FeatureTree, mergeKey?: string): UndoState {
  if (same(s.present, next)) return s;
  if (mergeKey !== undefined && mergeKey === s.mergeKey) {
    return { ...s, present: next, future: [] };
  }
  const past = [...s.past, s.present];
  if (past.length > MAX_UNDO) past.splice(0, past.length - MAX_UNDO);
  return { past, present: next, future: [], mergeKey: mergeKey ?? null };
}

export const canUndo = (s: UndoState) => s.past.length > 0;
export const canRedo = (s: UndoState) => s.future.length > 0;

export function undo(s: UndoState): UndoState {
  const prev = s.past.at(-1);
  if (!prev) return s;
  return {
    past: s.past.slice(0, -1),
    present: prev,
    future: [s.present, ...s.future],
    mergeKey: null,
  };
}

export function redo(s: UndoState): UndoState {
  const [next, ...rest] = s.future;
  if (!next) return s;
  return { past: [...s.past, s.present], present: next, future: rest, mergeKey: null };
}
