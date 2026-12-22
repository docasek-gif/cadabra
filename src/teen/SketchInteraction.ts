// Mouse, pen and touch on the 3D view while a sketch is open: drawing lines, rectangles,
// circles and arcs on the sketch plane, picking things to size, trimming, and dragging points.
// Every finished action is one change (one undo step); a drag is one step too.
//
// Snapping: near an existing point (or the origin) the pointer joins it; otherwise it lands
// on a grid (1/8 in, or 1 mm); a line within 5° of flat or upright is made exactly so.
import { dist2, entityPolyline, pointMap, toWorld } from '../model/sketchGeom';
import {
  addArc,
  addCircle,
  addLine,
  addPremade,
  addRect,
  dragPoint,
  planShape,
  setDim,
  trimAt,
  type EditResult,
  type PRef,
} from '../model/sketchEdit';
import type { PremadeKind } from '../model/premade';
import { MM_PER_INCH } from '../model/units';
import { ORIGIN_ID, type P2, type SketchItem, type V3 } from '../model/teenTypes';
import type { Unit } from '../state/settings';
import type { Viewer } from '../view/Viewer';

export type Tool =
  'select' | 'line' | 'rect' | 'circle' | 'arc' | 'dim' | 'trim' | 'shapes' | 'con';

/** `more`: a second line, picked for a constraint (Milestone 11). */
export type Pick = { point: string } | { entity: string; more?: string } | null;

/** What is being drawn right now (for the rubber-band preview). */
export interface Preview {
  /** Points placed so far in this action, and where the pointer is. */
  placed: P2[];
  hover: P2 | null;
  /** The hover point joins this existing point. */
  snapId: string | null;
  hv: 'h' | 'v' | null;
  /** Ready-made shapes: the pointer is down and has moved far enough to be a drag (a size). */
  drag?: boolean;
  /** Fix 1: where the pointer really is on the plane (not snapped to the grid; flat/upright
   * snapping applied), so a typed length can point exactly that way. */
  aim?: P2 | null;
}

/**
 * Fix 1: where a line from `from` ends when its length is typed: `len` mm toward `aim`
 * (exactly flat or upright when `hv` says so). Null when there is no direction yet.
 */
export function typedLineEnd(
  from: P2,
  aim: P2 | null,
  hv: 'h' | 'v' | null,
  len: number,
): P2 | null {
  if (!aim) return null;
  let dx = aim[0] - from[0];
  let dy = aim[1] - from[1];
  if (hv === 'h') dy = 0;
  if (hv === 'v') dx = 0;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return null;
  return [from[0] + (len * dx) / d, from[1] + (len * dy) / d];
}

/** A request to type sizes: one entity, a pair of points, or one point's place. */
export type DimAsk = { kind: 'entity'; id: string } | { kind: 'points'; a: string; b: string };

export interface SketchCallbacks {
  viewer: Viewer;
  sketch: () => SketchItem | null;
  tool: () => Tool;
  /** Which ready-made shape the Shapes tool places. */
  shape: () => PremadeKind;
  unit: () => Unit;
  commit: (sk: SketchItem, mergeKey?: string) => void;
  select: (p: Pick) => void;
  askDim: (ask: DimAsk) => void;
  note: (text: string) => void;
  changed: () => void;
  /** Milestone 11: a line tapped with the Constrain tool. */
  pickLine?: (id: string) => void;
  /** Fix 1: a length typed for the next line (mm), if any; and "it was used". */
  typedLength?: () => number | null;
  typedUsed?: () => void;
}

const SNAP_PX_MOUSE = 10;
const SNAP_PX_TOUCH = 22;
const HIT_PX_MOUSE = 8;
const HIT_PX_TOUCH = 18;
const HV_DEG = 5;

export class SketchInteraction {
  preview: Preview = { placed: [], hover: null, snapId: null, hv: null };
  /** The first point of a chain of lines (clicking it again closes the shape). */
  private chainFirst: string | null = null;
  private chainLast: string | null = null;
  private dimFirst: string | null = null;
  private drag: { id: string; key: string } | null = null;
  private down: { x: number; y: number; touch: boolean } | null = null;
  private dragCount = 0;
  private readonly off: () => void;

