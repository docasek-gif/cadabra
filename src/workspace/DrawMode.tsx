// The drawing screen ("Draw and pull up"): step 1 draw a closed shape flat on the floor with
// the Line, Curve and Circle tools (dots snap to the grid); step 2 pull it up to a thickness.
// Every dot is one undo step in the build, so it is saved like any other change, and a
// reload puts the child straight back in their drawing.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { EngineSnapshot } from '../engine/client';
import { track } from '../log/breadcrumbs';
import type { Feature, FeatureTree, Pt } from '../model/featureTree';
import {
  PREMADE_KINDS,
  PREMADE_LABELS,
  defaultSize,
  hasTwoSizes,
  type PremadeKind,
} from '../model/premade';
import { featureBounds, featureHeight, stepRow } from '../model/geometry';
import {
  bounds2,
  dist,
  draftNodes,
  flatten,
  flattenOpen,
  lastPoint,
  outlineBox,
} from '../model/outline';
import { formatLength, MM_PER_INCH } from '../model/units';
import './shapes.css';
import type { Unit } from '../state/settings';
import { ModelView } from '../view/ModelView';
import { ProblemButton } from '../components/ProblemButton';
import type { Viewer } from '../view/Viewer';
import {
  BackIcon,
  CheckIcon,
  CircleToolIcon,
  CurveToolIcon,
  EraseToolIcon,
  InfoIcon,
  LineToolIcon,
  MinusIcon,
  PlusIcon,
  UndoIcon,
} from '../components/Icons';
import { replaceFeature } from './actions';
import {
  NOTES,
  addCircle,
  eraseNode,
  moveNode,
  moveVia,
  placePremade,
  premadeHandle,
  premadeSizeAt,
  resizePremade,
  startOver,
  tapDraw,
  type DrawResult,
  type DrawTool,
} from './drawActions';
import { writeDrawingFlag } from './drawingFlag';
import { Handles } from './Handles';
import { ShapeIcon } from './ShapeIcons';

/** The drawing box shows this many mm across (8 in), centered on the middle of the floor. */
const VIEW_MM = 8 * MM_PER_INCH;
const HALF = VIEW_MM / 2;
const TAP_SLOP_PX = 8;
const HIT_PX = 24; // a dot can be grabbed from this far (48 px wide)
const CLOSE_PX = 26;

interface Props {
  projectId: string;
  buildName: string;
  tree: FeatureTree;
  unit: Unit;
  engine: EngineSnapshot;
  /** The shape made by this drawing, when it was already closed (restored after a reload). */
  initialCreatedId: string | null;
  canUndo: boolean;
  /** The lesson's step card (small), when a lesson is open. */
  stepCard?: preact.ComponentChildren;
  /** In a lesson, "Start this step over" goes back to how the step began. */
  onStepOver?: () => void;
  canStepOver?: boolean;
  change: (tree: FeatureTree, mergeKey?: string) => void;
  undo: () => void;
  onRetry: () => void;
  /** Leave the screen. `select` = the new shape, to show it selected in the workspace. */
  onExit: (select: string | null) => void;
}

type Drag =
  // Pressing a dot: dragging it moves it; a quick tap on it is a tap on the drawing
  // (tapping the first dot closes the shape).
  | { kind: 'node'; index: number; key: string; x: number; y: number; moved: boolean }
  | { kind: 'via'; index: number; key: string; x: number; y: number; moved: boolean }
  | { kind: 'circle'; center: Pt; edge: Pt }
  | { kind: 'resize'; key: string }
  | { kind: 'tap'; x: number; y: number };

/** A ready-made shape that was just placed: which one, and where its middle is (for resizing). */
interface Premade {
  id: string;
  kind: PremadeKind;
  at: Pt;
}

let dragCounter = 0;

