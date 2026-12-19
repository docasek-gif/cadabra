import { describe, expect, it } from 'vitest';
import { box, emptyTree, type FeatureTree } from '../../src/model/featureTree';
import {
  MAX_UNDO,
  canRedo,
  canUndo,
  commit,
  redo,
  startHistory,
  undo,
} from '../../src/project/history';

const treeWith = (n: number): FeatureTree => ({
  version: 1,
  features: Array.from({ length: n }, (_, i) => box({ id: `b${i}` })),
});

describe('undo history', () => {
  it('undoes and redoes one change at a time', () => {
    let h = startHistory(treeWith(0));
    h = commit(h, treeWith(1));
    h = commit(h, treeWith(2));
    expect(h.present.features).toHaveLength(2);
    h = undo(h);
    expect(h.present.features).toHaveLength(1);
    h = undo(h);
    expect(h.present.features).toHaveLength(0);
    expect(canUndo(h)).toBe(false);
    h = redo(h);
    h = redo(h);
    expect(h.present.features).toHaveLength(2);
    expect(canRedo(h)).toBe(false);
  });

  it('undo and redo at the ends do nothing', () => {
    const h = startHistory(emptyTree());
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);
  });

  it('a new change after undo clears redo', () => {
    let h = startHistory(treeWith(0));
    h = commit(h, treeWith(1));
    h = undo(h);
    expect(canRedo(h)).toBe(true);
    h = commit(h, treeWith(3));
    expect(canRedo(h)).toBe(false);
    expect(h.past).toHaveLength(1);
  });

  it('a change that changes nothing is not a step', () => {
    let h = startHistory(treeWith(1));
    const same = commit(h, treeWith(1));
    expect(same).toBe(h);
    h = commit(h, treeWith(2));
    expect(h.past).toHaveLength(1);
  });

  it('changes with the same key merge into one step', () => {
    let h = startHistory(treeWith(0));
    h = commit(h, treeWith(1), 'drag-1');
    h = commit(h, treeWith(2), 'drag-1');
    h = commit(h, treeWith(3), 'drag-1');
    expect(h.past).toHaveLength(1);
    h = commit(h, treeWith(4), 'drag-2');
    expect(h.past).toHaveLength(2);
    h = undo(h);
    expect(h.present.features).toHaveLength(3);
    // After undo, the same key starts a new step instead of merging.
    h = commit(h, treeWith(5), 'drag-2');
    expect(h.past).toHaveLength(2);
  });

  it(`keeps at most ${MAX_UNDO} steps`, () => {
    let h = startHistory(treeWith(0));
    for (let i = 1; i <= MAX_UNDO + 20; i++) h = commit(h, treeWith(i));
    expect(h.past).toHaveLength(MAX_UNDO);
    expect(h.past[0]?.features).toHaveLength(20);
  });

  it('trims oversized saved history when starting', () => {
    const past = Array.from({ length: MAX_UNDO + 5 }, (_, i) => treeWith(i));
    const h = startHistory(treeWith(0), past, past);
    expect(h.past).toHaveLength(MAX_UNDO);
    expect(h.future).toHaveLength(MAX_UNDO);
  });
});
