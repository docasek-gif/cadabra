// The kid workspace: the screen where a build is made. It owns the engine (one per
// open build), follows the ProjectEditor, and sends every change through it so
// undo, autosave and crash recovery all work.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { EngineClient, type EngineSnapshot } from '../engine/client';
import { track } from '../log/breadcrumbs';
import { PALETTE } from '../model/colors';
import type { FeatureTree } from '../model/featureTree';
import { featureHeight, stepRow, type SizeKey } from '../model/geometry';
import type { EditorSnapshot, ProjectEditor } from '../project/editor';
import { closeBuild } from '../project/launch';
import { noteSettled } from '../project/session';
import { presetById } from '../print/presets';
import { checkPrintable, EMPTY_ANALYSIS } from '../print/rules';
import type { Unit } from '../state/settings';
import { ModelView } from '../view/ModelView';
import { Interaction } from '../view/Interaction';
import type { Viewer } from '../view/Viewer';
import {
  HomeIcon,
  MinusIcon,
  PlusIcon,
  PrintIcon,
  RedoIcon,
  ResetViewIcon,
  ShapePicture,
  UndoIcon,
  WarnIcon,
  CheckCircleIcon,
} from '../components/Icons';
import {
  addShape,
  copyShape,
  removeShape,
  replaceFeature,
  setColor,
  setMode,
  setText,
  shapeName,
  type TrayKind,
} from './actions';
import { DrawMode } from './DrawMode';
import { readDrawingFlag, writeDrawingFlag } from './drawingFlag';
import { Handles } from './Handles';
import { PropertiesPanel } from './PropertiesPanel';
import { PrintSheet, type PrintCheck } from './PrintSheet';
import { Tray } from './Tray';

declare global {
  interface Window {
    /** Test hook: lets Playwright find shapes on screen and read the engine's result. */
    __cadabraWs?: {
      snapshot: () => EngineSnapshot;
      selectedId: () => string | null;
      /** Page coordinates of the middle of a shape, or null. */
      shapeCenter: (id: string) => { x: number; y: number } | null;
      countModelPixels: () => number;
      /** Looking straight down: the pixels the model covers, and pixels per mm at its top. */
      topDownPixels: () => { pixels: number; pxPerMm: number } | null;
      tree: () => FeatureTree;
      /** Which shapes are under a point of the page, nearest first. */
      pick: (x: number, y: number) => string[];
      /** Page coordinates of a point in the model (mm), or null. */
      screenPoint: (x: number, y: number, z: number) => { x: number; y: number } | null;
    };
  }
}

interface Props {
  editor: ProjectEditor;
  unit: Unit;
  /** Id of the chosen printer preset. */
  printerId: string;
  onHome: () => void;
}

const hex = (id: string) => PALETTE.find((c) => c.id === id)?.hex ?? '#3cc48d';

