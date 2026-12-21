// Milestone 9: picking edges and faces of the part in the 3D view (fillet, chamfer, shell).
// The part's edges and faces come from the engine as they are just before the feature
// (`usePartTopo`); this finds the one under a tap and draws what is picked.
import { useEffect, useState } from 'preact/hooks';
import type { EngineClient } from '../engine/client';
import type { BuiltModel } from '../engine/core';
import type { FeatureTree } from '../model/featureTree';
import type { Tapped } from '../model/partPicks';
import { faceOfTriangle, faceTriangles, rayMesh, type PartTopo } from '../model/partRefs';
import { sourceSurfaces, type SourceSurface } from '../model/partSources';
import { add3, dot, scale3, sub3, toPlane } from '../model/sketchGeom';
import type { P2, SketchPlane, V3 } from '../model/teenTypes';
import type { Viewer } from '../view/Viewer';
import { pathOf, useViewerFrame } from './SketchOverlay';

const HIT_PX_MOUSE = 10;
const HIT_PX_TOUCH = 24;
/** A press that moves further than this turns the view; it is not a tap. */
const TAP_PX_MOUSE = 5;
const TAP_PX_TOUCH = 12;
/** An edge this much (mm) behind the nearest surface still counts as in front. */
const BEHIND_MM = 0.4;

export type TopoState =
  | { status: 'off' }
  | { status: 'loading' }
  /** An earlier step can't be built, there is no part yet, or the engine had to restart. */
  | { status: 'failed' }
  | { status: 'ready'; topo: PartTopo; model: BuiltModel; sources: SourceSurface[] };

/** Asks the engine for the edges and faces of this (rolled back) part. Null = not needed. */
export function usePartTopo(client: EngineClient, tree: FeatureTree | null): TopoState {
  const [state, setState] = useState<{ tree: FeatureTree | null; topo: TopoState }>({
    tree: null,
    topo: { status: 'off' },
  });
  useEffect(() => {
    if (!tree) return;
    let stale = false;
    const done = (topo: TopoState) => !stale && setState({ tree, topo });
    client.topo(tree).then(
      (r) =>
        done(
          r.ok && r.part
            ? { status: 'ready', ...r.part, sources: sourceSurfaces(tree) }
            : { status: 'failed' },
        ),
      () => done({ status: 'failed' }),
    );
    return () => {
      stale = true;
    };
  }, [client, tree]);
  if (!tree) return { status: 'off' };
  // Never the answer for an older part.
  return state.tree === tree ? state.topo : { status: 'loading' };
}

const vec = (p: V3) => ({ x: p[0], y: p[1], z: p[2] });

/** The edge (first) or face under a page point. Only what can be seen: nothing at the back. */
export function partAt(
  viewer: Viewer,
  topo: PartTopo,
  clientX: number,
  clientY: number,
  touch: boolean,
  edgesToo: boolean,
): Tapped | null {
  const ray = viewer.rayFromClient(clientX, clientY);
  const eye: V3 = [ray.origin.x, ray.origin.y, ray.origin.z];
  if (edgesToo) {
    const r = viewer.canvas.getBoundingClientRect();
    const x = clientX - r.left;
    const y = clientY - r.top;
    const reach = touch ? HIT_PX_TOUCH : HIT_PX_MOUSE;
    const near: { edge: number; d: number; at: V3 }[] = [];
    topo.edges.forEach((e, i) => {
      if (e.smooth) return;
      const pts = e.pts.map((p) => viewer.project(vec(p)));
      let best: { edge: number; d: number; at: V3 } | null = null;
      for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k]!;
        const b = pts[k + 1]!;
        if (a.behind || b.behind) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const l2 = dx * dx + dy * dy;
        const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2));
        const d = Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
        if (d > reach || (best && d >= best.d)) continue;
        const p = e.pts[k]!;
        const q = e.pts[k + 1]!;
        best = { edge: i, d, at: [0, 1, 2].map((c) => p[c]! + t * (q[c]! - p[c]!)) as V3 };
      }
      if (best) near.push(best);
    });
    near.sort((a, b) => a.d - b.d);
    for (const c of near.slice(0, 12)) if (inSight(topo, eye, c.at)) return { edge: c.edge };
  }
  const hit = rayMesh(topo.mesh, eye, [ray.dir.x, ray.dir.y, ray.dir.z]);
  const face = hit ? faceOfTriangle(topo, hit.triangle) : -1;
  return face >= 0 ? { face } : null;
}

/** The face under a page point, and where on it (mm). */
export function faceAt(
  viewer: Viewer,
  topo: PartTopo,
  clientX: number,
  clientY: number,
): { face: number; p: V3 } | null {
  const { origin: o, dir: d } = viewer.rayFromClient(clientX, clientY);
  const hit = rayMesh(topo.mesh, [o.x, o.y, o.z], [d.x, d.y, d.z]);
  const face = hit ? faceOfTriangle(topo, hit.triangle) : -1;
  if (!hit || face < 0) return null;
  return { face, p: [o.x + hit.t * d.x, o.y + hit.t * d.y, o.z + hit.t * d.z] };
}

/** The point of a plane under a page point, as the plane measures it. Null: seen edge-on, or
 * the plane is behind the eye there. */
