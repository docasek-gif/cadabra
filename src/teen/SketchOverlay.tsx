// What a sketch looks like on top of the 3D view: its lines, circles and arcs (orange while
// not fully sized), its points, the sizes that are set, a "?" tag where a size is missing,
// and the rubber band of whatever is being drawn. Drawn as SVG over the canvas, following
// the camera.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { facesOnPlane } from '../model/meshFaces';
import {
  arcFromThree,
  arcGeom,
  arcPoint,
  entityMiddle,
  entityPolyline,
  pointMap,
  toWorld,
} from '../model/sketchGeom';
import { planShape, shapeCorners } from '../model/sketchEdit';
import type { PremadeKind } from '../model/premade';
import type { SketchStatus } from '../model/sketchSolve';
import type { SketchTags } from '../model/sketchTags';
import { formatLength } from '../model/units';
import { ORIGIN_ID, type P2, type SketchItem, type SketchPlane } from '../model/teenTypes';
import type { Unit } from '../state/settings';
import type { Viewer } from '../view/Viewer';
import { typedLineEnd, type DimAsk, type Pick, type Preview, type Tool } from './SketchInteraction';
import { Badges, placeBadges } from './ConstraintBadges';
import { dimText } from './sizes';

interface Props {
  viewer: Viewer;
  sketch: SketchItem;
  status: SketchStatus;
  tool: Tool;
  selection: Pick;
  preview: Preview;
  pendingPoint: string | null;
  /** Which ready-made shape the Shapes tool is placing (for its preview). */
  shapeKind: PremadeKind;
  unit: Unit;
  onAsk: (ask: DimAsk) => void;
  /** Fix 1: lines that can still be sized though the others decide them, and shapes that
   * only miss their place. */
  tags?: SketchTags;
  /** Fix 1: a length typed for the next line (mm). */
  typed?: number | null;
  /** Milestone 11: an angle on the sketch was tapped. */
  onCon?: (id: string) => void;
}

const BLUE = '#2f6fe4';
const ORANGE = '#e8711c';
const INK = '#1d2733';

/** Re-render whenever the 3D view draws (the camera moved). */
export function useViewerFrame(viewer: Viewer | null): number {
  const [n, setN] = useState(0);
  useEffect(() => (viewer ? viewer.onRender(() => setN((x) => x + 1)) : undefined), [viewer]);
  return n;
}

export function projector(viewer: Viewer, plane: SketchPlane) {
  return (p: P2): { x: number; y: number } | null => {
    const w = toWorld(plane, p);
    const s = viewer.project({ x: w[0], y: w[1], z: w[2] });
    return s.behind ? null : { x: s.x, y: s.y };
  };
}

export function pathOf(pts: ({ x: number; y: number } | null)[]): string {
  let d = '';
  let pen = false;
  for (const p of pts) {
    if (!p) {
      pen = false;
      continue;
    }
    d += `${pen ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)} `;
    pen = true;
  }
  return d;
}

function Tag({
  x,
  y,
  text,
  kind,
  onClick,
  testId,
}: {
  x: number;
  y: number;
  text: string;
  kind: 'size' | 'missing' | 'soft';
  onClick: () => void;
  testId: string;
}) {
  const w = text.length * 7.4 + 16;
  return (
    <g
      class={`sk-tag sk-tag-${kind}`}
      transform={`translate(${(x - w / 2).toFixed(1)} ${(y - 12).toFixed(1)})`}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onClick();
      }}
      data-testid={testId}
    >
      <rect width={w} height={24} rx={4} />
      <text x={w / 2} y={16.5} text-anchor="middle">
        {text}
      </text>
    </g>
  );
}

