/** Draws the scene behind the ink: models in arctic or line mode, and sheets lying in space. */

import * as THREE from "three";
import { axes, dot, projectionMatrix, sub, viewMatrix, type Zoom } from "../core/camera.ts";
import type { Box3 } from "../core/edit.ts";
import type { Display, Pose, Sheet, Vec2, Vec3 } from "../core/model.ts";
import type { Sight } from "../core/place/index.ts";
import type { PlacedStroke } from "../core/place/keep.ts";
import { buildEdges, type Edges, type ModelMesh, sharpEnds } from "./mesh.ts";
import * as glsl from "./shaders.ts";

export interface Survey {
  depth: Float32Array;
  sun: Float32Array;
  width: number;
  height: number;
}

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
/** Placed ink: its width in screen pixels, and how far behind a surface still counts as on it, as a share of the models' radius. */
const INK = { width: 2, slack: 0.006 };
const KEY = new THREE.Vector3(-0.42, -0.62, 0.78).normalize();

const shader = (vertexShader: string, fragmentShader: string, uniforms: Record<string, unknown>, more = {}) =>
  new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader,
    fragmentShader,
    uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
    ...more,
  });

/** Lines without a size are always drawn in full. */
const segments = (ends: Float32Array, size = new Float32Array(ends.length / 3).fill(Infinity)) =>
  points(ends).setAttribute("size", new THREE.BufferAttribute(size.map((v) => Math.min(v, 1e9)), 1));

const points = (p: Float32Array) => new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(p, 3));