export default function Workspace({ editor, unit, printerId, onHome }: Props) {
  const client = useMemo(() => new EngineClient(), []);
  const [engine, setEngine] = useState(client.snapshot);
  const [ed, setEd] = useState<EditorSnapshot>(editor.snapshot);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [check, setCheck] = useState<PrintCheck>({ status: 'checking' });
  const settled = useRef(false);
  // The drawing screen. A reload in the middle of a drawing puts the child back in it.
  const [drawing, setDrawing] = useState<{ createdId: string | null } | null>(() => {
    const flag = readDrawingFlag(editor.project.id);
    return flag ? { createdId: flag.createdId } : null;
  });
  // Letters just added: their word box takes the keyboard.
  const [focusId, setFocusId] = useState<string | null>(null);
  const printer = presetById(printerId);
  // A shape just added: bring the view round to it if it landed off screen.
  const reveal = useRef<string | null>(null);

  const tree = ed.project.tree;
  const selected = tree.features.find((f) => f.id === selectedId) ?? null;

  // Latest values for the callbacks the 3D view keeps (they must not go stale).
  const live = useRef({ tree, selectedId, unit });
  live.current = { tree, selectedId, unit };

  useEffect(() => {
    const off = client.subscribe(setEngine);
    return () => {
      off();
      client.dispose();
    };
  }, [client]);

  // Follow the open build and send every new tree to the engine.
  useEffect(() => {
    settled.current = false;
    setEd(editor.snapshot);
    let last = editor.tree;
    client.build(last);
    return editor.subscribe((s) => {
      setEd(s);
      if (s.project.tree !== last) {
        last = s.project.tree;
        client.build(last);
      }
    });
  }, [editor, client]);

  // Printability check: measured by the engine a moment after the last change.
  useEffect(() => {
    if (tree.features.length === 0) {
      setCheck({ status: 'done', analysis: EMPTY_ANALYSIS, preview: null });
      return;
    }
    setCheck({ status: 'checking' });
    let stale = false;
    const timer = setTimeout(() => {
      client.check(tree, printer.volume).then(
        (r) => {
          if (stale) return;
          setCheck(
            r.ok
              ? { status: 'done', analysis: r.analysis, preview: r.preview }
              : { status: 'failed' },
          );
        },
        () => !stale && setCheck({ status: 'failed' }),
      );
    }, 500);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [tree, printer, client]);
  const issues = check.status === 'done' ? checkPrintable(check.analysis, printer) : null;

  // The build has shown without crashing: opening it counts as having worked.
  const shown =
    engine.status === 'error' ||
    (engine.status === 'ready' && (engine.model !== null || engine.errors.length > 0)) ||
    (engine.status === 'ready' && tree.features.length === 0);
  useEffect(() => {
    if (shown && !settled.current) {
      settled.current = true;
      noteSettled();
    }
  }, [shown]);

  const change = (next: FeatureTree, mergeKey?: string) => editor.change(next, mergeKey);

  // Taps and drags on the 3D view.
  useEffect(() => {
    if (!viewer) return;
    const it = new Interaction({
      viewer,
      getTree: () => live.current.tree,
      getSelected: () => live.current.selectedId,
      getUnit: () => live.current.unit,
      select: (id) => {
        track(id ? 'select shape' : 'select nothing');
        setSelectedId(id);
      },
      change: (t, key) => editor.change(t, key),
    });
    return () => it.dispose();
  }, [viewer, editor]);

  useEffect(() => {
    const id = reveal.current;
    const f = id ? tree.features.find((x) => x.id === id) : null;
    if (!f || !viewer) return;
    reveal.current = null;
    const h = featureHeight(f);
    viewer.ensureVisible({ x: f.position.x, y: f.position.y, z: f.position.z + h / 2 });
  }, [tree, viewer]);

  // Keyboard: undo, redo, delete.
  useEffect(() => {
    if (drawing) return; // the drawing screen has its own keys
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
      if (t instanceof HTMLElement && t.isContentEditable) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z' && !e.shiftKey) editor.undo();
      else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) editor.redo();
      else if (!mod && (e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        track('remove shape (key)');
        editor.change(removeShape(live.current.tree, selectedId));
        setSelectedId(null);
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor, selectedId, drawing]);

  // Test hook.
  useEffect(() => {
    window.__cadabraWs = {
      snapshot: () => client.snapshot,
      selectedId: () => live.current.selectedId,
      shapeCenter: (id) => {
        const f = live.current.tree.features.find((x) => x.id === id);
        if (!f || !viewer) return null;
        const rect = viewer.canvas.getBoundingClientRect();
        const h = featureHeight(f);
        const p = viewer.project({ x: f.position.x, y: f.position.y, z: f.position.z + h / 2 });
        return { x: rect.left + p.x, y: rect.top + p.y };
      },
      countModelPixels: () => viewer?.countModelPixels() ?? 0,
      topDownPixels: () => viewer?.topDownPixels() ?? null,
      tree: () => live.current.tree,
      pick: (x, y) => viewer?.pickAt(x, y).map((h) => h.id) ?? [],
      screenPoint: (x, y, z) => {
        if (!viewer) return null;
        const rect = viewer.canvas.getBoundingClientRect();
        const p = viewer.project({ x, y, z });
        return { x: rect.left + p.x, y: rect.top + p.y };
      },
    };
    return () => {
      delete window.__cadabraWs;
    };
  }, [client, viewer]);

  // --- Actions ---------------------------------------------------------------------

  const add = (kind: TrayKind) => {
    track(`add ${kind}`);
    const r = addShape(tree, kind, unit);
    reveal.current = r.id;
    change(r.tree);
    setSelectedId(r.id);
    setFocusId(kind === 'text' ? r.id : null);
  };
  const openDrawing = () => {
    track('open draw');
    setSelectedId(null);
    setDrawing({ createdId: null });
  };
  const closeDrawing = (select: string | null) => {
    track('close draw');
    writeDrawingFlag(null);
    setDrawing(null);
    setSelectedId(select);
  };
  const onStep = (key: SizeKey, dir: 1 | -1) => {
    if (!selected) return;
    track(`size ${key} ${dir > 0 ? '+' : '−'}`);
    change(replaceFeature(tree, stepRow(selected, key, dir, unit)));
  };
  const onCopy = () => {
    if (!selected) return;
    track('copy shape');
    const r = copyShape(tree, selected.id, unit);
    if (!r) return;
    reveal.current = r.id;
    change(r.tree);
    setSelectedId(r.id);
  };
  const onRemove = () => {
    if (!selected) return;
    track('remove shape');
    change(removeShape(tree, selected.id));
    setSelectedId(null);
  };
  const goHome = () => {
    void closeBuild(editor).finally(onHome);
  };

  if (drawing) {
    return (
      <DrawMode
        projectId={ed.project.id}
        buildName={ed.project.name}
        tree={tree}
        unit={unit}
        engine={engine}
        initialCreatedId={drawing.createdId}
        canUndo={ed.canUndo}
        change={change}
        undo={() => editor.undo()}
        onRetry={() => client.retry()}
        onExit={closeDrawing}
      />
    );
  }

  const showBadge = issues !== null && !(check.status === 'done' && check.analysis.empty);

  return (
    <main class="workspace" data-testid="workspace">
      <header class="ws-top">
        <button type="button" class="ws-home" aria-label="Home" onClick={goHome}>
          <HomeIcon />
        </button>
        <input
          class="ws-name"
          aria-label="Build name"
          maxLength={40}
          defaultValue={ed.project.name}
          onInput={(e) => editor.rename(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        {ed.saveStatus === 'failed' && (
          <span class="save-note" role="status" data-testid="save-note">
            Not saved yet… trying again
          </span>
        )}
        <div class="ws-actions">
          <button
            type="button"
            class="top-btn"
            aria-label="Undo"
            disabled={!ed.canUndo}
            onClick={() => editor.undo()}
          >
            <UndoIcon /> <span>Undo</span>
          </button>
          <button
            type="button"
            class="top-btn"
            aria-label="Redo"
            disabled={!ed.canRedo}
            onClick={() => editor.redo()}
          >
            <RedoIcon />
          </button>
          <button
            type="button"
            class="top-btn print-btn"
            aria-label="Print"
            data-testid="print-button"
            onClick={() => {
              track('open print');
              setPrintOpen(true);
            }}
          >
            <PrintIcon /> <span>Print</span>
          </button>
        </div>
      </header>

      <div class="ws-body">
        <Tray onAdd={add} onDraw={openDrawing} drawingInProgress={tree.draft !== undefined} />

        <div class="ws-stage">
          <ModelView
            snapshot={engine}
            unit={unit}
            onRetry={() => client.retry()}
            onViewer={setViewer}
            tree={tree}
            selectedId={selected?.id ?? null}
          />
          <Handles viewer={viewer} feature={selected} tree={tree} unit={unit} change={change} />

          {tree.features.length > 0 && (
            <div
              class={`chips ${showBadge ? 'has-badge' : ''}`}
              role="group"
              aria-label="Shapes in this build"
            >
              {tree.features.map((f) => (
                <button
                  type="button"
                  key={f.id}
                  class={`chip ${f.mode === 'hole' ? 'chip-hole' : ''}`}
                  aria-pressed={f.id === selected?.id}
                  data-testid="chip"
                  onClick={() => setSelectedId(f.id === selected?.id ? null : f.id)}
                >
                  <ShapePicture
                    kind={f.kind}
                    color={f.mode === 'hole' ? '#9fb7e6' : hex(f.color ?? 'green')}
                    size={28}
                  />
                  <span>{shapeName(f)}</span>
                </button>
              ))}
            </div>
          )}

          {showBadge && issues && (
            <button
              type="button"
              class={`print-badge ${issues.length === 0 ? 'ready' : 'warn'}`}
              data-testid={issues.length === 0 ? 'badge-ready' : 'badge-warn'}
              onClick={() => setPrintOpen(true)}
            >
              {issues.length === 0 ? <CheckCircleIcon size={34} /> : <WarnIcon size={34} />}
              <span>
                <strong>{issues.length === 0 ? 'Ready to print' : 'Check before printing'}</strong>
                <small>
                  {issues.length === 0
                    ? `Fits ${printer.name} · flat on the bed`
                    : (issues[0]?.message ?? '')}
                </small>
              </span>
            </button>
          )}

          {tree.features.length === 0 && engine.status !== 'loading' && (
            <p class="empty-hint">Tap a shape on the left to start!</p>
          )}

          <div class="zoom-col">
            <button type="button" aria-label="Zoom in" onClick={() => viewer?.zoom(0.8)}>
              <PlusIcon />
            </button>
            <button type="button" aria-label="Zoom out" onClick={() => viewer?.zoom(1.25)}>
              <MinusIcon />
            </button>
            <button type="button" aria-label="Reset view" onClick={() => viewer?.fitToModel()}>
              <ResetViewIcon />
            </button>
          </div>
        </div>

        <PropertiesPanel
          feature={selected}
          unit={unit}
          onMode={(m) => selected && change(setMode(tree, selected.id, m))}
          onStep={onStep}
          onColor={(c) => selected && change(setColor(tree, selected.id, c))}
          onCopy={onCopy}
          onRemove={onRemove}
          onText={(word) =>
            selected && change(setText(tree, selected.id, word), `text-${selected.id}`)
          }
          focusId={focusId}
        />
      </div>

      {printOpen && (
        <PrintSheet
          client={client}
          tree={tree}
          buildName={ed.project.name}
          printer={printer}
          unit={unit}
          check={check}
          onShow={(id) => {
            setSelectedId(id);
            setPrintOpen(false);
          }}
          onClose={() => setPrintOpen(false)}
        />
      )}
    </main>
  );
}
