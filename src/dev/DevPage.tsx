// Temporary developer page, opened with ?dev in the address. Not for kids: it
// exists to see the engine working before the real workspace is built.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { EngineClient, type EngineSnapshot } from '../engine/client';
import { track } from '../log/breadcrumbs';
import {
  box,
  cone,
  cylinder,
  emptyTree,
  sphere,
  type Feature,
  type FeatureTree,
} from '../model/featureTree';
import { pencilCup } from '../model/samples';
import { MM_PER_INCH, QUARTER_INCH_MM, formatLength, snapToQuarterInch } from '../model/units';
import { loadSettings, type Unit } from '../state/settings';
import { ModelView } from '../view/ModelView';
import type { Viewer } from '../view/Viewer';

const IN3_MM3 = MM_PER_INCH ** 3;

declare global {
  interface Window {
    __cadabraDev?: {
      countModelPixels: () => number;
      snapshot: () => EngineSnapshot;
    };
  }
}

function describe(f: Feature, unit: Unit): string {
  const L = (mm: number) => formatLength(mm, unit, 'kid');
  const what = f.mode === 'hole' ? 'hole' : 'solid';
  switch (f.kind) {
    case 'box':
      return `Box ${L(f.size.x)} × ${L(f.size.y)} × ${L(f.size.z)} (${what})`;
    case 'cylinder':
      return `Tube ${L(f.diameter)} wide, ${L(f.height)} tall (${what})`;
    case 'sphere':
      return `Ball ${L(f.diameter)} (${what})`;
    case 'cone':
      return `Cone ${L(f.bottomDiameter)} to ${L(f.topDiameter)}, ${L(f.height)} tall (${what})`;
  }
}

export function DevPage() {
  const client = useMemo(() => new EngineClient(), []);
  const [snap, setSnap] = useState(client.snapshot);
  const [tree, setTree] = useState<FeatureTree>(emptyTree);
  const [unit, setUnit] = useState<Unit>(() => loadSettings().unit);
  const viewer = useRef<Viewer | null>(null);

  useEffect(() => {
    const off = client.subscribe(setSnap);
    window.__cadabraDev = {
      countModelPixels: () => viewer.current?.countModelPixels() ?? 0,
      snapshot: () => client.snapshot,
    };
    return () => {
      off();
      client.dispose();
      delete window.__cadabraDev;
    };
  }, [client]);

  const update = (next: FeatureTree, action: string) => {
    track(`dev: ${action}`);
    setTree(next);
    client.build(next);
  };

  const solids = tree.features.filter((f) => f.mode === 'solid');
  // New shapes line up along x, 1½ in apart, on quarter-inch spots.
  const nextSpot = () => ({ x: snapToQuarterInch(solids.length * 38.1), y: 0, z: 0 });
  const add = (f: Feature, action: string) =>
    update({ ...tree, features: [...tree.features, f] }, action);

  const addHole = () => {
    // A ½ in round hole straight down through the newest solid.
    const target = solids.at(-1);
    const at = target?.position ?? { x: 0, y: 0, z: 0 };
    add(
      cylinder({
        mode: 'hole',
        diameter: 2 * QUARTER_INCH_MM,
        height: 8 * MM_PER_INCH,
        position: { x: at.x, y: at.y, z: at.z - QUARTER_INCH_MM },
      }),
      'add hole',
    );
  };

  const { model, status } = snap;
  const volumeIn3 = model ? model.volume / IN3_MM3 : 0;

  return (
    <main class="dev">
      <header class="dev-bar">
        <h1>Engine test</h1>
        <div class="dev-buttons">
          <button type="button" onClick={() => add(box({ position: nextSpot() }), 'add box')}>
            Add box
          </button>
          <button type="button" onClick={() => add(cylinder({ position: nextSpot() }), 'add tube')}>
            Add tube
          </button>
          <button type="button" onClick={() => add(sphere({ position: nextSpot() }), 'add ball')}>
            Add ball
          </button>
          <button type="button" onClick={() => add(cone({ position: nextSpot() }), 'add cone')}>
            Add cone
          </button>
          <button type="button" onClick={addHole}>
            Add hole
          </button>
          <button type="button" onClick={() => update(pencilCup(), 'pencil cup')}>
            Pencil cup
          </button>
          <button
            type="button"
            onClick={() =>
              add(box({ position: nextSpot(), size: { x: 25.4, y: 0, z: 25.4 } }), 'break it')
            }
          >
            Break it
          </button>
          <button type="button" onClick={() => update(emptyTree(), 'clear')}>
            Clear
          </button>
          <button
            type="button"
            aria-pressed={unit === 'mm'}
            onClick={() => setUnit(unit === 'in' ? 'mm' : 'in')}
          >
            {unit === 'in' ? 'Show mm' : 'Show in'}
          </button>
        </div>
      </header>

      <section class="dev-body">
        <ModelView
          snapshot={snap}
          unit={unit}
          onRetry={() => client.retry()}
          onViewer={(v) => (viewer.current = v)}
        />

        <aside class="dev-info">
          <dl>
            <dt>Engine</dt>
            <dd data-testid="dev-status">{status}</dd>
            <dt>Volume</dt>
            <dd data-testid="dev-volume" data-mm3={model ? model.volume.toFixed(3) : ''}>
              {model
                ? `${volumeIn3.toFixed(2)} in³ · ${Math.round(model.volume).toLocaleString()} mm³`
                : '–'}
            </dd>
            <dt>Last build</dt>
            <dd data-testid="dev-build-ms">
              {snap.lastBuildMs === null ? '–' : `${Math.round(snap.lastBuildMs)} ms`}
            </dd>
            <dt>Engine start</dt>
            <dd>{snap.initMs === null ? '–' : `${Math.round(snap.initMs)} ms`}</dd>
            <dt>Engine memory</dt>
            <dd data-testid="dev-heap">
              {snap.heapBytes === null ? '–' : `${(snap.heapBytes / 2 ** 20).toFixed(0)} MB`}
            </dd>
          </dl>
          <h2>Shapes</h2>
          {tree.features.length === 0 ? (
            <p>None yet. Add one!</p>
          ) : (
            <ol class="dev-features">
              {tree.features.map((f) => {
                const err = snap.errors.find((e) => e.featureId === f.id);
                return (
                  <li key={f.id} class={err ? 'has-error' : undefined}>
                    {describe(f, unit)}
                    {err && <div class="dev-feature-error">{err.message}</div>}
                  </li>
                );
              })}
            </ol>
          )}
        </aside>
      </section>
    </main>
  );
}