  constructor(private readonly cb: SketchCallbacks) {
    const canvas = cb.viewer.canvas;
    const move = (e: PointerEvent) => this.onMove(e);
    const up = (e: PointerEvent) => this.onUp(e);
    const leave = () => {
      if (!this.down) {
        this.preview = { ...this.preview, hover: null, snapId: null };
        cb.changed();
      }
    };
    const dbl = () => this.endChain();
    const ctx = (e: Event) => {
      if (this.preview.placed.length > 0 || this.chainLast) {
        e.preventDefault();
        this.reset();
      }
    };
    canvas.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    canvas.addEventListener('pointerleave', leave);
    canvas.addEventListener('dblclick', dbl);
    canvas.addEventListener('contextmenu', ctx);
    const hook = (e: PointerEvent) => this.onDown(e);
    cb.viewer.pointerDownHook = hook;
    this.off = () => {
      canvas.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('dblclick', dbl);
      canvas.removeEventListener('contextmenu', ctx);
      if (cb.viewer.pointerDownHook === hook) cb.viewer.pointerDownHook = null;
    };
  }

  dispose() {
    this.off();
  }

  /** Esc: drop what is half drawn. */
  reset() {
    this.preview = { placed: [], hover: this.preview.hover, snapId: null, hv: null };
    this.chainFirst = null;
    this.chainLast = null;
    this.dimFirst = null;
    this.cb.changed();
  }

  get pendingDimPoint(): string | null {
    return this.dimFirst;
  }

  // --- Geometry helpers ----------------------------------------------------------------

  private planePoint(clientX: number, clientY: number): P2 | null {
    const sk = this.cb.sketch();
    if (!sk) return null;
    const ray = this.cb.viewer.rayFromClient(clientX, clientY);
    const { o, n } = sk.plane;
    const d: V3 = [ray.dir.x, ray.dir.y, ray.dir.z];
    const den = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
    if (Math.abs(den) < 1e-6) return null;
    const t =
      ((o[0] - ray.origin.x) * n[0] + (o[1] - ray.origin.y) * n[1] + (o[2] - ray.origin.z) * n[2]) /
      den;
    if (t < 0) return null;
    const w: V3 = [ray.origin.x + t * d[0], ray.origin.y + t * d[1], ray.origin.z + t * d[2]];
    const y: V3 = [
      n[1] * sk.plane.x[2] - n[2] * sk.plane.x[1],
      n[2] * sk.plane.x[0] - n[0] * sk.plane.x[2],
      n[0] * sk.plane.x[1] - n[1] * sk.plane.x[0],
    ];
    const r: V3 = [w[0] - o[0], w[1] - o[1], w[2] - o[2]];
    return [
      r[0] * sk.plane.x[0] + r[1] * sk.plane.x[1] + r[2] * sk.plane.x[2],
      r[0] * y[0] + r[1] * y[1] + r[2] * y[2],
    ];
  }

  /** Screen position (client px) of a sketch point. */
  screenOf(p: P2): { x: number; y: number } | null {
    const sk = this.cb.sketch();
    if (!sk) return null;
    const w = toWorld(sk.plane, p);
    const s = this.cb.viewer.project({ x: w[0], y: w[1], z: w[2] });
    if (s.behind) return null;
    const r = this.cb.viewer.canvas.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  }

  private nearestPoint(clientX: number, clientY: number, touch: boolean): string | null {
    const sk = this.cb.sketch();
    if (!sk) return null;
    const lim = touch ? SNAP_PX_TOUCH : SNAP_PX_MOUSE;
    let best: string | null = null;
    let bestD = lim;
    for (const [id, p] of pointMap(sk)) {
      const s = this.screenOf(p);
      if (!s) continue;
      const d = Math.hypot(s.x - clientX, s.y - clientY);
      if (d <= bestD) {
        bestD = d;
        best = id;
      }
    }
    return best;
  }

