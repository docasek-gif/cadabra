// Editing teen mode's ordered list (tree.teen) and its rollback bar. Pure functions:
// tree in, new tree out, so every action is one undo step and is saved like any change.
import type { FeatureTree } from './featureTree';
import type {
  CopyFeature,
  EditFeature,
  SketchFeature,
  SketchItem,
  TeenFeature,
  TeenItem,
  TeenKind,
} from './teenTypes';

// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u001f\u007f]+/g;

export const MAX_ITEM_NAME = 30;

export const teenItems = (tree: FeatureTree): TeenItem[] => tree.teen ?? [];

/** Where the rollback bar is: how many items are built (all of them when it is missing). */
export function rollbackOf(tree: FeatureTree): number {
  const n = teenItems(tree).length;
  const r = tree.rollback;
  if (typeof r !== 'number' || !Number.isInteger(r)) return n;
  return Math.max(0, Math.min(n, r));
}

/** The items above the rollback bar (the ones that are built). */
export function activeItems(tree: FeatureTree): TeenItem[] {
  return teenItems(tree).slice(0, rollbackOf(tree));
}

function withTeen(tree: FeatureTree, teen: TeenItem[], rollback: number): FeatureTree {
  const next: FeatureTree = { ...tree, teen };
  if (rollback >= teen.length) delete next.rollback;
  else next.rollback = Math.max(0, rollback);
  if (teen.length === 0) delete next.teen;
  return next;
}

/** Move the rollback bar (0 = before everything). */
export function setRollback(tree: FeatureTree, k: number): FeatureTree {
  const items = teenItems(tree);
  const r = Math.max(0, Math.min(items.length, Math.round(k)));
  if (r === rollbackOf(tree)) return tree;
  return withTeen(tree, items, r);
}

/** A tree for showing: everything up to (not including) position k is built. */
export function rolledBackTo(tree: FeatureTree, k: number): FeatureTree {
  const items = teenItems(tree);
  return { ...tree, rollback: Math.max(0, Math.min(items.length, k)) };
}

/** A new item goes in at the rollback bar, and the bar moves down past it. */
export function insertItem(tree: FeatureTree, item: TeenItem): FeatureTree {
  const items = teenItems(tree);
  const r = rollbackOf(tree);
  const teen = [...items.slice(0, r), item, ...items.slice(r)];
  return withTeen(tree, teen, r + 1);
}

/** Put an item in front of another one that comes earlier. The rollback bar stays where it is. */
export function moveBefore(tree: FeatureTree, id: string, before: string): FeatureTree {
  const items = teenItems(tree);
  const item = items.find((x) => x.id === id);
  const at = items.findIndex((x) => x.id === before);
  if (!item || at < 0 || items.indexOf(item) <= at) return tree;
  const rest = items.filter((x) => x !== item);
  return withTeen(tree, [...rest.slice(0, at), item, ...rest.slice(at)], rollbackOf(tree));
}

export function replaceItem(tree: FeatureTree, item: TeenItem): FeatureTree {
  const items = teenItems(tree);
  if (!items.some((x) => x.id === item.id)) return tree;
  return { ...tree, teen: items.map((x) => (x.id === item.id ? item : x)) };
}

export function findItem(tree: FeatureTree, id: string): TeenItem | null {
  return teenItems(tree).find((x) => x.id === id) ?? null;
}

export function findSketch(tree: FeatureTree, id: string): SketchItem | null {
  const s = findItem(tree, id);
  return s && s.kind === 'sketch' ? s : null;
}

export const isFeature = (x: TeenItem): x is TeenFeature => x.kind !== 'sketch';

/** Does this step change the part itself (fillet, chamfer, shell)? */
export const isEditFeature = (x: TeenItem): x is EditFeature =>
  x.kind === 'fillet' || x.kind === 'chamfer' || x.kind === 'shell';

/** Does this step repeat earlier steps (pattern, circular pattern, mirror)? */
export const isCopyFeature = (x: TeenItem): x is CopyFeature =>
  x.kind === 'pattern' || x.kind === 'circular' || x.kind === 'mirror';

/** Can a pattern or mirror copy it? Only steps that add or take away a shape of their own:
 * a fillet, chamfer or shell has none, it changes what is there. */
export const canCopy = (x: TeenItem): boolean =>
  isFeature(x) && !isEditFeature(x) && !(x.kind === 'mirror' && x.whole === true);

/** Everything whose shapes are repeated when these are: a pattern brings along what it copies. */
export function copiedIds(items: TeenItem[], ids: string[]): Set<string> {
  const out = new Set<string>();
  const add = (id: string) => {
    if (out.has(id)) return;
    out.add(id);
    const x = items.find((y) => y.id === id);
    if (x && isCopyFeature(x)) x.of.forEach(add);
  };
  ids.forEach(add);
  return out;
}

/** Does this step make material without needing any that is there already? */
export const makesSolid = (x: TeenItem): boolean =>
  x.kind === 'extrude' ||
  x.kind === 'revolve' ||
  (x.kind === 'text' && !x.cut && x.on !== undefined && 'base' in x.on);

