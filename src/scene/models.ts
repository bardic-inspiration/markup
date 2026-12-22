/** Reads model files and reduces them to plain meshes. Materials, lights and cameras are dropped. */

import * as THREE from "three";
import type { Model } from "../core/model.ts";
import type { ModelMesh } from "./mesh.ts";

type Reader = (bytes: ArrayBuffer) => Promise<THREE.Object3D>;

interface Kind {
  up: Model["up_axis"];
  read: Reader;
}

const text = (b: ArrayBuffer) => new TextDecoder().decode(b);

/** Rhino's unit codes, in metres. */
const RHINO_UNITS: Record<number, number> = {
  1: 1e-6, 2: 1e-3, 3: 1e-2, 4: 1, 5: 1e3, 6: 2.54e-8, 7: 2.54e-5, 8: 0.0254, 9: 0.3048, 10: 1609.344, 14: 0.1,
};

const glb: Kind = {
  up: "Y",
  read: async (b) => {
    const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }] = await Promise.all([
      import("three/addons/loaders/GLTFLoader.js"),
      import("three/addons/loaders/DRACOLoader.js"),
      import("three/addons/libs/meshopt_decoder.module.js"),
    ]);
    const draco = new DRACOLoader();
    const loader = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
    try {
      return (await loader.parseAsync(b, "")).scene;
    } finally {
      draco.dispose();
    }
  },
};

const KINDS: Record<string, Kind> = {
  glb,
  gltf: glb,
  obj: {
    up: "Y",
    read: async (b) => new (await import("three/addons/loaders/OBJLoader.js")).OBJLoader().parse(text(b)),
  },
  fbx: {
    up: "Y",
    read: async (b) => {
      const root = new (await import("three/addons/loaders/FBXLoader.js")).FBXLoader().parse(b, "");
      // FBX counts in centimetres unless it says otherwise.
      root.scale.multiplyScalar((Number(root.userData.unitScaleFactor) || 1) / 100);
      return root;
    },
  },
  dae: {
    up: "Y",
    read: async (b) => {
      const made = new (await import("three/addons/loaders/ColladaLoader.js")).ColladaLoader().parse(text(b), "");
      if (!made) throw new Error("empty");
      return made.scene;
    },
  },
  stl: {
    up: "Z",
    read: async (b) => new THREE.Mesh(new (await import("three/addons/loaders/STLLoader.js")).STLLoader().parse(b)),
  },
  "3dm": {
    up: "Z",
    read: async (b) => {
      const { Rhino3dmLoader } = await import("three/addons/loaders/3DMLoader.js");
      const loader = new Rhino3dmLoader();
      loader.setLibraryPath("lib/rhino/");
      try {
        const root = await new Promise<THREE.Object3D>((done, fail) => loader.parse(b, done, fail));
        const unit = root.userData.settings?.modelUnitSystem;
        root.scale.multiplyScalar(RHINO_UNITS[Number(unit?.value ?? unit)] ?? 1);
        return root;
      } finally {
        loader.dispose();
      }
    },
  },
};

export const MODEL_TYPES = Object.keys(KINDS);
export const extension = (name: string) => name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
export const usualUp = (name: string) => KINDS[extension(name)].up;

export async function readModel(name: string, bytes: Uint8Array): Promise<THREE.Object3D> {
  const kind = KINDS[extension(name)];
  if (!kind) throw new Error(`Markup can't read ${name}. Use ${MODEL_TYPES.join(", ")}.`);
  const root = await kind.read(bytes.slice().buffer).catch((e) => {
    console.warn(e);
    throw new Error(
      extension(name) === "gltf"
        ? `${name} can't be read. If its geometry is in separate files, export it as a single .glb instead.`
        : `${name} can't be read. It may be damaged, or saved by a version this app doesn't know.`,
    );
  });
  root.updateMatrixWorld(true);
  return root;
}

/** Rhino surfaces that came without a mesh, so can't be shown. */
export const missingMeshes = (root: THREE.Object3D): number =>
  ((root.userData.warnings ?? []) as { type?: string }[]).filter((w) => w.type === "missing mesh").length;

/** Everything visible under `root`, merged, in world space. */
export function flatten(root: THREE.Object3D, up: Model["up_axis"]): ModelMesh {
  const parts: { position: Float32Array; normal: Float32Array; index: Uint32Array }[] = [];
  const lines: number[] = [];
  const [v, m] = [new THREE.Vector3(), new THREE.Matrix4()];
  const turn = up === "Y" ? new THREE.Matrix4().makeRotationX(Math.PI / 2) : new THREE.Matrix4();

  const addMesh = (mesh: THREE.Mesh, world: THREE.Matrix4) => {
    const g = mesh.geometry;
    const at = g.attributes.position;
    if (!at) return;
    const position = new Float32Array(at.count * 3);
    const normal = new Float32Array(at.count * 3);
    const bend = new THREE.Matrix3().getNormalMatrix(world);
    for (let i = 0; i < at.count; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(world).toArray(position, i * 3);
      if (g.attributes.normal) v.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(bend).normalize().toArray(normal, i * 3);
    }
    const index = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: at.count }, (_, i) => i);
    parts.push({ position, normal, index: index.subarray(0, index.length - (index.length % 3)) });
  };

  root.traverseVisible((o) => {
    const world = m.multiplyMatrices(turn, o.matrixWorld);
    if (o instanceof THREE.InstancedMesh) {
      const one = new THREE.Matrix4();
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, one);
        addMesh(o, new THREE.Matrix4().multiplyMatrices(world, one));
      }
    } else if (o instanceof THREE.Mesh) {
      addMesh(o, world);
    } else if (o instanceof THREE.Line && o.geometry.attributes.position) {
      const at = o.geometry.attributes.position;
      const order = o.geometry.index?.array ?? Array.from({ length: at.count }, (_, i) => i);
      const step = o instanceof THREE.LineSegments ? 2 : 1;
      const put = (i: number) => lines.push(...v.fromBufferAttribute(at, i).applyMatrix4(world).toArray());
      for (let i = 0; i + 1 < order.length; i += step) {
        put(order[i]);
        put(order[i + 1]);
      }
      if (o instanceof THREE.LineLoop && order.length > 2) {
        put(order[order.length - 1]);
        put(order[0]);
      }
    }
  });

  const verts = parts.reduce((n, p) => n + p.position.length, 0);
  const out: ModelMesh = {
    position: new Float32Array(verts),
    normal: new Float32Array(verts),
    index: new Uint32Array(parts.reduce((n, p) => n + p.index.length, 0)),
    lines: Float32Array.from(lines),
    box: { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] },
  };
  let [at, to] = [0, 0];
  for (const p of parts) {
    out.position.set(p.position, at);
    out.normal.set(p.normal, at);
    for (let i = 0; i < p.index.length; i++) out.index[to + i] = p.index[i] + at / 3;
    at += p.position.length;
    to += p.index.length;
  }
  for (const list of [out.position, out.lines]) {
    for (let i = 0; i < list.length; i++) {
      const a = i % 3;
      out.box.min[a] = Math.min(out.box.min[a], list[i]);
      out.box.max[a] = Math.max(out.box.max[a], list[i]);
    }
  }
  return out;
}
