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
  GridHelper,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { BuiltModel } from '../engine/core';
import type { Unit } from '../state/settings';

export const MODEL_COLOR = '#3cc48d'; // the kid mode "tube" green
const EDGE_COLOR = '#1b5e45';
const BACKGROUND = '#f5f9ff';
const GROUND_COLOR = '#cfe0f7';
const GRID_MAJOR = '#a9c3e6';
const GRID_MINOR = '#d5e3f5';

export class Viewer {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(40, 1, 1, 10_000);
  private readonly controls: OrbitControls;
  private readonly resize: ResizeObserver;
  private readonly modelMaterial = new MeshStandardMaterial({
    color: MODEL_COLOR,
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
  private modelMesh: Mesh | null = null;
  private modelEdges: LineSegments | null = null;
  private ground: Mesh | null = null;
  private grid: GridHelper | null = null;
  private unit: Unit;
  private model: BuiltModel | null = null;
  private hasFitted = false;
  private frame = 0;

  constructor(container: HTMLElement, unit: Unit) {
    this.unit = unit;
    // Throws if the device has no WebGL; the caller shows a friendly message.
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(BACKGROUND);
    this.canvas = this.renderer.domElement;
    this.canvas.classList.add('viewer-canvas');
    container.appendChild(this.canvas);

    this.scene.background = new Color(BACKGROUND);
    this.camera.up.set(0, 0, 1);
    this.scene.add(new HemisphereLight('#ffffff', '#b9c9de', 1.4));
    this.scene.add(this.light);
    this.scene.add(this.light.target);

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

  setUnit(unit: Unit) {
    if (unit === this.unit) return;
    this.unit = unit;
    this.rebuildFloor();
  }

  /** Show a model. null clears the view. */
  setModel(model: BuiltModel | null) {
    if (model === this.model) return;
    this.model = model;
    this.disposeModel();

    if (model && model.mesh.triangles.length > 0) {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(model.mesh.vertices, 3));
      g.setAttribute('normal', new BufferAttribute(model.mesh.normals, 3));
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
    this.rebuildFloor();
  }

  /** Point the camera at the whole model from a friendly three-quarter angle. */
  fitToModel() {
    const b = this.model?.bounds;
    if (!b) return;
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

  /**
   * For tests: draw the model alone and count the pixels it covers.
   * Reads the picture right after drawing it, so no special canvas setup is needed.
   */
  countModelPixels(): number {
    const hidden = [this.grid, this.ground, this.modelEdges].filter((o) => o !== null);
    hidden.forEach((o) => (o.visible = false));
    this.renderNow();
    const gl = this.renderer.getContext();
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    hidden.forEach((o) => (o.visible = true));
    this.requestRender();

    const bg = new Color(BACKGROUND);
    const [br, bgG, bb] = [bg.r * 255, bg.g * 255, bg.b * 255];
    let count = 0;
    for (let i = 0; i < px.length; i += 4) {
      const d = Math.abs(px[i]! - br) + Math.abs(px[i + 1]! - bgG) + Math.abs(px[i + 2]! - bb);
      if (d > 40) count++;
    }
    return count;
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.controls.dispose();
    this.disposeModel();
    this.disposeFloor();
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
    const grid = new GridHelper(size, cellsEachWay * 2, GRID_MAJOR, GRID_MINOR);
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
          color: GROUND_COLOR,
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
