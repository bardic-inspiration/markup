/** A model as the viewer sees it: one white mesh, some loose lines, and its edges. */

import type { Box3 } from "../core/edit.ts";

export interface ModelMesh {
  /** World coordinates, xyz. */
  position: Float32Array;
  /** Zero where the source had none; the shader then uses the face. */
  normal: Float32Array;
  index: Uint32Array;
  /** Loose curves as point pairs. */
  lines: Float32Array;
  box: Box3;
}

export interface Edges {
  /** Six numbers per edge: both ends. */
  ends: Float32Array;
  /** Welded vertex ids, two per edge, for joining edges into longer lines. */
  joints: Uint32Array;
  /** Six per edge: the normals either side. Equal for open edges. */
  normals: Float32Array;
  /** 1 for creases and open edges, which show from anywhere. 0 shows only in silhouette. */
  sharp: Uint8Array;
  /** How wide the wider of the two faces is, measured from the edge. */
  size: Float32Array;
  count: number;
}

/** Hash map from a non-negative number to an integer, without boxing. */
class NumberMap {
  private keys: Float64Array;
  private values: Int32Array;
  private mask: number;

  constructor(expected: number) {
    const size = 2 ** Math.ceil(Math.log2(Math.max(16, expected * 1.6)));
    this.keys = new Float64Array(size).fill(-1);
    this.values = new Int32Array(size);
    this.mask = size - 1;
  }

  /** The value stored for a key, storing `value` first if the key is new. */
  claim(key: number, value: number): number {
    let i = (Math.imul(key % 4294967296, 0x9e3779b1) ^ Math.imul(Math.floor(key / 4294967296) + 1, 0x85ebca6b)) >>> 0;
    i = (i ^ (i >>> 15)) & this.mask;
    while (this.keys[i] !== -1) {
      if (this.keys[i] === key) return this.values[i];
      i = (i + 1) & this.mask;
    }
    this.keys[i] = key;
    this.values[i] = value;
    return value;
  }
}

/** Vertices at the same place share an id. */
function weld(m: ModelMesh): Uint32Array {
  const { position: p, box } = m;
  const n = p.length / 3;
  const span = Math.max(...box.max.map((v, i) => v - box.min[i]), 1e-9);
  const steps = 2 ** 17 - 1; // Three 17-bit coordinates make a key that a double holds exactly.
  const k = steps / span;
  const map = new NumberMap(n);
  const ids = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const x = Math.round((p[i * 3] - box.min[0]) * k);
    const y = Math.round((p[i * 3 + 1] - box.min[1]) * k);
    const z = Math.round((p[i * 3 + 2] - box.min[2]) * k);
    ids[i] = map.claim((x * (steps + 1) + y) * (steps + 1) + z, i);
  }
  return ids;
}

const CREASE = Math.cos((24 * Math.PI) / 180);

export function buildEdges(m: ModelMesh): Edges {
  const { position: p, index } = m;
  const ids = weld(m);
  const n = p.length / 3;
  const max = index.length;
  const map = new NumberMap(max);
  const joints = new Uint32Array(max * 2);
  const normals = new Float32Array(max * 6);
  const seen = new Uint8Array(max);
  const broken = new Uint8Array(max);
  const size = new Float32Array(max);
  let count = 0;

  for (let t = 0; t < index.length; t += 3) {
    const v = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3];
    const [ax, ay, az] = [p[v[1]] - p[v[0]], p[v[1] + 1] - p[v[0] + 1], p[v[1] + 2] - p[v[0] + 2]];
    const [bx, by, bz] = [p[v[2]] - p[v[0]], p[v[2] + 1] - p[v[0] + 1], p[v[2] + 2] - p[v[0] + 2]];
    let [x, y, z] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    const l = Math.hypot(x, y, z);
    if (l < 1e-20) continue;
    x /= l;
    y /= l;
    z /= l;
    for (let e = 0; e < 3; e++) {
      const [a, b] = [ids[index[t + e]], ids[index[t + ((e + 1) % 3)]]];
      if (a === b) continue;
      const id = map.claim(Math.min(a, b) * n + Math.max(a, b), count);
      const o = id * 6;
      const [i, j] = [v[e], v[(e + 1) % 3]];
      size[id] = Math.max(size[id], l / (Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1], p[i + 2] - p[j + 2]) || 1));
      if (id === count) {
        joints[id * 2] = a;
        joints[id * 2 + 1] = b;
        normals.set([x, y, z, x, y, z], o);
        seen[id] = 1;
        count++;
      } else {
        // A third face on an edge makes it a junction, which is always drawn.
        if (seen[id] > 1) broken[id] = 1;
        normals.set([x, y, z], o + 3);
        seen[id] = 2;
      }
    }
  }

  const ends = new Float32Array(count * 6);
  const sharp = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const [a, b] = [joints[i * 2] * 3, joints[i * 2 + 1] * 3];
    ends.set([p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2]], i * 6);
    const o = i * 6;
    const d = normals[o] * normals[o + 3] + normals[o + 1] * normals[o + 4] + normals[o + 2] * normals[o + 5];
    sharp[i] = seen[i] === 1 || broken[i] || d < CREASE ? 1 : 0;
  }
  return { ends, joints: joints.slice(0, count * 2), normals: normals.slice(0, count * 6), sharp, size: size.slice(0, count), count };
}

/** Only the edges that show from everywhere, for quick line drawing: both ends, and a size for each end. */
export function sharpEnds(e: Edges): { ends: Float32Array<ArrayBuffer>; size: Float32Array<ArrayBuffer> } {
  let n = 0;
  for (let i = 0; i < e.count; i++) n += e.sharp[i];
  const [ends, size] = [new Float32Array(n * 6), new Float32Array(n * 2)];
  for (let i = 0, o = 0; i < e.count; i++) {
    if (!e.sharp[i]) continue;
    ends.set(e.ends.subarray(i * 6, i * 6 + 6), 6 * o);
    size.fill(e.size[i], 2 * o, 2 * o + 2);
    o++;
  }
  return { ends, size };
}
