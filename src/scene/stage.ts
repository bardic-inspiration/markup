/** Draws the scene behind the ink: models in arctic or line mode, and sheets lying in space. */

import * as THREE from "three";
import { axes, dot, projectionMatrix, sub, viewMatrix, type Zoom } from "../core/camera.ts";
import type { Box3 } from "../core/edit.ts";
import type { Display, Pose, Sheet, Vec2, Vec3 } from "../core/model.ts";
import { buildEdges, type Edges, type ModelMesh, sharpEnds } from "./mesh.ts";
import * as glsl from "./shaders.ts";

export interface Shot {
  pose: Pose;
  /** Canvas pixels. */
  size: Vec2;
  /** Output pixels. */
  output: Vec2;
  /** Canvas to output pixels. */
  zoom: Zoom;
  display: Display;
  models: boolean;
  sheets: boolean;
}

/** Light samples in a settled view. Exports have more pixels to average over, so they need fewer. */
const SAMPLES = 192;
const EXPORT = { samples: 96, enough: 40, patience_ms: 4000 };
/** Samples per screen refresh while a still view settles. */
const PER_FRAME = 4;
const SHADOW = 2048;
const KEY = new THREE.Vector3(-0.42, -0.62, 0.78).normalize();

const shader = (vertexShader: string, fragmentShader: string, uniforms: Record<string, unknown>, more = {}) =>
  new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader,
    fragmentShader,
    uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
    ...more,
  });

const points = (p: Float32Array) => new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(p, 3));

interface Placed {
  data: ModelMesh;
  mesh: THREE.Mesh;
  lines: THREE.LineSegments[];
  edges: Edges | null;
}

interface PlacedSheet {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  border: THREE.LineSegments;
  key: string;
}

export class Stage {
  readonly canvas: HTMLCanvasElement;
  private gl: THREE.WebGLRenderer;
  private models = new Map<string, Placed>();
  private sheets = new Map<string, PlacedSheet>();
  private world = new THREE.Scene();
  private solids = new THREE.Group();
  private papers = new THREE.Group();
  private camera = new THREE.Camera();
  private sun = new THREE.OrthographicCamera();

