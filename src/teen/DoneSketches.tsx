// Fix pass 1 (a): finished sketches stay drawn on the 3D view (blue lines, the sketch's name)
// until a feature uses them, and a tap on one picks it (double-click opens it for editing).
import { entityPolyline, pointMap, toWorld } from '../model/sketchGeom';
import type { P2, SketchItem } from '../model/teenTypes';
import type { Viewer } from '../view/Viewer';
import { pathOf, projector, useViewerFrame } from './SketchOverlay';

const HIT_PX_MOUSE = 10;
const HIT_PX_TOUCH = 20;

export function DoneSketches({
  viewer,
  sketches,
  activeId,
}: {
  viewer: Viewer;
  sketches: SketchItem[];
  activeId: string | null;
}) {
  useViewerFrame(viewer);
  return (
    <svg class="done-sketches" data-testid="done-sketches" aria-hidden="true">
      {sketches.map((sk) => {
        const proj = projector(viewer, sk.plane);
        const pts = pointMap(sk);
        const used = new Set<string>();
        for (const e of sk.entities) {
          if (e.t === 'circle') used.add(e.c);
          else {
            used.add(e.a);
            used.add(e.b);
          }
        }
        // The name sits just above the highest point of the sketch on screen.
        let label: { x: number; y: number } | null = null;
        const paths: preact.JSX.Element[] = [];
        for (const e of sk.entities) {
          const screen = entityPolyline(e, pts).map(proj);
          for (const s of screen) if (s && (!label || s.y < label.y)) label = s;
          paths.push(
            <path key={e.id} d={pathOf(screen)} data-testid={`done-ent-${sk.id}-${e.id}`} />,
          );
        }
        return (
          <g
            key={sk.id}
            class={`done-sketch ${sk.id === activeId ? 'active' : ''}`}
            data-testid={`done-${sk.id}`}
          >
            {paths}
            {[...used].map((id) => {
              const p = pts.get(id);
              const s = p && proj(p);
              return s ? <circle key={id} cx={s.x} cy={s.y} r={2.6} /> : null;
            })}
            {label && (
              <text class="done-label" x={label.x} y={label.y - 10} text-anchor="middle">
                {sk.name}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** The finished sketch whose line is under a page point (nearest one), if any. */
export function doneSketchAt(
  viewer: Viewer,
  sketches: SketchItem[],
  clientX: number,
  clientY: number,
  touch: boolean,
): string | null {
  const r = viewer.canvas.getBoundingClientRect();
  const x = clientX - r.left;
  const y = clientY - r.top;
  let best: string | null = null;
  let bestD = touch ? HIT_PX_TOUCH : HIT_PX_MOUSE;
  for (const sk of sketches) {
    const pts = pointMap(sk);
    for (const e of sk.entities) {
      const screen = entityPolyline(e, pts).map((p: P2) => {
        const w = toWorld(sk.plane, p);
        const s = viewer.project({ x: w[0], y: w[1], z: w[2] });
        return s.behind ? null : s;
      });
      for (let i = 0; i + 1 < screen.length; i++) {
        const a = screen[i];
        const b = screen[i + 1];
        if (!a || !b) continue;
        const d = segDist(x, y, a, b);
        if (d <= bestD) {
          bestD = d;
          best = sk.id;
        }
      }
    }
  }
  return best;
}

function segDist(x: number, y: number, a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2));
  return Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
}
