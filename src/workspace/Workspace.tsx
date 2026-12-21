// The kid workspace: the screen where a build is made. It owns the engine (one per
// open build), follows the ProjectEditor, and sends every change through it so
// undo, autosave and crash recovery all work.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { EngineClient, type EngineSnapshot } from '../engine/client';
import { track } from '../log/breadcrumbs';
import { drawAccess, DRAW_LOCKED_TEXT, readUsedDraw, writeUsedDraw } from '../lessons/drawUnlock';
import { advanceGuide, confirmStep, skipStep, startOverTree } from '../lessons/guide';
import { readProgress, setProgress } from '../lessons/progress';
import { StepCard } from '../lessons/StepCard';
import type { Guide } from '../lessons/types';
import { PALETTE } from '../model/colors';
import type { FeatureTree } from '../model/featureTree';
import { hasContent } from '../model/teenTree';
import { featureCenter, stepRow, type SizeKey } from '../model/geometry';
import { withoutTurn, type RotAxis } from '../model/rotation';
import { canStick, chooseStickHit, stickShape, STICK_NOTES } from '../model/stick';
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
  RestartIcon,
  ResetViewIcon,
  ShapePicture,
  UndoIcon,
  WarnIcon,
  CheckCircleIcon,
  LockIcon,
} from '../components/Icons';
import {
  addShape,
  copyShape,
  layShapeDown,
  removeShape,
  replaceFeature,
  setColor,
  setMode,
  setText,
  shapeName,
  straightenShape,
  turnShape,
  type TrayKind,
} from './actions';
import { DrawMode } from './DrawMode';
import { readDrawingFlag, writeDrawingFlag } from './drawingFlag';
import { Handles } from './Handles';
import { PropertiesPanel } from './PropertiesPanel';
import { PrintSheet, type PrintCheck } from './PrintSheet';
import { Tray } from './Tray';
import { StickIcon } from './StickIcon';
import './stick.css';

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
  /** A grown-up switched Draw on in Settings. */
  drawUnlocked: boolean;
  /** Something the file left out (damaged instructions): shown once, then dismissed. */
  notice?: string | null;
  onHome: () => void;
}

const hex = (id: string) => PALETTE.find((c) => c.id === id)?.hex ?? '#3cc48d';