export function onPlaneAt(
  viewer: Viewer,
  pl: SketchPlane,
  clientX: number,
  clientY: number,
): P2 | null {
  const { origin: o, dir: d } = viewer.rayFromClient(clientX, clientY);
  const eye: V3 = [o.x, o.y, o.z];
  const dir: V3 = [d.x, d.y, d.z];
  const slope = dot(dir, pl.n);
  if (Math.abs(slope) < 0.02) return null;
  const t = dot(sub3(pl.o, eye), pl.n) / slope;
  return t > 0 ? toPlane(pl, add3(eye, scale3(dir, t))) : null;
}

function inSight(topo: PartTopo, eye: V3, p: V3): boolean {
  const dir = sub3(p, eye);
  const hit = rayMesh(topo.mesh, eye, dir);
  return !hit || (1 - hit.t) * Math.hypot(...dir) <= BEHIND_MM;
}

/**
 * Taps on the view, without taking them away from turning and zooming it: a press only counts
 * if it doesn't move and no second finger comes down. Returns the clean-up.
 */
export function watchTaps(
  canvas: HTMLCanvasElement,
  onTap: (x: number, y: number, touch: boolean) => void,
  onHover: (at: { x: number; y: number } | null) => void,
): () => void {
  let press: { id: number; x: number; y: number; touch: boolean } | null = null;
  const down = (e: PointerEvent) => {
    if (press && press.id !== e.pointerId) {
      press = null; // a second finger: zooming
      return;
    }
    if (e.button !== 0) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse' };
  };
  const moved = (p: NonNullable<typeof press>, e: PointerEvent) =>
    Math.hypot(e.clientX - p.x, e.clientY - p.y) > (p.touch ? TAP_PX_TOUCH : TAP_PX_MOUSE);
  const move = (e: PointerEvent) => {
    if (press && press.id === e.pointerId && moved(press, e)) press = null;
    if (e.pointerType === 'mouse') onHover(e.buttons === 0 ? { x: e.clientX, y: e.clientY } : null);
  };
  const up = (e: PointerEvent) => {
    const p = press;
    if (!p || p.id !== e.pointerId) return;
    press = null;
    if (!moved(p, e)) onTap(p.x, p.y, p.touch);
  };
  const cancel = () => (press = null);
  const leave = () => onHover(null);
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('pointerleave', leave);
  return () => {
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', cancel);
    canvas.removeEventListener('pointerleave', leave);
  };
}

/** Picked edges in thick blue (thin and dashed at the back of the part), picked faces tinted,
 * and a lighter version of whatever a tap would pick. */
export function PickOverlay({
  viewer,
  topo,
  edges,
  faces,
  hover,
  outline = false,
}: {
  viewer: Viewer;
  topo: PartTopo;
  edges: number[];
  faces: number[];
  /** Picked faces only get a line around them (so letters on them stay clear). */
  outline?: boolean;
  hover: { edges: number[]; faces: number[] };
}) {
  useViewerFrame(viewer);
  const eyeAt = viewer.rayFromClient(0, 0).origin;
  const eye: V3 = [eyeAt.x, eyeAt.y, eyeAt.z];
  const screen = (p: V3) => {
    const s = viewer.project(vec(p));
    return s.behind ? null : s;
  };
  const line = (i: number) => pathOf(topo.edges[i]!.pts.map(screen));
  const atBack = (i: number) => {
    const e = topo.edges[i]!;
    const to = sub3(eye, e.pts[(e.pts.length - 1) / 2]!);
    return e.n.every((n) => dot(n, to) <= 0);
  };
  const facesUs = (f: number) => {
    const s = topo.faces[f]!.surf;
    return s.t === 'plane' && dot(s.n, eye) > s.d;
  };
  const fill = (f: number) => {
    const [start, count] = faceTriangles(topo, f);
    const { triangles: tr, vertices: v } = topo.mesh;
    let d = '';
    for (let t = start * 3; t < (start + count) * 3; t += 3) {
      const pts = [0, 1, 2].map((k) => {
        const i = tr[t + k]! * 3;
        return screen([v[i]!, v[i + 1]!, v[i + 2]!]);
      });
      if (pts.every((p) => p !== null)) d += `${pathOf(pts)}Z `;
    }
    return d;
  };
  const face = (f: number, cls: string) => (
    <g key={`${cls}${f}`} class={`${cls} ${facesUs(f) ? '' : 'back'}`}>
      {facesUs(f) && !(outline && cls === 'picked-face') && <path class="fill" d={fill(f)} />}
      {topo.edges.map((e, i) => (e.f.includes(f) ? <path key={i} d={line(i)} /> : null))}
    </g>
  );
  return (
    <svg class="pick-overlay" data-testid="pick-overlay" aria-hidden="true">
      {hover.faces.map((f) => face(f, 'hover-face'))}
      {faces.map((f) => face(f, 'picked-face'))}
      {hover.edges.map((i) => (
        <path key={`h${i}`} class="hover-edge" d={line(i)} />
      ))}
      {edges.map((i) => (
        <path key={i} class={`picked-edge ${atBack(i) ? 'back' : ''}`} d={line(i)} />
      ))}
    </svg>
  );
}