export function SketchOverlay({
  viewer,
  sketch,
  status,
  tool,
  selection,
  preview,
  pendingPoint,
  shapeKind,
  unit,
  onAsk,
  tags: more,
  typed = null,
  onCon,
}: Props) {
  useViewerFrame(viewer);
  const proj = projector(viewer, sketch.plane);
  const pts = pointMap(sketch);

  // Polish 1c: a sketch on a face shows that face, lightly filled (found again in the part
  // as shown, by its stored plane; nothing is drawn if an earlier edit moved the face away).
  const mesh = 'face' in sketch.on ? (viewer.currentModel?.mesh ?? null) : null;
  const faceTris = useMemo(
    () => (mesh ? facesOnPlane(mesh, sketch.plane) : []),
    [mesh, sketch.plane],
  );
  // Its outline: the triangle sides that only one triangle uses.
  const faceEdges = useMemo(() => {
    const seen = new Map<string, [number, number] | null>();
    for (let i = 0; i + 2 < faceTris.length; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = faceTris[i + j]!;
        const b = faceTris[i + ((j + 1) % 3)]!;
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        seen.set(key, seen.has(key) ? null : [a, b]);
      }
    }
    return [...seen.values()].filter((e): e is [number, number] => e !== null);
  }, [faceTris]);
  let faceD = '';
  let edgeD = '';
  if (mesh && faceTris.length > 0) {
    const v = mesh.vertices;
    const at = (k: number) => {
      const s = viewer.project({ x: v[k * 3]!, y: v[k * 3 + 1]!, z: v[k * 3 + 2]! });
      return s.behind ? null : s;
    };
    for (let i = 0; i + 2 < faceTris.length; i += 3) {
      const c = [at(faceTris[i]!), at(faceTris[i + 1]!), at(faceTris[i + 2]!)];
      if (c.some((q) => !q)) continue;
      faceD += pathOf(c) + 'Z ';
    }
    for (const [a, b] of faceEdges) edgeD += pathOf([at(a), at(b)]);
  }
  const selected = selection && 'entity' in selection ? [selection.entity, selection.more] : [];
  const selPoint = selection && 'point' in selection ? selection.point : null;

  // The sketch's own axes through the origin, faint.
  const axisLen = unit === 'in' ? 25.4 * 2 : 50;
  const ax = [proj([-axisLen, 0]), proj([axisLen, 0])];
  const ay = [proj([0, -axisLen]), proj([0, axisLen])];

  const tags: preact.JSX.Element[] = [];
  const dimmed = new Set<string>();
  for (const d of sketch.dims) {
    let at: P2 | null;
    if (d.t === 'len' || d.t === 'r') {
      const e = sketch.entities.find((x) => x.id === d.e);
      if (!e) continue;
      dimmed.add(e.id);
      if (e.t === 'circle') {
        const c = pts.get(e.c);
        at = c ? [c[0] + e.r * 0.7071, c[1] + e.r * 0.7071] : null;
      } else at = entityMiddle(e, pts);
    } else {
      const a = pts.get(d.a);
      const b = pts.get(d.b);
      if (!a || !b) continue;
      // Across sizes sit half way along x at the lower point; up/down sizes half way up.
      at =
        d.t === 'dx'
          ? [(a[0] + b[0]) / 2, Math.min(a[1], b[1])]
          : [Math.max(a[0], b[0]), (a[1] + b[1]) / 2];
    }
    const s = at && proj(at);
    if (!s) continue;
    const ask: DimAsk =
      d.t === 'len' || d.t === 'r'
        ? { kind: 'entity', id: d.e }
        : { kind: 'points', a: d.a, b: d.b };
    tags.push(
      <Tag
        key={d.id}
        x={s.x}
        y={s.y + (d.t === 'dx' ? 18 : 0)}
        text={dimText(sketch, d, unit)}
        kind="size"
        onClick={() => onAsk(ask)}
        testId={`dim-${d.id}`}
      />,
    );
  }
  for (const e of sketch.entities) {
    if (!status.under.has(e.id)) continue;
    const sized = dimmed.has(e.id) || (e.t === 'line' && status.lengthFixed.has(e.id));
    // A sized line that is only missing its place gets no tag (its points show it); a circle
    // or arc with its size set but not its place gets "position ?" (like "spacing ?").
    if (sized && e.t === 'line') continue;
    const m = e.t === 'circle' ? pts.get(e.c) : entityMiddle(e, pts);
    // Tags sit just above a circle (its size label is at the upper right).
    const c = m && (e.t === 'circle' ? proj([m[0], m[1] + e.r]) : proj(m));
    if (!c) continue;
    const text = sized
      ? 'position ?'
      : e.t === 'line'
        ? 'length ?'
        : e.t === 'circle'
          ? 'Ø ?'
          : 'R ?';
    const anchor = e.t === 'circle' ? e.c : e.a;
    tags.push(
      <Tag
        key={`q-${e.id}`}
        x={c.x}
        y={c.y - (e.t === 'circle' ? 18 : 0)}
        text={text}
        kind="missing"
        onClick={() =>
          onAsk(sized ? { kind: 'points', a: ORIGIN_ID, b: anchor } : { kind: 'entity', id: e.id })
        }
        testId={sized ? `place-${e.id}` : `missing-${e.id}`}
      />,
    );
  }

  // Fix 1: a line the other sizes decide right now, but that can still get a length of its
  // own (the shape bends to fit): its length in a dashed box; tap it to type one.
  for (const id of more?.bendable ?? []) {
    const e = sketch.entities.find((x) => x.id === id);
    if (!e || e.t !== 'line' || dimmed.has(e.id)) continue;
    const m = entityMiddle(e, pts);
    const a = pts.get(e.a);
    const b = pts.get(e.b);
    const c = m && proj(m);
    if (!c || !a || !b) continue;
    tags.push(
      <Tag
        key={`soft-${e.id}`}
        x={c.x}
        y={c.y}
        text={formatLength(Math.hypot(b[0] - a[0], b[1] - a[1]), unit, 'teen')}
        kind="soft"
        onClick={() => onAsk({ kind: 'entity', id: e.id })}
        testId={`soft-${e.id}`}
      />,
    );
  }
  // Fix 1: a shape that has its sizes but not its place gets one "position ?" tag, next to
  // its first point (so an orange shape always has something to tap).
  for (const id of more?.placeAt ?? []) {
    const p = pts.get(id);
    const c = p && proj(p);
    if (!c) continue;
    tags.push(
      <Tag
        key={`place-pt-${id}`}
        x={c.x - 46}
        y={c.y + 24}
        text="position ?"
        kind="missing"
        onClick={() => onAsk({ kind: 'points', a: ORIGIN_ID, b: id })}
        testId={`place-pt-${id}`}
      />,
    );
  }

  // Milestone 11: marks for the constraints, beside each line's size tag; angles as tags.
  const tagHalf = (id: string): number => {
    const d = sketch.dims.find((x) => x.t === 'len' && x.e === id);
    if (d) return (dimText(sketch, d, unit).length * 7.4 + 16) / 2;
    if (more?.bendable.has(id)) return 36;
    return status.under.has(id) && !status.lengthFixed.has(id) ? 38 : 0;
  };
  const marks = placeBadges(sketch, (id) => (pts.has(id) ? proj(pts.get(id)!) : null), tagHalf);
  for (const a of marks.angles)
    tags.push(
      <Tag
        key={`ang-${a.id}`}
        x={a.at.x}
        y={a.at.y}
        text={a.text}
        kind="size"
        onClick={() => onCon?.(a.id)}
        testId={`angle-${a.id}`}
      />,
    );

  // The rubber band.
  let band: string | null = null;
  let live: { x: number; y: number; text: string } | null = null;
  const from = preview.placed[0];
  const hover = preview.hover;
  if (hover && from) {
    if (tool === 'line') {
      // Fix 1: with a typed length the band shows exactly where the line will end.
      const start = preview.placed.at(-1)!;
      const end =
        typed !== null && !preview.snapId
          ? (typedLineEnd(start, preview.aim ?? hover, preview.hv, typed) ?? hover)
          : hover;
      band = pathOf([proj(start), proj(end)]);
      const len = Math.hypot(end[0] - start[0], end[1] - start[1]);
      const mid = proj([(start[0] + end[0]) / 2, (start[1] + end[1]) / 2]);
      const a = proj(start);
      const b = proj(end);
      if (mid && a && b && len > 1e-6) {
        // Beside the line (not on it), on its upper side, whatever way it runs.
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const n = Math.hypot(dx, dy) || 1;
        let nx = dy / n;
        let ny = -dx / n;
        if (ny > 0 || (Math.abs(ny) < 1e-9 && nx < 0)) [nx, ny] = [-nx, -ny];
        live = {
          x: mid.x + nx * 16 * Math.abs(nx) * 1.8,
          y: mid.y + ny * 14 + 4 * (1 - Math.abs(ny)),
          text: formatLength(len, unit, 'teen'),
        };
      }
    } else if (tool === 'rect')
      band = pathOf([
        proj(from),
        proj([hover[0], from[1]]),
        proj(hover),
        proj([from[0], hover[1]]),
        proj(from),
      ]);
    else if (tool === 'circle') {
      const r = Math.hypot(hover[0] - from[0], hover[1] - from[1]);
      const ring: P2[] = [];
      for (let i = 0; i <= 64; i++) {
        const t = (i / 64) * Math.PI * 2;
        ring.push([from[0] + r * Math.cos(t), from[1] + r * Math.sin(t)]);
      }
      band = pathOf(ring.map(proj));
    } else if (tool === 'arc') {
      if (preview.placed.length === 1) band = pathOf([proj(from), proj(hover)]);
      else {
        const b = preview.placed[1]!;
        const t = arcFromThree(from, hover, b);
        const g = t && arcGeom(from, b, t.r, t.ccw, t.big);
        if (g) {
          const ring: P2[] = [];
          for (let i = 0; i <= 48; i++) ring.push(arcPoint(g, i / 48));
          band = pathOf(ring.map(proj));
        } else band = pathOf([proj(from), proj(preview.placed[1]!)]);
      }
    }
  }
  if (tool === 'shapes' && hover) {
    // The shape that a tap (default size) or a release here would make.
    const center = from ?? hover;
    const spec = planShape(shapeKind, center, from && preview.drag ? hover : null, unit);
    const corners = shapeCorners(spec, center);
    band = pathOf([...corners, corners[0]!].map(proj));
  }
  const hoverS = hover && proj(hover);

  return (
    <svg class="sketch-overlay" data-testid="sketch-overlay" aria-hidden="true">
      {faceD && <path d={faceD} class="sk-face" data-testid="sketch-face" />}
      <path d={pathOf(ax)} class="sk-axis" />
      <path d={pathOf(ay)} class="sk-axis" />
      {edgeD && <path d={edgeD} class="sk-face-edge" />}
      {sketch.entities.map((e) => {
        const under = status.under.has(e.id);
        const sel = selected.includes(e.id);
        return (
          <path
            key={e.id}
            d={pathOf(entityPolyline(e, pts).map(proj))}
            fill="none"
            stroke={sel ? INK : under ? ORANGE : BLUE}
            stroke-width={sel ? 3.5 : 2.4}
            stroke-linejoin="round"
            data-testid={`ent-${e.id}`}
            data-under={under ? 'yes' : 'no'}
          />
        );
      })}
      {[...pts].map(([id, p]) => {
        const s = proj(p);
        if (!s) return null;
        const origin = id === ORIGIN_ID;
        const hot = id === selPoint || id === pendingPoint || id === preview.snapId;
        return (
          <circle
            key={id}
            cx={s.x}
            cy={s.y}
            r={hot ? 6 : origin ? 4.5 : 3.6}
            fill={origin ? '#d9453b' : hot ? ORANGE : BLUE}
            stroke="#fff"
            stroke-width={1.5}
          />
        );
      })}
      {band && <path d={band} class="sk-band" />}
      {live && (
        <text x={live.x} y={live.y} class="sk-live" text-anchor="middle" data-testid="live-length">
          {live.text}
        </text>
      )}
      {hoverS && tool !== 'select' && tool !== 'trim' && tool !== 'dim' && tool !== 'con' && (
        <circle cx={hoverS.x} cy={hoverS.y} r={4} class="sk-hover" />
      )}
      <Badges badges={marks.badges} />
      {tags}
    </svg>
  );
}