  private nearestEntity(
    clientX: number,
    clientY: number,
    touch: boolean,
    linesOnly = false,
  ): string | null {
    const sk = this.cb.sketch();
    if (!sk) return null;
    const pts = pointMap(sk);
    const lim = touch ? HIT_PX_TOUCH : HIT_PX_MOUSE;
    let best: string | null = null;
    let bestD = lim;
    for (const e of sk.entities) {
      if (linesOnly && e.t !== 'line') continue;
      const poly = entityPolyline(e, pts)
        .map((p) => this.screenOf(p))
        .filter((s): s is { x: number; y: number } => s !== null);
      for (let i = 0; i + 1 < poly.length; i++) {
        const d = segDist(clientX, clientY, poly[i]!, poly[i + 1]!);
        if (d <= bestD) {
          bestD = d;
          best = e.id;
        }
      }
    }
    return best;
  }

  private grid(): number {
    return this.cb.unit() === 'in' ? MM_PER_INCH / 8 : 1;
  }

  /** Where a click lands: an existing point, or a snapped spot. */
  private snap(
    clientX: number,
    clientY: number,
    touch: boolean,
    from: P2 | null,
  ): { ref: PRef; at: P2; snapId: string | null; hv: 'h' | 'v' | null; aim: P2 } | null {
    const sk = this.cb.sketch();
    if (!sk) return null;
    const id = this.nearestPoint(clientX, clientY, touch);
    if (id) {
      const at = pointMap(sk).get(id)!;
      return { ref: { id }, at, snapId: id, hv: null, aim: at };
    }
    const raw = this.planePoint(clientX, clientY);
    if (!raw) return null;
    const g = this.grid();
    let at: P2 = [Math.round(raw[0] / g) * g, Math.round(raw[1] / g) * g];
    let hv: 'h' | 'v' | null = null;
    let aim: P2 = raw;
    if (from) {
      const ang = (Math.atan2(raw[1] - from[1], raw[0] - from[0]) * 180) / Math.PI;
      const a = Math.abs(ang);
      if (a < HV_DEG || a > 180 - HV_DEG) {
        at = [at[0], from[1]];
        aim = [raw[0], from[1]];
        hv = 'h';
      } else if (Math.abs(a - 90) < HV_DEG) {
        at = [from[0], at[1]];
        aim = [from[0], raw[1]];
        hv = 'v';
      }
    }
    // Snapping to the grid may land on an existing point: join it.
    const same = [...pointMap(sk)].find(([, p]) => dist2(p, at) < 1e-7);
    if (same) return { ref: { id: same[0] }, at, snapId: same[0], hv, aim };
    return { ref: { at }, at, snapId: null, hv, aim };
  }

  // --- Pointer -----------------------------------------------------------------------------

  private onDown(e: PointerEvent): boolean {
    if (e.button !== 0 || !this.cb.sketch()) return false;
    const touch = e.pointerType !== 'mouse';
    const tool = this.cb.tool();
    if (tool === 'select') {
      const pid = this.nearestPoint(e.clientX, e.clientY, touch);
      if (pid && pid !== ORIGIN_ID) {
        this.down = { x: e.clientX, y: e.clientY, touch };
        this.drag = { id: pid, key: `drag-${++this.dragCount}-${Date.now()}` };
        this.cb.select({ point: pid });
        return true;
      }
      const eid = this.nearestEntity(e.clientX, e.clientY, touch);
      if (eid) {
        this.cb.select({ entity: eid });
        return true;
      }
      this.cb.select(null);
      return false; // empty space: turn the view
    }
    this.down = { x: e.clientX, y: e.clientY, touch };
    if (tool === 'shapes') {
      // Pressing puts the middle of the shape here; letting go (or dragging) sizes it.
      const s = this.snap(e.clientX, e.clientY, touch, null);
      this.preview = { ...this.preview, placed: s ? [s.at] : [], drag: false };
      this.cb.changed();
    }
    return true;
  }

  private onMove(e: PointerEvent) {
    const sk = this.cb.sketch();
    if (!sk) return;
    const touch = e.pointerType !== 'mouse';
    if (this.drag && this.down) {
      if (Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 4) return;
      const at = this.planePoint(e.clientX, e.clientY);
      if (!at) return;
      const g = this.grid();
      const snapped: P2 = [Math.round(at[0] / g) * g, Math.round(at[1] / g) * g];
      const next = dragPoint(sk, this.drag.id, snapped);
      if (next) this.cb.commit(next, this.drag.key);
      return;
    }
    const tool = this.cb.tool();
    if (tool === 'select' || tool === 'trim' || tool === 'con') return;
    const from = this.preview.placed.at(-1) ?? null;
    const s = this.snap(e.clientX, e.clientY, touch, tool === 'line' ? from : null);
    this.preview = {
      ...this.preview,
      hover: s?.at ?? null,
      snapId: s?.snapId ?? null,
      hv: s?.hv ?? null,
      aim: s?.aim ?? null,
      ...(tool === 'shapes'
        ? {
            drag:
              this.down !== null &&
              Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 12,
          }
        : {}),
    };
    this.cb.changed();
  }

