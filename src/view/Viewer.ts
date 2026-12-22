// The 3D view: a Three.js scene that shows the built model. Z points up, like
// real CAD and 3D printers. One finger (or the left mouse button) turns the
// view, two fingers pinch to zoom and drag to slide; the mouse wheel zooms and
// the right button slides.
//
// It only redraws when something changes, so it uses no battery while idle.
import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  GridHelper,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Bounds, BuiltModel } from '../engine/core';
import type { FeatureTree, Vec3 } from '../model/featureTree';
import { featureBounds } from '../model/geometry';
import { hasTeenWork, TEEN_BLOCK } from '../model/lockedBlock';
import type { Unit } from '../state/settings';
import { vertexColors } from './colorize';
import type { Ray } from './dragMath';
import { lockedFaces, type LockedFaces } from './lockedFaces';
import { proxyGeometry } from './proxies';

export const MODEL_COLOR = '#3cc48d'; // the kid mode "tube" green
const EDGE_COLOR = '#1b5e45';
const BACKGROUND = '#f5f9ff';
const GROUND_COLOR = '#cfe0f7';
const GRID_MAJOR = '#a9c3e6';
const GRID_MINOR = '#d5e3f5';
const SELECT_COLOR = '#1f5fcc';
const HOLE_COLOR = '#1f5fcc';
/** Kid mode: what was made in Cadabra Teen (a locked block) is steel grey, not a palette color. */
export const LOCKED_COLOR = '#93a4bf';

/** Teen mode: calmer colors, closer to real CAD. */
export type ViewerTheme = 'kid' | 'teen';
const TEEN = {
  background: '#f4f6f9',
  ground: '#dfe5ee',
  gridMajor: '#c3ccd9',
  gridMinor: '#e1e6ee',
  model: '#c4cedd',
  edge: '#2c3a52',
};

export interface PickHit {
  id: string;
  point: Vec3;
}

export class Viewer {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(40, 1, 1, 10_000);
  private readonly controls: OrbitControls;
  private readonly resize: ResizeObserver;
  private readonly modelMaterial = new MeshStandardMaterial({
    color: '#ffffff', // the real colors are per point (vertexColors)
    vertexColors: true,
    roughness: 0.65,
    metalness: 0,
    // Pull the faces back a hair so the outline lines draw cleanly on top.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  private readonly edgeMaterial = new LineBasicMaterial({
    color: EDGE_COLOR,
    transparent: true,
    opacity: 0.55,
  });
  private readonly light = new DirectionalLight('#ffffff', 1.6);
  private readonly raycaster = new Raycaster();
  private readonly pickMaterial = new MeshBasicMaterial({ visible: false, side: DoubleSide });
  private shapes: Group | null = null;
  /** Kid mode: the model's faces that belong to the locked block (made in Cadabra Teen). */
  private locked: LockedFaces | null = null;
  private lockedSelected = false;
  private lockedGlow: Mesh | null = null;
  private renderListeners = new Set<() => void>();
  /** Called when a pointer goes down on the 3D view. Return true to take over the drag (no turning). */
  pointerDownHook: ((e: PointerEvent) => boolean) | null = null;
  private modelMesh: Mesh | null = null;
  private modelEdges: LineSegments | null = null;
  private ground: Mesh | null = null;
  private grid: GridHelper | null = null;
  private unit: Unit;
  private model: BuiltModel | null = null;
  private colorTree: FeatureTree | null = null;
  private shapeBounds: Bounds | null = null;
  private hasFitted = false;
  private frame = 0;
  private enableAgain: () => void = () => undefined;

  private readonly theme: ViewerTheme;

