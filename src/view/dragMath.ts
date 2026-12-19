// The maths behind dragging in the 3D view. A finger or mouse gives a ray (a line from
// the camera through the screen point); these find where that ray meets the floor,
// or the closest point on an up/down or sideways line. Plain numbers, no Three.js.
import type { Vec3 } from '../model/featureTree';

export interface Ray {
  origin: Vec3;
  dir: Vec3; // need not be unit length
}

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/** Where the ray meets the flat plane at height z (null if it never does, or points away). */
export function rayHitsPlaneZ(ray: Ray, z: number): Vec3 | null {
  if (Math.abs(ray.dir.z) < 1e-9) return null;
  const t = (z - ray.origin.z) / ray.dir.z;
  if (t < 0) return null;
  return {
    x: ray.origin.x + ray.dir.x * t,
    y: ray.origin.y + ray.dir.y * t,
    z,
  };
}

/** How far along the line (p0 + t·d) its closest point to the ray is. Null if they're parallel. */
export function closestOnLine(ray: Ray, p0: Vec3, d: Vec3): number | null {
  const w0 = sub(p0, ray.origin);
  const a = dot(d, d);
  const b = dot(d, ray.dir);
  const c = dot(ray.dir, ray.dir);
  const dd = dot(d, w0);
  const e = dot(ray.dir, w0);
  const denom = a * c - b * b;
  if (Math.abs(denom) < 1e-9 * a * c) return null;
  return (b * e - c * dd) / denom;
}

/** Height (z) of the closest point of the vertical line through (x, y). */
export function heightOnVerticalLine(ray: Ray, x: number, y: number): number | null {
  const t = closestOnLine(ray, { x, y, z: 0 }, { x: 0, y: 0, z: 1 });
  return t;
}

/** x of the closest point on the sideways line through (·, y, z). */
export function xOnSidewaysLine(ray: Ray, y: number, z: number): number | null {
  return closestOnLine(ray, { x: 0, y, z }, { x: 1, y: 0, z: 0 });
}
