// Taps and drags on the 3D view itself (not on the handles):
// - tap a shape: select it (tap again on the selected one: the shape behind it)
// - tap empty floor: select nothing
// - drag the selected shape: slide it on the floor, snapped to the grid (one undo step)
// - drag anything else: the view turns (OrbitControls does that)
// - while "Stick" waits for a tap: a tap says where to stick the selected shape
import type { Feature, FeatureTree } from '../model/featureTree';
import type { Unit } from '../state/settings';
import { TEEN_BLOCK } from '../model/lockedBlock';
import { moveShape } from '../workspace/actions';
import { rayHitsPlaneZ } from './dragMath';
import type { PickHit, Viewer } from './Viewer';

export interface InteractionHost {
  viewer: Viewer;
  getTree: () => FeatureTree;
  getSelected: () => string | null;
  getUnit: () => Unit;
  select: (id: string | null) => void;
  change: (tree: FeatureTree, mergeKey: string) => void;
  /** "Stick to a face" is waiting for a tap (Polish 1d): a tap goes to `stickTap`, not to selecting. */
  isSticking?: () => boolean;
  stickTap?: (clientX: number, clientY: number) => void;
}

/** Which shape a tap chooses: the nearest, or the next one behind if the nearest is already selected. */
export function chooseTap(hits: { id: string }[], selectedId: string | null): string | null {
  const ids = [...new Set(hits.map((h) => h.id))];
  if (ids.length === 0) return null;
  if (selectedId !== null && ids[0] === selectedId && ids.length > 1) return ids[1]!;
  return ids[0]!;
}

const TAP_SLOP_PX = 8;
let dragCounter = 0;

interface Active {
  pointerId: number;
  x: number;
  y: number;
  hits: PickHit[];
  takeOver: boolean;
  dragging: boolean;
  start?: { feature: Feature; planeZ: number; x: number; y: number };
}

export class Interaction {
  private active: Active | null = null;
  private key = '';

  constructor(private readonly host: InteractionHost) {
    host.viewer.pointerDownHook = (e) => this.down(e);
  }

  dispose() {
    this.host.viewer.pointerDownHook = null;
    this.stop();
  }

  private down(e: PointerEvent): boolean {
    if (this.active) {
      this.stop(); // a second finger: it is a pinch, not a tap or a drag
      this.host.viewer.setOrbitEnabled(true);
      return false;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return false;
    const hits = this.host.viewer.pickAt(e.clientX, e.clientY);
    const selected = this.host.getSelected();
    const feature = this.host.getTree().features.find((f) => f.id === selected);
    // The selected shape is grabbed when it is the nearest thing under the finger. A
    // selected hole is also grabbed when it is hidden inside a solid (that's where it lives).
    // The locked block (made in Cadabra Teen) never moves, so it is never in the way of a drag.
    const top =
      feature?.mode === 'hole'
        ? hits.find((h) => h.id === selected)
        : hits.find((h) => h.id !== TEEN_BLOCK);
    // While sticking, a drag turns the view (to find the face) and never moves the shape.
    const sticking = this.host.isSticking?.() === true;
    const takeOver = !sticking && feature !== undefined && top?.id === selected;
    const a: Active = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      hits,
      takeOver,
      dragging: false,
    };
    if (takeOver && top) {
      a.start = { feature: feature!, planeZ: top.point.z, x: top.point.x, y: top.point.y };
    }
    this.active = a;
    this.key = `move-${++dragCounter}`;
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.cancel);
    return takeOver && a.start !== undefined;
  }

  private move = (e: PointerEvent) => {
    const a = this.active;
    if (!a || e.pointerId !== a.pointerId) return;
    const far = Math.hypot(e.clientX - a.x, e.clientY - a.y) > TAP_SLOP_PX;
    if (far) a.dragging = true;
    if (!a.dragging || !a.start) return;
    const now = rayHitsPlaneZ(this.host.viewer.rayFromClient(e.clientX, e.clientY), a.start.planeZ);
    if (!now) return;
    const p = a.start.feature.position;
    const next = moveShape(
      this.host.getTree(),
      a.start.feature.id,
      p.x + (now.x - a.start.x),
      p.y + (now.y - a.start.y),
      this.host.getUnit(),
    );
    this.host.change(next, this.key);
  };

  private up = (e: PointerEvent) => {
    const a = this.active;
    if (!a || e.pointerId !== a.pointerId) return;
    this.stop();
    if (a.dragging) return;
    if (this.host.isSticking?.() && this.host.stickTap) {
      this.host.stickTap(e.clientX, e.clientY);
      return;
    }
    this.host.select(chooseTap(a.hits, this.host.getSelected()));
  };

  private cancel = () => this.stop();

  private stop() {
    this.active = null;
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointercancel', this.cancel);
  }
}