export function DrawMode({
  projectId,
  buildName,
  tree,
  unit,
  engine,
  initialCreatedId,
  canUndo,
  stepCard,
  onStepOver,
  canStepOver,
  change,
  undo,
  onRetry,
  onExit,
}: Props) {
  const [tool, setTool] = useState<DrawTool>('line');
  const [createdId, setCreatedId] = useState<string | null>(initialCreatedId);
  const [note, setNote] = useState<DrawResult['note'] | null>(null);
  const [hover, setHover] = useState<Pt | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [premade, setPremade] = useState<Premade | null>(null);
  const [pxPerMm, setPxPerMm] = useState(2.4);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;

  const live = useRef({ tree, unit, tool, createdId, premade });
  live.current = { tree, unit, tool, createdId, premade };

  const draft = tree.draft ?? null;
  const created: Feature | null =
    (createdId ? tree.features.find((f) => f.id === createdId) : null) ?? null;
  const outline = created?.kind === 'outline' ? created : null;

  // The shape was undone away: the drawing is open again.
  useEffect(() => {
    if (createdId && !created) setCreatedId(null);
  }, [createdId, created]);
  useEffect(() => {
    // The size dot belongs to the shape it was placed with; once that is gone, so is the dot.
    if (premade && premade.id !== createdId) setPremade(null);
  }, [premade, createdId]);
  useEffect(() => writeDrawingFlag({ projectId, createdId }), [projectId, createdId]);
  useEffect(() => {
    if (createdId) viewer?.fitToModel();
  }, [createdId, viewer]);

  // How many screen pixels one mm of the drawing box is (to size dots and hit areas).
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const px = Math.min(r.width, r.height) / VIEW_MM;
      if (px > 0) setPxPerMm(px);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const canUndoDraw = canUndo && (draft !== null || createdId !== null);
  const doUndo = () => {
    if (!canUndoDraw) return;
    track('draw: undo');
    setNote(null);
    undo();
  };
  const doStartOver = () => {
    track('draw: start over');
    setNote(null);
    change(startOver(live.current.tree, live.current.createdId));
    setCreatedId(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        doUndo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const apply = (r: DrawResult, mergeKey?: string) => {
    if (r.tree !== live.current.tree) change(r.tree, mergeKey);
    setNote(r.note ?? null);
    if (r.created) {
      track('draw: shape closed');
      setCreatedId(r.created);
    }
  };

  /** Tap a ready-made shape: place it in the middle of the floor, or swap the one just placed. */
  const pickShape = (kind: PremadeKind) => {
    const { tree: t, unit: u, premade: pm, createdId: cid } = live.current;
    track(`draw: shape ${kind}`);
    if (pm && pm.id === cid) {
      // Swap: same middle, same width (a rectangle starts half as high).
      const old = t.features.find((f) => f.id === pm.id);
      if (old?.kind === 'outline') {
        const b = bounds2(flatten(old.shape));
        const across = b.maxX - b.minX;
        const size = hasTwoSizes(kind) ? { across, high: across / 2 } : { across };
        const r = resizePremade(t, pm.id, kind, size, pm.at, u);
        if (r.tree !== t) change(r.tree);
        setNote(r.note ?? { text: NOTES.shapePlaced, good: true });
        if (r.tree !== t) setPremade({ ...pm, kind });
      }
      return;
    }
    const at: Pt = [0, 0];
    const r = placePremade(t, kind, defaultSize(kind, u), at, u);
    apply(r);
    if (r.created) setPremade({ id: r.created, kind, at });
  };

  const startResize = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    svg.current?.setPointerCapture(e.pointerId);
    setDrag({ kind: 'resize', key: `draw-size-${++dragCounter}` });
  };

  // --- Pointer handling on the drawing box ---------------------------------------------

  const toMm = (cx: number, cy: number): Pt => {
    const r = svg.current!.getBoundingClientRect();
    const scale = Math.min(r.width, r.height) / VIEW_MM;
    return [(cx - r.left - r.width / 2) / scale, -(cy - r.top - r.height / 2) / scale];
  };

  /** A dot (or a curve's middle dot) under the point, if any. */
  const hitDot = (pt: Pt): { kind: 'node' | 'via'; index: number } | null => {
    const d = live.current.tree.draft;
    if (!d) return null;
    const r = HIT_PX / pxPerMm;
    let best: { kind: 'node' | 'via'; index: number; d: number } | null = null;
    const consider = (kind: 'node' | 'via', index: number, p: Pt) => {
      const dd = dist(p, pt);
      if (dd <= r && (!best || dd < best.d)) best = { kind, index, d: dd };
    };
    draftNodes(d).forEach((p, i) => consider('node', i, p));
    d.segs.forEach((s, i) => s.t === 'curve' && consider('via', i, s.via));
    return best;
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (createdId) return; // the shape is closed: nothing more to draw (Undo opens it again)
    e.preventDefault();
    svg.current?.setPointerCapture(e.pointerId);
    const pt = toMm(e.clientX, e.clientY);
    const hit = hitDot(pt);
    if (live.current.tool === 'erase') {
      if (hit?.kind === 'node') {
        track('draw: erase dot');
        change(eraseNode(live.current.tree, hit.index));
        setNote(null);
      }
      return;
    }
    if (hit) {
      setDrag({
        kind: hit.kind,
        index: hit.index,
        key: `draw-drag-${++dragCounter}`,
        x: e.clientX,
        y: e.clientY,
        moved: false,
      });
      return;
    }
    if (live.current.tool === 'circle') {
      setDrag({ kind: 'circle', center: pt, edge: pt });
      return;
    }
    setDrag({ kind: 'tap', x: e.clientX, y: e.clientY });
  };

  const onMove = (e: PointerEvent) => {
    const pt = toMm(e.clientX, e.clientY);
    const d = dragRef.current;
    if (!d) {
      if (e.pointerType === 'mouse') setHover(pt);
      return;
    }
    if (d.kind === 'node' || d.kind === 'via') {
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) <= TAP_SLOP_PX) return;
        setDrag({ ...d, moved: true });
        dragRef.current = { ...d, moved: true };
      }
    }
    if (d.kind === 'node') {
      change(moveNode(live.current.tree, d.index, pt, live.current.unit), d.key);
    } else if (d.kind === 'via') {
      change(moveVia(live.current.tree, d.index, pt, live.current.unit), d.key);
    } else if (d.kind === 'circle') {
      setDrag({ ...d, edge: pt });
    } else if (d.kind === 'resize') {
      const { tree: t, unit: u, premade: pm } = live.current;
      if (!pm) return;
      const r = resizePremade(t, pm.id, pm.kind, premadeSizeAt(pm.kind, pm.at, pt, u), pm.at, u);
      if (r.tree !== t) change(r.tree, d.key); // the whole drag is one undo step
    }
  };

  const onUp = (e: PointerEvent) => {
    const d = dragRef.current;
    setDrag(null);
    if (!d) return;
    const pt = toMm(e.clientX, e.clientY);
    const { tree: t, unit: u, tool: tl } = live.current;
    if (d.kind === 'circle') {
      track('draw: circle');
      apply(addCircle(t, d.center, pt, u));
    } else if (d.kind === 'node' || d.kind === 'via') {
      if (d.moved || d.kind === 'via') return; // it was a drag (or a tap on a bend dot)
      if (tl === 'line' || tl === 'curve') {
        track(`draw: ${tl} dot`);
        apply(tapDraw(t, pt, tl, u, CLOSE_PX / pxPerMm));
      }
    } else if (d.kind === 'tap') {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP_PX) return;
      if (Math.abs(pt[0]) > HALF || Math.abs(pt[1]) > HALF) {
        setNote({ text: NOTES.offCanvas });
        return;
      }
      if (tl === 'line' || tl === 'curve') {
        track(`draw: ${tl} dot`);
        apply(tapDraw(t, pt, tl, u, CLOSE_PX / pxPerMm));
      } else if (tl === 'shapes') {
        setNote({ text: NOTES.pickShape });
      }
    }
  };

  // --- What to draw ------------------------------------------------------------------------

  const dot = 11 / pxPerMm; // dot radius in mm (a 22 px dot)
  const nodes = draft ? draftNodes(draft) : [];
  const drawnBox = useMemo(() => {
    if (outline) {
      const b = outlineBox(outline.shape);
      return { w: b.maxX - b.minX, h: b.maxY - b.minY };
    }
    if (!draft || draft.segs.length === 0) return null;
    const b = bounds2(flattenOpen(draft));
    return { w: b.maxX - b.minX, h: b.maxY - b.minY };
  }, [draft, outline]);

  const handleAt: Pt | null =
    outline && premade && premade.id === createdId ? premadeHandle(outline, premade.kind) : null;
  const closable = draft !== null && draft.segs.length >= 1;
  const path = draft ? flattenOpen(draft) : [];
  const preview: Pt[] | null =
    drag?.kind === 'circle'
      ? null
      : draft && hover && tool !== 'erase' && tool !== 'circle' && !createdId
        ? [lastPoint(draft), hover]
        : null;
  const circlePreview = drag?.kind === 'circle' ? drag : null;

  const stepThick = (dir: 1 | -1) => {
    if (!outline) return;
    track(`draw: thick ${dir > 0 ? '+' : '−'}`);
    change(replaceFeature(tree, stepRow(outline, 'thick', dir, unit)));
  };

  const dim = (mm: number) => formatLength(mm, unit, 'kid');
  const gridStep = unit === 'in' ? MM_PER_INCH / 2 : 10;
  const gridDots: Pt[] = [];
  for (let x = -Math.floor(HALF / gridStep) * gridStep; x <= HALF; x += gridStep) {
    for (let y = -Math.floor(HALF / gridStep) * gridStep; y <= HALF; y += gridStep) {
      gridDots.push([x, y]);
    }
  }

  return (
    <main class="workspace draw-mode" data-testid="draw-mode">
      <header class="ws-top">
        <button
          type="button"
          class="ws-home"
          aria-label="Back"
          data-testid="draw-back"
          onClick={() => onExit(createdId)}
        >
          <BackIcon />
        </button>
        <h1 class="draw-title">{buildName}</h1>
        {stepCard && <div class="draw-step">{stepCard}</div>}
        <div class="ws-actions">
          <button
            type="button"
            class="top-btn"
            aria-label="Undo"
            data-testid="draw-undo"
            disabled={!canUndoDraw}
            onClick={doUndo}
          >
            <UndoIcon /> <span>Undo</span>
          </button>
          <button
            type="button"
            class="top-btn"
            data-testid="draw-start-over"
            disabled={onStepOver ? !canStepOver : !draft && !createdId}
            onClick={onStepOver ? () => onStepOver() : doStartOver}
          >
            <span>Start this step over</span>
          </button>
        </div>
      </header>

      <div class="draw-body">
        <section class="draw-card" aria-label="Draw on the floor">
          <h2>
            <span class="step-num">1</span> Draw on the floor
          </h2>
          <div class="draw-board">
            <svg
              ref={svg}
              class={`draw-svg tool-${tool}`}
              data-testid="draw-canvas"
              viewBox={`${-HALF} ${-HALF} ${VIEW_MM} ${VIEW_MM}`}
              preserveAspectRatio="xMidYMid meet"
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={() => setDrag(null)}
              onPointerLeave={() => setHover(null)}
              role="img"
              aria-label="Drawing box"
            >
              <g transform="scale(1,-1)">
                {gridDots.map(([x, y]) => (
                  <circle cx={x} cy={y} r={0.6} class="grid-dot" key={`${x},${y}`} />
                ))}
                {/* Shapes already in the build, faint, so a drawing can go around or inside them. */}
                {tree.features
                  .filter((f) => f.id !== createdId)
                  .map((f) => {
                    const b = featureBounds(f);
                    return (
                      <rect
                        key={f.id}
                        class={`ghost ${f.mode === 'hole' ? 'ghost-hole' : ''}`}
                        x={b.min.x}
                        y={b.min.y}
                        width={b.max.x - b.min.x}
                        height={b.max.y - b.min.y}
                        rx={2}
                      />
                    );
                  })}
                {outline && (
                  <polygon
                    class="drawn-fill done"
                    points={flatten(outline.shape)
                      .map(([x, y]) => `${x + outline.position.x},${y + outline.position.y}`)
                      .join(' ')}
                  />
                )}
                {draft && draft.segs.length >= 2 && (
                  <polygon class="drawn-fill" points={path.map((p) => p.join(',')).join(' ')} />
                )}
                {draft && (
                  <polyline
                    class="drawn-line"
                    fill="none"
                    points={path.map((p) => p.join(',')).join(' ')}
                  />
                )}
                {preview && (
                  <line
                    class="drawn-preview"
                    x1={preview[0]![0]}
                    y1={preview[0]![1]}
                    x2={preview[1]![0]}
                    y2={preview[1]![1]}
                  />
                )}
                {circlePreview && (
                  <circle
                    class="drawn-line drawn-fill"
                    cx={circlePreview.center[0]}
                    cy={circlePreview.center[1]}
                    r={dist(circlePreview.center, circlePreview.edge)}
                  />
                )}
                {draft?.segs.map(
                  (s, i) =>
                    s.t === 'curve' && (
                      <circle
                        key={`via${i}`}
                        class="via-dot"
                        data-testid={`via-${i}`}
                        cx={s.via[0]}
                        cy={s.via[1]}
                        r={dot * 0.75}
                      />
                    ),
                )}
                {outline && premade && premade.id === createdId && (
                  <g onPointerDown={startResize} data-testid="shape-handle">
                    <circle
                      class="size-handle-hit"
                      cx={handleAt![0]}
                      cy={handleAt![1]}
                      r={HIT_PX / pxPerMm}
                    />
                    <circle class="size-handle" cx={handleAt![0]} cy={handleAt![1]} r={dot * 1.3} />
                  </g>
                )}
                {nodes.map((p, i) => {
                  const isLast = i === nodes.length - 1;
                  const isStart = i === 0;
                  return (
                    <g key={`n${i}`}>
                      {isLast && !closable && (
                        <circle class="ring" cx={p[0]} cy={p[1]} r={dot * 1.7} />
                      )}
                      {isLast && closable && (
                        <circle class="ring" cx={p[0]} cy={p[1]} r={dot * 1.7} />
                      )}
                      {isStart && closable && !isLast && (
                        <circle class="ring ring-close" cx={p[0]} cy={p[1]} r={dot * 1.7} />
                      )}
                      <circle class="node" data-testid={`node-${i}`} cx={p[0]} cy={p[1]} r={dot} />
                    </g>
                  );
                })}
              </g>
            </svg>

            {drawnBox && (
              <div class="size-badge" data-testid="draw-size">
                {dim(drawnBox.w)}
              </div>
            )}
            {note && (
              <div
                class={`draw-note ${note.good ? 'good' : ''}`}
                role="status"
                data-testid="draw-note"
              >
                {note.text}
              </div>
            )}
          </div>

          <div class="tool-row" role="group" aria-label="Drawing tools">
            {(
              [
                ['line', 'Line', <LineToolIcon size={30} />],
                ['curve', 'Curve', <CurveToolIcon size={30} />],
                ['circle', 'Circle', <CircleToolIcon size={30} />],
                ['erase', 'Erase', <EraseToolIcon size={30} />],
                ['shapes', 'Shapes', <ShapeIcon kind="hexagon" size={30} />],
              ] as const
            ).map(([id, label, icon]) => (
              <button
                type="button"
                key={id}
                class="tool-btn"
                data-testid={`tool-${id}`}
                aria-pressed={tool === id}
                disabled={createdId !== null && !(id === 'shapes' && premade !== null)}
                onClick={() => {
                  setTool(id);
                  setNote(null);
                }}
              >
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </div>
          {tool === 'shapes' && (
            <div
              class="shape-row"
              role="group"
              aria-label="Ready-made shapes"
              data-testid="shape-row"
            >
              {PREMADE_KINDS.map((kind) => (
                <button
                  type="button"
                  key={kind}
                  class="shape-btn"
                  data-testid={`shape-${kind}`}
                  aria-label={PREMADE_LABELS[kind]}
                  aria-pressed={premade?.id === createdId && premade?.kind === kind}
                  disabled={createdId !== null && premade === null}
                  onClick={() => pickShape(kind)}
                >
                  <ShapeIcon kind={kind} size={30} />
                  <span>{PREMADE_LABELS[kind]}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section class="draw-card" aria-label="Pull it up">
          <h2>
            <span class="step-num">2</span> Pull it up
          </h2>
          <div class={`draw-board ws-stage draw-preview${outline ? '' : ' no-shape'}`}>
            <ModelView
              snapshot={engine}
              unit={unit}
              onRetry={onRetry}
              onViewer={setViewer}
              tree={tree}
              selectedId={createdId}
            />
            {outline && (
              <Handles
                only={['top']}
                viewer={viewer}
                feature={outline}
                tree={tree}
                unit={unit}
                change={change}
              />
            )}
            {outline && (
              <div class="size-badge dark" data-testid="pull-size">
                {dim(featureHeight(outline))} thick
              </div>
            )}
            {!outline && (
              <p class="preview-hint" data-testid="preview-hint">
                Close your shape to pull it up.
              </p>
            )}
          </div>
          <div class="tool-row pull-row">
            <button
              type="button"
              class="tool-btn step"
              aria-label="Thinner"
              data-testid="pull-minus"
              disabled={!outline}
              onClick={() => stepThick(-1)}
            >
              <MinusIcon size={30} />
            </button>
            <button
              type="button"
              class="tool-btn step"
              aria-label="Thicker"
              data-testid="pull-plus"
              disabled={!outline}
              onClick={() => stepThick(1)}
            >
              <PlusIcon size={30} />
            </button>
            <button
              type="button"
              class="done-btn"
              data-testid="draw-done"
              disabled={!outline}
              onClick={() => onExit(createdId)}
            >
              <CheckIcon size={30} /> Done
            </button>
          </div>
        </section>
      </div>

      <ProblemButton class="problem-draw" screen="Drawing screen" />
      <p class="draw-tip">
        <InfoIcon size={26} />
        {unit === 'in'
          ? 'Tap a dot to start. Tap the first dot again to close the shape. Sizes snap to quarter inches.'
          : 'Tap a dot to start. Tap the first dot again to close the shape. Sizes snap to 1 mm.'}
      </p>
    </main>
  );
}