/** Is there anything solid for a fillet, chamfer or shell at the bar to work on? */
export const hasSolid = (tree: FeatureTree): boolean =>
  tree.features.some((f) => f.mode === 'solid') ||
  activeItems(tree).some((x) => makesSolid(x) && !(x as TeenFeature).suppressed);

/** Is it made from a sketch (extrude, cut, revolve)? The others change the part itself. */
export const usesSketch = (x: TeenItem): x is SketchFeature => 'sketch' in x;

/** Everything that can't be built without this item: features made from this sketch, and
 * patterns and mirrors with nothing else left to copy. */
export function dependentsOf(tree: FeatureTree, id: string): TeenFeature[] {
  const gone = new Set([id]);
  const out: TeenFeature[] = [];
  // Once down the list is enough: an item only uses items above it.
  for (const x of teenItems(tree)) {
    const needs =
      (usesSketch(x) && gone.has(x.sketch)) ||
      (isCopyFeature(x) &&
        !(x.kind === 'mirror' && x.whole) &&
        x.of.length > 0 &&
        x.of.every((s) => gone.has(s)));
    if (!needs || gone.has(x.id)) continue;
    gone.add(x.id);
    out.push(x);
  }
  return out;
}

/** Remove items (and keep the rollback bar under the same items). A pattern or mirror that
 * copied one of them goes on copying the others. */
export function deleteItems(tree: FeatureTree, ids: string[]): FeatureTree {
  const gone = new Set(ids);
  const items = teenItems(tree);
  const r = rollbackOf(tree);
  const removedAbove = items.slice(0, r).filter((x) => gone.has(x.id)).length;
  const all = r >= items.length;
  const teen = items
    .filter((x) => !gone.has(x.id))
    .map((x) =>
      isCopyFeature(x) && x.of.some((s) => gone.has(s))
        ? { ...x, of: x.of.filter((s) => !gone.has(s)) }
        : x,
    );
  return withTeen(tree, teen, all ? teen.length : r - removedAbove);
}

/** Delete an item and everything that can't do without it (the screen asks first). */
export function deleteWithDependents(tree: FeatureTree, id: string): FeatureTree {
  const item = findItem(tree, id);
  if (!item) return tree;
  return deleteItems(tree, [id, ...dependentsOf(tree, id).map((f) => f.id)]);
}

const BASE_NAMES: Record<TeenKind, string> = {
  sketch: 'Sketch',
  extrude: 'Extrude',
  cut: 'Cut',
  revolve: 'Revolve',
  fillet: 'Fillet',
  chamfer: 'Chamfer',
  shell: 'Shell',
  hole: 'Hole',
  text: 'Text',
  pattern: 'Pattern',
  circular: 'Circular pattern',
  mirror: 'Mirror',
};

/** "Sketch 3": one more than the highest number used so far for that kind. */
export function nextName(tree: FeatureTree, kind: TeenKind): string {
  const base = BASE_NAMES[kind];
  let max = 0;
  for (const x of teenItems(tree)) {
    if (x.kind !== kind) continue;
    const m = /^(.*) (\d+)$/.exec(x.name);
    if (m && m[1] === base) max = Math.max(max, Number(m[2]));
    else max = Math.max(max, 0);
  }
  const count = teenItems(tree).filter((x) => x.kind === kind).length;
  return `${base} ${Math.max(max, count) + 1}`;
}

export function cleanItemName(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const clean = name.replace(CONTROLS, ' ').trim().replace(/\s+/g, ' ');
  return clean ? clean.slice(0, MAX_ITEM_NAME).trim() : null;
}

export function renameItem(tree: FeatureTree, id: string, name: string): FeatureTree {
  const item = findItem(tree, id);
  const clean = cleanItemName(name);
  if (!item || !clean || clean === item.name) return tree;
  return replaceItem(tree, { ...item, name: clean });
}

export function setSuppressed(tree: FeatureTree, id: string, on: boolean): FeatureTree {
  const item = findItem(tree, id);
  if (!item || !isFeature(item) || !!item.suppressed === on) return tree;
  const next = { ...item } as TeenFeature;
  if (on) next.suppressed = true;
  else delete next.suppressed;
  return replaceItem(tree, next);
}

/** Features above position k that a pattern or mirror there may copy. */
export const copyableBefore = (tree: FeatureTree, k: number): TeenItem[] =>
  teenItems(tree).slice(0, k).filter(canCopy);

/** Sketches that come before position k (what a feature inserted there may use). */
export function sketchesBefore(tree: FeatureTree, k: number): SketchItem[] {
  return teenItems(tree)
    .slice(0, k)
    .filter((x): x is SketchItem => x.kind === 'sketch');
}

/** The sketch a new feature should use: the last sketch above the bar that nothing uses yet, else the last one. */
export function defaultSketchFor(tree: FeatureTree): SketchItem | null {
  const list = sketchesBefore(tree, rollbackOf(tree));
  const unused = list.filter((s) => dependentsOf(tree, s.id).length === 0);
  return unused.at(-1) ?? list.at(-1) ?? null;
}

/** Does the build have anything that makes material (kid shapes or teen features)? */
export function hasContent(tree: FeatureTree): boolean {
  return tree.features.length > 0 || teenItems(tree).some(isFeature);
}