/** The three base planes, drawn as labelled squares while a plane is being picked. */
export function PlanesOverlay({ viewer, unit }: { viewer: Viewer; unit: Unit }) {
  useViewerFrame(viewer);
  const s = unit === 'in' ? 25.4 * 1.5 : 40;
  const planes: { name: string; corners: [number, number, number][] }[] = [
    {
      name: 'Top',
      corners: [
        [0, 0, 0],
        [s, 0, 0],
        [s, s, 0],
        [0, s, 0],
      ],
    },
    {
      name: 'Front',
      corners: [
        [0, 0, 0],
        [s, 0, 0],
        [s, 0, s],
        [0, 0, s],
      ],
    },
    {
      name: 'Right',
      corners: [
        [0, 0, 0],
        [0, s, 0],
        [0, s, s],
        [0, 0, s],
      ],
    },
  ];
  return (
    <svg class="sketch-overlay" aria-hidden="true">
      {planes.map((p) => {
        const c = p.corners.map(([x, y, z]) => viewer.project({ x, y, z }));
        if (c.some((q) => q.behind)) return null;
        const mid = c.reduce((a, q) => ({ x: a.x + q.x / 4, y: a.y + q.y / 4 }), { x: 0, y: 0 });
        return (
          <g key={p.name}>
            <path d={pathOf([...c, c[0]!])} class="pl-square" />
            <text x={mid.x} y={mid.y} class="pl-label" text-anchor="middle">
              {p.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
