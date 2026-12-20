// Temporary developer page, opened with ?dev in the address. Not for kids: it
// exists to see the engine and saving working before the real workspace is built.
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
import type { EditorSnapshot, ProjectEditor, SaveStatus } from '../project/editor';
import { FILE_MESSAGES, downloadProject, readProjectFile } from '../project/fileIO';
import {
  closeBuild,
  openBuild,
  reopenLastBuild,
  startImportedBuild,
  startNewBuild,
} from '../project/launch';
import type { ProjectSummary } from '../project/project';
import { listProjects } from '../project/projectDb';
import { noteSettled } from '../project/session';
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

const SAVE_TEXT: Record<SaveStatus, string> = {
  saved: 'Saved',
  saving: 'Saving…',
  failed: 'Not saved yet. Trying again…',
};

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
    case 'text':
      return `Letters "${f.text}" ${L(f.size)} tall, ${L(f.thickness)} thick (${what})`;
    case 'outline':
      return `Drawing ${L(f.height)} thick (${what})`;
  }
}

export function DevPage() {
  const client = useMemo(() => new EngineClient(), []);
  const [snap, setSnap] = useState(client.snapshot);
  const [editor, setEditor] = useState<ProjectEditor | null>(null);
  const [ed, setEd] = useState<EditorSnapshot | null>(null);
  const [builds, setBuilds] = useState<ProjectSummary[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [unit, setUnit] = useState<Unit>(() => loadSettings().unit);
  const viewer = useRef<Viewer | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const settled = useRef(false);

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

  // At launch: reopen the build that was open last time, or start a new one.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const e = (await reopenLastBuild()) ?? startNewBuild({ name: 'Engine test' });
      if (cancelled) void e.close();
      else setEditor(e);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Follow the open build: show it, and send every new tree to the engine.
  useEffect(() => {
    if (!editor) return;
    settled.current = false;
    setEd(editor.snapshot);
    let lastTree = editor.tree;
    client.build(lastTree);
    const off = editor.subscribe((s) => {
      setEd(s);
      if (s.project.tree !== lastTree) {
        lastTree = s.project.tree;
        client.build(lastTree);
      }
    });
    return off;
  }, [editor, client]);

  // The build has shown on screen without crashing: don't count this as a failed open.
  const shown =
    snap.status === 'error' ||
    (snap.status === 'ready' && (snap.model !== null || snap.errors.length > 0));
  useEffect(() => {
    if (editor && shown && !settled.current) {
      settled.current = true;
      noteSettled();
    }
  }, [editor, shown]);

  // Keep the list of builds fresh after each save.
  const saveStatus = ed?.saveStatus;
  useEffect(() => {
    if (saveStatus === 'saved') void listProjects().then(setBuilds, () => undefined);
  }, [saveStatus, ed?.project.id, ed?.project.name]);

  // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y (Cmd on a Mac).
  useEffect(() => {
    if (!editor) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.target instanceof HTMLInputElement) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) editor.undo();
      else if (k === 'y' || (k === 'z' && e.shiftKey)) editor.redo();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor]);

  // Close the current build first, then open the next (so the session records the new one).
  const switchTo = async (next: () => Promise<ProjectEditor | null> | ProjectEditor) => {
    setNotice(null);
    if (editor) await closeBuild(editor);
    const e = await next();
    setEditor(e ?? startNewBuild({ name: 'Engine test' }));
  };

  const tree: FeatureTree = ed?.project.tree ?? emptyTree();
  const update = (next: FeatureTree, action: string) => {
    track(`dev: ${action}`);
    setNotice(null);
    editor?.change(next);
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

  const onFile = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = ''; // choosing the same file again still works
    if (!file) return;
    const r = await readProjectFile(file);
    if (r.ok) await switchTo(() => startImportedBuild(r.project));
    else setNotice(FILE_MESSAGES[r.reason]);
  };

  const { model, status } = snap;
  const volumeIn3 = model ? model.volume / IN3_MM3 : 0;

  return (
    <main class="dev">
      <header class="dev-bar">
        <h1>Engine test</h1>
        <div class="dev-buttons">
          <button
            type="button"
            disabled={!ed?.canUndo}
            onClick={() => editor?.undo()}
            aria-label="Undo"
          >
            Undo
          </button>
          <button
            type="button"
            disabled={!ed?.canRedo}
            onClick={() => editor?.redo()}
            aria-label="Redo"
          >
            Redo
          </button>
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
        <div class="dev-buttons">
          <button
            type="button"
            onClick={() => void switchTo(() => startNewBuild({ name: 'Engine test' }))}
          >
            New build
          </button>
          <button type="button" disabled={!ed} onClick={() => ed && downloadProject(ed.project)}>
            Save as file
          </button>
          <button type="button" onClick={() => fileInput.current?.click()}>
            Open file
          </button>
          <input
            ref={fileInput}
            type="file"
            hidden
            data-testid="open-file"
            onChange={(e) => void onFile(e.currentTarget)}
          />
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
          {notice && (
            <p class="dev-notice" role="alert" data-testid="dev-notice">
              {notice}
            </p>
          )}
          <dl>
            <dt>Build</dt>
            <dd>
              <input
                key={ed?.project.id ?? ''}
                class="dev-name"
                aria-label="Build name"
                defaultValue={ed?.project.name ?? ''}
                disabled={!ed}
                onChange={(e) => editor?.rename(e.currentTarget.value)}
              />
            </dd>
            <dt>Saved</dt>
            <dd data-testid="dev-save" data-status={ed?.saveStatus ?? ''}>
              {ed ? SAVE_TEXT[ed.saveStatus] : '–'}
            </dd>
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
          {!ed ? (
            <p>Opening…</p>
          ) : tree.features.length === 0 ? (
            <p>None yet. Add one!</p>
          ) : (
            <ol class="dev-features" data-testid="dev-shapes">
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
          <h2>My builds</h2>
          <ul class="dev-builds" data-testid="dev-builds">
            {builds.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  aria-current={b.id === ed?.project.id ? 'true' : undefined}
                  onClick={() => b.id !== ed?.project.id && void switchTo(() => openBuild(b.id))}
                >
                  {b.name} · {b.shapeCount} shapes
                </button>
              </li>
            ))}
          </ul>
        </aside>
      </section>
    </main>
  );
}