  private onUp(e: PointerEvent) {
    const down = this.down;
    this.down = null;
    if (this.drag) {
      this.drag = null;
      return;
    }
    if (!down) return;
    const tool = this.cb.tool();
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    if (tool === 'shapes') {
      this.placeShape(down, e, moved > 12);
      return;
    }
    // Press-drag-release with the rectangle and circle tools draws in one go.
    if (moved > 12 && (tool === 'rect' || tool === 'circle') && this.preview.placed.length === 0) {
      this.click(down.x, down.y, down.touch);
      this.click(e.clientX, e.clientY, down.touch);
      return;
    }
    if (moved > 12) return; // a drag that wasn't a drawing gesture
    this.click(e.clientX, e.clientY, down.touch);
  }

  /** One click (or tap) with the current tool. */
  click(clientX: number, clientY: number, touch = false) {
    const sk = this.cb.sketch();
    if (!sk) return;
    const tool = this.cb.tool();
    if (tool === 'trim') {
      const eid = this.nearestEntity(clientX, clientY, touch);
      const at = this.planePoint(clientX, clientY);
      if (!eid || !at) return;
      this.apply(trimAt(sk, eid, at));
      return;
    }
    if (tool === 'con') {
      const eid = this.nearestEntity(clientX, clientY, touch, true);
      if (eid) this.cb.pickLine?.(eid);
      else if (this.nearestEntity(clientX, clientY, touch))
        this.cb.note('Constraints work on straight lines. Tap a line.');
      return;
    }
    if (tool === 'dim') {
      const pid = this.nearestPoint(clientX, clientY, touch);
      if (pid) {
        if (this.dimFirst && this.dimFirst !== pid) {
          const a = this.dimFirst;
          this.dimFirst = null;
          this.cb.askDim({ kind: 'points', a, b: pid });
        } else this.dimFirst = pid;
        this.cb.changed();
        return;
      }
      const eid = this.nearestEntity(clientX, clientY, touch);
      if (eid) {
        this.dimFirst = null;
        this.cb.askDim({ kind: 'entity', id: eid });
      } else if (this.dimFirst) {
        // A point, then empty space: its distance from the origin.
        const a = this.dimFirst;
        this.dimFirst = null;
        if (a !== ORIGIN_ID) this.cb.askDim({ kind: 'points', a: ORIGIN_ID, b: a });
      }
      this.cb.changed();
      return;
    }
    if (tool === 'select') return;
    const placed = this.preview.placed;
    const from = placed.at(-1) ?? null;
    const s = this.snap(clientX, clientY, touch, tool === 'line' ? from : null);
    if (!s) return;

    if (tool === 'line') {
      if (!from) {
        this.chainFirst = 'id' in s.ref ? s.ref.id : null;
        this.chainLast = null;
        this.startAt(s.at, s.ref);
        return;
      }
      this.placeLine(sk, from, s);
      return;
    }
    if (tool === 'rect') {
      if (!from) return this.startAt(s.at, s.ref);
      this.finish(addRect(sk, this.startRef!, s.ref));
      return;
    }
    if (tool === 'circle') {
      if (!from) return this.startAt(s.at, s.ref);
      const r = dist2(from, s.at);
      this.finish(addCircle(sk, this.startRef!, r));
      return;
    }
    if (tool === 'arc') {
      if (placed.length === 0) return this.startAt(s.at, s.ref);
      if (placed.length === 1) {
        this.secondRef = s.ref;
        this.preview = { ...this.preview, placed: [...placed, s.at] };
        this.cb.changed();
        return;
      }
      this.finish(addArc(sk, this.startRef!, this.secondRef!, s.at));
    }
  }