  private surface = shader(glsl.MESH_VERTEX, glsl.MESH_FRAGMENT, {
    mode: 0, eye: new THREE.Vector3(), forward: new THREE.Vector3(), parallel: false, light: new THREE.Vector3(),
    weight: 1, key: KEY, shadow: null, shadowMatrix: new THREE.Matrix4(), offset: 0,
  }, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  private caster = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
  private edgeLine = shader(glsl.LINE_VERTEX, glsl.LINE_FRAGMENT, { grey: 0.12, alpha: 0.42 }, { transparent: true });
  private curveLine = shader(glsl.LINE_VERTEX, glsl.LINE_FRAGMENT, { grey: 0.2, alpha: 0.75 }, { transparent: true });
  private borderLine = shader(glsl.LINE_VERTEX, glsl.LINE_FRAGMENT, { grey: 0.55, alpha: 1 });

  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private adder = shader(glsl.SCREEN_VERTEX, glsl.ADD_FRAGMENT, { map: null }, {
    depthTest: false, depthWrite: false, transparent: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  private shower = shader(glsl.SCREEN_VERTEX, glsl.SHOW_FRAGMENT, { quick: null, sum: null, count: 0, blend: 0 }, {
    depthTest: false, depthWrite: false,
  });
  private shadowMap = new THREE.WebGLRenderTarget(SHADOW, SHADOW, {
    depthTexture: new THREE.DepthTexture(SHADOW, SHADOW, THREE.FloatType), generateMipmaps: false,
  });
  private quick = target(4);
  private sample = target(0);
  private sum = target(0);
  private count = 0;
  private shot: Shot | null = null;
  private shown = "";
  private timer = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.gl.autoClear = false;
    this.world.add(this.papers, this.solids);
    this.camera.matrixAutoUpdate = false;
    this.quad.frustumCulled = false;
  }

  /* Contents */

  setModel(id: string, data: ModelMesh) {
    this.dropModel(id);
    const g = points(data.position).setAttribute("normal", new THREE.BufferAttribute(data.normal, 3));
    g.setIndex(new THREE.BufferAttribute(data.index, 1));
    const mesh = new THREE.Mesh(g, this.surface);
    const lines: THREE.LineSegments[] = [];
    if (data.lines.length) lines.push(new THREE.LineSegments(points(data.lines), this.curveLine));
    const edges = data.index.length ? buildEdges(data) : null;
    if (edges) lines.push(new THREE.LineSegments(points(sharpEnds(edges)), this.edgeLine));
    for (const o of [mesh, ...lines]) o.frustumCulled = false;
    this.solids.add(mesh, ...lines);
    this.models.set(id, { data, mesh, lines, edges });
    this.changed();
  }

  dropModel(id: string) {
    const m = this.models.get(id);
    if (!m) return;
    for (const o of [m.mesh, ...m.lines]) {
      o.geometry.dispose();
      this.solids.remove(o);
    }
    this.models.delete(id);
    this.changed();
  }

  /** `key` says what the picture shows; an unchanged key and place means nothing to do. */
  hasSheet(id: string, key: string) {
    return this.sheets.get(id)?.key === key;
  }

  setSheet(s: Sheet, key: string, picture: HTMLCanvasElement) {
    this.dropSheet(s.id);
    const [x, y, z] = s.position;
    const [w, h] = [s.size[0] * s.scale, s.size[1] * s.scale];
    const corners: Vec3[] = [[x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z]];
    const map = new THREE.CanvasTexture(picture);
    map.colorSpace = THREE.NoColorSpace;
    map.anisotropy = 8;
    const g = points(Float32Array.from(corners.flat()));
    g.setAttribute("uv", new THREE.BufferAttribute(Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const mesh = new THREE.Mesh(g, shader(glsl.SHEET_VERTEX, glsl.SHEET_FRAGMENT, { map }, {
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    }));
    const ring = corners.flatMap((c, i) => [...c, ...corners[(i + 1) % 4]]);
    const border = new THREE.LineSegments(points(Float32Array.from(ring)), this.borderLine);
    mesh.frustumCulled = border.frustumCulled = false;
    this.papers.add(mesh, border);
    this.sheets.set(s.id, { mesh, border, key });
    this.changed();
  }

  dropSheet(id: string) {
    const s = this.sheets.get(id);
    if (!s) return;
    this.papers.remove(s.mesh, s.border);
    s.mesh.geometry.dispose();
    s.border.geometry.dispose();
    (s.mesh.material.uniforms.map.value as THREE.Texture).dispose();
    s.mesh.material.dispose();
    this.sheets.delete(id);
    this.changed();
  }

  get modelIds() {
    return [...this.models.keys()];
  }
  get sheetIds() {
    return [...this.sheets.keys()];
  }

  /** Space the models take up, or null without any. */
  bounds(): Box3 | null {
    const boxes = [...this.models.values()].map((m) => m.data.box).filter((b) => b.min[0] <= b.max[0]);
    if (!boxes.length) return null;
    const pick = (f: (...n: number[]) => number, k: "min" | "max") =>
      [0, 1, 2].map((a) => f(...boxes.map((b) => b[k][a]))) as Vec3;
    return { min: pick(Math.min, "min"), max: pick(Math.max, "max") };
  }

  edges(): Edges[] {
    return [...this.models.values()].flatMap((m) => (m.edges ? [m.edges] : []));
  }

  curves(): Float32Array[] {
    return [...this.models.values()].flatMap((m) => (m.data.lines.length ? [m.data.lines] : []));
  }

  /** Distance along a ray to the first surface, in lengths of `direction`. */
  hit(origin: Vec3, direction: Vec3): number | null {
    const d = new THREE.Vector3(...direction);
    const reach = d.length();
    const caster = new THREE.Raycaster(new THREE.Vector3(...origin), d.normalize());
    const found = caster.intersectObjects([...this.models.values()].map((m) => m.mesh), false)[0];
    return found ? found.distance / reach : null;
  }

  /* Drawing */

  /** Show a view now, with quick shading. Does nothing if it is already showing. */
  show(shot: Shot) {
    const key = JSON.stringify(shot);
    if (this.shot && this.shown === key) return;
    cancelAnimationFrame(this.timer);
    this.shot = shot;
    this.shown = key;
    this.begin(shot);
    this.present();
  }

  /** The view has stopped moving: let the light settle in over the next moments. */
  settle() {
    cancelAnimationFrame(this.timer);
    if (this.shot && this.lit(this.shot)) this.timer = requestAnimationFrame(this.refine);
  }

  /** Forget what is showing, so the next `show` draws. */
  private changed() {
    this.shown = "";
  }

  private refine = () => {
    if (!this.shot || this.count >= SAMPLES) return;
    for (let i = 0; i < PER_FRAME; i++) this.addSample(this.shot);
    this.present();
    this.timer = requestAnimationFrame(this.refine);
  };

  /** Draw a finished picture, hand it over, and put back whatever was showing. */
  finish(shot: Shot, take: (picture: HTMLCanvasElement) => void) {
    const before = this.shot;
    cancelAnimationFrame(this.timer);
    this.begin(shot);
    if (this.lit(shot)) this.light(shot);
    this.present();
    take(this.canvas);
    this.changed();
    if (before) {
      this.show(before);
      this.settle();
    }
  }

  /** All the light at once. Machines without a graphics card stop at a coarser result rather than take minutes. */
  private light(shot: Shot) {
    const gl = this.gl.getContext() as WebGL2RenderingContext;
    const start = performance.now();
    while (this.count < EXPORT.samples) {
      this.addSample(shot);
      if (this.count % 8) continue;
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.HALF_FLOAT, new Uint16Array(4)); // Waits for the work so far.
      if (this.count >= EXPORT.enough && performance.now() - start > EXPORT.patience_ms) break;
    }
  }

  /** Largest picture side this machine can draw. */
  get limit() {
    return Math.min(8192, this.gl.capabilities.maxTextureSize);
  }

  private lit = (s: Shot) => s.models && s.display === "arctic" && this.models.size > 0;

  private begin(shot: Shot) {
    const [w, h] = shot.output;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.gl.setSize(w, h, false);
      for (const t of [this.quick, this.sample, this.sum]) t.setSize(w, h);
    }
    this.count = 0;
    this.papers.visible = shot.sheets;
    this.solids.visible = shot.models;
    const sketch = shot.display === "sketch";
    this.edgeLine.uniforms.alpha.value = sketch ? 0.7 : 0.42;
    this.aim(shot, 0, 0);
    this.surface.uniforms.mode.value = sketch ? 2 : 0;
    this.draw(this.world, this.quick);
  }

  /** Point the camera, nudged by a fraction of a pixel so averaged samples smooth the edges. */
  private aim({ pose, size, output, zoom }: Shot, dx: number, dy: number) {
    const [near, far] = this.depthRange(pose);
    const k = [(size[0] * zoom.scale) / output[0], (size[1] * zoom.scale) / output[1]];
    const o = [k[0] + (2 * (zoom.x + dx)) / output[0] - 1, 1 - k[1] - (2 * (zoom.y + dy)) / output[1]];
    const place = new THREE.Matrix4().set(k[0], 0, 0, o[0], 0, k[1], 0, o[1], 0, 0, 1, 0, 0, 0, 0, 1);
    this.camera.projectionMatrix.fromArray(projectionMatrix(pose, near, far)).premultiply(place);
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    this.camera.matrixWorld.fromArray(viewMatrix(pose)).invert();
    this.camera.matrixWorldInverse.fromArray(viewMatrix(pose));
    this.camera.matrixWorldAutoUpdate = false;
    const u = this.surface.uniforms;
    u.eye.value.set(...pose.position);
    u.forward.value.set(...axes(pose).forward);
    u.parallel.value = pose.projection === "parallel";
  }

  /** Near and far planes that just hold everything there is to see. */
  private depthRange(pose: Pose): Vec2 {
    const { centre, radius } = this.sphere(true);
    const middle = dot(sub(centre, pose.position), axes(pose).forward);
    const pad = radius * 1.05 + 1e-6;
    if (pose.projection === "parallel") return [middle - pad, middle + pad];
    const far = Math.max(middle + pad, pad * 0.01);
    return [Math.max(middle - pad, far / 20000), far];
  }

  /** A sphere around the models, and the sheets too when asked. */
  sphere(sheets: boolean): { centre: Vec3; radius: number } {
    const box = new THREE.Box3();
    const b = this.bounds();
    if (b) box.set(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max));
    if (sheets || !b) {
      for (const s of this.sheets.values()) {
        s.mesh.geometry.computeBoundingBox();
        box.union(s.mesh.geometry.boundingBox!);
      }
    }
    if (box.isEmpty()) return { centre: [0, 0, 0], radius: 1 };
    const s = box.getBoundingSphere(new THREE.Sphere());
    return { centre: s.center.toArray() as Vec3, radius: Math.max(s.radius, 1e-3) };
  }

  private draw(scene: THREE.Object3D, to: THREE.WebGLRenderTarget) {
    this.gl.setRenderTarget(to);
    this.gl.setClearColor(new THREE.Color().setRGB(glsl.WHITE, glsl.WHITE, glsl.WHITE, THREE.LinearSRGBColorSpace), 1);
    this.gl.clear();
    this.gl.render(scene, this.camera);
  }

  private pass(material: THREE.Material, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    this.gl.setRenderTarget(to);
    this.gl.render(this.quad, this.camera);
  }

  /** One more light direction. Three in four come from the whole sky, the rest from the key light. */
  private addSample(shot: Shot) {
    const i = this.count++;
    // Even coverage at any stopping point: the R3 sequence.
    const r = (k: number) => (0.5 + (i + 1) * k) % 1;
    const [a, b, c] = [r(0.8191725134), r(0.6710436067), r(0.5497004779)];
    const u = this.surface.uniforms;
    const fromSky = i % 4 !== 3;
    const light: THREE.Vector3 = u.light.value;
    const [turn, z] = [a * Math.PI * 2, b];
    if (fromSky) light.set(Math.cos(turn) * Math.sqrt(1 - z * z), Math.sin(turn) * Math.sqrt(1 - z * z), z);
    else light.set(Math.cos(turn), Math.sin(turn), c - 0.5).multiplyScalar(0.14 * Math.sqrt(b)).add(KEY).normalize();
    u.weight.value = fromSky ? (0.72 * 2) / 0.75 : 0.34 / 0.25;

    const { centre, radius } = this.sphere(false);
    const R = radius * 1.02;
    const sun = this.sun;
    Object.assign(sun, { left: -R, right: R, top: R, bottom: -R, near: 0, far: 2 * R });
    sun.updateProjectionMatrix();
    sun.position.set(...centre).addScaledVector(light, R);
    sun.up.set(Math.cos(c * 6.283), Math.sin(c * 6.283), 0.01);
    sun.lookAt(...centre);
    sun.updateMatrixWorld(true);
    u.shadowMatrix.value.multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse);
    u.offset.value = ((2 * R) / SHADOW) * 1.6;

    // Shadow first: what the light sees.
    const lines = [...this.models.values()].flatMap((m) => m.lines);
    for (const l of lines) l.visible = false;
    u.shadow.value = null;
    this.solids.parent?.remove(this.solids);
    const casting = new THREE.Scene();
    casting.add(this.solids);
    casting.overrideMaterial = this.caster;
    this.gl.setRenderTarget(this.shadowMap);
    this.gl.clear();
    this.gl.render(casting, sun);
    this.world.add(this.solids);
    for (const l of lines) l.visible = true;

    u.shadow.value = this.shadowMap.depthTexture;
    u.mode.value = 1;
    this.aim(shot, r(0.7548776662) - 0.5, r(0.5698402910) - 0.5);
    this.draw(this.world, this.sample);
    this.adder.uniforms.map.value = this.sample.texture;
    if (i === 0) {
      this.gl.setRenderTarget(this.sum);
      this.gl.setClearColor(0, 0);
      this.gl.clear();
    }
    this.pass(this.adder, this.sum);
  }

