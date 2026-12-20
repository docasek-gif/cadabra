// The feature tree: sketches and features in order, and the orange rollback bar. Dragging
// the bar (or Up/Down while it has focus) builds the part only up to that point; new
// features go in at the bar.
import { useRef, useState } from 'preact/hooks';
import type { FeatureTree } from '../model/featureTree';
import { rollbackOf, teenItems } from '../model/teenTree';
import type { TeenItem } from '../model/teenTypes';
import { ItemIcon } from './TeenIcons';

interface Props {
  tree: FeatureTree;
  /** The sketch open for editing, the feature open in the panel, or the selected item. */
  activeId: string | null;
  editingId: string | null;
  /** Items the engine could not build. */
  failed: Set<string>;
  /** Kid shapes in this build (shown as one row; they are edited in kid mode). */
  kidCount: number;
  onPick: (item: TeenItem) => void;
  onOpen: (item: TeenItem) => void;
  /** Move the bar; `key` joins one drag into one undo step. */
  onRollback: (k: number, key: string) => void;
}

function suffix(item: TeenItem, editing: boolean, failed: boolean): string {
  if (editing) return 'editing';
  if (failed) return 'failed';
  if (item.kind !== 'sketch' && item.suppressed) return 'off';
  return '';
}

export function TreePanel({
  tree,
  activeId,
  editingId,
  failed,
  kidCount,
  onPick,
  onOpen,
  onRollback,
}: Props) {
  const items = teenItems(tree);
  const bar = rollbackOf(tree);
  const list = useRef<HTMLOListElement>(null);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ key: string; k: number } | null>(null);

  /** The gap nearest to a page y: 0 = above the first item, n = below the last. */
  const gapAt = (clientY: number): number => {
    const rows = list.current?.querySelectorAll<HTMLElement>('[data-item-row]') ?? [];
    let k = 0;
    rows.forEach((r, i) => {
      const b = r.getBoundingClientRect();
      if (clientY > b.top + b.height / 2) k = i + 1;
    });
    return k;
  };

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { key: `rollback-${Date.now()}`, k: bar };
    setDragging(true);
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const k = gapAt(e.clientY);
    if (k !== d.k) {
      d.k = k;
      onRollback(k, d.key);
    }
  };
  const onUp = () => {
    drag.current = null;
    setDragging(false);
  };
  const onKey = (e: KeyboardEvent) => {
    let k: number;
    if (e.key === 'ArrowUp') k = bar - 1;
    else if (e.key === 'ArrowDown') k = bar + 1;
    else if (e.key === 'Home') k = 0;
    else if (e.key === 'End') k = items.length;
    else return;
    e.preventDefault();
    e.stopPropagation();
    k = Math.max(0, Math.min(items.length, k));
    if (k !== bar) onRollback(k, `rollback-key-${Date.now()}`);
  };

  const rollbackBar = (
    <li class={`rollback ${dragging ? 'dragging' : ''}`} key="__bar">
      <div
        class="rollback-hit"
        role="slider"
        tabIndex={0}
        aria-label="Rollback bar"
        aria-valuemin={0}
        aria-valuemax={items.length}
        aria-valuenow={bar}
        aria-valuetext={bar === items.length ? 'Everything is built' : `Built up to step ${bar}`}
        data-testid="rollback-bar"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
      >
        <span class="rollback-line" />
      </div>
    </li>
  );

  const rows: preact.JSX.Element[] = [];
  items.forEach((item, i) => {
    if (i === bar) rows.push(rollbackBar);
    const isFailed = failed.has(item.id);
    const isEditing = item.id === editingId;
    const sfx = suffix(item, isEditing, isFailed);
    rows.push(
      <li key={item.id}>
        <button
          type="button"
          data-item-row
          data-testid={`tree-${item.id}`}
          class={[
            'tree-row',
            i >= bar ? 'rolled' : '',
            isFailed ? 'failed' : '',
            item.id === activeId || isEditing ? 'active' : '',
            item.kind !== 'sketch' && item.suppressed ? 'off' : '',
          ].join(' ')}
          aria-current={item.id === activeId ? 'true' : undefined}
          onClick={() => onPick(item)}
          onDblClick={() => onOpen(item)}
        >
          <ItemIcon kind={item.kind} />
          <span class="tree-name">{item.name}</span>
          {sfx && <span class={`tree-sfx sfx-${sfx}`}>· {sfx}</span>}
          {isFailed && (
            <span class="tree-warn" aria-hidden="true">
              !
            </span>
          )}
        </button>
      </li>,
    );
  });
  if (bar >= items.length) rows.push(rollbackBar);

  return (
    <aside class="tree-panel" aria-label="Feature tree">
      <h2>Feature tree</h2>
      <p class="tree-origin">Origin · planes</p>
      {kidCount > 0 && (
        <p class="tree-kid" data-testid="tree-kid">
          Kid shapes · {kidCount}
        </p>
      )}
      <ol class="tree-list" ref={list} data-testid="feature-tree">
        {rows}
      </ol>
      {items.length === 0 && (
        <p class="tree-empty">Start with a sketch: press Sketch, then pick a plane.</p>
      )}
      <p class="tree-hint">
        Drag the orange bar up to see how this part was built, one step at a time.
      </p>
    </aside>
  );
}