  /**
   * The next line of a chain, to a clicked spot. Fix 1: when a length was typed, the line
   * points at the spot but is exactly that long, and gets that length as its size (one undo
   * step). Ending on an existing point (closing the shape) keeps that point; the typed length
   * then goes through the usual sizing, which may bend the shape at a corner to fit.
   */
  private placeLine(
    sk: SketchItem,
    from: P2,
    s: { ref: PRef; at: P2; snapId: string | null; hv: 'h' | 'v' | null; aim: P2 },
  ) {
    const typed = this.cb.typedLength?.() ?? null;
    let to: PRef = s.ref;
    let at = s.at;
    if (typed !== null && !s.snapId) {
      const end = typedLineEnd(from, s.aim, s.hv, typed);
      if (!end) {
        this.cb.note('Point where the line should go, then press Enter or click.');
        return;
      }
      to = { at: end };
      at = end;
    }
    const r = addLine(sk, this.startRef!, to, s.hv ?? undefined);
    if (!r.ok) {
      if (r.why) this.cb.note(r.why);
      return;
    }
    let next = r.sketch;
    let why: string | null = null;
    if (typed !== null && r.id) {
      this.cb.typedUsed?.();
      const sized = setDim(next, { t: 'len', e: r.id }, typed);
      if (sized.ok) next = sized.sketch;
      else why = sized.why;
    }
    this.cb.commit(next);
    // The line is drawn either way; say plainly why the typed length couldn't be used.
    if (why) this.cb.note(`The line is drawn, but it can't be that long. ${why}`);
    const line = next.entities.find((x) => x.id === r.id);
    const endId = line && line.t === 'line' ? line.b : null;
    if (this.chainFirst === null && line && line.t === 'line') this.chainFirst = line.a;
    // Back on the first point (or on any existing point that closes a loop): the shape is done.
    if (endId && endId === this.chainFirst) {
      this.reset();
      return;
    }
    this.chainLast = endId;
    const endAt = endId ? (pointMap(next).get(endId) ?? at) : at;
    this.startAt(endAt, endId ? { id: endId } : to);
  }

  /** Fix 1: Enter in the length box: place the next line toward the pointer. */
  placeTyped(): boolean {
    const sk = this.cb.sketch();
    const from = this.preview.placed.at(-1) ?? null;
    if (!sk || !from || this.cb.tool() !== 'line') return false;
    const { hover, snapId, hv } = this.preview;
    const aim = this.preview.aim ?? hover;
    if (!aim || (!snapId && !typedLineEnd(from, aim, hv, 1))) {
      this.cb.note('Now click where the line should go.');
      return false;
    }
    const ref: PRef = snapId ? { id: snapId } : { at: aim };
    this.placeLine(sk, from, { ref, at: hover ?? aim, snapId, hv, aim });
    return true;
  }

  /** Shapes tool: a tap places the default size, press-drag-release sets the size. */
  private placeShape(
    down: { x: number; y: number; touch: boolean },
    e: PointerEvent,
    drag: boolean,
  ) {
    const sk = this.cb.sketch();
    if (!sk) return;
    const center = this.preview.placed[0] ?? this.snap(down.x, down.y, down.touch, null)?.at;
    if (!center) return;
    const end = drag ? this.snap(e.clientX, e.clientY, down.touch, null)?.at : null;
    const spec = planShape(this.cb.shape(), center, end ?? null, this.cb.unit());
    this.finish(addPremade(sk, spec, center));
    this.preview = { ...this.preview, drag: false };
    this.cb.changed();
  }

  private startRef: PRef | null = null;
  private secondRef: PRef | null = null;

  private startAt(at: P2, ref: PRef) {
    this.startRef = ref;
    this.preview = { ...this.preview, placed: [at] };
    this.cb.changed();
  }

  private finish(r: EditResult) {
    if (r.ok) this.cb.commit(r.sketch);
    else if (r.why) this.cb.note(r.why);
    this.preview = { ...this.preview, placed: [] };
    this.startRef = null;
    this.secondRef = null;
    this.cb.changed();
  }

  private apply(r: EditResult) {
    if (r.ok) this.cb.commit(r.sketch);
    else if (r.why) this.cb.note(r.why);
  }

  /** Double-click or right-click: stop the chain of lines here. */
  endChain() {
    if (this.cb.tool() === 'line') this.reset();
  }
}

function segDist(x: number, y: number, a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2));
  return Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
}
