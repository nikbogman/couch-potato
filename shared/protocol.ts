// WebSocket messages between the server, TV screens and phone remotes. Shared by client and server.
import type { Target } from "./types";
import { parseNowPlaying, parseRemoteCommand, type NowPlaying, type RemoteCommand } from "./playback";

export type Role = "tv" | "remote";

/**
 * Close codes the relay uses when it ends a socket on purpose. The client doesn't reconnect after these.
 * `replaced`: the same TV (or the account's phone) connected again elsewhere. `signedOut`: the TV was unpaired.
 */
export const CLOSE = { replaced: 4001, signedOut: 4002 } as const;

/** Client → server. The role (TV or phone) and a TV's id come from the session cookie, not from the client. */
export type ClientMessage =
  /** Remote: send TV `tvId` to this title/episode, at `at` seconds if given. Any other TV that is playing is released. */
  | { type: "play"; tvId: string; target: Target; at?: number }
  /** Remote: playback command for TV `tvId`. */
  | { type: "command"; tvId: string; command: RemoteCommand }
  /** TV: what is playing now (`null` = idle). Relayed to the phone and cached for when it joins later. */
  | { type: "state"; state: NowPlaying | null };

/** Server → client. */
export type ServerMessage =
  /** To the phone: the ids of the account's open TVs. Sent on join and whenever a TV joins or leaves. */
  | { type: "presence"; tvs: string[] }
  /** To the TV: whether its phone is connected (0 or 1). Sent on join and whenever the phone joins or leaves. */
  | { type: "remotes"; count: number }
  /** To the TV: navigate to the player for this title/episode, starting at `at` seconds if given. */
  | { type: "play"; target: Target; at?: number }
  /** To the TV: the phone cast to another TV. Save progress and go home. */
  | { type: "release" }
  /** To the TV: run this playback command. */
  | { type: "command"; command: RemoteCommand }
  /** To the TV when the phone joins: ask the player for its status and send fresh state. */
  | { type: "sync" }
  /** To the phone: TV `tvId`'s now-playing state, or null when it went idle. */
  | { type: "state"; tvId: string; state: NowPlaying | null };

const isId = (v: unknown) => typeof v === "string" ? /^\d+$/.test(v) : Number.isInteger(v) && (v as number) > 0;
const isCount = (v: unknown, min: number) => Number.isInteger(v) && (v as number) >= min;
const isTvId = (v: unknown): v is string => typeof v === "string" && /^\d{1,12}$/.test(v);
const isAt = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

export function parseTarget(t: any): Target | null {
  if (!t || !isId(t.id)) return null;
  if (t.mediaType === "movie") return { mediaType: "movie", id: t.id };
  if (t.mediaType === "tv" && isCount(t.season, 0) && isCount(t.episode, 1))
    return { mediaType: "tv", id: t.id, season: t.season, episode: t.episode };
  return null;
}

/** Validates untrusted JSON text. Returns null for anything that isn't a well-formed message. */
export function parseClientMessage(raw: string): ClientMessage | null {
  let m: any;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (m?.type === "play" && isTvId(m.tvId)) {
    const target = parseTarget(m.target);
    return target && { type: "play", tvId: m.tvId, target, ...(isAt(m.at) && { at: m.at }) };
  }
  if (m?.type === "command" && isTvId(m.tvId)) {
    const command = parseRemoteCommand(m.command);
    return command && { type: "command", tvId: m.tvId, command };
  }
  if (m?.type === "state") {
    const state = parseNowPlaying(m.state, parseTarget);
    return state === undefined ? null : { type: "state", state };
  }
  return null;
}

/** Validates a server message on the client (same trust rules: it's still JSON off the wire). */
export function parseServerMessage(raw: string): ServerMessage | null {
  let m: any;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (m?.type === "presence" && Array.isArray(m.tvs) && m.tvs.every(isTvId)) return { type: "presence", tvs: m.tvs };
  if (m?.type === "remotes" && isCount(m.count, 0)) return { type: "remotes", count: m.count };
  if (m?.type === "play") {
    const target = parseTarget(m.target);
    return target && { type: "play", target, ...(isAt(m.at) && { at: m.at }) };
  }
  if (m?.type === "command") {
    const command = parseRemoteCommand(m.command);
    return command && { type: "command", command };
  }
  if (m?.type === "sync") return { type: "sync" };
  if (m?.type === "release") return { type: "release" };
  if (m?.type === "state" && isTvId(m.tvId)) {
    const state = parseNowPlaying(m.state, parseTarget);
    return state === undefined ? null : { type: "state", tvId: m.tvId, state };
  }
  return null;
}

/** Player route for a target. Shared so the TV navigates exactly where its own Play links go. */
export const watchPath = (t: Target) =>
  t.mediaType === "movie" ? `/watch/movie/${t.id}` : `/watch/tv/${t.id}/${t.season}/${t.episode}`;
