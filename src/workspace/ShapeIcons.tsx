// Pictures for the ready-made shapes (kid Draw and the teen sketch). Each one is drawn from the
// same corner maths as the real shape, so the picture always matches what you get.
import { premadeCorners, type PremadeKind } from '../model/premade';
import type { Pt } from '../model/featureTree';

const BOX = 24;

/** Corners scaled to fit a 24 × 24 picture with a little room around it. */
function picture(kind: PremadeKind): Pt[] {
  const raw = premadeCorners(kind, { across: 100, high: kind === 'rectangle' ? 62 : undefined });
  const xs = raw.map((p) => p[0]);
  const ys = raw.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  const k = 17 / Math.max(w, h);
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  // SVG's y points down, shapes' y points up.
  return raw.map(([x, y]) => [BOX / 2 + (x - cx) * k, BOX / 2 - (y - cy) * k]);
}

export function ShapeIcon({ kind, size = 30 }: { kind: PremadeKind; size?: number }) {
  const pts = picture(kind);
  return (
    <svg
      viewBox={`0 0 ${BOX} ${BOX}`}
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      stroke-width="2.2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <polygon points={pts.map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(' ')} />
    </svg>
  );
}
