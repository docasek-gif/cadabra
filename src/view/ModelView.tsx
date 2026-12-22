// The 3D view plus the messages a child sees while the engine starts or fails.
import { useEffect, useRef, useState } from 'preact/hooks';
import { openProblem } from '../components/problemState';
import type { EngineSnapshot } from '../engine/client';
import type { FeatureTree } from '../model/featureTree';
import type { Unit } from '../state/settings';
import { Viewer, type ViewerTheme } from './Viewer';

interface Props {
  snapshot: EngineSnapshot;
  unit: Unit;
  onRetry: () => void;
  /** Gives the parent the viewer (the ?dev page uses it for tests). */
  onViewer?: (v: Viewer | null) => void;
  /** The workspace passes the current tree: shapes get their own colors, picking and outlines. */
  tree?: FeatureTree;
  selectedId?: string | null;
  /** Teen mode: calmer colors, and the screen shows build problems itself. */
  theme?: ViewerTheme;
}

export function ModelView({
  snapshot,
  unit,
  onRetry,
  onViewer,
  tree,
  selectedId,
  theme = 'kid',
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [no3d, setNo3d] = useState(false);

  useEffect(() => {
    if (!host.current) return;
    try {
      viewer.current = new Viewer(host.current, unit, theme);
    } catch {
      setNo3d(true); // no WebGL on this device
      return;
    }
    onViewer?.(viewer.current);
    return () => {
      onViewer?.(null);
      viewer.current?.dispose();
      viewer.current = null;
    };
    // The viewer is created once; unit and model changes are passed in below.
  }, []);

  useEffect(() => viewer.current?.setUnit(unit), [unit]);
  // Colors follow the tree that made the model (not a newer one still being built).
  const colorTree = tree ? snapshot.goodTree : null;
  useEffect(() => viewer.current?.setModel(snapshot.model, colorTree), [snapshot.model, colorTree]);
  useEffect(() => viewer.current?.setShapes(tree ?? null, selectedId ?? null), [tree, selectedId]);

  const { status, errors } = snapshot;
  const firstError = errors[0];

  return (
    <div class="model-view" data-status={status}>
      <div class="viewer-host" ref={host} />

      {no3d && (
        <div class="view-message" role="alert">
          <p>This device can't show 3D.</p>
        </div>
      )}

      {status === 'loading' && (
        <div class="view-message" role="status">
          <span class="spinner" aria-hidden="true" />
          <p>Getting ready…</p>
        </div>
      )}

      {status === 'error' && (
        <div class="view-message" role="alert">
          <p>Something went wrong</p>
          <button type="button" class="big-btn" onClick={onRetry}>
            Try again
          </button>
          <button
            type="button"
            class="big-btn view-report"
            data-testid="engine-report"
            onClick={() => openProblem('The 3D engine would not start')}
          >
            {theme === 'teen' ? 'Save a report' : 'Tell a grown-up'}
          </button>
        </div>
      )}

      {status === 'building' && (
        <div class="view-badge" role="status">
          Building…
        </div>
      )}

      {firstError && status !== 'error' && theme === 'kid' && (
        <div class="view-error" role="alert" data-testid="build-error">
          {firstError.message}
        </div>
      )}
    </div>
  );
}
