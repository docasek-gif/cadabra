// The 3D view plus the messages a child sees while the engine starts or fails.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { EngineSnapshot } from '../engine/client';
import type { Unit } from '../state/settings';
import { Viewer } from './Viewer';

interface Props {
  snapshot: EngineSnapshot;
  unit: Unit;
  onRetry: () => void;
  /** Gives the parent the viewer (the ?dev page uses it for tests). */
  onViewer?: (v: Viewer | null) => void;
}

export function ModelView({ snapshot, unit, onRetry, onViewer }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [no3d, setNo3d] = useState(false);

  useEffect(() => {
    if (!host.current) return;
    try {
      viewer.current = new Viewer(host.current, unit);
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
  useEffect(() => viewer.current?.setModel(snapshot.model), [snapshot.model]);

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
        </div>
      )}

      {status === 'building' && (
        <div class="view-badge" role="status">
          Building…
        </div>
      )}

      {firstError && status !== 'error' && (
        <div class="view-error" role="alert" data-testid="build-error">
          {firstError.message}
        </div>
      )}
    </div>
  );
}