  constructor(container: HTMLElement, unit: Unit, theme: ViewerTheme = 'kid') {
    this.unit = unit;
    this.theme = theme;
    if (theme === 'teen') {
      this.edgeMaterial.color.set(TEEN.edge);
      this.edgeMaterial.opacity = 0.7;
    }
    // Throws if the device has no WebGL; the caller shows a friendly message.
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(this.bg());
    this.canvas = this.renderer.domElement;
    this.canvas.classList.add('viewer-canvas');
    container.appendChild(this.canvas);

    this.scene.background = new Color(this.bg());
    this.camera.up.set(0, 0, 1);
    this.scene.add(new HemisphereLight('#ffffff', '#b9c9de', 1.4));
    this.scene.add(this.light);
    this.scene.add(this.light.target);

    // Added before the orbit controls so it runs first and can switch turning off.
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.pointerDownHook?.(e)) this.controls.enabled = false;
    });
    this.enableAgain = () => (this.controls.enabled = true);
    const enableAgain = this.enableAgain;
    this.canvas.addEventListener('pointerup', enableAgain);
    this.canvas.addEventListener('pointercancel', enableAgain);
    window.addEventListener('pointerup', enableAgain);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = false; // redraw on demand only
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener('change', () => this.requestRender());

    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    this.canvas.addEventListener('webglcontextrestored', () => this.requestRender());

    this.resize = new ResizeObserver(() => this.onResize(container));
    this.resize.observe(container);
    this.onResize(container);

    this.camera.position.set(150, -180, 140);
    this.controls.target.set(0, 0, 20);
    this.controls.update();
    this.rebuildFloor();
  }

  private bg(): string {
    return this.theme === 'teen' ? TEEN.background : BACKGROUND;
  }

  private plainColors(n: number): Float32Array {
    const c = new Color(TEEN.model);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i += 3) {
      out[i] = c.r;
      out[i + 1] = c.g;
      out[i + 2] = c.b;
    }
    return out;
  }

  /**
   * Look at the model from a direction (Top, Front, Right, 3D, or straight at a sketch plane).
   * `dir` points from the model toward the camera; `up` is up on screen.
   */
  lookFrom(dir: Vec3, up: Vec3, focus?: Vec3) {
    const b = this.allBounds();
    const center = focus
      ? new Vector3(focus.x, focus.y, focus.z)
      : b
        ? new Vector3(
            (b.min[0] + b.max[0]) / 2,
            (b.min[1] + b.max[1]) / 2,
            (b.min[2] + b.max[2]) / 2,
          )
        : new Vector3(0, 0, 0);
    const radius = b
      ? Math.max(
          20,
          new Vector3(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]).length() / 2,
        )
      : 60;
    const fov = (this.camera.fov * Math.PI) / 180;
    const distance = (radius / Math.sin(fov / 2)) * 1.25;
    const d = new Vector3(dir.x, dir.y, dir.z).normalize();
    // OrbitControls keeps Z up; looking exactly along Z needs a tiny tilt toward "up".
    const u = new Vector3(up.x, up.y, up.z).normalize();
    if (Math.abs(d.z) > 0.999) d.addScaledVector(u, -0.002 * Math.sign(d.z)).normalize();
    this.camera.position.copy(center).addScaledVector(d, distance);
    this.camera.near = Math.max(0.5, distance / 100);
    this.camera.far = distance * 20;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(center);
    this.controls.update();
    this.requestRender();
  }

  /** The model's triangle under a screen point: where it was hit and which triangle. */
  pickModel(clientX: number, clientY: number): { point: Vec3; triangle: number } | null {
    if (!this.modelMesh) return null;
    this.rayFromClient(clientX, clientY);
    this.scene.updateMatrixWorld();
    const hit = this.raycaster.intersectObject(this.modelMesh, false)[0];
    if (!hit || hit.faceIndex === undefined || hit.faceIndex === null) return null;
    return { point: { ...hit.point }, triangle: hit.faceIndex };
  }

  /**
   * Every front-facing surface of the model under a screen point, nearest first, with which
   * way the surface faces there (kid "Stick to a face", Polish 1d).
   */
  pickModelAll(clientX: number, clientY: number): { point: Vec3; normal: Vec3 }[] {
    if (!this.modelMesh) return [];
    this.rayFromClient(clientX, clientY);
    this.scene.updateMatrixWorld();
    const dir = this.raycaster.ray.direction;
    const out: { point: Vec3; normal: Vec3 }[] = [];
    for (const h of this.raycaster.intersectObject(this.modelMesh, false)) {
      const n = h.face?.normal;
      if (!n || n.dot(dir) >= 0) continue; // the back of a surface
      out.push({ point: { ...h.point }, normal: { x: n.x, y: n.y, z: n.z } });
    }
    return out;
  }

  /** The current mesh (teen mode finds flat faces in it). */
  get currentModel(): BuiltModel | null {
    return this.model;
  }

  setUnit(unit: Unit) {
    if (unit === this.unit) return;
    this.unit = unit;
    this.rebuildFloor();
  }

  /** Show a model. null clears the view. */
  setModel(model: BuiltModel | null, colorTree: FeatureTree | null = null) {
    if (model === this.model && colorTree === this.colorTree) return;
    this.model = model;
    this.colorTree = colorTree;
    this.disposeModel();
    this.locked = null;

    if (model && model.mesh.triangles.length > 0) {
      if (this.theme === 'kid' && colorTree && hasTeenWork(colorTree))
        this.locked = lockedFaces(model.mesh, colorTree);
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(model.mesh.vertices, 3));
      g.setAttribute('normal', new BufferAttribute(model.mesh.normals, 3));
      g.setAttribute(
        'color',
        new BufferAttribute(
          this.theme === 'teen'
            ? this.plainColors(model.mesh.vertices.length)
            : vertexColors(
                model.mesh.vertices,
                colorTree,
                (hex) => {
                  const c = new Color(hex);
                  return [c.r, c.g, c.b];
                },
                model.mesh.normals,
              ),
          3,
        ),
      );
      if (this.locked) this.paintLocked(g.getAttribute('color').array as Float32Array);
      g.setIndex(new BufferAttribute(model.mesh.triangles, 1));
      g.computeBoundingSphere();
      this.modelMesh = new Mesh(g, this.modelMaterial);
      this.scene.add(this.modelMesh);

      const eg = new BufferGeometry();
      eg.setAttribute('position', new BufferAttribute(model.mesh.edges, 3));
      this.modelEdges = new LineSegments(eg, this.edgeMaterial);
      this.scene.add(this.modelEdges);

      if (!this.hasFitted) {
        this.fitToModel();
        this.hasFitted = true;
      }
    }
    this.rebuildLockedGlow();
    this.rebuildFloor();
  }

  /** The locked block's own box (kid mode), or null when it has no surface of its own. */
  get lockedBounds(): Bounds | null {
    return this.locked?.bounds ?? null;
  }

  private paintLocked(colors: Float32Array) {
    const c = new Color(LOCKED_COLOR);
    const t = this.model!.mesh.triangles;
    this.locked!.triangles.forEach((mine, i) => {
      if (!mine) return;
      for (let k = i * 3; k < i * 3 + 3; k++) colors.set([c.r, c.g, c.b], t[k]! * 3);
    });
  }

  /** The locked block, tinted blue while it is selected (like a selected shape). */
  private rebuildLockedGlow() {
    if (this.lockedGlow) {
      this.scene.remove(this.lockedGlow);
      this.lockedGlow.geometry.dispose();
      (this.lockedGlow.material as MeshBasicMaterial).dispose();
      this.lockedGlow = null;
    }
    if (!this.lockedSelected || !this.locked?.bounds || !this.model) return;
    const { vertices, triangles } = this.model.mesh;
    const mine = triangles.filter((_, k) => this.locked!.triangles[Math.floor(k / 3)] === 1);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(vertices, 3));
    g.setIndex(new BufferAttribute(mine, 1));
    this.lockedGlow = new Mesh(
      g,
      new MeshBasicMaterial({
        color: SELECT_COLOR,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    this.lockedGlow.renderOrder = 2;
    this.scene.add(this.lockedGlow);
  }

  /**
   * Point the camera at the whole model from a friendly three-quarter angle. `extra` = more to
   * keep in view (teen: finished sketches that nothing is made from yet).
   */
  fitToModel(extra?: Bounds | null) {
    const b = mergeBounds(this.allBounds(), extra ?? null);
    if (!b) {
      this.camera.position.set(150, -180, 140);
      this.camera.near = 1;
      this.camera.far = 10_000;
      this.camera.updateProjectionMatrix();
      this.controls.target.set(0, 0, 20);
      this.controls.update();
      this.requestRender();
      return;
    }
    const center = new Vector3(
      (b.min[0] + b.max[0]) / 2,
      (b.min[1] + b.max[1]) / 2,
      (b.min[2] + b.max[2]) / 2,
    );
    const radius = Math.max(
      10,
      new Vector3(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]).length() / 2,
    );
    const fov = (this.camera.fov * Math.PI) / 180;
    const distance = (radius / Math.sin(fov / 2)) * 1.15;
    const dir = new Vector3(0.9, -1.2, 0.85).normalize();
    this.camera.position.copy(center).addScaledVector(dir, distance);
    this.camera.near = Math.max(0.5, distance / 100);
    this.camera.far = distance * 20;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(center);
    this.controls.update();
    this.requestRender();
  }

  /** The model plus every shape (holes and shapes off to the side are not in the model). */
  private allBounds(): Bounds | null {
    return mergeBounds(this.model?.bounds ?? null, this.shapeBounds);
  }

  /** If this point is off screen (or near the edge), bring the whole build into view. */
  ensureVisible(p: Vec3) {
    const s = this.project(p);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const m = 0.08;
    if (s.behind || s.x < w * m || s.x > w * (1 - m) || s.y < h * m || s.y > h * (1 - m)) {
      this.fitToModel();
    }
  }

  /** Zoom in (factor < 1) or out (factor > 1) toward the middle of the view. */
  zoom(factor: number) {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const len = Math.min(8000, Math.max(15, offset.length() * factor));
    offset.setLength(len);
    this.camera.position.copy(this.controls.target).add(offset);
    this.camera.far = Math.max(this.camera.far, len * 20);
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.requestRender();
  }

  /** Turning the view with a finger/mouse on or off (off while a handle is dragged). */
  setOrbitEnabled(on: boolean) {
    this.controls.enabled = on;
  }

  /** Called after every draw (the handles follow the shapes this way). */
  onRender(fn: () => void): () => void {
    this.renderListeners.add(fn);
    return () => this.renderListeners.delete(fn);
  }

  draw() {
    this.requestRender();
  }

  /** Where a model point is on screen, in CSS pixels from the view's top-left corner. */
  project(p: Vec3): { x: number; y: number; behind: boolean } {
    // The camera may have moved since the last frame was drawn: use where it is now.
    this.camera.updateMatrixWorld();
    const v = new Vector3(p.x, p.y, p.z).project(this.camera);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, behind: v.z > 1 };
  }

  /** The line from the camera through a screen point (client coordinates). */
  rayFromClient(clientX: number, clientY: number): Ray {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new Vector2(
      ((clientX - r.left) / r.width) * 2 - 1,
      -((clientY - r.top) / r.height) * 2 + 1,
    );
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(ndc, this.camera);
    const { origin, direction } = this.raycaster.ray;
    return {
      origin: { x: origin.x, y: origin.y, z: origin.z },
      dir: { x: direction.x, y: direction.y, z: direction.z },
    };
  }

  /** Every shape under a screen point, nearest first (kid mode: the locked block too). */
  pickAt(clientX: number, clientY: number): PickHit[] {
    if (!this.shapes) return [];
    this.rayFromClient(clientX, clientY); // sets up the raycaster
    this.scene.updateMatrixWorld();
    const picks = this.shapes.children.filter((o) => o.userData.pick);
    const hits = this.raycaster.intersectObjects(picks, false).map((h) => ({
      id: String(h.object.userData.id),
      point: { ...h.point },
      distance: h.distance,
    }));
    const flags = this.locked?.bounds ? this.locked.triangles : null;
    if (flags && this.modelMesh) {
      const block = this.raycaster
        .intersectObject(this.modelMesh, false)
        .find((h) => h.faceIndex != null && flags[h.faceIndex] === 1);
      if (block) {
        // Where a kid shape and the block share a surface, the kid shape is meant.
        const i = hits.findIndex((h) => h.distance > block.distance + 0.2);
        hits.splice(i < 0 ? hits.length : i, 0, {
          id: TEEN_BLOCK,
          point: { ...block.point },
          distance: block.distance,
        });
      }
    }
    return hits.map(({ id, point }) => ({ id, point }));
  }

  /**
   * Stand-in shapes for every feature: used for picking, the selection outline, and
   * to show holes (which the engine has cut away, so they have no surface of their own).
   */
  setShapes(tree: FeatureTree | null, selectedId: string | null) {
    this.disposeShapes();
    this.shapeBounds = null;
    if (this.lockedSelected !== (selectedId === TEEN_BLOCK)) {
      this.lockedSelected = !this.lockedSelected;
      this.rebuildLockedGlow();
      this.requestRender();
    }
    if (!tree) return;
    if (tree.features.length > 0) {
      const all = tree.features.map(featureBounds);
      this.shapeBounds = {
        min: [
          Math.min(...all.map((b) => b.min.x)),
          Math.min(...all.map((b) => b.min.y)),
          Math.min(...all.map((b) => b.min.z)),
        ],
        max: [
          Math.max(...all.map((b) => b.max.x)),
          Math.max(...all.map((b) => b.max.y)),
          Math.max(...all.map((b) => b.max.z)),
        ],
      };
    }
    const group = new Group();
    for (const f of tree.features) {
      const geo = proxyGeometry(f);
      const selected = f.id === selectedId;
      const pick = new Mesh(geo, this.pickMaterial);
      pick.userData = { pick: true, id: f.id };
      group.add(pick);

      if (f.mode === 'hole') {
        const ghost = new Mesh(
          geo,
          new MeshBasicMaterial({
            color: HOLE_COLOR,
            transparent: true,
            opacity: selected ? 0.28 : 0.16,
            depthWrite: false,
          }),
        );
        ghost.renderOrder = 2;
        group.add(ghost);
        const dashed = new LineSegments(
          new EdgesGeometry(geo, 30),
          new LineDashedMaterial({ color: HOLE_COLOR, dashSize: 4, gapSize: 3, depthTest: false }),
        );
        dashed.computeLineDistances();
        dashed.renderOrder = 3;
        group.add(dashed);
      } else if (selected) {
        const glow = new Mesh(
          geo,
          new MeshBasicMaterial({
            color: SELECT_COLOR,
            transparent: true,
            opacity: 0.14,
            depthWrite: false,
            // Pulled forward a hair so it doesn't flicker against the shape's own surface.
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
          }),
        );
        glow.renderOrder = 2;
        group.add(glow);
      }
      if (selected) {
        const edges = new LineSegments(
          new EdgesGeometry(geo, 30),
          new LineBasicMaterial({ color: SELECT_COLOR, depthTest: false }),
        );
        edges.renderOrder = 4;
        group.add(edges);
      }
    }
    this.shapes = group;
    this.scene.add(group);
    this.requestRender();
  }

  /**
   * For tests: draw the model alone and count the pixels it covers.
   * Reads the picture right after drawing it, so no special canvas setup is needed.
   */
  countModelPixels(): number {
    const hidden = [this.grid, this.ground, this.modelEdges, this.shapes, this.lockedGlow].filter(
      (o) => o !== null,
    );
    hidden.forEach((o) => (o.visible = false));
    this.renderNow();
    const gl = this.renderer.getContext();
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    hidden.forEach((o) => (o.visible = true));
    this.requestRender();

    const bg = new Color(this.bg());
    const [br, bgG, bb] = [bg.r * 255, bg.g * 255, bg.b * 255];
    let count = 0;
    for (let i = 0; i < px.length; i += 4) {
      const d = Math.abs(px[i]! - br) + Math.abs(px[i + 1]! - bgG) + Math.abs(px[i + 2]! - bb);
      if (d > 40) count++;
    }
    return count;
  }

  /**
   * For tests: look straight down at the model alone and count the pixels it covers, with how
   * many pixels one mm is at the model's top. A model with a missing top face shows holes here.
   */
  topDownPixels(): { pixels: number; pxPerMm: number } | null {
    const b = this.model?.bounds;
    if (!b) return null;
    const hidden = [this.grid, this.ground, this.modelEdges, this.shapes, this.lockedGlow].filter(
      (o) => o !== null,
    );
    hidden.forEach((o) => (o.visible = false));
    const saved = {
      pos: this.camera.position.clone(),
      quat: this.camera.quaternion.clone(),
      up: this.camera.up.clone(),
      near: this.camera.near,
      far: this.camera.far,
    };
    const cx = (b.min[0] + b.max[0]) / 2;
    const cy = (b.min[1] + b.max[1]) / 2;
    const top = b.max[2];
    const span = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], 10);
    const distance = span * 2;
    this.camera.up.set(0, 1, 0);
    this.camera.position.set(cx, cy, top + distance);
    this.camera.lookAt(cx, cy, top);
    this.camera.near = 1;
    this.camera.far = distance * 10;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
    this.renderNow();
    const gl = this.renderer.getContext();
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const a = this.project({ x: cx, y: cy, z: top });
    const c = this.project({ x: cx + 10, y: cy, z: top });
    const cssPerMm = Math.hypot(c.x - a.x, c.y - a.y) / 10;
    const pxPerMm = (cssPerMm * w) / this.canvas.clientWidth;

    this.camera.position.copy(saved.pos);
    this.camera.up.copy(saved.up);
    this.camera.quaternion.copy(saved.quat);
    this.camera.near = saved.near;
    this.camera.far = saved.far;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
    hidden.forEach((o) => (o.visible = true));
    this.requestRender();

    const bg = new Color(this.bg());
    const [br, bgG, bb] = [bg.r * 255, bg.g * 255, bg.b * 255];
    let count = 0;
    for (let i = 0; i < px.length; i += 4) {
      const d = Math.abs(px[i]! - br) + Math.abs(px[i + 1]! - bgG) + Math.abs(px[i + 2]! - bb);
      if (d > 40) count++;
    }
    return { pixels: count, pxPerMm };
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    window.removeEventListener('pointerup', this.enableAgain);
    this.controls.dispose();
    this.lockedSelected = false;
    this.rebuildLockedGlow();
    this.disposeModel();
    this.disposeShapes();
    this.disposeFloor();
    this.pickMaterial.dispose();
    this.renderListeners.clear();
    this.modelMaterial.dispose();
    this.edgeMaterial.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }

  // ---------------------------------------------------------------------------

  private requestRender() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderNow();
    });
  }

  private renderNow() {
    // Light from over the viewer's shoulder, so the side facing them is lit.
    this.light.position.copy(this.camera.position).add(new Vector3(0, 0, 200));
    this.light.target.position.copy(this.controls.target);
    this.renderer.render(this.scene, this.camera);
    for (const fn of this.renderListeners) fn();
  }

  private onResize(container: HTMLElement) {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderNow(); // right away, so a resize never flashes an empty canvas
  }

  private disposeModel() {
    for (const o of [this.modelMesh, this.modelEdges]) {
      if (!o) continue;
      this.scene.remove(o);
      o.geometry.dispose();
    }
    this.modelMesh = null;
    this.modelEdges = null;
  }

  private disposeShapes() {
    if (!this.shapes) return;
    this.scene.remove(this.shapes);
    const geos = new Set<BufferGeometry>();
    this.shapes.traverse((o) => {
      if (o instanceof Mesh || o instanceof LineSegments) {
        geos.add(o.geometry);
        const m = o.material;
        if (m !== this.pickMaterial) (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose());
      }
    });
    geos.forEach((g) => g.dispose());
    this.shapes = null;
  }

  private disposeFloor() {
    for (const o of [this.grid, this.ground]) {
      if (!o) continue;
      this.scene.remove(o);
      o.geometry.dispose();
      const m = o.material;
      (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose());
    }
    this.grid = null;
    this.ground = null;
  }

  /** The floor grid (1 in or 10 mm squares) and a soft ground patch under the model. */
  private rebuildFloor() {
    this.disposeFloor();
    const b = this.model?.bounds ?? null;
    const cell = this.unit === 'in' ? 25.4 : 10;
    const extent = b
      ? Math.max(Math.abs(b.min[0]), Math.abs(b.max[0]), Math.abs(b.min[1]), Math.abs(b.max[1]))
      : 0;
    // At least 10 cells each way, and always well past the model's edges.
    const cellsEachWay = Math.max(5, Math.ceil((extent * 1.5) / cell));
    const size = cellsEachWay * 2 * cell;
    const teen = this.theme === 'teen';
    const grid = new GridHelper(
      size,
      cellsEachWay * 2,
      teen ? TEEN.gridMajor : GRID_MAJOR,
      teen ? TEEN.gridMinor : GRID_MINOR,
    );
    grid.rotation.x = Math.PI / 2; // GridHelper lies flat in Three's Y-up world
    this.grid = grid;
    this.scene.add(grid);

    if (b) {
      // The "ground" is wherever the bottom of the model is, so it always sits on something.
      const footprint =
        Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1]) / 2 + Math.max(4, cell / 3);
      const ground = new Mesh(
        new CircleGeometry(footprint, 64),
        new MeshBasicMaterial({
          color: teen ? TEEN.ground : GROUND_COLOR,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        }),
      );
      ground.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.min[2] - 0.05);
      ground.renderOrder = -1;
      this.ground = ground;
      this.scene.add(ground);
    }
    this.requestRender();
  }
}

/** Both boxes together (either may be missing). */
function mergeBounds(m: Bounds | null, s: Bounds | null): Bounds | null {
  if (!m) return s;
  if (!s) return m;
  return {
    min: [Math.min(m.min[0], s.min[0]), Math.min(m.min[1], s.min[1]), Math.min(m.min[2], s.min[2])],
    max: [Math.max(m.max[0], s.max[0]), Math.max(m.max[1], s.max[1]), Math.max(m.max[2], s.max[2])],
  };
}
