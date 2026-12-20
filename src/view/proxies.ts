// Simple stand-in shapes for the picking, selection outline and hole ghosts.
// The engine returns one combined mesh, so to know which shape was tapped (and to
// draw a hole, which has been cut away and has no surface) the view builds a plain
// Three.js shape for every feature from its own size and position. They are cheap
// (a few hundred triangles each) and are rebuilt on every change.
import {
  BoxGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Shape,
  SphereGeometry,
  type BufferGeometry,
} from 'three';
import type { Feature } from '../model/featureTree';
import { textInkBox } from '../model/text';
import { flatten } from '../model/outline';

const SEGMENTS = 48;

/** The shape as Three.js geometry in model coordinates (mm, Z up). */
export function proxyGeometry(f: Feature): BufferGeometry {
  const p = f.position;
  switch (f.kind) {
    case 'box': {
      const g = new BoxGeometry(f.size.x, f.size.y, f.size.z);
      g.translate(p.x, p.y, p.z + f.size.z / 2);
      return g;
    }
    case 'cylinder':
      return upright(new CylinderGeometry(f.diameter / 2, f.diameter / 2, f.height, SEGMENTS), f);
    case 'cone':
      return upright(
        new CylinderGeometry(f.topDiameter / 2, f.bottomDiameter / 2, f.height, SEGMENTS),
        f,
      );
    case 'sphere': {
      const g = new SphereGeometry(f.diameter / 2, 32, 20);
      g.rotateX(Math.PI / 2);
      g.translate(p.x, p.y, p.z + f.diameter / 2);
      return g;
    }
    case 'text': {
      // A box around the word: tapping the gaps between letters still selects it.
      const ink = textInkBox(f.text, f.size);
      const g = new BoxGeometry(ink.halfWidth * 2, ink.maxY - ink.minY, f.thickness);
      g.translate(p.x, p.y + (ink.minY + ink.maxY) / 2, p.z + f.thickness / 2);
      return g;
    }
    case 'outline': {
      // The drawn outline itself, pulled up.
      const pts = flatten(f.shape);
      const shape = new Shape();
      pts.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
      shape.closePath();
      const g = new ExtrudeGeometry(shape, { depth: f.height, bevelEnabled: false });
      g.translate(p.x, p.y, p.z);
      return g;
    }
  }
}

/** Three's cylinders stand along Y; stand them along Z with the bottom at position. */
function upright(g: BufferGeometry, f: Feature): BufferGeometry {
  g.rotateX(Math.PI / 2);
  const h = f.kind === 'cylinder' || f.kind === 'cone' ? f.height : 0;
  g.translate(f.position.x, f.position.y, f.position.z + h / 2);
  return g;
}
