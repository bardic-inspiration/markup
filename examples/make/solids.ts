/** Small modeling kit for the example models. Meters, Z up. */

import * as THREE from "three";

export type P2 = [number, number];
export type P3 = [number, number, number];

const material = new THREE.MeshStandardMaterial({ color: "#fff" });

/** Flat faces need no normals; the viewer works them out, and the file is a third smaller. */
export function solid(g: THREE.BufferGeometry, smooth = false): THREE.Mesh {
  g.deleteAttribute("uv");
  if (!smooth) g.deleteAttribute("normal");
  return new THREE.Mesh(g, material);
}

/** A box from its lowest corner. */
export const box = ([x, y, z]: P3, [w, d, h]: P3) =>
  solid(new THREE.BoxGeometry(w, d, h).translate(x + w / 2, y + d / 2, z + h / 2));

/** An outline raised from `z` by `height`, with holes. */
export function slab(outline: P2[], z: number, height: number, holes: P2[][] = []): THREE.Mesh {
  const shape = new THREE.Shape(outline.map((p) => new THREE.Vector2(...p)));
  shape.holes.push(...holes.map((h) => new THREE.Path(h.map((p) => new THREE.Vector2(...p)))));
  return solid(new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }).translate(0, 0, z));
}

export const rect = (x: number, y: number, w: number, d: number): P2[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];

export const circle = (x: number, y: number, r: number, n = 72): P2[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r];
  });

/** The same mesh in many places. One copy is stored in the file. */
export const copies = (mesh: THREE.Mesh, places: { at: P3; turn?: number; scale?: number }[]): THREE.Object3D[] =>
  places.map(({ at, turn = 0, scale = 1 }) => {
    const m = new THREE.Mesh(mesh.geometry, material);
    m.position.set(...at);
    m.rotation.z = turn;
    m.scale.setScalar(scale);
    return m;
  });

/** Every `step` along a line, both ends included. */
export const along = (from: number, to: number, step: number): number[] => {
  const n = Math.max(1, Math.round((to - from) / step));
  return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
};

/** A path with its corners rounded to `r`, as evenly spaced points. */
export function bend(path: P3[], r: number, closed = false, step = 0.02): P3[] {
  const v = path.map((p) => new THREE.Vector3(...p));
  const out: THREE.Vector3[] = [];
  v.forEach((p, i) => {
    if (!closed && (i === 0 || i === v.length - 1)) return void out.push(p);
    const [a, b] = [v[(i + v.length - 1) % v.length], v[(i + 1) % v.length]];
    const [u, w] = [a.clone().sub(p), b.clone().sub(p)];
    const angle = u.angleTo(w);
    if (angle > 3.1) return void out.push(p);
    const cut = Math.min(r / Math.tan(angle / 2), u.length() * 0.49, w.length() * 0.49);
    const [s, e] = [p.clone().addScaledVector(u.normalize(), cut), p.clone().addScaledVector(w.normalize(), cut)];
    const radius = cut * Math.tan(angle / 2);
    const middle = p.clone().addScaledVector(u.add(w).normalize(), radius / Math.sin(angle / 2));
    const [from, to] = [s.clone().sub(middle), e.clone().sub(middle)];
    const [turn, axis] = [Math.PI - angle, from.clone().cross(to).normalize()];
    for (let k = 0; k <= 12; k++) out.push(from.clone().applyAxisAngle(axis, (turn * k) / 12).add(middle));
  });
  const even = new THREE.CurvePath<THREE.Vector3>();
  const ends = closed ? [...out, out[0]] : out;
  for (let i = 1; i < ends.length; i++) if (ends[i].distanceTo(ends[i - 1]) > 1e-6) even.add(new THREE.LineCurve3(ends[i - 1], ends[i]));
  const n = Math.round(even.getLength() / step);
  return even.getSpacedPoints(n).slice(0, closed ? n : n + 1).map((p) => p.toArray());
}

/** A smooth curve through points, evenly spaced. */
export const flow = (path: P3[], n: number): P3[] =>
  new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)), false, "centripetal").getSpacedPoints(n).map((p) => p.toArray());

/** A round tube along evenly spaced points. */
export function tube(path: P3[], r: number, closed = false): THREE.Mesh {
  const v = path.map((p) => new THREE.Vector3(...p));
  class Line extends THREE.Curve<THREE.Vector3> {
    override getPoint(t: number, to = new THREE.Vector3()) {
      const n = closed ? v.length : v.length - 1;
      const i = Math.min(Math.floor(t * n), n - 1);
      return to.copy(v[i]).lerp(v[(i + 1) % v.length], t * n - i);
    }
  }
  return solid(new THREE.TubeGeometry(new Line(), v.length, r, 16, closed), true);
}