  private present() {
    const u = this.shower.uniforms;
    u.quick.value = this.quick.texture;
    u.sum.value = this.sum.texture;
    u.count.value = this.count;
    u.blend.value = Math.min(1, this.count / 30);
    this.pass(this.shower, null);
  }

  /** Distance to the nearest surface at every canvas pixel, row by row from the bottom. Infinity where there is none. */
  depth(pose: Pose, size: Vec2): { data: Float32Array; width: number; height: number } {
    const k = Math.min(1, 2048 / Math.max(...size));
    const [width, height] = [Math.round(size[0] * k), Math.round(size[1] * k)];
    const rt = new THREE.WebGLRenderTarget(width, height, { type: THREE.FloatType, generateMipmaps: false });
    const lines = [...this.models.values()].flatMap((m) => m.lines);
    for (const l of lines) l.visible = false;
    const { visible } = this.papers;
    this.papers.visible = false;
    this.solids.visible = true;
    this.aim({ pose, size, output: [width, height], zoom: { scale: k, x: 0, y: 0 }, display: "sketch", models: true, sheets: false }, 0, 0);
    this.surface.uniforms.mode.value = 3;
    this.gl.setRenderTarget(rt);
    this.gl.setClearColor(0, 0);
    this.gl.clear();
    this.gl.render(this.world, this.camera);
    for (const l of lines) l.visible = true;
    this.papers.visible = visible;
    const rgba = new Float32Array(width * height * 4);
    this.gl.readRenderTargetPixels(rt, 0, 0, width, height, rgba);
    rt.dispose();
    const data = new Float32Array(width * height);
    for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4 + 3] ? rgba[i * 4] : Infinity;
    return { data, width, height };
  }
}

function target(samples: number) {
  return new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, generateMipmaps: false });
}