export default function Workspace({
  editor,
  unit,
  printerId,
  drawUnlocked,
  notice,
  onHome,
}: Props) {
  const client = useMemo(() => new EngineClient(), []);
  const [engine, setEngine] = useState(client.snapshot);
  const [ed, setEd] = useState<EditorSnapshot>(editor.snapshot);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [check, setCheck] = useState<PrintCheck>({ status: 'checking' });
  const [nice, setNice] = useState(false);
  const [lockedNote, setLockedNote] = useState(false);
  const [noteShown, setNoteShown] = useState(notice ?? null);
  // "Stick to a face" (Polish 1d): the shape waiting to be stuck, and a kind note.
  const [sticking, setSticking] = useState<string | null>(null);
  const [stickNote, setStickNote] = useState<string | null>(null);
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
  const guide = ed.project.guide;
  const selected = tree.features.find((f) => f.id === selectedId) ?? null;

  // Latest values for the callbacks the 3D view keeps (they must not go stale).
  const live = useRef({ tree, selectedId, unit, sticking });
  live.current = { tree, selectedId, unit, sticking };

  // Picking another shape (or none) stops "Stick".
  useEffect(() => {
    setSticking((s) => (s !== null && s !== selectedId ? null : s));
    setStickNote(null);
  }, [selectedId]);
  // A note goes away by itself after a moment.
  useEffect(() => {
    if (!stickNote) return;
    const t = setTimeout(() => setStickNote(null), 4000);
    return () => clearTimeout(t);
  }, [stickNote]);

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
    // A teen part's "Turn part" is only for printing: the kid view shows it as built.
    client.build(withoutTurn(last));
    return editor.subscribe((s) => {
      setEd(s);
      if (s.project.tree !== last) {
        last = s.project.tree;
        client.build(withoutTurn(last));
      }
    });
  }, [editor, client]);

  // Printability check: measured by the engine a moment after the last change.
  useEffect(() => {
    if (!hasContent(tree)) {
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

  // Lessons: save the guide (with the lesson index the Home screen reads), and show "Nice!".
  const saveGuide = (g: Guide, passed: number) => {
    editor.setGuide(g);
    if (g.kind === 'lesson' && g.lessonId) {
      setProgress(g.lessonId, { projectId: editor.project.id, step: g.step, done: g.done });
    }
    if (passed > 0) {
      track(`step done (${passed})`);
      setNice(true);
    }
  };
  // The build changed (or just opened): is the current step done?
  useEffect(() => {
    if (!guide) return;
    if (guide.stepStart === null && !guide.done) {
      saveGuide({ ...guide, stepStart: tree }, 0);
      return;
    }
    const r = advanceGuide(guide, tree);
    if (r.passed > 0) saveGuide(r.guide, r.passed);
  }, [tree, guide]);
  // Opening a lesson build keeps the lesson index in step with the build.
  useEffect(() => {
    const g = editor.project.guide;
    if (g?.kind === 'lesson' && g.lessonId) {
      setProgress(g.lessonId, { projectId: editor.project.id, step: g.step, done: g.done });
    }
  }, [editor]);
  useEffect(() => {
    if (!nice) return;
    const t = setTimeout(() => setNice(false), 1800);
    return () => clearTimeout(t);
  }, [nice]);
  // A drawn shape means Draw stays open for good.
  const hasDrawn = tree.features.some((f) => f.kind === 'outline');
  useEffect(() => {
    if (hasDrawn) writeUsedDraw(true);
  }, [hasDrawn]);
  const progress = useMemo(() => readProgress(), [guide]);
  const access = drawAccess({
    grownUpSwitch: drawUnlocked,
    progress,
    usedDraw: hasDrawn || readUsedDraw() === true,
    openLessonId: guide?.kind === 'lesson' ? guide.lessonId : undefined,
  });
  const drawLocked = access === null;
  const canStartOver =
    !!guide &&
    !guide.done &&
    guide.stepStart !== null &&
    JSON.stringify(guide.stepStart) !== JSON.stringify(tree);
  const stepOver = () => {
    if (!guide) return;
    const t = startOverTree(guide);
    if (!t) return;
    track('start step over');
    setSelectedId(null);
    change(t);
  };
  const stepCard = (compact: boolean) =>
    guide && (
      <StepCard
        guide={guide}
        unit={unit}
        nice={nice}
        compact={compact}
        onConfirm={(m) => {
          const r = confirmStep(guide, tree, m);
          if (r.passed > 0) saveGuide(r.guide, r.passed);
        }}
        onSkip={() => {
          const r = skipStep(guide, tree);
          if (r.passed > 0) saveGuide(r.guide, 0);
        }}
        onPrint={() => {
          track('open print');
          setPrintOpen(true);
        }}
      />
    );

  // The build has shown without crashing: opening it counts as having worked.
  const shown =
    engine.status === 'error' ||
    (engine.status === 'ready' && (engine.model !== null || engine.errors.length > 0)) ||
    (engine.status === 'ready' && !hasContent(tree));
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
      isSticking: () => live.current.sticking !== null,
      stickTap: (x, y) => {
        const { tree: t, sticking: id, unit: u } = live.current;
        if (!id) return;
        const pick = chooseStickHit(t, id, viewer.pickModelAll(x, y));
        if (pick === null) {
          // Empty space: stop sticking (the shape stays selected).
          track('stick cancelled');
          setSticking(null);
          setStickNote(null);
          return;
        }
        if (pick === 'self' || pick === 'no-target') {
          setStickNote(STICK_NOTES[pick]);
          return;
        }
        const r = stickShape(t, id, pick.hit, pick.target, u);
        if (!r.ok) {
          track(`stick: ${r.problem}`);
          setStickNote(STICK_NOTES[r.problem]);
          return;
        }
        track(`stick to ${pick.target.kind}`);
        editor.change(r.tree);
        setSticking(null);
        setStickNote(null);
      },
    });
    return () => it.dispose();
  }, [viewer, editor]);

  useEffect(() => {
    const id = reveal.current;
    const f = id ? tree.features.find((x) => x.id === id) : null;
    if (!f || !viewer) return;
    reveal.current = null;
    viewer.ensureVisible(featureCenter(f));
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
      if (e.key === 'Escape' && live.current.sticking) {
        setSticking(null);
        setStickNote(null);
      } else if (mod && k === 'z' && !e.shiftKey) editor.undo();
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
        const p = viewer.project(featureCenter(f));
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
    if (drawLocked) {
      track('draw is locked');
      setLockedNote(true);
      return;
    }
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
  // Turning: every tap is its own undo step (no merge key), saved like any change.
  const onTurn = (axis: RotAxis, dir: 1 | -1) => {
    if (!selected) return;
    track(`turn ${axis} ${dir > 0 ? '+' : '−'}`);
    change(turnShape(tree, selected.id, axis, dir));
  };
  const onLayDown = () => {
    if (!selected) return;
    track('lay it down');
    change(layShapeDown(tree, selected.id));
  };
  const onStraighten = () => {
    if (!selected) return;
    track('straighten');
    change(straightenShape(tree, selected.id));
  };
  const onStick = () => {
    if (!selected) return;
    if (sticking === selected.id) {
      track('stick off');
      setSticking(null);
      setStickNote(null);
      return;
    }
    if (!canStick(tree, selected.id)) {
      track('stick: only one');
      setStickNote(STICK_NOTES['only-one']);
      return;
    }
    track('stick on');
    setStickNote(null);
    setSticking(selected.id);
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
        stepCard={stepCard(true)}
        onStepOver={guide ? stepOver : undefined}
        canStepOver={canStartOver}
        change={change}
        undo={() => editor.undo()}
        onRetry={() => client.retry()}
        onExit={closeDrawing}
      />
    );
  }

  // While a lesson is half done, "separate pieces" and the like would only confuse: the badge
  // comes back when the lesson is finished (the finished model is checked by a unit test).
  const inLesson = guide?.kind === 'lesson' && !guide.done;
  const showBadge =
    issues !== null && !inLesson && !(check.status === 'done' && check.analysis.empty);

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
          {guide && !guide.done && (
            <button
              type="button"
              class="top-btn"
              data-testid="step-over"
              aria-label="Start this step over"
              disabled={!canStartOver}
              onClick={stepOver}
            >
              <RestartIcon size={24} /> <span>Start this step over</span>
            </button>
          )}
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
        <Tray
          onAdd={add}
          onDraw={openDrawing}
          drawingInProgress={tree.draft !== undefined}
          drawLocked={drawLocked}
        />

        <div class="ws-stage">
          <ModelView
            snapshot={engine}
            unit={unit}
            onRetry={() => client.retry()}
            onViewer={setViewer}
            tree={tree}
            selectedId={selected?.id ?? null}
          />
          <Handles
            viewer={viewer}
            feature={sticking ? null : selected}
            tree={tree}
            unit={unit}
            change={change}
          />

          {(sticking !== null || stickNote) && (
            <p
              class={`stick-hint ${stickNote ? 'note' : ''}`}
              role="status"
              data-testid="stick-hint"
            >
              <StickIcon size={26} />
              <span>{stickNote ?? 'Tap where it should stick'}</span>
            </p>
          )}

          {noteShown && (
            <p class="notice stage-notice" role="alert" data-testid="ws-notice">
              {noteShown}
              <button
                type="button"
                class="notice-x"
                aria-label="Dismiss"
                onClick={() => setNoteShown(null)}
              >
                OK
              </button>
            </p>
          )}

          {guide && <div class="step-slot">{stepCard(false)}</div>}
          {lockedNote && (
            <div class="locked-note" role="status" data-testid="draw-locked-note">
              <LockIcon size={30} />
              <span>{DRAW_LOCKED_TEXT}</span>
              <button type="button" class="guide-btn" onClick={() => setLockedNote(false)}>
                OK
              </button>
            </div>
          )}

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

          {!hasContent(tree) && !guide && engine.status !== 'loading' && (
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
          onTurn={onTurn}
          onLayDown={onLayDown}
          onStraighten={onStraighten}
          onColor={(c) => selected && change(setColor(tree, selected.id, c))}
          onCopy={onCopy}
          onRemove={onRemove}
          onText={(word) =>
            selected && change(setText(tree, selected.id, word), `text-${selected.id}`)
          }
          focusId={focusId}
          sticking={sticking !== null && sticking === selected?.id}
          onStick={onStick}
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
