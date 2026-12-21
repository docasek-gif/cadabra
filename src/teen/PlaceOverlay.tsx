// Milestone 9b: what the panel's numbers mean, drawn on the part: where the holes are and what
// they are measured from, the line a circular pattern turns around, the mirror's plane.
import type { Bounds } from '../engine/core';
import { BASE_PLANES, dot, planeY, sub3, toWorld } from '../model/sketchGeom';
import { holeRadius } from '../model/placing';
import type { CircularItem, HoleItem, MirrorItem, P2, SketchPlane, V3 } from '../model/teenTypes';
import { formatPlain } from '../model/units';
import type { Unit } from '../state/settings';
import type { Viewer } from '../view/Viewer';
import { pathOf, projector, useViewerFrame } from './SketchOverlay';

export function PlaceOverlay({
  viewer,
  draft,
  plane,
  spot,
  bounds,
  unit,
}: {
  viewer: Viewer;
  draft: HoleItem | CircularItem | MirrorItem;
  /** The face the holes go into. */
  plane: SketchPlane | null;
  spot: string | null;
  bounds: Bounds | null;
  unit: Unit;
}) {
  useViewerFrame(viewer);
  return (
    <svg class="sketch-overlay place-overlay" data-testid="place-overlay" aria-hidden="true">
      {draft.kind === 'hole' && plane && holes(viewer, draft, plane, spot, unit)}
      {draft.kind === 'circular' && bounds && axis(viewer, draft, bounds)}
      {draft.kind === 'mirror' && 'base' in draft.plane && bounds && (
        <path
          class="mirror-plane"
          d={square(viewer, BASE_PLANES[draft.plane.base], bounds)}
          data-testid="mirror-plane"
        />
      )}
    </svg>
  );
}

const corners = (b: Bounds): V3[] =>
  [b.min[0], b.max[0]].flatMap((x) =>
    [b.min[1], b.max[1]].flatMap((y) => [b.min[2], b.max[2]].map((z): V3 => [x, y, z])),
  );

function holes(viewer: Viewer, d: HoleItem, pl: SketchPlane, spot: string | null, unit: Unit) {
  const on = projector(viewer, pl);
  const ring = (c: P2, r: number) =>
    pathOf(
      Array.from({ length: 49 }, (_, i) => {
        const a = (i * Math.PI) / 24;
        return on([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
      }),
    );
  const s = d.at.find((q) => q.id === spot) ?? d.at[0];
  const cross = Math.max(2, d.d / 2);
  const text = (p: P2, v: number) => {
    const at = on(p);
    return (
      at &&
      Math.abs(v) > 1e-6 && (
        <text x={at.x} y={at.y - 6}>
          {formatPlain(v, unit)}
        </text>
      )
    );
  };
  return (
    <>
      <path d={pathOf([on([-cross, 0]), on([cross, 0])])} data-testid="hole-origin" />
      <path d={pathOf([on([0, -cross]), on([0, cross])])} />
      {s && (
        <>
          <path class="measure" d={pathOf([on([0, 0]), on([s.x, 0]), on([s.x, s.y])])} />
          {text([s.x / 2, 0], s.x)}
          {text([s.x, s.y / 2], s.y)}
        </>
      )}
      {d.at.map((q, i) => {
        const at = on([q.x, q.y]);
        return (
          <g key={q.id}>
            <path class={`spot ${q === s ? 'active' : ''}`} d={ring([q.x, q.y], holeRadius(d))} />
            {d.at.length > 1 && at && (
              <text class="spot-no" x={at.x} y={at.y}>
                {i + 1}
              </text>
            )}
          </g>
        );
      })}
    </>
  );
}

function axis(viewer: Viewer, d: CircularItem, b: Bounds) {
  const { o, x } = d.axis;
  const along = corners(b).map((c) => dot(sub3(c, o), x));
  const lo = Math.min(...along);
  const hi = Math.max(...along);
  const more = Math.max(4, (hi - lo) * 0.35);
  const at = (t: number) => {
    const s = viewer.project({ x: o[0] + t * x[0], y: o[1] + t * x[1], z: o[2] + t * x[2] });
    return s.behind ? null : s;
  };
  return <path class="axis" d={pathOf([at(lo - more), at(hi + more)])} data-testid="axis-line" />;
}

/** The base plane as a square a bit bigger than the part. */
function square(viewer: Viewer, pl: SketchPlane, b: Bounds): string {
  const y = planeY(pl);
  const span = (v: V3): P2 => {
    const all = corners(b).map((c) => dot(c, v));
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    const more = Math.max(3, (hi - lo) * 0.12);
    return [lo - more, hi + more];
  };
  const [x0, x1] = span(pl.x);
  const [y0, y1] = span(y);
  const loop: P2[] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ];
  return pathOf(
    loop.map((p) => {
      const w = toWorld(pl, p);
      const s = viewer.project({ x: w[0], y: w[1], z: w[2] });
      return s.behind ? null : s;
    }),
  );
}