/** A smooth sheet through a grid of points, `at(u, v)` with both from 0 to 1. */
export function sheet(at: (u: number, v: number) => P3, nu: number, nv: number): THREE.Mesh {
  const [points, index]: [number[], number[]] = [[], []];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) points.push(...at(i / nu, j / nv));
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      index.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return solid(g, true);
}

/** Tapered stick with `sides` faces, for branches. */
function stick(out: number[], index: number[], a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, sides: number) {
  const d = b.clone().sub(a).normalize();
  const u = new THREE.Vector3(0, 0, 1).cross(d);
  if (u.length() < 0.01) u.set(1, 0, 0);
  u.normalize();
  const v = d.clone().cross(u);
  const base = out.length / 3;
  for (const [p, r] of [[a, ra], [b, rb]] as const) {
    for (let i = 0; i < sides; i++) {
      const t = (i / sides) * Math.PI * 2;
      out.push(...p.clone().addScaledVector(u, Math.cos(t) * r).addScaledVector(v, Math.sin(t) * r).toArray());
    }
  }
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    index.push(base + i, base + j, base + sides + j, base + i, base + sides + j, base + sides + i);
  }
}

/** A bare tree about `height` tall, as model makers build them from twisted wire. */
export function tree(height: number, random: () => number): THREE.Mesh {
  const [at, index]: [number[], number[]] = [[], []];
  const grow = (from: THREE.Vector3, way: THREE.Vector3, length: number, r: number, level: number) => {
    const to = from.clone().addScaledVector(way, length);
    stick(at, index, from, to, r, r * 0.68, level < 2 ? 8 : 3);
    if (level === 5) return;
    const n = level === 0 ? 4 : level < 3 ? 3 : 2;
    const start = random() * 6.3;
    const side = new THREE.Vector3(1, 0, 0).cross(way).length() > 0.1 ? new THREE.Vector3(1, 0, 0).cross(way) : new THREE.Vector3(0, 1, 0);
    side.normalize();
    for (let i = 0; i < n; i++) {
      const spread = level === 0 ? 0.55 : 0.42 + random() * 0.32;
      const next = way.clone().applyAxisAngle(side, spread * (0.8 + random() * 0.4)).applyAxisAngle(way, start + (i / n) * 6.283 + random() * 0.5);
      next.z += level < 3 ? 0.12 : 0.05;
      grow(to.clone().addScaledVector(way, -length * 0.06 * i), next.normalize(), length * (level === 0 ? 0.68 : 0.7 + random() * 0.14), r * 0.62, level + 1);
    }
  };
  grow(new THREE.Vector3(), new THREE.Vector3((random() - 0.5) * 0.06, (random() - 0.5) * 0.06, 1).normalize(), height * 0.29, height * 0.0165, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(index);
  return solid(g);
}

/** A standing figure cut from card, facing along Y. */
export function figure(stride: number): THREE.Mesh {
  const half: P2[] = [[0.05 + stride, 0], [0.13 + stride, 0], [0.15 + stride * 0.4, 0.5], [0.17, 0.86], [0.2, 1.05], [0.235, 1.3], [0.2, 1.43], [0.07, 1.5], [0.06, 1.54]];
  const head = Array.from({ length: 13 }, (_, i): P2 => {
    const a = -0.95 + (i / 12) * (Math.PI + 1.9);
    return [Math.cos(a) * 0.105, 1.64 + Math.sin(a) * 0.125];
  });
  const mirror = half.map(([x, y]): P2 => [-x, y]).reverse();
  const shape = new THREE.Shape([...half, ...head, ...mirror, [0, 0.78] as P2].map((p) => new THREE.Vector2(...p)));
  return solid(new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false }).rotateX(Math.PI / 2));
}

/** A binary glTF, turned to that format's Y up. */
export async function glb(parts: THREE.Object3D[]): Promise<Uint8Array> {
  // The exporter expects a browser's FileReader, which Node doesn't have.
  (globalThis as Record<string, unknown>).FileReader ??= class {
    result: ArrayBuffer | null = null;
    onloadend: () => void = () => {};
    readAsArrayBuffer(b: Blob) {
      void b.arrayBuffer().then((r) => {
        this.result = r;
        this.onloadend();
      });
    }
  };
  const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
  const root = new THREE.Group();
  root.add(...parts);
  root.rotation.x = -Math.PI / 2;
  const scene = new THREE.Scene();
  scene.add(root);
  return new Uint8Array((await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer);
}