interface Placed {
  data: ModelMesh;
  mesh: THREE.Mesh;
  lines: THREE.LineSegments[];
  edges: Edges | null;
  /** The edges that show from everywhere. */
  sharp: Float32Array;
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
    weight: 1, key: KEY, shadow: null, shadowMatrix: new THREE.Matrix4(), sunShadow: null, sunMatrix: new THREE.Matrix4(), offset: 0,
  }, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  /** The table under the models. It takes shade but hides nothing. */
  private floor = new THREE.Mesh(
    new THREE.CircleGeometry(1, 96),
    shader(glsl.FLOOR_VERTEX, glsl.FLOOR_FRAGMENT, { center: new THREE.Vector3(), radius: 1 }, { depthWrite: false }),
  );
  private caster = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
  private edgeLine = shader(glsl.LINE_VERTEX, glsl.LINE_FRAGMENT, { gray: 0.05, alpha: 0.4, rows: 1 }, { transparent: true });
  private curveLine = shader(glsl.LINE_VERTEX, glsl.LINE_FRAGMENT, { gray: 0.1, alpha: 0.75, rows: 1 }, { transparent: true });
  private borderLine = shader(glsl.LINE_VERTEX, glsl.LINE_FRAGMENT, { gray: 0.72, alpha: 1, rows: 1 });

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
  /** The sun's shadow, kept while the models stay the same, so a moving view has it too. */
  private sunMap = new THREE.WebGLRenderTarget(SHADOW, SHADOW, {
    depthTexture: new THREE.DepthTexture(SHADOW, SHADOW, THREE.FloatType), generateMipmaps: false,
  });
  private sunlit = false;
  private quick = target(4);
  private sample = target(0);
  private sum = target(0);
  private count = 0;

  /** Placed ink is apart from the world: only `show` draws it, never `finish` or `survey`. */
  private ink = new THREE.Mesh(
    new THREE.InstancedBufferGeometry(),
    shader(glsl.INK_VERTEX, glsl.INK_FRAGMENT, {
      veil: null, size: new THREE.Vector2(), width: 1, slack: 0, nearest: 0, parallel: false,
    }, {
      depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide,
      // The strongest wins, so the joints of a faint line are as faint as the rest.
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    }),
  );
  private inkStale = false;
  /** Whether the picture on screen has ink over it. */
  private inked = false;
  private veil = new THREE.WebGLRenderTarget(1, 1, {
    depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType), generateMipmaps: false,
  });
  private overlay = new THREE.WebGLRenderTarget(1, 1, { generateMipmaps: false, depthBuffer: false });
  private layer = shader(glsl.SCREEN_VERTEX, glsl.LAY_FRAGMENT, { map: null }, {
    depthTest: false, depthWrite: false, transparent: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  private shot: Shot | null = null;
  private shown = "";
  private timer = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.gl.autoClear = false;
    // Both shade from the same light, so they share its settings.
    Object.assign(this.floor.material.uniforms, { ...this.surface.uniforms, ...this.floor.material.uniforms });
    this.floor.renderOrder = -1;
    this.floor.frustumCulled = false;
    this.world.add(this.floor, this.papers, this.solids);
    this.camera.matrixAutoUpdate = false;
    this.quad.frustumCulled = this.ink.frustumCulled = false;
  }

  /* Contents */

  setModel(id: string, data: ModelMesh) {
    this.dropModel(id);
    const g = points(data.position).setAttribute("normal", new THREE.BufferAttribute(data.normal, 3));
    g.setIndex(new THREE.BufferAttribute(data.index, 1));
    const mesh = new THREE.Mesh(g, this.surface);
    const lines: THREE.LineSegments[] = [];
    if (data.lines.length) lines.push(new THREE.LineSegments(segments(data.lines), this.curveLine));
    const edges = data.index.length ? buildEdges(data) : null;
    let sharp = new Float32Array();
    if (edges) {
      const { ends, size } = sharpEnds(edges);
      sharp = ends;
      lines.push(new THREE.LineSegments(segments(ends, size), this.edgeLine));
    }
    for (const o of [mesh, ...lines]) o.frustumCulled = false;
    this.solids.add(mesh, ...lines);
    this.models.set(id, { data, mesh, lines, edges, sharp });
    this.sunlit = false;
    this.sharp = null;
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
    this.sunlit = false;
    this.sharp = null;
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
    const border = new THREE.LineSegments(segments(Float32Array.from(ring)), this.borderLine);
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

  /** Sharp edges of all models. The same array until a model changes. */
  private sharp: Float32Array | null = null;
  private sharpEdges(): Float32Array {
    if (this.sharp) return this.sharp;
    const all = [...this.models.values()].map((m) => m.sharp);
    const joined = new Float32Array(all.reduce((n, a) => n + a.length, 0));
    let at = 0;
    for (const a of all) {
      joined.set(a, at);
      at += a.length;
    }
    return (this.sharp = joined);
  }

  /** What a canvas sees of the models, for placing its ink. Its depths are looked up when first asked for. */
  sight(pose: Pose, size: Vec2): Sight {
    let survey: Survey | null = null;
    return {
      edges: this.sharpEdges(),
      depth: (x, y) => {
        if (x < 0 || y < 0 || x >= size[0] || y >= size[1]) return Infinity;
        const { depth, width, height } = (survey ??= this.survey(pose, size));
        // Rows run from the bottom.
        return depth[(height - 1 - Math.floor((y * height) / size[1])) * width + Math.floor((x * width) / size[0])];
      },
    };
  }

  /** The ink to show in the model. The next `show` draws it. */
  setInk(strokes: PlacedStroke[]) {
    // Two points and a color for every piece. A dot is a piece that goes nowhere.
    const pieces = strokes.reduce((n, s) => n + Math.max(1, s.points.length - 1), 0);
    const [ends, tint] = [new Float32Array(pieces * 6), new Float32Array(pieces * 3)];
    let i = 0;
    for (const { color, points } of strokes) {
      const rgb = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255);
      for (let k = 0; k < Math.max(1, points.length - 1); k++, i++) {
        ends.set([...points[k], ...(points[k + 1] ?? points[k])], i * 6);
        tint.set(rgb, i * 3);
      }
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(Float32Array.of(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const both = new THREE.InstancedInterleavedBuffer(ends, 6);
    g.setAttribute("from", new THREE.InterleavedBufferAttribute(both, 3, 0));
    g.setAttribute("to", new THREE.InterleavedBufferAttribute(both, 3, 3));
    g.setAttribute("tint", new THREE.InstancedBufferAttribute(tint, 3));
    g.instanceCount = pieces;
    this.ink.geometry.dispose();
    this.ink.geometry = g;
    this.inkStale = true;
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
    if (this.shot && this.shown === key) {
      // New ink leaves the light that has settled as it is.
      if (this.inkStale) {
        this.layInk(shot);
        this.present();
      }
      return;
    }
    cancelAnimationFrame(this.timer);
    this.shot = shot;
    this.shown = key;
    this.begin(shot);
    this.layInk(shot);
    this.present();
  }

  /** Draw the placed ink for a view, faint where the models hide it. */
  private layInk(shot: Shot) {
    this.inkStale = false;
    const { instanceCount } = this.ink.geometry as THREE.InstancedBufferGeometry;
    this.inked = instanceCount > 0 && this.models.size > 0;
    if (!this.inked) return;
    const [w, h] = shot.output;
    for (const t of [this.veil, this.overlay]) t.setSize(w, h);
    this.aim(shot, 0, 0);

    // Sketch mode shows its own lines instead of the models, which still hide what is behind them.
    const shown = [this.solids.visible, this.floor.visible];
    const lines = [...this.models.values()].flatMap((m) => m.lines);
    this.solids.visible = true;
    this.floor.visible = false;
    for (const l of lines) l.visible = false;
    this.world.overrideMaterial = this.caster;
    this.draw(this.world, this.veil);
    this.world.overrideMaterial = null;
    for (const l of lines) l.visible = true;
    [this.solids.visible, this.floor.visible] = shown;

    const u = this.ink.material.uniforms;
    u.veil.value = this.veil.depthTexture;
    u.size.value.set(w, h);
    u.width.value = INK.width * devicePixelRatio;
    u.slack.value = this.sphere(false).radius * INK.slack;
    u.nearest.value = this.depthRange(shot.pose)[1] / 20000;
    u.parallel.value = shot.pose.projection === "parallel";
    this.gl.setRenderTarget(this.overlay);
    this.gl.setClearColor(0, 0);
    this.gl.clear();
    this.gl.render(this.ink, this.camera);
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
    this.inked = false;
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
    this.edgeLine.uniforms.alpha.value = sketch ? 0.7 : 0.4;
    for (const m of [this.edgeLine, this.curveLine, this.borderLine]) m.uniforms.rows.value = h;
    this.backdrop = glsl.light(sketch && this.models.size ? 1 : glsl.BOARD);
    this.floor.visible = this.lit(shot) && shot.pose.position[2] > (this.bounds()?.min[2] ?? 0);
    if (this.floor.visible) this.layFloor();
    this.aim(shot, 0, 0);
    this.surface.uniforms.mode.value = sketch ? 2 : 0;
    this.draw(this.world, this.quick);
  }

  private backdrop = glsl.light(glsl.BOARD);

  /** Put the table under the models, and cast the sun's shadow if it is out of date. */
  private layFloor() {
    const { center, radius } = this.sphere(false);
    this.floor.position.set(center[0], center[1], this.bounds()!.min[2]);
    this.floor.scale.setScalar(radius * 2.1);
    this.floor.material.uniforms.center.value.set(...center);
    this.floor.material.uniforms.radius.value = radius;
    if (this.sunlit) return;
    this.sunlit = true;
    const u = this.surface.uniforms;
    u.sunShadow.value = null;
    this.cast(KEY, 0, this.sunMap, u.sunMatrix.value);
    u.sunShadow.value = this.sunMap.depthTexture;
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
    const { center, radius } = this.sphere(true);
    const middle = dot(sub(center, pose.position), axes(pose).forward);
    // The table reaches past the models.
    const pad = radius * (this.floor.visible ? 2.2 : 1.05) + 1e-6;
    if (pose.projection === "parallel") return [middle - pad, middle + pad];
    const far = Math.max(middle + pad, pad * 0.01);
    return [Math.max(middle - pad, far / 20000), far];
  }

  /** A sphere around the models, and the sheets too when asked. */
  sphere(sheets: boolean): { center: Vec3; radius: number } {
    const box = new THREE.Box3();
    const b = this.bounds();
    if (b) box.set(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max));
    if (sheets || !b) {
      for (const s of this.sheets.values()) {
        s.mesh.geometry.computeBoundingBox();
        box.union(s.mesh.geometry.boundingBox!);
      }
    }
    if (box.isEmpty()) return { center: [0, 0, 0], radius: 1 };
    const s = box.getBoundingSphere(new THREE.Sphere());
    return { center: s.center.toArray() as Vec3, radius: Math.max(s.radius, 1e-3) };
  }

  private draw(scene: THREE.Object3D, to: THREE.WebGLRenderTarget) {
    this.gl.setRenderTarget(to);
    this.gl.setClearColor(new THREE.Color().setScalar(this.backdrop), 1);
    this.gl.clear();
    this.gl.render(scene, this.camera);
  }

  private pass(material: THREE.Material, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    this.gl.setRenderTarget(to);
    this.gl.render(this.quad, this.camera);
  }

  /** What a light in the given direction sees. `roll` turns the map, so its grain averages out. */
  private cast(light: THREE.Vector3, roll: number, map: THREE.WebGLRenderTarget, matrix: THREE.Matrix4) {
    const { center, radius } = this.sphere(false);
    const R = radius * 1.02;
    const { sun } = this;
    Object.assign(sun, { left: -R, right: R, top: R, bottom: -R, near: 0, far: 2 * R });
    sun.updateProjectionMatrix();
    sun.position.set(...center).addScaledVector(light, R);
    sun.up.set(Math.cos(roll * 6.283), Math.sin(roll * 6.283), 0.01);
    sun.lookAt(...center);
    sun.updateMatrixWorld(true);
    matrix.multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse);
    this.surface.uniforms.offset.value = ((2 * R) / SHADOW) * 1.6;

    const lines = [...this.models.values()].flatMap((m) => m.lines);
    for (const l of lines) l.visible = false;
    this.world.remove(this.solids);
    const casting = new THREE.Scene();
    casting.add(this.solids);
    casting.overrideMaterial = this.caster;
    this.gl.setRenderTarget(map);
    this.gl.clear();
    this.gl.render(casting, sun);
    this.world.add(this.solids);
    for (const l of lines) l.visible = true;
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
    else light.set(Math.cos(turn), Math.sin(turn), c - 0.5).multiplyScalar(0.075 * Math.sqrt(b)).add(KEY).normalize();
    u.weight.value = fromSky ? (glsl.SKY * 2) / 0.75 : glsl.SUN / 0.25;

    u.shadow.value = null;
    this.cast(light, c, this.shadowMap, u.shadowMatrix.value);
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
    if (!this.inked) return;
    this.layer.uniforms.map.value = this.overlay.texture;
    this.pass(this.layer, null);
  }

  /**
   * What the sketch mode draws from, at every canvas pixel, row by row from the bottom:
   * the distance to the nearest surface, infinite where there is none, and whether the sun reaches it.
   */
  survey(pose: Pose, size: Vec2): Survey {
    const k = Math.min(1, 2048 / Math.max(...size));
    const [width, height] = [Math.round(size[0] * k), Math.round(size[1] * k)];
    const rt = new THREE.WebGLRenderTarget(width, height, { type: THREE.FloatType, generateMipmaps: false });
    const lines = [...this.models.values()].flatMap((m) => m.lines);
    for (const l of lines) l.visible = false;
    // A view may be settling, and goes on with what it shows.
    const shown = [this.papers.visible, this.floor.visible, this.solids.visible];
    this.papers.visible = false;
    this.layFloor();
    this.floor.visible = pose.position[2] > this.floor.position.z;
    this.solids.visible = true;
    this.aim({ pose, size, output: [width, height], zoom: { scale: k, x: 0, y: 0 }, display: "sketch", models: true, sheets: false }, 0, 0);
    this.surface.uniforms.mode.value = 3;
    this.gl.setRenderTarget(rt);
    this.gl.setClearColor(0, 0);
    this.gl.clear();
    this.gl.render(this.world, this.camera);
    for (const l of lines) l.visible = true;
    [this.papers.visible, this.floor.visible, this.solids.visible] = shown;
    const rgba = new Float32Array(width * height * 4);
    this.gl.readRenderTargetPixels(rt, 0, 0, width, height, rgba);
    rt.dispose();
    const [depth, sun] = [new Float32Array(width * height), new Float32Array(width * height)];
    for (let i = 0; i < depth.length; i++) {
      const [far, hit] = [rgba[i * 4], rgba[i * 4 + 3]];
      depth[i] = hit && far < 1e19 ? far : Infinity;
      sun[i] = hit ? rgba[i * 4 + 1] : 1;
    }
    return { depth, sun, width, height };
  }
}

function target(samples: number) {
  return new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, generateMipmaps: false });
}
