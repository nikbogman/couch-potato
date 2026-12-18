import type { PlayerId, Target } from "../../shared/types";
import { actionCommand, type PlayerAdapter } from "./player";
import { parseTaggedMessage } from "./tagged";
import { LOCAL_PLAYERS } from "./local";

export type { PlaybackNow, PlayerAdapter } from "./player";

/** The `source` tag embed-service puts on its messages. */
export const SELF_TAG = "self-player";

/** Self-hosted (embed-service/), films only. The Worker sends /play/... on to it signed, so its address isn't in the bundle. */
const SELF: PlayerAdapter = {
  id: "self",
  url: (t, startAt) => `/play/${t.mediaType}/${t.id}${startAt > 0 ? `?t=${Math.floor(startAt)}` : ""}`,
  parse(_origin, data) {
    const e = parseTaggedMessage(SELF_TAG, data);
    return e ? [e] : [];
  },
  command: actionCommand,
};

/** Every player, in switch order. The self-hosted one (server stays up) is only the fallback when a build has no local players. */
export const PLAYERS: (PlayerAdapter & { label: string })[] = (LOCAL_PLAYERS.length ? LOCAL_PLAYERS : [SELF]).map((a, i) => ({ ...a, label: a.label ?? String(i + 1) }));
export const PLAYER_IDS: PlayerId[] = PLAYERS.map((a) => a.id);
/** Where playback starts: the preferred player, else the first. */
export const DEFAULT_PLAYER: PlayerId = (PLAYERS.find((a) => a.preferred) ?? PLAYERS[0]!).id;

/** A player by id; an id this build doesn't have (an old ?player= or saved choice) is the default. */
export const adapter = (id: PlayerId) => PLAYERS.find((a) => a.id === id) ?? PLAYERS.find((a) => a.id === DEFAULT_PLAYER)!;

export const playerFromParam = (v: string | null): PlayerId => PLAYER_IDS.find((p) => p === v) ?? DEFAULT_PLAYER;
/** The player `step` places after `from` in the list, wrapping around. */
export const cyclePlayer = (from: PlayerId, step: 1 | -1 = 1): PlayerId => PLAYER_IDS[(PLAYER_IDS.indexOf(from) + step + PLAYER_IDS.length) % PLAYER_IDS.length]!;

/** A player with a `fallback` gets this long to say anything before we switch to it. */
export const FALLBACK_AFTER_MS = 15_000;

type Timers = { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void };

/** Calls `onSilent` once if neither `heard()` nor `cancel()` happens within `ms`. Timers are injectable for tests. */
export function createSilenceWatch(ms: number, onSilent: () => void, timers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as never) }) {
  const handle = timers.set(onSilent, ms);
  const stop = () => timers.clear(handle);
  return { heard: stop, cancel: stop };
}

/** "75" -> "1:15", "3725" -> "1:02:05". */
export function mmss(s: number): string {
  const t = Math.floor(s);
  const h = Math.floor(t / 3600);
  const sec = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(Math.floor((t % 3600) / 60)).padStart(2, "0")}:${sec}` : `${Math.floor(t / 60)}:${sec}`;
}

const same = (a: Target, b: Target) => a.mediaType === b.mediaType && String(a.id) === String(b.id) && (a.mediaType === "movie" || (b.mediaType === "tv" && a.season === b.season && a.episode === b.episode));

/**
 * Where to reload when switching players: what the player reports playing and how far in. With no position yet, we fall back to
 * the start we loaded with, but only if it is still the same title (after an auto-next that start belongs to the old episode).
 */
export function resumePoint(now: { target: Target; position: number } | null, loaded: { target: Target; startAt: number }): { target: Target; startAt: number } {
  if (!now) return { target: loaded.target, startAt: loaded.startAt };
  return { target: now.target, startAt: now.position > 0 ? now.position : same(now.target, loaded.target) ? loaded.startAt : 0 };
}
