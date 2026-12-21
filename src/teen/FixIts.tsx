// Milestone 9c: fix-it hints on the screen: buttons under the message of a step that can't be
// built. The ones that open something are there at once; the ones that change something come
// when the engine has tried them (model/fixIts.ts). Until then nothing that can be tapped moves.
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { EngineClient } from '../engine/client';
import type { FeatureTree } from '../model/featureTree';
import { findFixes, openers, type Fix, type Hints } from '../model/fixIts';
import { withoutTurn } from '../model/rotation';
import type { FeatureError } from '../model/validate';
import type { Unit } from '../state/settings';

const WAIT_MS = 300;

export interface FixState {
  open: Fix[];
  /** Null while still trying things out. */
  hints: Hints | null;
}

export function useFixIts(
  client: EngineClient,
  tree: FeatureTree,
  /** The step that can't be built, or null when no hints are wanted. */
  error: FeatureError | null,
  building: boolean,
  unit: Unit,
  wayOut: boolean,
): FixState {
  const [found, setFound] = useState<{ tree: FeatureTree; error: FeatureError; hints: Hints }>();
  useEffect(() => {
    if (!error || building) return;
    let stale = false;
    const ask = {
      try: (t: FeatureTree) => client.tryBuild(withoutTurn(t)),
      topo: (t: FeatureTree) => client.topo(t).then((r) => (r.ok && r.part ? r.part.topo : null)),
    };
    const timer = setTimeout(() => {
      void findFixes(tree, error, unit, ask, { wayOut, stop: () => stale }).then(
        (hints) => !stale && setFound({ tree, error, hints }),
      );
    }, WAIT_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [client, tree, error, building, unit, wayOut]);
  const open = useMemo(() => (error ? openers(tree, error) : []), [tree, error]);
  // Never the answer for an older part.
  return {
    open,
    hints: found && found.tree === tree && found.error === error ? found.hints : null,
  };
}

export function FixBox({
  error,
  state,
  below,
  onFix,
}: {
  error: FeatureError;
  state: FixState;
  /** The checked ones come below the others (or above them, in a box that grows upward). */
  below: boolean;
  onFix: (f: Fix) => void;
}) {
  const { open, hints } = state;
  const button = (f: Fix) => (
    <button
      type="button"
      class="panel-btn"
      key={f.key}
      data-testid={`fix-${f.key}`}
      onClick={() => onFix(f)}
    >
      {f.label}
    </button>
  );
  const checked = (
    <>
      {!hints && (
        <span class="muted" role="status" data-testid="fix-looking">
          Looking for a fix…
        </span>
      )}
      {hints?.fixes.map(button)}
    </>
  );
  const none = hints && hints.fixes.length === 0 && open.length === 0;
  return (
    <div class="fix-box" data-testid="fix-box" data-ready={hints ? 'yes' : 'no'}>
      <span class="fix-title">
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M12 3.5 22 20.5H2z"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linejoin="round"
          />
          <path d="M12 10v5M12 17.4v.6" stroke="currentColor" stroke-width="2.2" />
        </svg>
        <span>Fix-it hint</span>
      </span>
      {hints && hints.error.featureId !== error.featureId && (
        <p data-testid="fix-first">An earlier step has to be fixed first. {hints.error.message}</p>
      )}
      {none ? (
        <p>No simple change fixes this. Try other numbers, or go back with Cancel or Undo.</p>
      ) : (
        <div class="fix-btns">
          {!below && checked}
          {open.map(button)}
          {below && checked}
        </div>
      )}
    </div>
  );
}
