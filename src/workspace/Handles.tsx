// The touch handles on the selected shape: a dot on top (drag up/down to change how
// tall it is), a dot on the side (drag sideways to change how wide it is) and a dot at
// the bottom (drag up/down to lift it off the floor). They are plain buttons floating
// over the 3D view, so they are big enough for a finger; they follow the shape because
// the view tells them after every draw where to be.
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { Feature, FeatureTree } from '../model/featureTree';
import {
  featureHeight,
  featureWidth,
  hasSideHandle,
  heightKey,
  snapLength,
  widthKey,
  withSize,
  type SizeKey,
} from '../model/geometry';
import { formatLength } from '../model/units';
import { isRotated } from '../model/rotation';
import type { Unit } from '../state/settings';
import { heightOnVerticalLine, xOnSidewaysLine, type Ray } from '../view/dragMath';
import type { Viewer } from '../view/Viewer';
import { replaceFeature } from './actions';

type HandleName = 'top' | 'side' | 'lift';

interface Props {
  /** Which handles to show (default: all). The pull-up screen shows only the top one. */
  only?: HandleName[];
  viewer: Viewer | null;
  feature: Feature | null;
  tree: FeatureTree;
  unit: Unit;
  change: (tree: FeatureTree, mergeKey: string) => void;
}

/** Where each handle sits in the world, for a shape. */
export function handleAnchors(f: Feature): Record<HandleName, { x: number; y: number; z: number }> {
  const h = featureHeight(f);
  const w = featureWidth(f);
  const p = f.position;
  return {
    top: { x: p.x, y: p.y, z: p.z + h },
    side: { x: p.x + w / 2, y: p.y, z: f.kind === 'cone' ? p.z : p.z + h / 2 },
    lift: { x: p.x, y: p.y, z: p.z },
  };
}

/** The new shape when a handle is dragged so the pointer's ray is `ray`. Null: no change possible. */
export function dragHandle(
  f: Feature,
  which: HandleName,
  ray: Ray,
  grabOffset: number,
  unit: Unit,
): Feature | null {
  const a = handleAnchors(f);
  if (which === 'side') {
    const x = xOnSidewaysLine(ray, a.side.y, a.side.z);
    if (x === null) return null;
    const width = 2 * (x - grabOffset - f.position.x);
    if (f.kind === 'text') {
      // Pulling the side makes the letters bigger or smaller (the word keeps its shape).
      const now = featureWidth(f);
      return now > 0 ? withSize(f, widthKey(f), snapLength((f.size * width) / now, unit)) : null;
    }
    return withSize(f, widthKey(f), snapLength(width, unit));
  }
  const z = heightOnVerticalLine(ray, f.position.x, f.position.y);
  if (z === null) return null;
  const v = z - grabOffset;
  return which === 'top'
    ? withSize(f, heightKey(f), snapLength(v - f.position.z, unit))
    : withSize(f, 'up' as SizeKey, snapLength(v, unit));
}

/** How far the pointer's closest point is from the handle when the drag starts (no jump). */
function startOffset(f: Feature, which: HandleName, ray: Ray): number {
  const a = handleAnchors(f);
  if (which === 'side') return (xOnSidewaysLine(ray, a.side.y, a.side.z) ?? a.side.x) - a.side.x;
  const z = heightOnVerticalLine(ray, f.position.x, f.position.y);
  return (z ?? a[which].z) - a[which].z;
}

let dragCounter = 0;

export function Handles({ only, viewer, feature, tree, unit, change }: Props) {
  const els = useRef<Partial<Record<HandleName, HTMLDivElement | null>>>({});
  const live = useRef({ feature, tree, unit, change });
  live.current = { feature, tree, unit, change };
  const drag = useRef<{ which: HandleName; id: number; offset: number; key: string } | null>(null);

  // Put the handles where the shape is, after every draw of the 3D view. A layout effect, so
  // a newly shown handle is placed before the screen is painted (Preact runs plain effects
  // a frame later, and a handle shown for a moment at the wrong spot can be grabbed there).
  useLayoutEffect(() => {
    if (!viewer) return;
    const place = () => {
      const f = live.current.feature;
      for (const name of ['top', 'side', 'lift'] as const) {
        const el = els.current[name];
        if (!el) continue;
        if (!f) {
          el.style.display = 'none';
          continue;
        }
        const p = viewer.project(handleAnchors(f)[name]);
        el.style.display = p.behind ? 'none' : '';
        el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      }
    };
    place();
    const off = viewer.onRender(place);
    viewer.draw();
    return off;
  }, [viewer, feature?.id]);

  useEffect(() => viewer?.draw(), [viewer, feature]);

  // A drag listens on the whole window: WebKit drops the pointer capture when the captured
  // element moves, and these handles move with the shape while they are dragged.
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => stopDrag.current?.(), []);

  if (!feature) return null;

  const onDown = (which: HandleName) => (e: PointerEvent) => {
    if (!viewer || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const offset = startOffset(feature, which, viewer.rayFromClient(e.clientX, e.clientY));
    stopDrag.current?.();
    drag.current = { which, id: e.pointerId, offset, key: `handle-${++dragCounter}` };
    const onMove = (ev: PointerEvent) => {
      const d = drag.current;
      const { feature: f, tree: t, unit: u, change: ch } = live.current;
      if (!d || ev.pointerId !== d.id || !f) return;
      const next = dragHandle(
        f,
        d.which,
        viewer.rayFromClient(ev.clientX, ev.clientY),
        d.offset,
        u,
      );
      if (next) ch(replaceFeature(t, next), d.key);
    };
    const onUp = (ev: PointerEvent) => {
      if (drag.current && ev.pointerId !== drag.current.id) return;
      stopDrag.current?.();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    stopDrag.current = () => {
      drag.current = null;
      stopDrag.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  };
  const common = (which: HandleName) => ({
    onPointerDown: onDown(which),
    ref: (el: HTMLDivElement | null) => {
      els.current[which] = el;
    },
  });
  const tall = formatLength(featureHeight(feature), unit, 'kid');
  // A turned shape keeps only the lift dot: "tall" and "wide" no longer point straight up
  // and sideways, so those dots would move the wrong way (the −/+ rows still work).
  const turned = isRotated(feature);
  const show = (name: HandleName) => (!only || only.includes(name)) && (!turned || name === 'lift');

  return (
    <div class="handles">
      {show('top') && (
        <div class="handle handle-top" data-testid="handle-top" {...common('top')}>
          <span class="handle-label">
            {tall} {feature.kind === 'text' || feature.kind === 'outline' ? 'thick' : 'tall'}
          </span>
          <span class="handle-arrow" aria-hidden="true" />
          <span class="handle-dot" />
        </div>
      )}
      {show('side') && hasSideHandle(feature) && (
        <div class="handle handle-side" data-testid="handle-side" {...common('side')}>
          <span class="handle-dot" />
        </div>
      )}
      {show('lift') && (
        <div class="handle handle-lift" data-testid="handle-lift" {...common('lift')}>
          <span class="handle-dot small" />
        </div>
      )}
    </div>
  );
}
