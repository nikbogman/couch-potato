// One account's TV ↔ phone relay: one phone slot and one slot per TV id. A new connection in a slot replaces (and closes) the old one.
// One cast at a time is enforced here, where the state lives: casting to a TV releases any other TV that is playing.
// Pure: knows nothing about sockets, only clients that can be sent messages and closed.
import type { NowPlaying } from "../../shared/playback";
import type { Target } from "../../shared/types";
import { CLOSE, type ClientMessage, type Role, type ServerMessage } from "../../shared/protocol";

export type Client = { send(msg: ServerMessage): void; close(code: number): void };

/** What a client's registration amounts to, so a relay can be rebuilt after the process holding it went away (Durable Object hibernation). */
export type Membership = { role: "tv"; tvId: string; playing?: NowPlaying } | { role: "remote" };

/** A title or episode as a string; ids arrive as numbers from some pages and strings from others. */
const key = (t: Target) => (t.mediaType === "movie" ? `movie/${t.id}` : `tv/${t.id}/${t.season}/${t.episode}`);

type Tv = { client: Client; playing?: NowPlaying }; // `playing`: what the TV last said it is playing; absent = idle

export function createRelay() {
  const tvs = new Map<string, Tv>();
  let remote: Client | undefined;

  const idOf = (c: Client) => [...tvs].find(([, t]) => t.client === c)?.[0];
  const presence = () => remote?.send({ type: "presence", tvs: [...tvs.keys()] });
  const idle = (id: string) => {
    const t = tvs.get(id);
    if (!t?.playing) return;
    t.playing = undefined;
    remote?.send({ type: "state", tvId: id, state: null });
  };

  function leave(c: Client) {
    if (c === remote) {
      remote = undefined;
      for (const t of tvs.values()) t.client.send({ type: "remotes", count: 0 });
    }
    const id = idOf(c);
    if (id === undefined) return;
    idle(id);
    tvs.delete(id);
    presence();
  }

  return {
    /** `c` connected as `role` (from its session), a TV with its id. Whoever held that slot is closed. */
    join(c: Client, role: Role, tvId?: string) {
      if (c === remote || idOf(c) !== undefined) return;
      if (role === "tv") {
        if (!tvId) return;
        const old = tvs.get(tvId);
        if (old) {
          idle(tvId);
          old.client.close(CLOSE.replaced);
        }
        tvs.set(tvId, { client: c });
        c.send({ type: "remotes", count: remote ? 1 : 0 });
        presence();
      } else {
        remote?.close(CLOSE.replaced);
        remote = c;
        for (const t of tvs.values()) t.client.send({ type: "remotes", count: 1 });
        presence();
        for (const [id, t] of tvs) if (t.playing) c.send({ type: "state", tvId: id, state: t.playing });
        for (const t of tvs.values()) t.client.send({ type: "sync" }); // so each player is asked for its status and the phone gets the real state
      }
    },
    /** `c`'s registration, or undefined if it holds no slot. */
    dump(c: Client): Membership | undefined {
      if (c === remote) return { role: "remote" };
      const id = idOf(c);
      if (id === undefined) return;
      const playing = tvs.get(id)!.playing;
      return { role: "tv", tvId: id, ...(playing && { playing }) };
    },
    /** Re-register `c` from a dump. Sends nothing: everyone it would tell is already connected and has been told. */
    load(c: Client, m: Membership) {
      if (m.role === "remote") remote = c;
      else tvs.set(m.tvId, { client: c, playing: m.playing });
    },
    /** Handle one message from `c`. Messages from a client in the wrong role (or without a slot) are dropped. */
    receive(c: Client, m: ClientMessage) {
      const from = idOf(c);
      if (from !== undefined) {
        if (m.type !== "state") return;
        tvs.get(from)!.playing = m.state ?? undefined;
        remote?.send({ type: "state", tvId: from, state: m.state });
        return;
      }
      if (c !== remote || m.type === "state") return;
      const to = tvs.get(m.tvId);
      if (!to) return void presence(); // the phone's idea of which TVs are open is stale; correct it
      if (m.type === "command") return to.client.send({ type: "command", command: m.command });
      // Casting: every other playing TV is released, and the new one starts where the released one was on the same title.
      let at = m.at;
      for (const [id, t] of tvs) {
        if (id === m.tvId || !t.playing) continue;
        if (at === undefined && key(t.playing.target) === key(m.target)) at = t.playing.position;
        t.client.send({ type: "release" });
        idle(id);
      }
      to.client.send({ type: "play", target: m.target, ...(at !== undefined && { at }) });
    },
    leave,
    /** Close a slot's client on purpose (signed out elsewhere): the phone, one TV, or with no id every TV. */
    kick(role: Role, code: number, tvId?: string) {
      const out = role === "remote" ? [remote] : tvId ? [tvs.get(tvId)?.client] : [...tvs.values()].map((t) => t.client);
      for (const c of out) {
        if (!c) continue;
        leave(c);
        c.close(code);
      }
    },
  };
}
