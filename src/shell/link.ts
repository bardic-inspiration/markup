/** Connectors: what their messages mean. The protocol is described in connectors/PROTOCOL.md. */

import type { Command } from "../core/commands.ts";
import { type Convention, type HostPose, poseFromHost } from "../core/camera.ts";
import type { HostView, Pose, Vec3 } from "../core/model.ts";
import type { Bridge } from "./shell.ts";

export interface HostCamera {
  pose: Pose;
  host: HostView;
}

export interface LinkEvents {
  /** A host has connected, or the last one left (null). */
  source(name: string | null): void;
  camera(c: HostCamera): void;
  /** The host exported its model to a file for us to show. */
  model(path: string, name: string): Promise<void>;
  command(c: Command): Promise<unknown>;
}

interface Peer {
  source: string;
  convention: Convention;
}

const isVec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

function checkPose(m: Record<string, unknown>): HostPose {
  const { position, forward, up, aspect, projection } = m;
  if (!isVec(position) || !isVec(forward) || !isVec(up)) throw new Error("pose needs position, forward and up, three numbers each");
  if (!(Number(aspect) > 0)) throw new Error("pose needs an aspect above 0");
  if (projection === "perspective") {
    if (!(Number(m.fov_deg) > 0 && Number(m.fov_deg) < 180)) throw new Error("a perspective pose needs fov_deg, 0 to 180");
  } else if (projection === "parallel") {
    if (!(Number(m.height) > 0)) throw new Error("a parallel pose needs a height above 0");
  } else throw new Error("projection must be perspective or parallel");
  return m as unknown as HostPose;
}

export async function startLink(bridge: Bridge, on: LinkEvents): Promise<void> {
  const peers = new Map<number, Peer>();
  const hosts = () => [...peers.values()].filter((p) => p.source);

  const handle = async (peer: number, m: Record<string, unknown>) => {
    if (m.type === "hello") {
      const c = (m.convention ?? {}) as Partial<Convention>;
      peers.set(peer, {
        source: String(m.source ?? ""),
        convention: { up: c.up ?? "Z", handedness: c.handedness ?? "right", scale: c.scale ?? 1 },
      });
      if (m.source) on.source(String(m.source));
      return { protocol: 1 };
    }
    const from = peers.get(peer)!;
    switch (m.type) {
      case "pose":
        on.camera({
          pose: poseFromHost(from.convention, checkPose(m)),
          host: {
            source: from.source,
            scene: m.scene == null ? null : String(m.scene),
            tag: m.tag == null ? null : String(m.tag),
            raw: m.raw ?? null,
          },
        });
        return undefined; // Poses come many times a second and aren't answered.
      case "model":
        await on.model(String(m.path), String(m.name ?? from.source));
        return {};
      case "command":
        return on.command(m.command as Command);
      default:
        throw new Error(`Unknown message type “${m.type}”.`);
    }
  };

  await bridge.listen((peer, text) => {
    if (text === null) {
      const left = peers.get(peer);
      peers.delete(peer);
      if (left?.source && !hosts().length) on.source(null);
      return;
    }
    void (async () => {
      let id: unknown;
      try {
        const m = JSON.parse(text);
        id = m.id;
        const result = await handle(peer, m);
        if (result !== undefined) bridge.send(peer, JSON.stringify({ id, ok: true, result }));
      } catch (e) {
        bridge.send(peer, JSON.stringify({ id, ok: false, error: e instanceof Error ? e.message : String(e) }));
      }
    })();
  });
}
